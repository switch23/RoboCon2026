import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createServer as createDogServer } from '../dog-api/server.mjs';
import { createServer as createSensorServer, MAX_BODY_BYTES } from './server.mjs';

// 1プロセス構成と同じく、sensor-apiとdog-apiが同じ状態オブジェクトを共有する。
// テストごとに seq=0 から送り直すので、判定器は毎回リセットされる。
const state = createActivityState();
const sensorServer = createSensorServer(state, { activityThreshold: 1, warmupMs: 500 });
const dogServer = createDogServer(state);
let sensorUrl;
let dogUrl;

const STILL = { x: 0, y: 0, z: 9.81 };
const MOVING = { x: 0, y: 0, z: 12.81 };

function batch(fromSeq, count, values = STILL) {
  return Array.from({ length: count }, (_, i) => ({ t: (fromSeq + i) * 16.7, seq: fromSeq + i, ...values }));
}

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

async function getDogEvent() {
  const response = await fetch(`${dogUrl}/event`);
  return (await response.json()).event;
}

before(async () => {
  sensorUrl = await start(sensorServer);
  dogUrl = await start(dogServer);
});

beforeEach(() => {
  state.set(null);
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

test('batched samples update the state read by dog-api', async () => {
  assert.equal(await getDogEvent(), null);

  // ウォームアップ中（0.5秒未満）は null。
  let response = await postSensor({ samples: batch(0, 6) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: null });

  // 100msごとに送る想定で、ウォームアップを越えるまで送る。
  for (let seq = 6; seq < 60; seq += 6) {
    response = await postSensor({ samples: batch(seq, 6) });
  }
  assert.deepEqual(await response.json(), { event: 0 });
  assert.equal(await getDogEvent(), 0);

  response = await postSensor({ samples: batch(60, 3, MOVING) });
  assert.deepEqual(await response.json(), { event: 1 });
  assert.equal(await getDogEvent(), 1);
});

test('a resent batch is ignored', async () => {
  const first = batch(0, 60);
  await postSensor({ samples: first });
  const moving = batch(60, 3, MOVING);
  await postSensor({ samples: moving });
  assert.equal(state.get(), 1);

  // 応答が届かずに同じまとまりが再送されても、状態は変わらない。
  const resent = await postSensor({ samples: first.slice(-6) });
  assert.deepEqual(await resent.json(), { event: 1 });
});

test('seq returning to 0 makes the state null until the warmup has passed', async () => {
  await postSensor({ samples: batch(0, 60) });
  assert.equal(state.get(), 0);

  const reloaded = await postSensor({ samples: batch(0, 3) });
  assert.deepEqual(await reloaded.json(), { event: null });
  assert.equal(await getDogEvent(), null);
});

test('an empty batch returns the current state', async () => {
  state.set(1);
  const response = await postSensor({ samples: [] });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { event: 1 });
});

test('rejects malformed bodies and invalid samples without changing state', async () => {
  state.set(1);
  const invalidBodies = [
    '{"samples":',
    { t: 0, seq: 0, ...STILL }, // まとめていない1件
    { samples: 'x' },
    { samples: [{ t: 0, seq: 0, x: 0, y: 'bad', z: 9.81 }] },
    { samples: [{ t: 0, x: 0, y: 0, z: 9.81 }] }, // seq がない
    { samples: [{ t: 0, seq: -1, ...STILL }] },
    { samples: [{ t: 0, seq: 1.5, ...STILL }] },
    { samples: [{ t: 0, seq: 0, x: null, y: 0, z: 9.81 }] },
    // 1件でも不正なら、正しいサンプルも含めて受け付けない。
    { samples: [{ t: 0, seq: 0, ...STILL }, { t: 16.7, seq: 1 }] },
  ];
  for (const body of invalidBodies) {
    const response = await postSensor(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(state.get(), 1);
});

test('accepts a body of 5 seconds of samples and rejects bodies over the limit', async () => {
  const fiveSeconds = await postSensor({ samples: batch(0, 300) });
  assert.equal(fiveSeconds.status, 200);

  state.set(1);
  const tooLarge = await postSensor({ samples: batch(0, 1), pad: 'x'.repeat(MAX_BODY_BYTES) });
  assert.equal(tooLarge.status, 413);
  assert.equal(state.get(), 1);
});

test('only accepts POST', async () => {
  const response = await fetch(`${sensorUrl}/sensor`);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST');
});

test('onSamples receives valid batches as sent, and not invalid ones', async () => {
  const received = [];
  const server = createSensorServer(createActivityState(), {}, { onSamples: (samples) => received.push(samples) });
  const url = await start(server);
  const post = (body) =>
    fetch(`${url}/sensor`, { method: 'POST', body: JSON.stringify(body) });

  const samples = batch(0, 2);
  assert.equal((await post({ samples })).status, 200);
  assert.equal((await post({ samples: [{ t: 1 }] })).status, 400);
  assert.deepEqual(received, [samples]);

  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
});

test('a failing onSamples does not stop detection or the response', async (t) => {
  const state = createActivityState();
  const server = createSensorServer(state, { activityThreshold: 1, warmupMs: 0 }, {
    onSamples: () => {
      throw new Error('relay down');
    },
  });
  const url = await start(server);
  t.mock.method(console, 'error', () => {});

  const response = await fetch(`${url}/sensor`, {
    method: 'POST',
    body: JSON.stringify({ samples: batch(0, 3) }),
  });
  assert.equal(response.status, 200);
  assert.notEqual((await response.json()).event, undefined);

  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
});
