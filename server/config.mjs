// 環境変数から設定を読む。会場で変えたい値はここに集める。
//
//   HOST        待ち受けるアドレス（既定 0.0.0.0）
//   HTTP_PORT   PiDog向けなど（既定 8000）
//   HTTPS_PORT  iPhone向け（既定 8443）
//   CERT_FILE   サーバ証明書（PEM）のパス。KEY_FILEと必ず組で指定する
//   KEY_FILE    サーバ証明書の秘密鍵（PEM）のパス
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
  };
}
