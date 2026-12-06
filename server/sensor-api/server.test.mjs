import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createServer as createDogServer } from '../dog-api/server.mjs';
import { createServer as createSensorServer } from './server.mjs';

// 1プロセス構成と同じく、sensor-apiとdog-apiが同じ状態オブジェクトを共有する。
const state = createActivityState();
const sensorServer = createSensorServer(state);
const dogServer = createDogServer(state);
let sensorUrl;
let dogUrl;

function start(server) {
  server.listen(0, '127.0.0.1');
  return once(server, 'listening').then(() => `http://127.0.0.1:${server.address().port}`);
}

function postSensor(body) {
  return fetch(`${sensorUrl}/sensor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

before(async () => {
  sensorUrl = await start(sensorServer);
  dogUrl = await start(dogServer);
});

after(async () => {
  const sensorClosed = once(sensorServer, 'close');
  const dogClosed = once(dogServer, 'close');
  sensorServer.close();
  dogServer.close();
  sensorServer.closeAllConnections();
  dogServer.closeAllConnections();
  await Promise.all([sensorClosed, dogClosed]);
});

test('sensor samples update the state read by dog-api', async () => {
  const initial = await fetch(`${dogUrl}/event`);
  assert.deepEqual(await initial.json(), { event: null });

  const baseline = await postSensor({ t: 1000, x: 0, y: 0, z: 9.81 });
  assert.equal(baseline.status, 200);
  assert.deepEqual(await baseline.json(), { event: 0, centered: 0 });

  const moving = await postSensor({ t: 1100, x: 0, y: 0, z: 11.81 });
  const result = await moving.json();
  assert.equal(moving.status, 200);
  assert.equal(result.event, 1);
  assert.ok(result.centered >= 1);

  const response = await fetch(`${dogUrl}/event`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('sensor API rejects malformed and non-numeric samples without changing state', async () => {
  const malformed = await postSensor('{"t":');
  assert.equal(malformed.status, 400);

  const invalidSample = await postSensor({ t: 1200, x: 0, y: 'bad', z: 9.81 });
  assert.equal(invalidSample.status, 400);

  assert.equal(state.get(), 1);
});

test('sensor API rejects oversized bodies', async () => {
  const response = await postSensor({ t: 1300, x: 0, y: 0, z: 9.81, pad: 'x'.repeat(17 * 1024) });
  assert.equal(response.status, 413);
  assert.equal(state.get(), 1);
});

test('sensor API only accepts POST', async () => {
  const response = await fetch(`${sensorUrl}/sensor`);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST');
});
