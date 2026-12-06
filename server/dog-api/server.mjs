import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activityState } from '../activity-state.mjs';

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

export function createServer(state = activityState) {
  return createHttpServer(async (request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    if (path !== '/event') {
      sendJson(response, 404, { error: 'Not found' });
      return;
    }

    if (request.method === 'GET') {
      try {
        sendJson(response, 200, { event: state.getActivityState() });
      } catch (error) {
        console.error('Failed to read shared activity state:', error);
        sendJson(response, 500, { error: 'Failed to read activity state' });
      }
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
  });
}

function startServer() {
  const port = Number(process.env.PORT ?? 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError('PORT must be an integer between 1 and 65535');
  }

  const server = createServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Dog API listening on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
