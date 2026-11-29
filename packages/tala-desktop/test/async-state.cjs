const { bounded } = require('./harness.cjs');

// Playwright's waitForFunction polls truthiness synchronously in our pinned
// version: an async predicate is a truthy Promise, even if it resolves false.
// Await the observation ourselves, with one deadline covering reads and delays.
async function eventually(read, accept, label, { timeout = 15000, interval = 100 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await bounded(Promise.resolve().then(read), Math.max(1, end - Date.now()), label);
    if (accept(value)) return value;
    await new Promise(resolve => setTimeout(resolve, Math.min(interval, Math.max(1, end - Date.now()))));
  }
  throw new Error('Timed out: ' + label);
}
module.exports = { eventually };
