import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PHONE_BUFFER_MS } from '../config.mjs';
import { MAX_BODY_BYTES } from '../sensor-api/server.mjs';
import { createSampleBuffer, createSampleMaker } from './sample-buffer.mjs';

const sample = (seq, t = seq * 16.7) => ({ t, seq, x: 0, y: 0, z: 9.81 });

test('take() returns samples in order and empties the buffer', () => {
  const buffer = createSampleBuffer({ bufferMs: 2000 });
  buffer.push(sample(0));
  buffer.push(sample(1));
  assert.equal(buffer.size, 2);
  assert.deepEqual(buffer.take().map((s) => s.seq), [0, 1]);
  assert.equal(buffer.size, 0);
  assert.deepEqual(buffer.take(), []);
});

test('drops samples older than bufferMs from the latest t', () => {
  const buffer = createSampleBuffer({ bufferMs: 1000 });
  for (let seq = 0; seq < 200; seq += 1) buffer.push(sample(seq, seq * 10)); // t = 0..1990
  const kept = buffer.take();
  assert.equal(kept[0].t, 990);
  assert.equal(kept.at(-1).t, 1990);
});

test('restore() puts a failed batch back in front of newer samples', () => {
  const buffer = createSampleBuffer({ bufferMs: 2000 });
  buffer.push(sample(0));
  buffer.push(sample(1));
  const failed = buffer.take();
  buffer.push(sample(2));
  buffer.restore(failed);
  assert.deepEqual(buffer.take().map((s) => s.seq), [0, 1, 2]);
});

test('restore() also drops samples that became too old', () => {
  const buffer = createSampleBuffer({ bufferMs: 1000 });
  buffer.push(sample(0, 0));
  buffer.push(sample(1, 500));
  const failed = buffer.take();
  buffer.push(sample(2, 1200));
  buffer.restore(failed);
  assert.deepEqual(buffer.take().map((s) => s.seq), [1, 2]);
});

test('a full buffer at the maximum bufferMs fits the server body limit', () => {
  // 長い時間送り続けて t と seq の桁が増え、加速度も桁数の多い負の小数になる、最悪に近い場合で見積もる。
  // iPhoneは約60Hzだが、120Hzでも収まることを確かめる。
  const buffer = createSampleBuffer({ bufferMs: MAX_PHONE_BUFFER_MS });
  const makeSample = createSampleMaker();
  const hz = 120;
  const startT = 12345678.123456789; // 約3.4時間
  for (let i = 0; i < 1500000; i += 1) makeSample(0, { x: 0, y: 0, z: 0 }); // seq を7桁にする
  for (let i = 0; i <= (MAX_PHONE_BUFFER_MS / 1000) * hz; i += 1) {
    buffer.push(
      makeSample(startT + (i * 1000) / hz, {
        x: -12.345678901234567,
        y: -12.345678901234567,
        z: -12.345678901234567,
      }),
    );
  }
  const body = JSON.stringify({ samples: buffer.take() });
  assert.ok(Buffer.byteLength(body) < MAX_BODY_BYTES, `${Buffer.byteLength(body)} bytes`);
});

test('createSampleMaker numbers samples from 0 and rounds values', () => {
  const makeSample = createSampleMaker();
  assert.deepEqual(makeSample(1000.123456, { x: 0.123456789, y: -9.876543219, z: 1 }), {
    t: 1000.1,
    seq: 0,
    x: 0.1235,
    y: -9.8765,
    z: 1,
  });
  assert.equal(makeSample(1016.7, { x: 0, y: 0, z: 9.81 }).seq, 1);
});

test('createSampleMaker skips samples with missing values without using a seq', () => {
  const makeSample = createSampleMaker();
  assert.equal(makeSample(1000, { x: null, y: 0, z: 9.81 }), null);
  assert.equal(makeSample(1000, {}), null);
  assert.equal(makeSample(Number.NaN, { x: 0, y: 0, z: 9.81 }), null);
  assert.equal(makeSample(1000, { x: 0, y: 0, z: 9.81 }).seq, 0);
});

test('createSampleMaker keeps t strictly increasing', () => {
  const makeSample = createSampleMaker();
  const values = { x: 0, y: 0, z: 9.81 };
  const ts = [1000, 1000, 999, 1000.04, 1016.7].map((t) => makeSample(t, values).t);
  for (let i = 1; i < ts.length; i += 1) assert.ok(ts[i] > ts[i - 1], ts.join(', '));
  assert.equal(ts.at(-1), 1016.7);
});
