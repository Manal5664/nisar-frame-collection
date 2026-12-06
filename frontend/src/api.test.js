import assert from 'node:assert/strict';
import test from 'node:test';
import { api } from './api.js';

test('API requests use the current page origin and retain request protections', async (t) => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const capturedRequests = [];

  globalThis.window = {
    location: { origin: 'https://nisarframecollection.com' },
  };
  globalThis.document = {
    baseURI: 'https://www.nisarframecollection.com/checkout',
  };
  globalThis.fetch = async (url, options) => {
    capturedRequests.push({ url, options });
    return { status: 204 };
  };
  t.after(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  });

  const requests = [
    ['/auth/login', { method: 'POST', body: '{}' }],
    ['/admin/products', { method: 'POST', body: '{}' }],
    ['/products', {}],
    ['/orders', { method: 'POST', body: '{}' }],
  ];
  for (const [path, options] of requests) await api(path, options);

  assert.deepEqual(
    capturedRequests.map(({ url }) => url.href),
    requests.map(([path]) => `https://nisarframecollection.com/api${path}`),
  );
  for (const { options } of capturedRequests) {
    assert.equal(options.headers.get('X-Requested-With'), 'XMLHttpRequest');
    assert.equal(options.credentials, 'include');
  }
});
