const assert = require('assert');
const fs = require('fs');

const index = fs.readFileSync('index.html', 'utf8');
const dialog = fs.readFileSync('assets/sync-dialog.js', 'utf8');
const monitoring = fs.readFileSync('assets/project-monitoring.js', 'utf8');

assert.match(index, /assets\/sync-dialog\.js/);
assert.match(index, /window\.kindrichOpenSyncDialog/);
assert.match(index, /Object\.defineProperty\(window/);
for (const label of [
  'Retry Synchronization',
  'Diagnose & Fix',
  'Continue Working',
  'Cancel Synchronization',
  'Refresh from Firebase',
  'Resolve Conflicts',
  'Reconnect Firebase',
  'View Error Details',
  'Export Diagnostic Report'
]) assert.match(dialog, new RegExp(label.replace(/[&]/g, '\\&')));
assert.match(dialog, /sync\/conflict/);
assert.match(dialog, /getIdToken\(true\)/);
assert.match(dialog, /already been submitted to Firebase/);
assert.match(index, /assets\/project-monitoring\.js/);
for (const label of ['Document Compliance', 'Retention Collection', 'Show Checklist', 'View Document Compliance']) {
  assert.match(monitoring, new RegExp(label.replace(/[&]/g, '\\&')));
}
assert.match(monitoring, /Asia\/Manila/);
assert.match(monitoring, /complianceDocumentTemplates/);
console.log('Synchronization dialog static checks passed.');
