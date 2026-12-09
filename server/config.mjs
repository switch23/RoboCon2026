// 環境変数から設定を読む。会場で変えたい値はここに集める。
//
//   HOST        待ち受けるアドレス（既定 ::＝IPv4とIPv6の両方。IPv6が使えなければIPv4だけ）
//   HTTP_PORT   PiDog向けなど（既定 8000）
//   HTTPS_PORT  iPhone向け（既定 8443）
//   CERT_FILE   サーバ証明書（PEM）のパス。KEY_FILEと必ず組で指定する
//   KEY_FILE    サーバ証明書の秘密鍵（PEM）のパス
//   PUBLIC_HOST iPhone・PiDogから見たPCのアドレス。接続ガイドのQRコードに入る（既定 <PC名>.local）
//   CAROOT      mkcertの認証局のフォルダ。/setup で rootCA.pem を配る（既定 %LOCALAPPDATA%\mkcert）
//
//   ACTIVITY_THRESHOLD  Activeとみなす、基線との差の絶対値（m/s²、既定 1.0）
//   ACTIVITY_HOLD_MS    しきい値を超えてから、Activeを保つ時間（ms、既定 1500）。0なら1サンプルごとに判定
//   WARMUP_MS           リセット後に判定を始めるまでの時間（ms、既定 1000）。その間は null
//   SENSOR_TIMEOUT_MS   サンプルが届かないと途絶とみなし null にするまでの時間（ms、既定 0＝判定しない）
//
//   PHONE_BUFFER_MS         iPhoneで送れずに溜まったサンプルを残す時間（ms、既定 2000、最大 5000）
//   PHONE_SEND_INTERVAL_MS  iPhoneから送る間隔（ms、既定 100、20〜1000）
//
// 証明書を指定しないときはHTTPだけで起動する（iPhoneからは送れない）。

import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

// iPhoneから送る本文がサーバの上限（64KiB）に収まる範囲。60Hzで5秒分なら約300件、約33KB。
export const MAX_PHONE_BUFFER_MS = 5000;

// iPhoneが送信を打ち切るまでの時間。
const PHONE_REQUEST_TIMEOUT_MS = 2000;

function parsePort(name, value, fallback) {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`${name} must be an integer between 0 and 65535`);
  }
  return port;
}

function parseNumber(name, value, fallback, { integer = false, positive = false, min, max } = {}) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  const valid =
    Number.isFinite(number) &&
    (!integer || Number.isInteger(number)) &&
    (positive ? number > 0 : number >= 0) &&
    (min === undefined || number >= min) &&
    (max === undefined || number <= max);
  if (!valid) {
    const bounds = [min !== undefined && `>= ${min}`, max !== undefined && `<= ${max}`].filter(Boolean);
    const kind = `${integer ? 'an integer' : 'a number'} ${positive ? '> 0' : '>= 0'}`;
    throw new RangeError(`${name} must be ${[kind, ...bounds].join(', ')}`);
  }
  return number;
}

export function loadConfig(env = process.env) {
  const certFile = env.CERT_FILE || null;
  const keyFile = env.KEY_FILE || null;
  if (Boolean(certFile) !== Boolean(keyFile)) {
    throw new Error('CERT_FILE and KEY_FILE must be set together');
  }

  return {
    // procyon.local はIPv6のアドレスにも解決される。IPv4だけで待ち受けると、IPv6を先に試す
    // クライアント（WindowsのPowerShellなど）で、接続のたびに約2秒の待ち時間が出るため。
    host: env.HOST || '::',
    httpPort: parsePort('HTTP_PORT', env.HTTP_PORT, 8000),
    httpsPort: parsePort('HTTPS_PORT', env.HTTPS_PORT, 8443),
    certFile,
    keyFile,
    publicHost: env.PUBLIC_HOST || `${hostname().toLowerCase()}.local`,
    caRoot: env.CAROOT || join(env.LOCALAPPDATA || homedir(), 'mkcert'),
    activityThreshold: parseNumber('ACTIVITY_THRESHOLD', env.ACTIVITY_THRESHOLD, 1, { positive: true }),
    activityHoldMs: parseNumber('ACTIVITY_HOLD_MS', env.ACTIVITY_HOLD_MS, 1500, { integer: true }),
    warmupMs: parseNumber('WARMUP_MS', env.WARMUP_MS, 1000, { integer: true }),
    sensorTimeoutMs: parseNumber('SENSOR_TIMEOUT_MS', env.SENSOR_TIMEOUT_MS, 0, { integer: true }),
    bufferMs: parseNumber('PHONE_BUFFER_MS', env.PHONE_BUFFER_MS, 2000, {
      integer: true,
      positive: true,
      max: MAX_PHONE_BUFFER_MS,
    }),
    sendIntervalMs: parseNumber('PHONE_SEND_INTERVAL_MS', env.PHONE_SEND_INTERVAL_MS, 100, {
      integer: true,
      min: 20,
      max: 1000,
    }),
    requestTimeoutMs: PHONE_REQUEST_TIMEOUT_MS,
  };
}
