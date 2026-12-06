import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startServers } from './main.mjs';

const baseConfig = {
  host: '127.0.0.1',
  httpPort: 0,
  httpsPort: 0,
  publicHost: 'procyon.local',
  certFile: null,
  keyFile: null,
  caRoot: join(tmpdir(), 'no-such-mkcert-caroot'),
};

test('without certificates, starts HTTP only and serves GET /event from shared state', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());

  assert.equal(app.httpsServer, null);
  const url = `http://127.0.0.1:${app.httpServer.address().port}`;

  let response = await fetch(`${url}/event`);
  assert.deepEqual(await response.json(), { event: null });

  app.state.set(1);
  response = await fetch(`${url}/event`);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('listening on :: accepts both IPv4 and IPv6 connections', async (t) => {
  const app = await startServers({ ...baseConfig, host: '::' });
  t.after(() => app.close());
  const { port } = app.httpServer.address();

  for (const host of ['127.0.0.1', '[::1]']) {
    const response = await fetch(`http://${host}:${port}/event`, { signal: AbortSignal.timeout(1000) });
    assert.deepEqual(await response.json(), { event: null }, host);
  }
});

test('POST /sensor is not served over HTTP', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());

  const response = await fetch(`http://127.0.0.1:${app.httpServer.address().port}/sensor`, {
    method: 'POST',
    body: JSON.stringify({ t: 0, x: 0, y: 0, z: 9.81 }),
  });
  assert.equal(response.status, 404);
});

test('serves /setup over HTTP but not /phone', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());
  const url = `http://127.0.0.1:${app.httpServer.address().port}`;

  // caRoot に rootCA.pem が無いので404だが、/setup のハンドラが応答している。
  const setup = await fetch(`${url}/setup`);
  assert.equal(setup.status, 404);
  assert.match(await setup.text(), /rootCA.pem/);

  const phone = await fetch(`${url}/phone`);
  assert.equal(phone.status, 404);
  assert.deepEqual(await phone.json(), { error: 'Not found' });
});

test('serves the presenter page and relays activity over /api/events', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());
  const url = `http://127.0.0.1:${app.httpServer.address().port}`;

  const page = await fetch(`${url}/presenter/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<canvas id="wave"/);

  const controller = new AbortController();
  t.after(() => controller.abort());
  const events = await fetch(`${url}/api/events`, { signal: controller.signal });
  assert.equal(events.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = events.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  app.state.set(1);
  while (!text.includes('{"event":1}')) {
    const { value, done } = await reader.read();
    assert.equal(done, false);
    text += decoder.decode(value, { stream: true });
  }
  assert.ok(text.startsWith('event: activity\ndata: {"event":null}\n\n'));
});

test('serves setup-data.js with the actual port and no phone URL without HTTPS', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());
  const port = app.httpServer.address().port;

  const response = await fetch(`http://127.0.0.1:${port}/presenter/setup-data.js`);
  assert.equal(response.status, 200);
  const script = await response.text();
  assert.ok(script.includes(`"setupUrl":"http://procyon.local:${port}/setup"`));
  assert.ok(script.includes('"phoneUrl":null'));
});

test('fails when the configured certificate cannot be read', async () => {
  await assert.rejects(
    startServers({ ...baseConfig, certFile: 'missing-server.pem', keyFile: 'missing-server-key.pem' }),
    { code: 'ENOENT' },
  );
});

test('fails when the HTTP port is already in use', async (t) => {
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => blocker.close(resolve)));

  await assert.rejects(
    startServers({ ...baseConfig, httpPort: blocker.address().port }),
    { code: 'EADDRINUSE' },
  );
});
