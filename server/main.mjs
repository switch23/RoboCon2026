// サーバのエントリポイント。1つのプロセスでHTTPとHTTPSを起動し、活動状態をメモリで共有する。
//
//   HTTP  :8000  GET /event    PiDogのポーリング先
//                GET /setup    iPhoneに登録するルート証明書（rootCA.pem）
//                GET /presenter/  表示画面（activity-monitor/）。先頭ページは接続ガイド（QRコード）
//                GET /api/events  表示画面へのSSE（samples、activity）
//   HTTPS :8443  GET /phone    iPhoneのページ
//                POST /sensor  iPhoneからの加速度
//
// 起動: node main.mjs（設定は config.mjs の環境変数を参照）

import { readFileSync } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createActivityState } from './activity-state.mjs';
import { loadConfig } from './config.mjs';
import { createDogHandler } from './dog-api/server.mjs';
import { composeHandlers } from './http-util.mjs';
import { createPhoneHandler } from './phone/handler.mjs';
import { createPresenterHandler } from './presenter/handler.mjs';
import { createPresenterHub } from './presenter/hub.mjs';
import { createSensorHandler } from './sensor-api/server.mjs';
import { createSetupHandler } from './setup/handler.mjs';

function listen(server, port, host) {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
}

// '::'（IPv4とIPv6の両方）で待ち受けられないPC（IPv6が無効など）では、IPv4だけで待ち受ける。
async function listenDualStack(server, port, host) {
  try {
    await listen(server, port, host);
  } catch (error) {
    if (host !== '::' || !['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code)) throw error;
    console.warn(`IPv6で待ち受けできないため（${error.code}）、IPv4（0.0.0.0）だけで待ち受けます`);
    await listen(server, port, '0.0.0.0');
  }
}

function closeServer(server) {
  if (!server?.listening) return Promise.resolve();
  return new Promise((resolveClose) => {
    server.close(() => resolveClose());
    server.closeAllConnections();
  });
}

export async function startServers(config, state = createActivityState()) {
  const hub = createPresenterHub(state);
  let httpsServer = null;
  // 接続ガイドページのURL。ポートは待ち受けたあとの実際の値を使う。
  const setupInfo = () => {
    if (!httpServer.listening) return null;
    return {
      setupUrl: `http://${config.publicHost}:${httpServer.address().port}/setup`,
      phoneUrl: httpsServer?.listening ? `https://${config.publicHost}:${httpsServer.address().port}/phone` : null,
    };
  };
  const httpServer = createPlainServer(
    composeHandlers([
      createDogHandler(state),
      createSetupHandler(config),
      hub,
      createPresenterHandler(undefined, { setupInfo }),
    ]),
  );

  // 証明書は起動時に読む。指定したのに読めなければ、黙ってHTTPだけにせず失敗させる。
  const tls = config.certFile
    ? { cert: readFileSync(config.certFile), key: readFileSync(config.keyFile) }
    : null;
  const sensorHandler = tls ? createSensorHandler(state, config, { onSamples: hub.publishSamples }) : null;
  httpsServer = tls
    ? createTlsServer(tls, composeHandlers([createPhoneHandler(config), sensorHandler]))
    : null;

  const close = async () => {
    hub.close();
    sensorHandler?.close();
    await Promise.all([closeServer(httpServer), closeServer(httpsServer)]);
  };

  try {
    await listenDualStack(httpServer, config.httpPort, config.host);
    if (httpsServer) await listenDualStack(httpsServer, config.httpsPort, config.host);
  } catch (error) {
    await close();
    throw error;
  }

  return { state, httpServer, httpsServer, close };
}

async function main() {
  const config = loadConfig();
  const { httpServer, httpsServer } = await startServers(config);
  const host = config.publicHost;
  const httpUrl = `http://${host}:${httpServer.address().port}`;

  console.log(`PiDog  ${httpUrl}/event`);
  console.log(`画面   ${httpUrl}/presenter/`);
  console.log(`証明書 ${httpUrl}/setup （${config.caRoot} の rootCA.pem）`);
  if (httpsServer) {
    console.log(`iPhone https://${host}:${httpsServer.address().port}/phone`);
    console.log(
      `判定: しきい値 ${config.activityThreshold} m/s²、保持 ${config.activityHoldMs} ms、ウォームアップ ${config.warmupMs} ms、` +
        `途絶 ${config.sensorTimeoutMs > 0 ? `${config.sensorTimeoutMs} ms` : '判定しない'}`,
    );
    console.log(`iPhone: 送信間隔 ${config.sendIntervalMs} ms、溜める時間 ${config.bufferMs} ms`);
  } else {
    console.warn('CERT_FILE / KEY_FILE が未指定のため、HTTPSは起動しません（iPhoneからは送れません）');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('サーバを起動できませんでした:', error);
    process.exitCode = 1;
  });
}
