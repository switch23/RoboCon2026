import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from './config.mjs';

test('defaults', () => {
  assert.deepEqual(loadConfig({}), {
    host: '0.0.0.0',
    httpPort: 8000,
    httpsPort: 8443,
    certFile: null,
    keyFile: null,
  });
});

test('reads ports, host, and certificate paths from the environment', () => {
  const config = loadConfig({
    HOST: '127.0.0.1',
    HTTP_PORT: '18000',
    HTTPS_PORT: '18443',
    CERT_FILE: 'C:/certs/server.pem',
    KEY_FILE: 'C:/certs/server-key.pem',
  });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.httpPort, 18000);
  assert.equal(config.httpsPort, 18443);
  assert.equal(config.certFile, 'C:/certs/server.pem');
  assert.equal(config.keyFile, 'C:/certs/server-key.pem');
});

test('empty values fall back to defaults', () => {
  const config = loadConfig({ HTTP_PORT: '', CERT_FILE: '', KEY_FILE: '' });
  assert.equal(config.httpPort, 8000);
  assert.equal(config.certFile, null);
});

test('rejects invalid ports', () => {
  for (const value of ['abc', '-1', '65536', '80.5']) {
    assert.throws(() => loadConfig({ HTTP_PORT: value }), RangeError);
    assert.throws(() => loadConfig({ HTTPS_PORT: value }), RangeError);
  }
});

test('requires CERT_FILE and KEY_FILE together', () => {
  assert.throws(() => loadConfig({ CERT_FILE: 'server.pem' }), /set together/);
  assert.throws(() => loadConfig({ KEY_FILE: 'server-key.pem' }), /set together/);
});
