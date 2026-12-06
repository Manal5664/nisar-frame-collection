import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const configImport = "import('./server/src/config.js')";

function loadConfig(webOrigin) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', configImport], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      WEB_ORIGIN: webOrigin,
      JWT_SECRET: 'config-test-only-secret-that-is-not-used-for-authentication',
      MONGO_URI: 'mongodb://127.0.0.1:27017/test?replicaSet=test',
    },
  });
}

test('production origin config requires an exact HTTPS origin', () => {
  const valid = loadConfig('https://nisarframecollection.com');
  assert.equal(valid.status, 0, valid.stderr);

  const withPath = loadConfig('https://nisarframecollection.com/shop');
  assert.notEqual(withPath.status, 0);
  assert.match(withPath.stderr, /WEB_ORIGIN must contain only the origin/);

  const insecure = loadConfig('http://nisarframecollection.com');
  assert.notEqual(insecure.status, 0);
  assert.match(insecure.stderr, /WEB_ORIGIN must use HTTPS in production/);
});
