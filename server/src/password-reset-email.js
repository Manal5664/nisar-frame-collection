import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { config, projectRoot } from './config.js';
import { HttpError } from './security.js';

const previewDirectory = path.join(projectRoot, 'server', '.data', 'email-previews');
const previewLifetimeMs = 30 * 60 * 1000;

async function saveLocalPreview({ from, to, resetUrl }) {
  await fs.mkdir(previewDirectory, { recursive: true, mode: 0o700 });
  const cutoff = Date.now() - previewLifetimeMs;
  const entries = await fs.readdir(previewDirectory, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile() || !/^password-reset-[a-f0-9-]+\.eml$/.test(entry.name)) continue;
    const filePath = path.join(previewDirectory, entry.name);
    const file = await fs.stat(filePath);
    if (file.mtimeMs < cutoff) await fs.unlink(filePath);
  }

  const filename = `password-reset-${crypto.randomUUID()}.eml`;
  const content = [
    `From: ${from}`,
    `To: ${to}`,
    "Subject: Reset your Nisar's Frame Collection password",
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Use this link within 30 minutes to set a new password:',
    resetUrl,
    '',
  ].join('\r\n');
  await fs.writeFile(path.join(previewDirectory, filename), content, {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  });
}

export async function sendPasswordResetEmail(user, token) {
  const resetUrl = new URL('/account/reset', config.webOrigin);
  resetUrl.searchParams.set('token', token);

  const smtp = {
    host: process.env.SMTP_HOST,
    user: process.env.SMTP_USER,
    password: process.env.SMTP_PASSWORD,
  };
  const hasSmtpSettings = Object.values(smtp).some(Boolean);
  const canSendSmtp = Object.values(smtp).every(Boolean);

  if (canSendSmtp) {
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: smtp.user, pass: smtp.password },
    });

    try {
      await transport.sendMail({
        from: process.env.SMTP_FROM || smtp.user,
        to: user.email,
        subject: "Reset your Nisar's Frame Collection password",
        text: `Use this link within 30 minutes to set a new password: ${resetUrl}`,
      });
      return;
    } catch (error) {
      if (process.env.NODE_ENV === 'production') {
        console.error('Password reset SMTP delivery failed.');
        throw new HttpError(503, 'Password reset email could not be sent. Please try again later.');
      }
      console.warn(`Password reset SMTP delivery failed (${error.code || error.name}); saving a local development preview.`);
    }
  } else if (process.env.NODE_ENV === 'production') {
    throw new HttpError(503, 'Password reset email is not configured.');
  } else if (hasSmtpSettings) {
    console.warn('SMTP settings are incomplete; saving a local development preview.');
  }

  await saveLocalPreview({
    from: process.env.SMTP_FROM || smtp.user || 'Nisar’s Frame Collection <no-reply@localhost>',
    to: user.email,
    resetUrl,
  });
  console.info('Password reset email saved to server/.data/email-previews.');
}
