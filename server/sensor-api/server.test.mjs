import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createServer as createDogServer } from '../dog-api/server.mjs';
import { createServer as createSensorServer } from './server.mjs';

const sharedStatePath = join(tmpdir(), `activity-state-${randomUUID()}.json`);
const state = createActivityState(sharedStatePath);
const sensorServer = createSensorServer(state);
const dogServer = createDogServer(createActivityState(sharedStatePath));
let sensorUrl;
let dogUrl;

function start(server) {
  server.listen(0, '127.0.0.1');
  return once(server, 'listening').then(() => `http://127.0.0.1:${server.address().port}`);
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
  await unlink(sharedStatePath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
});

test('sensor samples update the shared state read by dog-api', async () => {
  const baseline = await fetch(`${sensorUrl}/sensor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: 1000, x: 0, y: 0, z: 9.81 }),
  });
  assert.equal(baseline.status, 200);
  assert.deepEqual(await baseline.json(), { event: 0, centered: 0 });

  const moving = await fetch(`${sensorUrl}/sensor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: 1100, x: 0, y: 0, z: 11.81 }),
  });
  const result = await moving.json();
  assert.equal(moving.status, 200);
  assert.equal(result.event, 1);
  assert.ok(result.centered >= 1);

  const response = await fetch(`${dogUrl}/event`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('sensor API rejects malformed and non-numeric samples without changing state', async () => {
  const malformed = await fetch(`${sensorUrl}/sensor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"t":',
  });
  assert.equal(malformed.status, 400);

  const invalidSample = await fetch(`${sensorUrl}/sensor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: 1200, x: 0, y: 'bad', z: 9.81 }),
  });
  assert.equal(invalidSample.status, 400);

  const current = await fetch(`${dogUrl}/event`);
  assert.deepEqual(await current.json(), { event: 1 });
});
