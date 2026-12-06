// サーバのエントリポイント。1つのプロセスでHTTPとHTTPSを起動し、活動状態をメモリで共有する。
//
//   HTTP  :8000  GET /event    PiDogのポーリング先
//   HTTPS :8443  POST /sensor  iPhoneからの加速度
//
// 起動: node main.mjs（設定は config.mjs の環境変数を参照）

import { readFileSync } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createActivityState } from './activity-state.mjs';
import { loadConfig } from './config.mjs';
import { createDogHandler } from './dog-api/server.mjs';
import { composeHandlers } from './http-util.mjs';
import { createSensorHandler } from './sensor-api/server.mjs';

function listen(server, port, host) {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
}

function closeServer(server) {
  if (!server?.listening) return Promise.resolve();
  return new Promise((resolveClose) => {
    server.close(() => resolveClose());
    server.closeAllConnections();
  });
}

export async function startServers(config, state = createActivityState()) {
  const httpServer = createPlainServer(composeHandlers([createDogHandler(state)]));

  // 証明書は起動時に読む。指定したのに読めなければ、黙ってHTTPだけにせず失敗させる。
  const tls = config.certFile
    ? { cert: readFileSync(config.certFile), key: readFileSync(config.keyFile) }
    : null;
  const sensorHandler = tls ? createSensorHandler(state, config) : null;
  const httpsServer = tls ? createTlsServer(tls, composeHandlers([sensorHandler])) : null;

  const close = async () => {
    sensorHandler?.close();
    await Promise.all([closeServer(httpServer), closeServer(httpsServer)]);
  };

  try {
    await listen(httpServer, config.httpPort, config.host);
    if (httpsServer) await listen(httpsServer, config.httpsPort, config.host);
  } catch (error) {
    await close();
    throw error;
  }

  return { state, httpServer, httpsServer, close };
}

async function main() {
  const config = loadConfig();
  const { httpServer, httpsServer } = await startServers(config);
  const host = `${hostname().toLowerCase()}.local`;

  console.log(`HTTP  http://${host}:${httpServer.address().port}/event （PiDog）`);
  if (httpsServer) {
    console.log(`HTTPS https://${host}:${httpsServer.address().port}/sensor （iPhone）`);
    console.log(
      `判定: しきい値 ${config.activityThreshold} m/s²、ウォームアップ ${config.warmupMs} ms、` +
        `途絶 ${config.sensorTimeoutMs > 0 ? `${config.sensorTimeoutMs} ms` : '判定しない'}`,
    );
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
