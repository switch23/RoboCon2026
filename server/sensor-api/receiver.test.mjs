import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivityState } from '../activity-state.mjs';
import { createSensorReceiver } from './receiver.mjs';

// 判定器の代わり：サンプルの event をそのまま返し、accepted:false のものは捨てたことにする。
function fakeDetector() {
  return {
    resets: 0,
    push(sample) {
      if (sample.drop) return { accepted: false, event: undefined };
      return { accepted: true, event: sample.event };
    },
    reset() {
      this.resets += 1;
    },
  };
}

// 手動で進める timer。
function fakeTimers() {
  const timers = new Set();
  return {
    timers,
    setTimer(fn, ms) {
      const timer = { fn, ms };
      timers.add(timer);
      return timer;
    },
    clearTimer(timer) {
      timers.delete(timer);
    },
    fireAll() {
      for (const timer of [...timers]) {
        timers.delete(timer);
        timer.fn();
      }
    },
  };
}

test('applies the event of the last accepted sample in the batch', () => {
  const state = createActivityState();
  const receiver = createSensorReceiver({ state, detector: fakeDetector() });

  assert.equal(receiver.receive([{ event: null }, { event: 1 }, { event: 0 }]), 0);
  assert.equal(state.get(), 0);
  assert.equal(receiver.receive([{ event: 1 }, { drop: true }]), 1);
  assert.equal(state.get(), 1);
});

test('a batch with no accepted samples leaves the state unchanged', () => {
  const state = createActivityState();
  const receiver = createSensorReceiver({ state, detector: fakeDetector() });
  receiver.receive([{ event: 1 }]);

  assert.equal(receiver.receive([{ drop: true }, { drop: true }]), 1);
  assert.equal(receiver.receive([]), 1);
});

test('timeoutMs = 0 never starts a timer', () => {
  const timers = fakeTimers();
  const state = createActivityState();
  const receiver = createSensorReceiver({ state, detector: fakeDetector(), timeoutMs: 0, ...timers });
  receiver.receive([{ event: 1 }]);
  assert.equal(timers.timers.size, 0);
});

test('when samples stop arriving, the state becomes null and the detector resets', () => {
  const timers = fakeTimers();
  const state = createActivityState();
  const detector = fakeDetector();
  const receiver = createSensorReceiver({ state, detector, timeoutMs: 3000, ...timers });

  receiver.receive([{ event: 1 }]);
  assert.equal(timers.timers.size, 1);
  assert.equal([...timers.timers][0].ms, 3000);

  timers.fireAll();
  assert.equal(state.get(), null);
  assert.equal(detector.resets, 1);
});

test('each accepted batch restarts the timeout; dropped-only batches do not', () => {
  const timers = fakeTimers();
  const state = createActivityState();
  const receiver = createSensorReceiver({ state, detector: fakeDetector(), timeoutMs: 3000, ...timers });

  receiver.receive([{ event: 1 }]);
  const first = [...timers.timers][0];
  receiver.receive([{ event: 1 }]);
  assert.equal(timers.timers.size, 1);
  assert.notEqual([...timers.timers][0], first);

  const second = [...timers.timers][0];
  receiver.receive([{ drop: true }]);
  assert.equal([...timers.timers][0], second);
});

test('close() cancels the pending timeout', () => {
  const timers = fakeTimers();
  const state = createActivityState();
  const receiver = createSensorReceiver({ state, detector: fakeDetector(), timeoutMs: 3000, ...timers });
  receiver.receive([{ event: 1 }]);
  receiver.close();
  assert.equal(timers.timers.size, 0);
  assert.equal(state.get(), 1);
});
