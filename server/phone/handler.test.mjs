import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createHttpServer } from '../http-util.mjs';
import { createPhoneHandler } from './handler.mjs';

const server = createHttpServer([
  createPhoneHandler({ bufferMs: 3000, sendIntervalMs: 150, requestTimeoutMs: 2000 }),
]);
let baseUrl;

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
});

test('GET /phone serves the page with the phone settings embedded', async () => {
  const response = await fetch(`${baseUrl}/phone`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  assert.equal(response.headers.get('cache-control'), 'no-store');

  const html = await response.text();
  assert.doesNotMatch(html, /__PHONE_CONFIG__/);
  const embedded = html.match(/<script id="config" type="application\/json">(.*?)<\/script>/s)[1];
  assert.deepEqual(JSON.parse(embedded), { bufferMs: 3000, sendIntervalMs: 150, requestTimeoutMs: 2000 });
  assert.match(html, /src="\/phone\/phone\.mjs"/);
});

test('serves the page modules as JavaScript', async () => {
  for (const name of ['phone.mjs', 'sample-buffer.mjs', 'sender.mjs']) {
    const response = await fetch(`${baseUrl}/phone/${name}`);
    assert.equal(response.status, 200, name);
    assert.match(response.headers.get('content-type'), /^text\/javascript/);
    assert.ok((await response.text()).length > 0);
  }
});

test('HEAD returns headers without a body', async () => {
  const response = await fetch(`${baseUrl}/phone`, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.ok(Number(response.headers.get('content-length')) > 0);
  assert.equal(await response.text(), '');
});

test('does not serve other files in the folder', async () => {
  for (const path of ['/phone/handler.mjs', '/phone/index.html', '/phone/sender.test.mjs', '/phone/../config.mjs', '/phone/']) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 404, path);
  }
});

test('only GET and HEAD are allowed', async () => {
  const response = await fetch(`${baseUrl}/phone`, { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD');
});
