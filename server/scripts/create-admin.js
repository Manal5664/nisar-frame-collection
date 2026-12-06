import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User } from '../src/models.js';
import { emailSchema, hashPassword, passwordSchema } from '../src/credentials.js';

const targetDatabase = 'nisars_frame';
let writeStarted = false;
let targetVerified = false;
let connectionAttempted = false;
let phase = 'initialization';

class SetupError extends Error {
  constructor(category, detail) {
    super(detail);
    this.category = category;
    this.detail = detail;
  }
}

function readHidden(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new SetupError('interactive-terminal-required', 'Run this command in an interactive terminal.');
  }
  return new Promise((resolve, reject) => {
    let value = '';
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      process.stdin.off('data', onData);
      process.stdin.off('error', onError);
      let restoreError;
      try {
        process.stdin.setRawMode(false);
      } catch {
        restoreError = new SetupError('terminal-restore', 'Could not restore terminal input mode.');
      }
      process.stdout.write('\n');
      if (error) reject(error);
      else if (restoreError) reject(restoreError);
      else resolve(value);
    };
    const onError = () => finish(new SetupError('terminal-input', 'Could not read terminal input.'));
    const onData = (chunk) => {
      for (const key of chunk.toString()) {
        if (key === '\u0003') {
          finish(new SetupError('cancelled', 'Setup cancelled; no account was changed.'));
          return;
        }
        if (key === '\r' || key === '\n') {
          finish();
          return;
        }
        if (key === '\u0008' || key === '\u007f') value = value.slice(0, -1);
        else if (key >= ' ') value += key;
      }
    };
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on('data', onData);
      process.stdin.once('error', onError);
      process.stdout.write(prompt);
    } catch {
      finish(new SetupError('terminal-input', 'Could not initialize hidden terminal input.'));
    }
  });
}

function validateTargetUri(input) {
  const uri = String(input).trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new SetupError('uri-format', 'The configured MongoDB URI is malformed; its value is not displayed.');
  }
  if (parsed.protocol.toLowerCase() !== 'mongodb+srv:') {
    throw new SetupError('uri-format', 'The URI must use MongoDB Atlas SRV format.');
  }
  const host = parsed.hostname.toLowerCase();
  let databaseName;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, '').split('/')[0] || '');
  } catch {
    throw new SetupError('uri-format', 'The URI database path is malformed; its value is not displayed.');
  }
  if (!host.startsWith('cluster0.') || !host.endsWith('.mongodb.net') || databaseName !== targetDatabase) {
    throw new SetupError('target-mismatch', 'The URI must identify Atlas Cluster0 and nisars_frame.');
  }
  return { uri, host };
}

function validate(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const message = result.error.issues.map((issue) => issue.message).join('; ');
    const category = phase === 'email-validation' ? 'invalid-email' : 'invalid-password';
    const error = new SetupError(category, message);
    error.status = 400;
    throw error;
  }
  return result.data;
}

function isUniqueEmailIndex(index) {
  const keys = Object.entries(index.key || {});
  return index.unique === true && keys.length === 1 && keys[0][0] === 'email' && keys[0][1] === 1;
}

function nestedErrors(error) {
  const pending = [error];
  const seen = new Set();
  const result = [];
  while (pending.length && result.length < 32) {
    const current = pending.shift();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    result.push(current);
    pending.push(current.cause, current.reason, current.error);
    if (current.servers && typeof current.servers.values === 'function') {
      for (const server of current.servers.values()) pending.push(server?.error);
    }
  }
  return result;
}

function errorCategory(error, currentPhase) {
  const errors = nestedErrors(error);
  const setupError = errors.find((item) => item.category);
  if (setupError) return setupError.category;
  if (errors.some((item) => item.code === 11000 || item.codeName === 'DuplicateKey')) return 'email-already-exists';
  if (errors.some((item) => item.code === 18 || item.codeName === 'AuthenticationFailed')) return 'atlas-authentication';
  if (errors.some((item) => item.code === 13 || item.codeName === 'Unauthorized')) return 'database-permission';
  if (errors.some((item) => item.name === 'MongoParseError')) return 'uri-format';
  if (errors.some((item) =>
    ['MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError', 'MongooseServerSelectionError'].includes(item.name) ||
    ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT'].includes(item.code)
  )) return 'atlas-network';
  if (error?.status === 400 && currentPhase === 'email-validation') return 'invalid-email';
  if (error?.status === 400 && currentPhase === 'password-validation') return 'invalid-password';
  if (currentPhase === 'atlas-connect') return 'atlas-connection';
  if (['user-count-check', 'email-index-check', 'email-existence-check', 'post-create-verification'].includes(currentPhase)) {
    return 'database-read-failed';
  }
  return 'unexpected-error';
}

function safeErrorCode(error) {
  for (const item of nestedErrors(error)) {
    const code = item.code ?? item.codeName;
    if (typeof code === 'number' && Number.isFinite(code)) return String(code);
    if (typeof code === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(code)) return code;
  }
  return 'none';
}

function safeErrorDetail(category) {
  const details = {
    'atlas-authentication': 'Atlas rejected authentication; verify the configured database credentials.',
    'database-permission': 'Atlas denied a database operation; check the database user role.',
    'atlas-network': 'Atlas could not be reached; check DNS, outbound access, and the Atlas network access list.',
    'atlas-connection': 'MongoDB connection failed; inspect the category and code without sharing the URI.',
    'database-read-failed': 'A read-only database preflight failed; check the reported phase and database permissions.',
    'invalid-email': 'Enter a valid email address.',
    'invalid-password': 'Use a password between 10 and 128 characters.',
    'uri-format': 'Check that MONGO_URI is a valid Atlas SRV URI; its value is not displayed.',
    'unexpected-error': 'An unexpected failure occurred; no credentials or raw error text were logged.',
  };
  return details[category] || 'The operation was blocked; no credentials or raw error text were logged.';
}

try {
  mongoose.set('autoIndex', false);
  User.schema.set('autoIndex', false);

  phase = 'uri-source';
  const configuredUri = process.env.MONGO_URI?.trim();
  const uriInput = configuredUri || await readHidden('Atlas MONGO_URI (hidden): ');
  phase = 'uri-validation';
  const { uri, host: seedHost } = validateTargetUri(uriInput);

  phase = 'atlas-connect';
  connectionAttempted = true;
  await mongoose.connect(uri, {
    appName: 'nisars-frame-create-admin',
    serverSelectionTimeoutMS: 15000,
    autoIndex: false,
  });

  phase = 'target-verification';
  const connectedDatabase = mongoose.connection.db?.databaseName || mongoose.connection.name;
  if (mongoose.connection.readyState !== 1 || connectedDatabase !== targetDatabase || !seedHost.startsWith('cluster0.')) {
    throw new SetupError('target-mismatch', 'Connected MongoDB identity was not Cluster0/nisars_frame.');
  }
  targetVerified = true;

  phase = 'user-count-check';
  const existingUserIds = await User.find({}, { _id: 1 }).lean();
  phase = 'email-index-check';
  const indexes = await User.collection.listIndexes().toArray();
  if (!indexes.some(isUniqueEmailIndex)) {
    throw new SetupError('email-index-missing', 'A unique email index is required to prevent duplicate accounts.');
  }

  console.info(`Target verified: Cluster0/${targetDatabase}. Existing user accounts: ${existingUserIds.length}.`);
  phase = 'email-validation';
  const email = validate(emailSchema, await readHidden('New administrator email (hidden): '));
  phase = 'email-existence-check';
  if (await User.exists({ email })) {
    throw new SetupError('email-already-exists', 'That email already belongs to an account; no account was changed.');
  }

  phase = 'owner-confirmation';
  const confirmation = await readHidden(`Type exactly CREATE ${email} to authorize account creation: `);
  if (confirmation !== `CREATE ${email}`) {
    throw new SetupError('not-authorized', 'The email-specific confirmation did not match; no account was created.');
  }

  phase = 'password-validation';
  const password = validate(passwordSchema, await readHidden('New administrator password (hidden, 10-128 characters): '));
  phase = 'email-existence-check';
  if (await User.exists({ email })) {
    throw new SetupError('email-already-exists', 'That email now belongs to an account; no account was changed.');
  }

  phase = 'password-hashing';
  const passwordHash = await hashPassword(password);
  phase = 'account-create';
  writeStarted = true;
  const created = await User.create({
    email,
    username: email,
    firstName: 'Store',
    lastName: 'Administrator',
    passwordHash,
    role: 'admin',
    isActive: true,
    passwordResetRequired: false,
  });

  phase = 'post-create-verification';
  const verifiedUser = await User.findOne({ _id: created._id, email }).select('+passwordHash');
  const authenticationVerified = Boolean(
    verifiedUser &&
    verifiedUser.role === 'admin' &&
    verifiedUser.isActive &&
    !verifiedUser.passwordResetRequired &&
    await bcrypt.compare(password, verifiedUser.passwordHash),
  );
  const preservedUserCount = await User.countDocuments({ _id: { $in: existingUserIds.map((user) => user._id) } });
  if (!authenticationVerified || preservedUserCount !== existingUserIds.length) {
    throw new SetupError('post-create-verification', 'Account creation was attempted, but authentication verification or existing-account preservation did not pass; no automatic cleanup was performed.');
  }

  console.info(`ADMIN_SETUP_RESULT target=Cluster0/${targetDatabase} database=${targetDatabase} role=admin existingUsersPreserved=${preservedUserCount} authentication=verified`);
} catch (error) {
  const category = errorCategory(error, phase);
  const detail = error instanceof SetupError
    ? error.detail
    : safeErrorDetail(category);
  console.error(`ADMIN_SETUP_BLOCKED category=${category} phase=${phase} code=${safeErrorCode(error)} connection=${targetVerified ? 'verified' : connectionAttempted ? 'attempted' : 'not-attempted'} target=${targetVerified ? `Cluster0/${targetDatabase}` : 'not-verified'} writeStarted=${writeStarted} detail="${detail}"`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    try {
      await mongoose.disconnect();
    } catch {
      console.error(`ADMIN_SETUP_BLOCKED category=disconnect phase=disconnect code=none connection=not-closed target=${targetVerified ? `Cluster0/${targetDatabase}` : 'not-verified'} writeStarted=${writeStarted} detail="MongoDB connection did not close cleanly."`);
      process.exitCode = 1;
    }
  }
}
