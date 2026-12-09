// Run with KINDRICH_MIGRATION_TOKEN set to a Firebase CLI OAuth access token.
// The script never prints data or credentials. It keeps a private raw backup
// outside the hosting directory before making any remote changes.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const projectId = 'kindrich-8e2bd';
const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const token = process.env.KINDRICH_MIGRATION_TOKEN;
const mode = process.argv[2] || 'preflight';
const ignored = new Set(['updatedAt', 'activeUser', 'projects', '__projectCollectionsSplit']);
if (!token) throw new Error('KINDRICH_MIGRATION_TOKEN is required.');
if (!['preflight', 'migrate', 'verify', 'delete'].includes(mode)) throw new Error('Unknown mode.');

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...options.headers } });
  if (response.status === 404 && options.missingOk) return null;
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${new URL(url).pathname}: HTTP ${response.status}`);
  return response.status === 204 ? null : response.json();
}
async function listCollection(name) {
  const documents = [];
  let pageToken = '';
  do {
    const page = await request(`${base}/${name}?pageSize=1000${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`);
    documents.push(...(page.documents || []));
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return documents;
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}
function equal(a, b) { return JSON.stringify(stable(a)) === JSON.stringify(stable(b)); }
function hash(value) { return crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex'); }
function projectRows(workspace) { return workspace.fields?.projects?.arrayValue?.values || []; }
function projectIdOf(row) { return row.mapValue?.fields?.id?.stringValue || ''; }
function projectStatus(workspace, projects) {
  const ids = new Set(projects.map(doc => doc.name.split('/').at(-1)));
  const missing = projectRows(workspace).map(projectIdOf).filter(id => id && !ids.has(id));
  const nested = projectRows(workspace).flatMap(row => Object.entries(row.mapValue?.fields || {}).filter(([, value]) => value.arrayValue?.values?.length).map(([key, value]) => ({ project: projectIdOf(row), field: key, count: value.arrayValue.values.length })));
  return { missing, nested };
}
async function readState() {
  const [workspace, projects, shared] = await Promise.all([
    request(`${base}/workspaces/main`, { missingOk: true }), listCollection('projects'), listCollection('sharedData')
  ]);
  if (!workspace) throw new Error('Source workspaces/main is already absent.');
  const fields = Object.keys(workspace.fields || {}).filter(key => !ignored.has(key));
  return { workspace, projects, shared, fields, ...projectStatus(workspace, projects) };
}
function assertProjects(state) {
  if (state.missing.length) throw new Error(`${state.missing.length} workspace projects have no projects/{id} document. Stop and repair those first.`);
  if (state.nested.length) throw new Error(`${state.nested.length} nested project arrays still exist in workspace metadata. Stop and compare those records first.`);
}
function printSummary(state) {
  console.log(JSON.stringify({ mode, workspaceFields: state.fields.length, workspaceProjects: projectRows(state.workspace).length, projectDocuments: state.projects.length, sharedDocuments: state.shared.length, missingProjectDocuments: state.missing.length, nestedProjectArrays: state.nested.length, sourceUpdateTime: state.workspace.updateTime }, null, 2));
}
async function verify(state) {
  assertProjects(state);
  const byId = new Map(state.shared.map(doc => [doc.name.split('/').at(-1), doc]));
  const missing = state.fields.filter(key => !byId.has(key));
  const different = state.fields.filter(key => byId.has(key) && !equal(state.workspace.fields[key], byId.get(key).fields?.value));
  if (missing.length || different.length) throw new Error(`Verification failed: ${missing.length} missing fields and ${different.length} differing fields (${[...missing, ...different].join(', ')}).`);
  const ready = byId.get('__ready');
  if (!ready || ready.fields?.sourceHash?.stringValue !== hash(Object.fromEntries(state.fields.map(key => [key, state.workspace.fields[key]])))) throw new Error('Migration marker does not match the source fields.');
  console.log(`Verified ${state.fields.length} shared fields and ${projectRows(state.workspace).length} project references.`);
}
async function main() {
  const state = await readState();
  printSummary(state);
  if (mode === 'preflight') { assertProjects(state); return; }
  if (mode === 'migrate') {
    assertProjects(state);
    const backupDirectory = path.join(os.homedir(), 'Downloads', 'kindrich-workspace-migration-backups');
    fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
    const backupPath = path.join(backupDirectory, `workspace-main-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(state.workspace), { flag: 'wx', mode: 0o600 });
    console.log(`Private source backup saved: ${backupPath}`);
    const existing = new Map(state.shared.map(doc => [doc.name.split('/').at(-1), doc]));
    for (const key of state.fields) {
      if (existing.has(key)) {
        if (!equal(existing.get(key).fields?.value, state.workspace.fields[key])) throw new Error(`Existing sharedData/${key} differs; refusing to overwrite.`);
        continue;
      }
      const body = { fields: { value: state.workspace.fields[key] } };
      await request(`${base}/sharedData/${encodeURIComponent(key)}?currentDocument.exists=false`, { method: 'PATCH', body: JSON.stringify(body) });
      console.log(`Copied field: ${key}`);
    }
    const current = await request(`${base}/workspaces/main`);
    if (current.updateTime !== state.workspace.updateTime) throw new Error('Workspace changed during copy. Source backup is safe; rerun after reconciling the changed fields.');
    const sourceHash = hash(Object.fromEntries(state.fields.map(key => [key, state.workspace.fields[key]])));
    await request(`${base}/sharedData/__ready`, { method: 'PATCH', body: JSON.stringify({ fields: { sourceHash: { stringValue: sourceHash }, sourceUpdateTime: { stringValue: state.workspace.updateTime }, migratedAt: { timestampValue: new Date().toISOString() } } }) });
    await verify(await readState());
    return;
  }
  await verify(state);
  if (mode === 'delete') {
    const newest = await request(`${base}/workspaces/main`);
    if (newest.updateTime !== state.workspace.updateTime) throw new Error('Workspace changed during verification; deletion cancelled.');
    await request(`${base}/workspaces/main?currentDocument.updateTime=${encodeURIComponent(newest.updateTime)}`, { method: 'DELETE' });
    console.log('Deleted workspaces/main after verified migration. Private backup remains in Downloads.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
