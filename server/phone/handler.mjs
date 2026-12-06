import { readFileSync } from 'node:fs';
import { requestPath, sendJson } from '../http-util.mjs';

// iPhone向けのページ（HTTPS）。
//   GET|HEAD /phone                  ページ本体。設定をJSONで埋め込む
//   GET|HEAD /phone/<モジュール>.mjs  ページが読み込むモジュール
// 配信するファイルは下の一覧に限る（リクエストのパスからファイルのパスを作らない）。
const MODULES = ['phone.mjs', 'sample-buffer.mjs', 'sender.mjs'];

function readOwnFile(name) {
  return readFileSync(new URL(`./${name}`, import.meta.url));
}

// HTMLの<script>に埋め込むので、</script> などで閉じられないよう < をエスケープする。
function toEmbeddedJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function createPhoneHandler({ bufferMs, sendIntervalMs, requestTimeoutMs }) {
  const phoneConfig = { bufferMs, sendIntervalMs, requestTimeoutMs };
  const files = new Map([
    [
      '/phone',
      {
        type: 'text/html; charset=utf-8',
        body: Buffer.from(
          readOwnFile('index.html').toString('utf8').replace('__PHONE_CONFIG__', toEmbeddedJson(phoneConfig)),
        ),
      },
    ],
    ...MODULES.map((name) => [
      `/phone/${name}`,
      { type: 'text/javascript; charset=utf-8', body: readOwnFile(name) },
    ]),
  ]);

  return (request, response) => {
    const file = files.get(requestPath(request));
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
