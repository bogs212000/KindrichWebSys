const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const indexPath = path.join(root, 'index.html');
let source = fs.readFileSync(indexPath, 'utf8');
const now = new Date();
const dateVersion = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
const versionPattern = /const KINDRICH_APP_VERSION='(\d{4}\.\d{2}\.\d{2})\.(\d+)'/;
const current = source.match(versionPattern);
const nextPatch = current && current[1] === dateVersion ? Number(current[2]) + 1 : 1;
const nextVersion = `${dateVersion}.${nextPatch}`;

if (!current) throw new Error('KINDRICH_APP_VERSION was not found in index.html');
source = source.replace(versionPattern, `const KINDRICH_APP_VERSION='${nextVersion}'`);
source = source.replace(/(<strong id="appVersion">)[^<]+(<\/strong>)/, `$1${nextVersion}$2`);
fs.writeFileSync(indexPath, source);
console.log(`Deploying KINDRICH version ${nextVersion}...`);

const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(command, ['--yes', 'firebase-tools@13.35.1', 'deploy', '--only', 'hosting', '--project', 'kindrich-8e2bd'], {
  cwd: root,
  stdio: 'inherit',
  shell: true
});
process.exit(result.status ?? 1);
