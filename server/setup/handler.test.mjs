import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createHttpServer } from '../http-util.mjs';
import { createSetupHandler } from './handler.mjs';

const ROOT_CA = '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n';
let caRoot;
let emptyDir;
let baseUrl;
let emptyUrl;
const servers = [];

async function start(handler) {
  const server = createHttpServer([handler]);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  caRoot = await mkdtemp(join(tmpdir(), 'setup-ca-'));
  emptyDir = await mkdtemp(join(tmpdir(), 'setup-empty-'));
  await writeFile(join(caRoot, 'rootCA.pem'), ROOT_CA);
  await writeFile(join(caRoot, 'rootCA-key.pem'), 'SECRET');
  baseUrl = await start(createSetupHandler({ caRoot }));
  emptyUrl = await start(createSetupHandler({ caRoot: emptyDir }));
});

after(async () => {
  for (const server of servers) {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  await rm(caRoot, { recursive: true, force: true });
  await rm(emptyDir, { recursive: true, force: true });
});

test('GET /setup returns rootCA.pem as a CA certificate download', async () => {
  const response = await fetch(`${baseUrl}/setup`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/x-x509-ca-cert');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="rootCA.pem"');
  const body = await response.text();
  assert.equal(body, ROOT_CA);
  assert.doesNotMatch(body, /SECRET/);
});

test('HEAD /setup returns headers without a body', async () => {
  const response = await fetch(`${baseUrl}/setup`, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(ROOT_CA));
  assert.equal(await response.text(), '');
});

test('returns 404 when rootCA.pem does not exist', async () => {
  const response = await fetch(`${emptyUrl}/setup`);
  assert.equal(response.status, 404);
  assert.match(await response.text(), /mkcert/);
});

test('reads the file on each request, so a certificate created after startup is served', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setup-late-'));
  try {
    const url = await start(createSetupHandler({ caRoot: dir }));
    assert.equal((await fetch(`${url}/setup`)).status, 404);
    await writeFile(join(dir, 'rootCA.pem'), ROOT_CA);
    assert.equal((await fetch(`${url}/setup`)).status, 200);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('does not serve other files from the CA folder', async () => {
  for (const path of ['/setup/rootCA-key.pem', '/rootCA-key.pem', '/setup?file=rootCA-key.pem']) {
    const response = await fetch(`${baseUrl}${path}`);
    const body = await response.text();
    assert.doesNotMatch(body, /SECRET/, path);
  }
});

test('only GET and HEAD are allowed', async () => {
  const response = await fetch(`${baseUrl}/setup`, { method: 'POST' });
  assert.equal(response.status, 405);
});
