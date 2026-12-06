import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createServer as createDogServer } from './server.mjs';

const stateFilePath = join(tmpdir(), `dog-api-state-${randomUUID()}.json`);
const state = createActivityState(stateFilePath);
const server = createDogServer(state);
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
  await unlink(stateFilePath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
});

test('GET /event returns the current shared event value', async () => {
  const response = await fetch(`${baseUrl}/event`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: state.getActivityState() });
});

test('GET /event observes updates made through another state instance', async () => {
  const otherProcessState = createActivityState(stateFilePath);
  otherProcessState.setActivityState(1);

  const response = await fetch(`${baseUrl}/event`);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('POST /event is not allowed to update the shared event value', async () => {
  const response = await fetch(`${baseUrl}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 1 }),
  });
  assert.equal(response.status, 405);
  assert.deepEqual(await response.json(), { error: 'Method not allowed' });
});
