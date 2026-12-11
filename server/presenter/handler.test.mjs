import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createHttpServer } from '../http-util.mjs';
import { createPresenterHandler } from './handler.mjs';

async function start(t) {
  const server = createHttpServer([createPresenterHandler()]);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('/presenter redirects to /presenter/', async (t) => {
  const url = await start(t);
  const response = await fetch(`${url}/presenter`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/presenter/');
});

test('/presenter/ serves monitor.html', async (t) => {
  const url = await start(t);
  const response = await fetch(`${url}/presenter/`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(await response.text(), /<canvas id="wave"/);
});

test('serves scripts, styles and slide images with the right types', async (t) => {
  const url = await start(t);
  for (const [path, type] of [
    ['monitor.js', 'text/javascript; charset=utf-8'],
    ['slides-data.js', 'text/javascript; charset=utf-8'],
    ['style.css', 'text/css; charset=utf-8'],
    ['assets/slide-01.png', 'image/png'],
    ['assets/slide-27-dog-7.gif', 'image/gif'],
    ['assets/slide-27-dog-8.gif', 'image/gif'],
  ]) {
    const response = await fetch(`${url}/presenter/${path}`);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), type, path);
    await response.arrayBuffer();
  }
});

test('/presenter/setup-data.js is built from setupInfo on each request', async (t) => {
  let info = null;
  const server = createHttpServer([createPresenterHandler(undefined, { setupInfo: () => info })]);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/presenter/setup-data.js`;

  let response = await fetch(url);
  assert.equal(response.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal(await response.text(), 'globalThis.INNU_SETUP = null;\n');

  info = { setupUrl: 'http://pc.local:8000/setup', phoneUrl: 'https://pc.local:8443/phone' };
  response = await fetch(url);
  assert.match(await response.text(), /"phoneUrl":"https:\/\/pc\.local:8443\/phone"/);
});

test('HEAD returns headers only', async (t) => {
  const url = await start(t);
  const response = await fetch(`${url}/presenter/monitor.js`, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');
});

test('does not serve source files, README or paths outside the list', async (t) => {
  const url = await start(t);
  for (const path of [
    'monitor.mjs',
    'signal.mjs',
    'build-monitor.mjs',
    'README.md',
    'assets/',
    'assets/missing.png',
    '../server/main.mjs',
    '%2e%2e/server/main.mjs',
  ]) {
    const response = await fetch(`${url}/presenter/${path}`);
    assert.equal(response.status, 404, path);
    await response.arrayBuffer();
  }
});

test('rejects methods other than GET and HEAD', async (t) => {
  const url = await start(t);
  const response = await fetch(`${url}/presenter/`, { method: 'POST' });
  assert.equal(response.status, 405);
});
