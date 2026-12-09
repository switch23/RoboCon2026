import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { loadConfig, MAX_PHONE_BUFFER_MS } from './config.mjs';

test('defaults', () => {
  assert.deepEqual(loadConfig({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }), {
    host: '::',
    httpPort: 8000,
    httpsPort: 8443,
    certFile: null,
    keyFile: null,
    publicHost: `${hostname().toLowerCase()}.local`,
    caRoot: join('C:\\Users\\me\\AppData\\Local', 'mkcert'),
    activityThreshold: 1,
    activityHoldMs: 1500,
    warmupMs: 1000,
    sensorTimeoutMs: 0,
    bufferMs: 2000,
    sendIntervalMs: 100,
    requestTimeoutMs: 2000,
  });
});

test('PUBLIC_HOST overrides the <PC name>.local address used in the QR codes', () => {
  assert.equal(loadConfig({ PUBLIC_HOST: '192.168.1.20' }).publicHost, '192.168.1.20');
  assert.equal(loadConfig({ PUBLIC_HOST: '' }).publicHost, `${hostname().toLowerCase()}.local`);
});

test('CAROOT overrides the default mkcert folder', () => {
  assert.equal(loadConfig({ CAROOT: 'D:\\ca', LOCALAPPDATA: 'C:\\x' }).caRoot, 'D:\\ca');
  assert.equal(loadConfig({}).caRoot, join(homedir(), 'mkcert'));
});

test('reads phone parameters from the environment', () => {
  const config = loadConfig({ PHONE_BUFFER_MS: String(MAX_PHONE_BUFFER_MS), PHONE_SEND_INTERVAL_MS: '500' });
  assert.equal(config.bufferMs, MAX_PHONE_BUFFER_MS);
  assert.equal(config.sendIntervalMs, 500);
});

test('rejects phone parameters out of range', () => {
  for (const value of ['0', String(MAX_PHONE_BUFFER_MS + 1), '1.5', 'abc']) {
    assert.throws(() => loadConfig({ PHONE_BUFFER_MS: value }), RangeError, value);
  }
  for (const value of ['19', '1001', '100.5']) {
    assert.throws(() => loadConfig({ PHONE_SEND_INTERVAL_MS: value }), RangeError, value);
  }
});

test('reads detection parameters from the environment', () => {
  const config = loadConfig({ ACTIVITY_THRESHOLD: '1.5', WARMUP_MS: '0', SENSOR_TIMEOUT_MS: '3000', ACTIVITY_HOLD_MS: '800' });
  assert.equal(config.activityThreshold, 1.5);
  assert.equal(config.warmupMs, 0);
  assert.equal(config.activityHoldMs, 800);
  assert.equal(config.sensorTimeoutMs, 3000);
});

test('rejects invalid detection parameters', () => {
  for (const value of ['0', '-1', 'abc', 'Infinity']) {
    assert.throws(() => loadConfig({ ACTIVITY_THRESHOLD: value }), RangeError, value);
  }
  for (const name of ['WARMUP_MS', 'SENSOR_TIMEOUT_MS']) {
    for (const value of ['-1', '1.5', 'abc']) {
      assert.throws(() => loadConfig({ [name]: value }), RangeError, `${name}=${value}`);
    }
  }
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
