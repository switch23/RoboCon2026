import { createHttpServer, requestPath, sendJson } from '../http-util.mjs';

// PiDogがポーリングする GET /event。現在の活動状態 0|1|null をそのまま返す。
export function createDogHandler(state) {
  return (request, response) => {
    if (requestPath(request) !== '/event') return false;

    if (request.method === 'GET') {
      sendJson(response, 200, { event: state.get() });
    } else {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
    }
    return true;
  };
}

export function createServer(state) {
  return createHttpServer([createDogHandler(state)]);
}
