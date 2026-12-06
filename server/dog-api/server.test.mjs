import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createServer as createDogServer } from './server.mjs';

const state = createActivityState();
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
});

test('GET /event returns null before any activity is determined', async () => {
  const response = await fetch(`${baseUrl}/event`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: null });
});

test('GET /event reflects the current in-memory state', async () => {
  for (const event of [1, 0, null]) {
    state.set(event);
    const response = await fetch(`${baseUrl}/event`);
    assert.deepEqual(await response.json(), { event });
  }
});

test('GET /event ignores the query string', async () => {
  state.set(1);
  const response = await fetch(`${baseUrl}/event?ts=1`);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('POST /event is not allowed to update the state', async () => {
  state.set(0);
  const response = await fetch(`${baseUrl}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 1 }),
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.deepEqual(await response.json(), { error: 'Method not allowed' });
  assert.equal(state.get(), 0);
});

test('unknown paths return 404', async () => {
  const response = await fetch(`${baseUrl}/sensor`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});
