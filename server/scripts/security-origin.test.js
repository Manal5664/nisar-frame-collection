import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';

Object.assign(process.env, {
  NODE_ENV: 'production',
  JWT_SECRET: 'origin-test-only-secret-that-is-not-used-for-authentication',
  MONGO_URI: 'mongodb://127.0.0.1:1/nisars_frame',
  WEB_ORIGIN: 'https://nisarframecollection.com',
});

const { default: app } = await import('../src/app.js');
let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('allows customer POST requests from both production hostnames and rejects unrelated origins', async () => {
  for (const origin of ['https://nisarframecollection.com', 'https://www.nisarframecollection.com']) {
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: origin, 'X-Requested-With': 'XMLHttpRequest' },
    });
    assert.equal(response.status, 204, `${origin} should pass the origin check`);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);

    for (const route of ['/api/auth/register', '/api/auth/login', '/api/auth/password-reset/request', '/api/orders']) {
      const invalidPayload = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      assert.equal(invalidPayload.status, 400, `${route} from ${origin} should pass origin validation before payload validation`);
    }
  }

  const rejected = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Origin: 'https://attacker.example', 'X-Requested-With': 'XMLHttpRequest' },
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);

  const missingRequestHeader = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Origin: 'https://nisarframecollection.com' },
  });
  assert.equal(missingRequestHeader.status, 403);

  const shortTrackingContact = await fetch(`${baseUrl}/api/orders/NFC-TEST/track?contact=x`);
  assert.equal(shortTrackingContact.status, 400);
});
