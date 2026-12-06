import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivityState } from './activity-state.mjs';

test('starts as null (not yet determinable)', () => {
  assert.equal(createActivityState().get(), null);
});

test('accepts 0, 1, and null', () => {
  const state = createActivityState();
  for (const event of [1, 0, null]) {
    state.set(event);
    assert.equal(state.get(), event);
  }
});

test('rejects values other than 0, 1, and null without changing state', () => {
  const state = createActivityState();
  state.set(1);
  for (const invalid of [undefined, 2, -1, '1', true, 0.5]) {
    assert.throws(() => state.set(invalid), TypeError);
  }
  assert.equal(state.get(), 1);
});

test('notifies subscribers only when the value changes', () => {
  const state = createActivityState();
  const received = [];
  state.subscribe((event) => received.push(event));

  assert.equal(state.set(null), false);
  assert.equal(state.set(1), true);
  assert.equal(state.set(1), false);
  assert.equal(state.set(0), true);
  assert.equal(state.set(null), true);
  assert.deepEqual(received, [1, 0, null]);
});

test('unsubscribe stops notifications', () => {
  const state = createActivityState();
  const received = [];
  const unsubscribe = state.subscribe((event) => received.push(event));
  state.set(1);
  unsubscribe();
  state.set(0);
  assert.deepEqual(received, [1]);
});

test('a failing subscriber does not block the update or other subscribers', (t) => {
  t.mock.method(console, 'error', () => {});
  const state = createActivityState();
  const received = [];
  state.subscribe(() => {
    throw new Error('boom');
  });
  state.subscribe((event) => received.push(event));

  assert.equal(state.set(1), true);
  assert.equal(state.get(), 1);
  assert.deepEqual(received, [1]);
  assert.equal(console.error.mock.callCount(), 1);
});

test('instances do not share state', () => {
  const a = createActivityState();
  const b = createActivityState();
  a.set(1);
  assert.equal(b.get(), null);
});
