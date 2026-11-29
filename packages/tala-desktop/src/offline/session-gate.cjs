'use strict';
const { MaterialError } = require('./errors.cjs');

// Verification deliberately locks the vault first. Reads must wait for that
// bounded decision instead of interpreting its temporary public scope as empty
// account storage. The vault still owns all cookie/epoch/account checks.
function sessionGate({ changed = () => {}, timeoutMs = 1000 } = {}) {
  let current = null;
  function verify(work, expire) {
    let resolve;
    const operation = { done: new Promise(done => { resolve = done; }) };
    const previous = current;
    current = operation;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const latest = current === operation;
      if (latest) current = null;
      resolve(value);
      if (latest) { try { changed(); } catch {} }
    };
    operation.cancel = () => {
      if (settled) return;
      // expire revokes synchronously before its optional asynchronous cleanup.
      try { Promise.resolve(expire()).catch(() => {}); } catch {} finally { finish(false); }
    };
    const timer = setTimeout(operation.cancel, timeoutMs);
    previous?.cancel();
    Promise.resolve().then(() => settled ? false : work()).then(finish, operation.cancel);
    return operation.done;
  }
  async function wait() {
    if (!current) return;
    let timer;
    try {
      await Promise.race([
        (async () => { while (current) await current.done; })(),
        new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new MaterialError('access_denied')), timeoutMs * 2); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  return { verify, wait, cancel: () => current?.cancel() };
}
module.exports = { sessionGate };
