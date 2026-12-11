import { readdirSync, readFileSync } from 'node:fs';
import { requestPath, sendJson } from '../http-util.mjs';
import { createSetupScript } from './setup-info.mjs';

// 表示画面（HTTP）。activity-monitor/ のうち、画面が読み込むファイルだけを配信する。
//   /presenter          → /presenter/ へ転送（画面は相対パスで読み込むため）
//   /presenter/         monitor.html
//   /presenter/<file>   monitor.js, style.css, slides-data.js
//   /presenter/setup-data.js      接続ガイドページのURLとQR（setupInfo() から毎回作る）
//   /presenter/assets/<file>      スライド画像（PNG・GIF）
// 配信するファイルは起動時に決めた一覧に限る（リクエストのパスからファイルのパスを作らない）。
// monitor.mjs、signal.mjs、build-monitor.mjs などの編集元は配信しない。
const ROOT = new URL('../../activity-monitor/', import.meta.url);
const FILES = [
  ['monitor.html', 'text/html; charset=utf-8'],
  ['monitor.js', 'text/javascript; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'],
  ['slides-data.js', 'text/javascript; charset=utf-8'],
];

function listAssets(root) {
  return readdirSync(new URL('assets/', root))
    .filter((name) => /^[\w.-]+\.(png|gif)$/.test(name))
    .map((name) => [`assets/${name}`, name.endsWith('.gif') ? 'image/gif' : 'image/png']);
}

// setupInfo: () => ({ setupUrl, phoneUrl }) | null。ポートは待ち受けてから決まるので、関数で受ける。
export function createPresenterHandler(root = ROOT, { setupInfo = () => null } = {}) {
  const served = new Map();
  for (const [name, type] of [...FILES, ...listAssets(root)]) {
    served.set(`/presenter/${name}`, { type, body: readFileSync(new URL(name, root)) });
  }
  served.set('/presenter/', served.get('/presenter/monitor.html'));

  return (request, response) => {
    const path = requestPath(request);
    if (path === '/presenter') {
      response.writeHead(302, { Location: '/presenter/', 'Cache-Control': 'no-store' });
      response.end();
      return true;
    }

    const file =
      path === '/presenter/setup-data.js'
        ? { type: 'text/javascript; charset=utf-8', body: Buffer.from(createSetupScript(setupInfo())) }
        : served.get(path);
    if (!file) return false;

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
      return true;
    }
    response.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': file.body.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : file.body);
    return true;
  };
}
