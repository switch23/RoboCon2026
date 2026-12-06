import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { composeHandlers } from '../http-util.mjs';
import { createPresenterHub } from './hub.mjs';

async function startHub(t, options) {
  const state = createActivityState();
  const hub = createPresenterHub(state, options);
  const server = createServer(composeHandlers([hub]));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    hub.close();
    server.closeAllConnections();
    server.close();
  });
  return { state, hub, url: `http://127.0.0.1:${server.address().port}` };
}

// SSEを読み、届いたテキストを溜める。waitFor(pattern) でその文字列が届くまで待つ。
async function openStream(url) {
  const controller = new AbortController();
  const response = await fetch(`${url}/api/events`, { signal: controller.signal });
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let text = '';
  let waiting = null;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        waiting?.();
      }
    } catch {
      // abort
    }
  })();
  return {
    response,
    text: () => text,
    close: () => controller.abort(),
    async waitFor(pattern) {
      const deadline = Date.now() + 2000;
      while (!pattern.test(text)) {
        if (Date.now() > deadline) assert.fail(`timeout waiting for ${pattern}; got: ${JSON.stringify(text)}`);
        await new Promise((resolve) => {
          waiting = resolve;
          setTimeout(resolve, 20);
        });
      }
    },
  };
}

const sample = (seq, t = seq * 16.7) => ({ t, seq, x: 0, y: 0, z: 9.81 });

test('sends the current activity as soon as a client connects', async (t) => {
  const { state, url } = await startHub(t);
  state.set(1);

  const stream = await openStream(url);
  t.after(() => stream.close());
  assert.equal(stream.response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  await stream.waitFor(/event: activity\ndata: {"event":1}\n\n/);
});

test('the initial activity is null before any state change', async (t) => {
  const { url } = await startHub(t);
  const stream = await openStream(url);
  t.after(() => stream.close());
  await stream.waitFor(/event: activity\ndata: {"event":null}\n\n/);
});

test('relays samples as a bare array and activity changes', async (t) => {
  const { state, hub, url } = await startHub(t);
  const stream = await openStream(url);
  t.after(() => stream.close());
  await stream.waitFor(/event: activity/);

  hub.publishSamples([sample(0), sample(1)]);
  await stream.waitFor(/event: samples\ndata: \[\{"t":0,"seq":0,"x":0,"y":0,"z":9.81\},\{"t":16.7,"seq":1/);

  state.set(0);
  await stream.waitFor(/event: activity\ndata: {"event":0}\n\n$/);
});

test('a new client gets the last 10 seconds of samples after the activity', async (t) => {
  const { hub, url } = await startHub(t);
  hub.publishSamples([sample(0, 1000), sample(1, 5000)]);
  hub.publishSamples([sample(2, 12000)]); // 1000 は最新から10秒より古い

  const stream = await openStream(url);
  t.after(() => stream.close());
  await stream.waitFor(/event: samples/);
  const text = stream.text();
  assert.ok(text.indexOf('event: activity') < text.indexOf('event: samples'));
  const data = JSON.parse(text.match(/event: samples\ndata: (.*)\n\n/)[1]);
  assert.deepEqual(data.map((s) => s.seq), [1, 2]);
});

test('sends a ping comment periodically', async (t) => {
  const { url } = await startHub(t, { pingIntervalMs: 30 });
  const stream = await openStream(url);
  t.after(() => stream.close());
  await stream.waitFor(/: ping\n\n/);
});

test('removes disconnected clients', async (t) => {
  const { hub, url } = await startHub(t);
  const stream = await openStream(url);
  await stream.waitFor(/event: activity/);
  assert.equal(hub.clientCount(), 1);

  stream.close();
  const deadline = Date.now() + 2000;
  while (hub.clientCount() > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  assert.equal(hub.clientCount(), 0);
  hub.publishSamples([sample(0)]); // 閉じたクライアントがいても例外にならない
});

test('a client with too much unsent data is dropped, and publishing keeps working', async (t) => {
  // 上限0：未送信の量が1バイトでも残るクライアントは切り離される。
  const { hub, url } = await startHub(t, { maxPendingBytes: 0 });
  await openStream(url).catch(() => {});
  assert.equal(hub.clientCount(), 0);
  assert.doesNotThrow(() => hub.publishSamples([sample(0)]));
});

test('rejects methods other than GET', async (t) => {
  const { url } = await startHub(t);
  const response = await fetch(`${url}/api/events`, { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('ignores other paths', async (t) => {
  const { url } = await startHub(t);
  assert.equal((await fetch(`${url}/other`)).status, 404);
});
