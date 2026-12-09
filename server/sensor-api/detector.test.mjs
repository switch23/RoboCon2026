import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDetector, RESEND_WINDOW } from './detector.mjs';

const STILL = { x: 0, y: 0, z: 9.81 };
const MOVING = { x: 0, y: 0, z: 12.81 };

// 60Hz相当（約16.7ms間隔）のサンプル列を作る。
function samples(fromSeq, count, values = STILL, startT = fromSeq * 16.7) {
  return Array.from({ length: count }, (_, i) => ({
    seq: fromSeq + i,
    t: startT + i * 16.7,
    ...values,
  }));
}

function pushAll(detector, list) {
  return list.map((sample) => detector.push(sample));
}

test('returns null until warmupMs has passed since the first sample', () => {
  const detector = createDetector({ warmupMs: 1000 });
  const results = pushAll(detector, samples(0, 61)); // t = 0 .. 1002
  assert.ok(results.slice(0, 60).every((r) => r.accepted && r.event === null));
  assert.equal(results.at(-1).event, 0);
});

test('warmupMs = 0 judges from the first sample', () => {
  const detector = createDetector({ warmupMs: 0 });
  assert.equal(detector.push({ seq: 0, t: 0, ...STILL }).event, 0);
});

test('switches between 0 and 1 around the threshold', () => {
  const detector = createDetector({ threshold: 1, warmupMs: 0, holdMs: 0 });
  pushAll(detector, samples(0, 120));
  assert.equal(detector.push({ seq: 120, t: 2004, ...MOVING }).event, 1);

  const below = createDetector({ threshold: 1, warmupMs: 0, holdMs: 0 });
  pushAll(below, samples(0, 120));
  assert.equal(below.push({ seq: 120, t: 2004, x: 0, y: 0, z: 10.5 }).event, 0);
});

test('drops duplicated or older seq values', () => {
  const detector = createDetector({ warmupMs: 0 });
  pushAll(detector, samples(0, 10));
  assert.deepEqual(detector.push({ seq: 9, t: 150, ...MOVING }), {
    accepted: false,
    event: undefined,
    centered: undefined,
  });
  assert.equal(detector.push({ seq: 5, t: 80, ...MOVING }).accepted, false);
  assert.equal(detector.push({ seq: 10, t: 167, ...STILL }).accepted, true);
});

test('seq returning to 0 resets the detector and restarts the warmup', () => {
  const detector = createDetector({ warmupMs: 1000 });
  const before = pushAll(detector, samples(0, 120));
  assert.equal(before.at(-1).event, 0);

  // ページを開き直すと、seq も t も小さい値から始まる。
  const after = pushAll(detector, samples(0, 3, STILL, 0));
  assert.ok(after.every((r) => r.accepted && r.event === null));
});

test('a large backwards jump in seq is treated as a restart, not as duplicates', () => {
  const detector = createDetector({ warmupMs: 1000 });
  pushAll(detector, samples(0, RESEND_WINDOW + 200));

  // 開き直した直後の seq 0 が届かなかった場合でも、取りこぼさない。
  const result = detector.push({ seq: 5, t: 83, ...STILL });
  assert.equal(result.accepted, true);
  assert.equal(result.event, null);
});

test('a gap in t restarts the warmup', () => {
  const detector = createDetector({ warmupMs: 1000 });
  pushAll(detector, samples(0, 120)); // t = 0 .. ~2000
  const afterGap = detector.push({ seq: 120, t: 5000, ...STILL });
  assert.equal(afterGap.event, null);
  const later = pushAll(detector, samples(121, 61, STILL, 5016.7));
  assert.equal(later.at(-1).event, 0);
});

test('reset() clears seq tracking and restarts the warmup', () => {
  const detector = createDetector({ warmupMs: 1000 });
  pushAll(detector, samples(0, 120));
  detector.reset();
  const result = detector.push({ seq: 50, t: 9000, ...STILL });
  assert.equal(result.accepted, true);
  assert.equal(result.event, null);
});

test('holds Active for holdMs after the last sample over the threshold', () => {
  const detector = createDetector({ threshold: 1, warmupMs: 0, holdMs: 1000 });
  pushAll(detector, samples(0, 120));
  assert.equal(detector.push({ seq: 120, t: 2004, ...MOVING }).event, 1);
  // 揺れが基線に近づいても（波の谷）、保持の間はActive。
  const quiet = pushAll(detector, samples(121, 30, { x: 0, y: 0, z: 12.9 }, 2020.7));
  assert.ok(quiet.every((r) => r.event === 1));
});

test('returns to Idle once holdMs has passed without exceeding the threshold', () => {
  const detector = createDetector({ threshold: 1, warmupMs: 0, holdMs: 500 });
  pushAll(detector, samples(0, 120));
  detector.push({ seq: 120, t: 2004, ...MOVING });
  // 基線が新しい値に追いつくまで静止を続ける。
  const rest = pushAll(detector, samples(121, 120, MOVING, 2020.7));
  assert.equal(rest.at(-1).event, 0);
});

test('a gap clears the hold', () => {
  const detector = createDetector({ threshold: 1, warmupMs: 0, holdMs: 5000 });
  pushAll(detector, samples(0, 120));
  assert.equal(detector.push({ seq: 120, t: 2004, ...MOVING }).event, 1);
  assert.equal(detector.push({ seq: 121, t: 3000, ...STILL }).event, 0);
});
