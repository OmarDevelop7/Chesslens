'use strict';
// F16: a skipped engine test is a test that did not run, and a suite that quietly skips its
// strongest tests is worse than one that has none - CI goes green having never started the engine.
// CL_REQUIRE_ENGINE=1 turns the skip into a failure: the CI job sets it, so a checkout without the
// binary fails there instead of passing quietly. Locally it stays a skip, because a fresh clone has
// no binary and `npm test` should still tell you about everything else.
const fs = require('fs');
const path = require('path');

const EXE = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
const have = fs.existsSync(EXE);
const required = process.env.CL_REQUIRE_ENGINE === '1';

if (!have && required) {
  throw new Error('CL_REQUIRE_ENGINE=1 but there is no engine binary at ' + EXE + ' - a skipped engine test is a test that did not run');
}

/** What to hand node:test's `skip` option: false when the binary is there, a reason when it is not. */
const skip = have ? false : 'no engine binary in the tree';

module.exports = { EXE, have, skip, required };
