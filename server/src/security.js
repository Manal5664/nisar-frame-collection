import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileTypeFromFile } from 'file-type';
import { z } from 'zod';
import { config } from './config.js';
import { emailSchema, hashPassword, passwordSchema } from './credentials.js';
import { User } from './models.js';

export { emailSchema, hashPassword, passwordSchema } from './credentials.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const asyncRoute = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function validate(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const message = result.error.issues.map((issue) => issue.message).join('; ');
    throw new HttpError(400, message);
  }
  return result.data;
}

export function issueSession(user, res) {
  const token = jwt.sign(
    { sub: user.id, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, issuer: 'nisars-frame-api', audience: 'nisars-frame-web' },
  );
  res.cookie('session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie('session', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  });
}

export async function authenticate(req, res, next) {
  try {
    const token = req.cookies.session;
    if (!token) throw new HttpError(401, 'Please sign in to continue.');
    const claims = jwt.verify(token, config.jwtSecret, {
      issuer: 'nisars-frame-api',
      audience: 'nisars-frame-web',
    });
    const user = await User.findById(claims.sub);
    if (!user || !user.isActive || user.passwordResetRequired) {
      throw new HttpError(401, 'This account needs a password reset before signing in.');
    }
    req.user = user;
    next();
  } catch (error) {
    next(error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError
      ? new HttpError(401, 'Your sign-in has expired. Please sign in again.')
      : error);
  }
}

export async function optionalAuthenticate(req, res, next) {
  try {
    const token = req.cookies.session;
    if (token) {
      const claims = jwt.verify(token, config.jwtSecret, {
        issuer: 'nisars-frame-api',
        audience: 'nisars-frame-web',
      });
      const user = await User.findById(claims.sub);
      if (user?.isActive && !user.passwordResetRequired) req.user = user;
    }
    next();
  } catch {
    next();
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return next(new HttpError(403, 'Administrator access is required.'));
  next();
}

export function requireSameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'XMLHttpRequest') {
    return next(new HttpError(403, 'Request origin check failed.'));
  }
  const origin = req.get('origin');
  if (origin && !config.webOrigins.includes(origin)) return next(new HttpError(403, 'Request origin check failed.'));
  next();
}

const storage = multer.diskStorage({
  destination: async (req, file, callback) => {
    try {
      await fs.mkdir(config.uploadsDirectory, { recursive: true });
      callback(null, config.uploadsDirectory);
    } catch (error) {
      callback(error);
    }
  },
  filename: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(extension)) {
      return callback(new HttpError(415, 'Use files with a .jpg, .jpeg, .png, or .webp extension.'));
    }
    callback(null, `${crypto.randomUUID()}${extension}`);
  },
});

export const imageUpload = multer({
  storage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 8,
    fields: 40,
    fieldSize: 16 * 1024,
    parts: 48,
  },
  fileFilter: (req, file, callback) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowed.has(file.mimetype)) return callback(new HttpError(415, 'Use JPEG, PNG, or WebP product images.'));
    callback(null, true);
  },
});

export async function verifyUploadedImages(files = []) {
  const accepted = new Set(['image/jpeg', 'image/png', 'image/webp']);
  for (const file of files) {
    const detected = await fileTypeFromFile(file.path);
    if (!detected || !accepted.has(detected.mime) || detected.mime !== file.mimetype) {
      await Promise.all(files.map((item) => fs.unlink(item.path).catch(() => undefined)));
      throw new HttpError(415, `The uploaded file "${file.originalname}" is not a valid JPEG, PNG, or WebP image.`);
    }
  }
}

export async function removeUploadedFile(publicUrl) {
  if (!publicUrl?.startsWith('/media/mern-uploads/')) return;
  const filename = path.basename(publicUrl);
  if (filename !== publicUrl.slice('/media/mern-uploads/'.length)) return;
  await fs.unlink(path.join(config.uploadsDirectory, filename)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
