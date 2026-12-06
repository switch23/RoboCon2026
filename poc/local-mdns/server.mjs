// .local（mDNS）到達確認とHTTPS上のDeviceMotion確認のための最小サーバ（PoC）。
// 依存パッケージなし。Node.js標準のhttp/httpsのみ使う。
//
//   HTTP  :8000  /        到達確認ページ（アクセス元IPとHostヘッダを表示）
//                /setup   ルート証明書 rootCA.pem だけを配信
//   HTTPS :8443  /phone   DeviceMotionの許可ボタンと加速度表示
//                /sensor  POSTで {"samples":[{t,seq,x,y,z}]} を受け取りログに出す
//
// 証明書の置き場所（どちらもリポジトリの外）:
//   CAROOT    … mkcertのローカル認証局（rootCA.pem）。既定は `mkcert -CAROOT` と同じ %LOCALAPPDATA%\mkcert
//   CERT_DIR  … サーバ証明書と鍵（server.pem / server-key.pem）。既定は %LOCALAPPDATA%\robocon-poc-certs
// サーバ証明書が無いときはHTTPだけ起動する。

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HTTP_PORT = Number(process.env.HTTP_PORT ?? 8000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? 8443);
const LOCALAPPDATA = process.env.LOCALAPPDATA ?? os.homedir();
const CAROOT = process.env.CAROOT ?? path.join(LOCALAPPDATA, 'mkcert');
const CERT_DIR = process.env.CERT_DIR ?? path.join(LOCALAPPDATA, 'robocon-poc-certs');
const HOST = `${os.hostname().toLowerCase()}.local`;

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function clientIp(req) {
  return (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function reachPage(req, scheme) {
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>到達確認</title>
<body style="font-family:-apple-system,sans-serif;padding:16px;font-size:18px">
<h1>届きました（${scheme}）</h1>
<p>サーバ: <b>${os.hostname()}</b></p>
<p>Hostヘッダ: <b>${req.headers.host ?? ''}</b></p>
<p>アクセス元IP: <b>${clientIp(req)}</b></p>
<p>時刻: ${new Date().toLocaleString('ja-JP')}</p>
</body></html>`;
}

const PHONE_PAGE = `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>加速度テスト</title>
<body style="font-family:-apple-system,sans-serif;padding:16px;font-size:18px">
<h1>加速度テスト</h1>
<p>isSecureContext: <b id="sec"></b></p>
<button id="start" style="font-size:22px;padding:12px 20px">加速度を取得する</button>
<p id="status">未開始</p>
<pre id="vals" style="font-size:20px">x: -\ny: -\nz: -</pre>
<p>受信回数: <span id="count">0</span> / 送信済み: <span id="sent">0</span></p>
<script>
document.getElementById('sec').textContent = String(window.isSecureContext);
const status = document.getElementById('status');
let seq = 0, count = 0, sent = 0, buf = [];
function onMotion(e) {
  const a = e.accelerationIncludingGravity || {};
  count++;
  document.getElementById('vals').textContent =
    'x: ' + (a.x ?? 0).toFixed(2) + '\\ny: ' + (a.y ?? 0).toFixed(2) + '\\nz: ' + (a.z ?? 0).toFixed(2);
  document.getElementById('count').textContent = count;
  buf.push({ t: Date.now(), seq: seq++, x: a.x, y: a.y, z: a.z });
}
setInterval(async () => {
  if (!buf.length) return;
  const samples = buf; buf = [];
  try {
    const r = await fetch('/sensor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ samples }) });
    if (r.ok) { sent += samples.length; document.getElementById('sent').textContent = sent; }
  } catch (err) { status.textContent = '送信エラー: ' + err; }
}, 500);
document.getElementById('start').onclick = async () => {
  try {
    if (typeof DeviceMotionEvent === 'undefined') { status.textContent = 'DeviceMotionEventがありません'; return; }
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const p = await DeviceMotionEvent.requestPermission();
      status.textContent = 'requestPermission: ' + p;
      if (p !== 'granted') return;
    } else {
      status.textContent = 'requestPermission不要の環境';
    }
    window.addEventListener('devicemotion', onMotion);
  } catch (err) {
    status.textContent = 'エラー: ' + err;
  }
};
</script>
</body></html>`;

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

let sensorTotal = 0;
let lastSensorLog = 0;

async function handle(req, res, scheme) {
  const url = new URL(req.url, `${scheme}://${req.headers.host ?? 'x'}`);
  log(scheme, clientIp(req), req.method, url.pathname, `host=${req.headers.host}`, `ua=${req.headers['user-agent'] ?? ''}`);

  if (url.pathname === '/' && req.method === 'GET') {
    return send(res, 200, 'text/html; charset=utf-8', reachPage(req, scheme.toUpperCase()));
  }
  if (scheme === 'http' && url.pathname === '/setup' && req.method === 'GET') {
    // ルート証明書（公開鍵）だけを配信する。鍵ファイルは決して返さない。
    const file = path.join(CAROOT, 'rootCA.pem');
    if (!fs.existsSync(file)) return send(res, 404, 'text/plain; charset=utf-8', 'rootCA.pem がありません');
    res.writeHead(200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="rootCA.pem"',
      'Cache-Control': 'no-store',
    });
    return res.end(fs.readFileSync(file));
  }
  if (scheme === 'https' && url.pathname === '/phone' && req.method === 'GET') {
    return send(res, 200, 'text/html; charset=utf-8', PHONE_PAGE);
  }
  if (scheme === 'https' && url.pathname === '/sensor' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req));
      const samples = Array.isArray(body.samples) ? body.samples : [];
      sensorTotal += samples.length;
      const now = Date.now();
      if (now - lastSensorLog > 2000 && samples.length) {
        lastSensorLog = now;
        const s = samples[samples.length - 1];
        log(`sensor: 累計${sensorTotal}件 最新 seq=${s.seq} x=${s.x} y=${s.y} z=${s.z}`);
      }
      return send(res, 200, 'application/json', JSON.stringify({ ok: true, received: samples.length }));
    } catch (err) {
      return send(res, 400, 'application/json', JSON.stringify({ ok: false, error: String(err) }));
    }
  }
  return send(res, 404, 'text/plain; charset=utf-8', 'not found');
}

http.createServer((req, res) => handle(req, res, 'http')).listen(HTTP_PORT, '0.0.0.0', () => {
  log(`HTTP  http://${HOST}:${HTTP_PORT}/  （/setup でrootCA.pemを配信）`);
});

const certFile = path.join(CERT_DIR, 'server.pem');
const keyFile = path.join(CERT_DIR, 'server-key.pem');
if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
  https
    .createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, (req, res) => handle(req, res, 'https'))
    .listen(HTTPS_PORT, '0.0.0.0', () => {
      log(`HTTPS https://${HOST}:${HTTPS_PORT}/phone`);
    });
} else {
  log(`HTTPSは起動しません（${certFile} が無い）`);
}
