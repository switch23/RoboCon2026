import { createHttpServer, requestPath, sendJson } from '../http-util.mjs';
import { createDetector } from './detector.mjs';
import { createSensorReceiver } from './receiver.mjs';

// iPhoneから溜めて送られる量の上限（最大5秒、60Hzで約300件、1件あたり約70バイト）に余裕を見た値。
export const MAX_BODY_BYTES = 64 * 1024;

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      throw new RangeError('Request body is too large');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function isSensorSample(sample) {
  return (
    sample !== null &&
    typeof sample === 'object' &&
    Number.isFinite(sample.t) &&
    Number.isSafeInteger(sample.seq) &&
    sample.seq >= 0 &&
    Number.isFinite(sample.x) &&
    Number.isFinite(sample.y) &&
    Number.isFinite(sample.z)
  );
}

function isSensorBatch(payload) {
  return (
    payload !== null &&
    typeof payload === 'object' &&
    Array.isArray(payload.samples) &&
    payload.samples.every(isSensorSample)
  );
}

// POST /sensor：{"samples":[{t,seq,x,y,z}, ...]} を受け取り、{"event":0|1|null} を返す。
// options: { activityThreshold, activityHoldMs, warmupMs, sensorTimeoutMs }（config.mjs の値）
// hooks.onSamples: 検証を通ったサンプルのまとまりを、判定の前に受け取る（表示画面への中継用）
export function createSensorHandler(state, options = {}, { onSamples } = {}) {
  const receiver = createSensorReceiver({
    state,
    detector: createDetector({
      threshold: options.activityThreshold,
      warmupMs: options.warmupMs,
      holdMs: options.activityHoldMs,
    }),
    timeoutMs: options.sensorTimeoutMs,
  });

  async function handle(request, response) {
    let payload;
    try {
      payload = await readJson(request);
    } catch (error) {
      const tooLarge = error instanceof RangeError;
      sendJson(response, tooLarge ? 413 : 400, {
        error: tooLarge ? 'Request body is too large' : 'Request body must be valid JSON',
      });
      return;
    }

    // 1件でも不正なサンプルがあれば、まとまり全体を受け付けない。
    if (!isSensorBatch(payload)) {
      sendJson(response, 400, {
        error: 'Body must be {"samples":[...]} with finite numeric t, x, y, z and a non-negative integer seq',
      });
      return;
    }

    // 表示画面への中継。失敗しても、受信と判定は止めない。
    try {
      onSamples?.(payload.samples);
    } catch (error) {
      console.error('onSamples failed:', error);
    }

    sendJson(response, 200, { event: receiver.receive(payload.samples) });
  }

  function handler(request, response) {
    if (requestPath(request) !== '/sensor') return false;

    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
      return true;
    }
    handle(request, response).catch((error) => {
      console.error('Failed to handle sensor request:', error);
      if (!response.headersSent) {
        sendJson(response, 500, { error: 'Internal server error' });
      } else {
        response.destroy();
      }
    });
    return true;
  }

  handler.close = receiver.close;
  return handler;
}

export function createServer(state, options = {}, hooks = {}) {
  const handler = createSensorHandler(state, options, hooks);
  const server = createHttpServer([handler]);
  server.on('close', handler.close);
  return server;
}
