'use strict';
// Shared with the browser orchestrator; deliberately no native imports.
class MaterialError extends Error {
  constructor(code) { super(code); this.name = 'MaterialError'; this.code = code; }
}
module.exports = { MaterialError };
