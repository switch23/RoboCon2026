import { createServer } from 'node:http';

export function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

export function requestPath(request) {
  return (request.url ?? '/').split('?')[0];
}

// ルートごとのハンドラを順に試す。ハンドラは担当するパスなら true を同期で返し、
// 応答（非同期でもよい）を引き受ける。どれも担当しなければ404を返す。
export function composeHandlers(handlers) {
  return (request, response) => {
    for (const handler of handlers) {
      if (handler(request, response)) return;
    }
    sendJson(response, 404, { error: 'Not found' });
  };
}

// テストや単体利用向けに、ハンドラ群をHTTPサーバにする。
export function createHttpServer(handlers) {
  return createServer(composeHandlers(handlers));
}
