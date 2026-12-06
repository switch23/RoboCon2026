import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSampleBuffer } from './sample-buffer.mjs';
import { createSender } from './sender.mjs';

const sample = (seq) => ({ t: seq * 16.7, seq, x: 0, y: 0, z: 9.81 });

function setup(fetchFn, options = {}) {
  const buffer = createSampleBuffer({ bufferMs: 2000 });
  const responses = [];
  const errors = [];
  const sender = createSender({
    buffer,
    fetchFn,
    onResponse: (r) => responses.push(r),
    onError: (e) => errors.push(e),
    ...options,
  });
  return { buffer, sender, responses, errors };
}

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('posts the buffered samples and reports the returned event', async () => {
  const calls = [];
  const { buffer, sender, responses } = setup(async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(200, { event: 1 });
  });
  buffer.push(sample(0));
  buffer.push(sample(1));

  assert.equal(await sender.sendOnce(), 'sent');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/sensor');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body).samples.map((s) => s.seq), [0, 1]);
  assert.deepEqual(responses, [{ event: 1, count: 2 }]);
  assert.equal(buffer.size, 0);
});

test('skips when there is nothing to send', async () => {
  let called = false;
  const { sender } = setup(async () => {
    called = true;
  });
  assert.equal(await sender.sendOnce(), 'skipped');
  assert.equal(called, false);
});

test('sends only one request at a time', async () => {
  let release;
  let calls = 0;
  const { buffer, sender } = setup(() => {
    calls += 1;
    return new Promise((resolve) => {
      release = () => resolve(jsonResponse(200, { event: 0 }));
    });
  });
  buffer.push(sample(0));
  const first = sender.sendOnce();
  buffer.push(sample(1));
  assert.equal(sender.inFlight, true);
  assert.equal(await sender.sendOnce(), 'skipped');

  release();
  assert.equal(await first, 'sent');
  assert.equal(sender.inFlight, false);
  assert.equal(calls, 1);
  assert.equal(buffer.size, 1);
});

test('network errors put the batch back for the next send', async () => {
  const { buffer, sender, errors } = setup(async () => {
    throw new TypeError('Load failed');
  });
  buffer.push(sample(0));
  assert.equal(await sender.sendOnce(), 'retry');
  assert.equal(buffer.size, 1);
  assert.equal(errors[0].message, 'Load failed');
});

test('server errors (5xx) put the batch back', async () => {
  const { buffer, sender } = setup(async () => jsonResponse(500, { error: 'x' }));
  buffer.push(sample(0));
  assert.equal(await sender.sendOnce(), 'retry');
  assert.equal(buffer.size, 1);
});

test('client errors (4xx) drop the batch because resending would fail again', async () => {
  const { buffer, sender, errors } = setup(async () => jsonResponse(400, { error: 'bad' }));
  buffer.push(sample(0));
  assert.equal(await sender.sendOnce(), 'dropped');
  assert.equal(buffer.size, 0);
  assert.match(errors[0].message, /HTTP 400/);
});

test('aborts after timeoutMs and puts the batch back', async () => {
  const { buffer, sender, errors } = setup(
    (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      }),
    { timeoutMs: 20 },
  );
  buffer.push(sample(0));
  assert.equal(await sender.sendOnce(), 'retry');
  assert.equal(buffer.size, 1);
  assert.match(errors[0].message, /20msで応答なし/);
  assert.equal(sender.inFlight, false);
});
