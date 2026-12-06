import { SignalProcessor } from '../../activity-monitor/signal.mjs';
import { createHttpServer, requestPath, sendJson } from '../http-util.mjs';

// 仮実装：1サンプルずつ受け取り、基線との差でActive/Idleを判定する。
// まとめて受信する形と判定器の分離はPR-Bで行う。
const ACTIVITY_THRESHOLD = 1;
const MAX_BODY_BYTES = 16 * 1024;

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

function isSensorSample(payload) {
  return (
    payload !== null &&
    typeof payload === 'object' &&
    Number.isFinite(payload.t) &&
    Number.isFinite(payload.x) &&
    Number.isFinite(payload.y) &&
    Number.isFinite(payload.z)
  );
}

export function createSensorHandler(state) {
  const signalProcessor = new SignalProcessor();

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

    if (!isSensorSample(payload)) {
      sendJson(response, 400, {
        error: 'Sensor sample must contain finite numeric t, x, y, and z values',
      });
      return;
    }

    const { centered } = signalProcessor.push(payload);
    const event = Math.abs(centered) >= ACTIVITY_THRESHOLD ? 1 : 0;
    state.set(event);
    sendJson(response, 200, { event, centered });
  }

  return (request, response) => {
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
  };
}

export function createServer(state) {
  return createHttpServer([createSensorHandler(state)]);
}
