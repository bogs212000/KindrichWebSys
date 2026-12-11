'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('index.html', 'utf8');
const start = source.indexOf('async function transactSyncOperation(op)');
const end = source.indexOf('async function targetVersion(', start);
assert(start >= 0 && end > start, 'the direct workspace transaction must exist');

const context = vm.createContext({
  syncIdentity: () => 'synthetic-user'
});
vm.runInContext(
  source.slice(start, end)
    + 'globalThis.execute=transactSyncOperation;',
  context
);

(async () => {
  await assert.rejects(
    context.execute({
      uid: 'synthetic-user',
      changes: [{
        kind: 'record',
        key: 'canvassing',
        id: 'canvass-1',
        after: null
      }]
    }),
    { code: 'sync/conflict', message: 'Permanent deletion must use the trusted deletion service' }
  );
  console.log('PASS client Firestore transactions cannot perform permanent record deletion.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
