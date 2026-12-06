// 表示画面へのSSE配信（GET /api/events）。
//
//   event: samples   受け取ったサンプル（{t,seq,x,y,z} の配列）をそのまま中継する
//   event: activity  {"event":0|1|null}。接続した直後と、変わったときに送る
//   : ping           15秒ごとの生存確認
//
// 接続した直後は、現在の activity に続けて、直近10秒分のサンプルを1回の samples で送る。
// 配信が詰まったクライアントは切り離し、サンプルの受信と判定は止めない。

import { requestPath, sendJson } from '../http-util.mjs';

const BACKLOG_MS = 10_000;
const BACKLOG_MAX_SAMPLES = 600;
const PING_INTERVAL_MS = 15_000;
// 1クライアントに溜めてよい未送信の量。60Hz・約70バイトなら数十秒分に当たる。
const MAX_PENDING_BYTES = 256 * 1024;

function frame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// options: { pingIntervalMs, maxPendingBytes }（テスト用）
export function createPresenterHub(state, options = {}) {
  const pingIntervalMs = options.pingIntervalMs ?? PING_INTERVAL_MS;
  const maxPendingBytes = options.maxPendingBytes ?? MAX_PENDING_BYTES;
  const clients = new Set();
  let backlog = [];

  function drop(response) {
    clients.delete(response);
    response.destroy();
  }

  // 書き込めなかった、または溜まりすぎたクライアントは切り離す。
  function send(response, text) {
    try {
      response.write(text);
      if (response.writableLength > maxPendingBytes) drop(response);
    } catch (error) {
      console.error('Failed to write to presenter client:', error);
      drop(response);
    }
  }

  function broadcast(text) {
    for (const response of [...clients]) send(response, text);
  }

  function publishSamples(samples) {
    if (samples.length === 0) return;
    backlog.push(...samples);
    const newest = backlog[backlog.length - 1].t;
    backlog = backlog.filter((sample) => sample.t > newest - BACKLOG_MS).slice(-BACKLOG_MAX_SAMPLES);
    broadcast(frame('samples', samples));
  }

  const unsubscribe = state.subscribe((event) => broadcast(frame('activity', { event })));

  const pingTimer = setInterval(() => broadcast(': ping\n\n'), pingIntervalMs);
  pingTimer.unref();

  function connect(request, response) {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    request.socket.setNoDelay(true);
    request.socket.setTimeout(0);

    clients.add(response);
    response.on('close', () => clients.delete(response));

    send(response, frame('activity', { event: state.get() }));
    if (backlog.length > 0 && clients.has(response)) send(response, frame('samples', backlog));
  }

  function handler(request, response) {
    if (requestPath(request) !== '/api/events') return false;

    if (request.method === 'GET') {
      connect(request, response);
    } else {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
    }
    return true;
  }

  function close() {
    clearInterval(pingTimer);
    unsubscribe();
    for (const response of [...clients]) {
      clients.delete(response);
      response.end();
    }
  }

  handler.publishSamples = publishSamples;
  handler.close = close;
  handler.clientCount = () => clients.size;
  return handler;
}
