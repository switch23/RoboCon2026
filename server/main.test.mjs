import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { startServers } from './main.mjs';

const baseConfig = { host: '127.0.0.1', httpPort: 0, httpsPort: 0, certFile: null, keyFile: null };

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

test('POST /sensor is not served over HTTP', async (t) => {
  const app = await startServers(baseConfig);
  t.after(() => app.close());

  const response = await fetch(`http://127.0.0.1:${app.httpServer.address().port}/sensor`, {
    method: 'POST',
    body: JSON.stringify({ t: 0, x: 0, y: 0, z: 9.81 }),
  });
  assert.equal(response.status, 404);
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
