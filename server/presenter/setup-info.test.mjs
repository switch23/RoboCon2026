import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { createQrSvg, createSetupScript } from './setup-info.mjs';

function run(script) {
  const context = { globalThis: {} };
  vm.runInNewContext(script, context);
  return context.globalThis.INNU_SETUP;
}

test('createQrSvg returns a scalable svg for a URL', () => {
  const svg = createQrSvg('https://procyon.local:8443/phone');
  assert.match(svg, /^<svg /);
  assert.doesNotMatch(svg, /width="\d+px"/);
  assert.match(svg, /viewBox="0 0 \d+ \d+"/);
});

test('different URLs give different QR codes', () => {
  assert.notEqual(createQrSvg('http://procyon.local:8000/setup'), createQrSvg('https://procyon.local:8443/phone'));
});

test('createSetupScript defines INNU_SETUP with URLs and QR svg', () => {
  const data = run(
    createSetupScript({ setupUrl: 'http://procyon.local:8000/setup', phoneUrl: 'https://procyon.local:8443/phone' }),
  );
  assert.equal(data.setupUrl, 'http://procyon.local:8000/setup');
  assert.equal(data.phoneUrl, 'https://procyon.local:8443/phone');
  assert.match(data.setupQr, /^<svg /);
  assert.match(data.phoneQr, /^<svg /);
});

test('a missing phone URL (HTTPS off) leaves its QR null', () => {
  const data = run(createSetupScript({ setupUrl: 'http://procyon.local:8000/setup', phoneUrl: null }));
  assert.equal(data.phoneUrl, null);
  assert.equal(data.phoneQr, null);
  assert.match(data.setupQr, /^<svg /);
});

test('without info INNU_SETUP is null', () => {
  assert.equal(run(createSetupScript(null)), null);
});
