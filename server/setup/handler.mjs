import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { requestPath, sendJson } from '../http-util.mjs';

// iPhoneに登録するルート証明書（HTTP）。
//   GET|HEAD /setup  caRoot の rootCA.pem だけを返す。
// 認証局の秘密鍵（rootCA-key.pem）は同じフォルダにあるが、決して返さない。
// ファイルはリクエストのたびに読む（サーバの起動後に証明書を作っても配信できるように）。
export function createSetupHandler({ caRoot }) {
  const rootCaFile = join(caRoot, 'rootCA.pem');

  async function handle(request, response) {
    let body;
    try {
      body = await readFile(rootCaFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : 'rootCA.pem がありません。PCでmkcertを実行してください。');
      return;
    }
    response.writeHead(200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="rootCA.pem"',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  return (request, response) => {
    if (requestPath(request) !== '/setup') return false;

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
      return true;
    }
    handle(request, response).catch((error) => {
      console.error('Failed to serve rootCA.pem:', error);
      if (!response.headersSent) {
        sendJson(response, 500, { error: 'Internal server error' });
      } else {
        response.destroy();
      }
    });
    return true;
  };
}
