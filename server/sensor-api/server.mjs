import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SignalProcessor } from '../../activity-monitor/signal.mjs';
import { activityState } from '../activity-state.mjs';

const ACTIVITY_THRESHOLD = 1;

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 16 * 1024) {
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

export function createServer(state = activityState) {
  const signalProcessor = new SignalProcessor();

  return createHttpServer(async (request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    if (path !== '/sensor') {
      sendJson(response, 404, { error: 'Not found' });
      return;
    }
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
      return;
    }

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
    try {
      state.setActivityState(event);
    } catch (error) {
      console.error('Failed to update shared activity state:', error);
      sendJson(response, 500, { error: 'Failed to update activity state' });
      return;
    }

    sendJson(response, 200, { event, centered });
  });
}

function startServer() {
  const port = Number(process.env.PORT ?? 8001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError('PORT must be an integer between 1 and 65535');
  }

  const server = createServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Sensor API listening on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
