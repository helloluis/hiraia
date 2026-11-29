const test = require('node:test');
const assert = require('node:assert/strict');
const { eventually } = require('./async-state.cjs');

test('async state waits inspect resolved values, including a false negative control', async () => {
  let reads = 0;
  assert.equal(await eventually(async () => ++reads >= 3, Boolean, 'resolved state', { interval: 1 }), true);
  assert.equal(reads, 3);
  await assert.rejects(eventually(async () => false, Boolean, 'never ready', { timeout: 15, interval: 1 }), /never ready/);
  await assert.rejects(eventually(() => new Promise(() => {}), Boolean, 'stalled read', { timeout: 15 }), /stalled read/);
});
