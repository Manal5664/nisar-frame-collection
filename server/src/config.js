import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(here, '../..');
if (process.env.NODE_ENV !== 'production') {
  dotenv.config({ path: path.join(projectRoot, '.env') });
}

const isProduction = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;
const mongoUri = process.env.MONGO_URI;
const trustProxyHops = process.env.TRUST_PROXY_HOPS === undefined
  ? (isProduction ? 1 : 0)
  : Number(process.env.TRUST_PROXY_HOPS);
const mediaDirectory = process.env.MEDIA_DIRECTORY
  ? path.resolve(process.env.MEDIA_DIRECTORY)
  : path.resolve(projectRoot, '../nisarframe_media');

if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
  throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 5.');
}

const configuredWebOrigin = process.env.WEB_ORIGIN || 'https://nisarframecollection.com';
let parsedWebOrigin;
try {
  parsedWebOrigin = new URL(configuredWebOrigin);
} catch {
  throw new Error('WEB_ORIGIN must be a valid origin URL.');
}
if (!['http:', 'https:'].includes(parsedWebOrigin.protocol) || parsedWebOrigin.origin !== configuredWebOrigin) {
  throw new Error('WEB_ORIGIN must contain only the origin, without a path or trailing slash.');
}
if (isProduction && parsedWebOrigin.protocol !== 'https:') {
  throw new Error('WEB_ORIGIN must use HTTPS in production.');
}
const webOrigin = parsedWebOrigin.origin;

const webOrigins = new Set([webOrigin]);
if (isProduction) {
  const canonical = new URL(webOrigin);
  if (canonical.hostname.startsWith('www.')) {
    canonical.hostname = canonical.hostname.slice(4);
  } else {
    canonical.hostname = `www.${canonical.hostname}`;
  }
  webOrigins.add(canonical.origin);
}

const packageInfo = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
let releaseId = process.env.RELEASE_ID || `${packageInfo.version}-local`;
try {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectRoot, 'release-manifest.json'), 'utf8'));
  if (typeof manifest.release_id === 'string' && manifest.release_id) releaseId = manifest.release_id;
} catch (error) {
  if (error.code !== 'ENOENT') throw new Error(`Could not read release-manifest.json: ${error.message}`, { cause: error });
}

if (isProduction) {
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters in production.');
  }
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
    throw new Error('MONGO_URI must point to a production MongoDB replica set in production.');
  }
}

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('base64url');
  console.warn('JWT_SECRET is temporary for this development process; set it in .env to persist sign-in.');
}

const port = Number(process.env.PORT || process.env.API_PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

export const config = {
  port,
  host: process.env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1'),
  mongoDevPort: Number(process.env.MONGO_DEV_PORT || 50879),
  mongoReplicaSetName: process.env.MONGO_REPLICA_SET || 'testset',
  trustProxyHops,
  webOrigin,
  webOrigins: [...webOrigins],
  releaseId,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  uploadsDirectory: path.join(mediaDirectory, 'mern-uploads'),
  legacyMediaDirectory: mediaDirectory,
  legacyStaticDirectory: path.join(projectRoot, 'static'),
  frontendDirectory: path.join(projectRoot, 'dist'),
  useEmbeddedMongo: !process.env.MONGO_URI && process.env.NODE_ENV !== 'production',
  mongoUri: process.env.MONGO_URI,
};
