// 環境変数から設定を読む。会場で変えたい値はここに集める。
//
//   HOST        待ち受けるアドレス（既定 0.0.0.0）
//   HTTP_PORT   PiDog向けなど（既定 8000）
//   HTTPS_PORT  iPhone向け（既定 8443）
//   CERT_FILE   サーバ証明書（PEM）のパス。KEY_FILEと必ず組で指定する
//   KEY_FILE    サーバ証明書の秘密鍵（PEM）のパス
//
//   ACTIVITY_THRESHOLD  Activeとみなす、基線との差の絶対値（m/s²、既定 1.0）
//   WARMUP_MS           リセット後に判定を始めるまでの時間（ms、既定 1000）。その間は null
//   SENSOR_TIMEOUT_MS   サンプルが届かないと途絶とみなし null にするまでの時間（ms、既定 0＝判定しない）
//
// 証明書を指定しないときはHTTPだけで起動する（iPhoneからは送れない）。

function parsePort(name, value, fallback) {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`${name} must be an integer between 0 and 65535`);
  }
  return port;
}

function parseNumber(name, value, fallback, { integer = false, positive = false } = {}) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  const valid =
    Number.isFinite(number) &&
    (!integer || Number.isInteger(number)) &&
    (positive ? number > 0 : number >= 0);
  if (!valid) {
    const kind = `${integer ? 'an integer' : 'a number'} ${positive ? '> 0' : '>= 0'}`;
    throw new RangeError(`${name} must be ${kind}`);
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
    host: env.HOST || '0.0.0.0',
    httpPort: parsePort('HTTP_PORT', env.HTTP_PORT, 8000),
    httpsPort: parsePort('HTTPS_PORT', env.HTTPS_PORT, 8443),
    certFile,
    keyFile,
    activityThreshold: parseNumber('ACTIVITY_THRESHOLD', env.ACTIVITY_THRESHOLD, 1, { positive: true }),
    warmupMs: parseNumber('WARMUP_MS', env.WARMUP_MS, 1000, { integer: true }),
    sensorTimeoutMs: parseNumber('SENSOR_TIMEOUT_MS', env.SENSOR_TIMEOUT_MS, 0, { integer: true }),
  };
}
