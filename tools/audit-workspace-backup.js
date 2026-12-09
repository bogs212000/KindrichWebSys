// Read-only comparison of the raw pre-migration workspace backup with live Firestore.
// Set KINDRICH_MIGRATION_TOKEN to a Firebase CLI OAuth access token before running.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const token = process.env.KINDRICH_MIGRATION_TOKEN;
if (!token) throw new Error('KINDRICH_MIGRATION_TOKEN is required.');
const base = 'https://firestore.googleapis.com/v1/projects/kindrich-8e2bd/databases/(default)/documents';
const backupDir = path.join(os.homedir(), 'Downloads', 'kindrich-workspace-migration-backups');
const files = fs.readdirSync(backupDir).filter(name => /^workspace-main-.*\.json$/.test(name)).sort();
if (!files.length) throw new Error('No workspace migration backup found.');

async function request(url) {
  const response = await fetch(url, {headers: {Authorization: `Bearer ${token}`}});
  if (!response.ok) throw new Error(`Firestore read failed: HTTP ${response.status}`);
  return response.json();
}
async function list(name) {
  const rows = [];
  let pageToken = '';
  do {
    const page = await request(`${base}/${name}?pageSize=1000${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`);
    rows.push(...(page.documents || []));
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return rows;
}
function decode(value) {
  if (!value) return undefined;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]));
  for (const type of ['stringValue', 'integerValue', 'doubleValue', 'booleanValue', 'timestampValue', 'referenceValue']) {
    if (type in value) return value[type];
  }
  if ('nullValue' in value) return null;
  return value;
}
function missingPaths(source, target, prefix, output) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return;
  if (!target || typeof target !== 'object' || Array.isArray(target)) {output.push(prefix);return;}
  for (const [key, value] of Object.entries(source)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (!(key in target)) output.push(next);
    else if (value && typeof value === 'object' && !Array.isArray(value)) missingPaths(value, target[key], next, output);
  }
}
function auditArray(source, target, label, issues) {
  if (!Array.isArray(source)) return;
  if (!Array.isArray(target)) {if (source.length) issues.push(`${label}: entire array missing (${source.length} rows)`);return;}
  const byId = new Map(target.filter(row => row && row.id != null).map(row => [String(row.id), row]));
  for (const row of source) {
    if (row && typeof row === 'object' && row.id != null) {
      const id = String(row.id), current = byId.get(id);
      if (!current) issues.push(`${label}: missing row ${id}`);
      else {
        const paths = [];
        missingPaths(row, current, '', paths);
        paths.forEach(field => issues.push(`${label}/${id}: missing field ${field}`));
      }
    } else if (!target.some(item => JSON.stringify(item) === JSON.stringify(row))) {
      issues.push(`${label}: scalar value absent`);
    }
  }
}
async function main() {
  const issues = [];
  const source = JSON.parse(fs.readFileSync(path.join(backupDir, files.at(-1)), 'utf8'));
  const fields = Object.fromEntries(Object.entries(source.fields || {}).map(([key, value]) => [key, decode(value)]));
  const [sharedDocs, projectDocs, userDocs, logDocs] = await Promise.all(['sharedData', 'projects', 'users', 'logs'].map(list));
  const shared = new Map(sharedDocs.map(doc => [doc.name.split('/').at(-1), decode(doc.fields?.value)]));
  const projects = new Map(projectDocs.map(doc => [doc.name.split('/').at(-1), Object.fromEntries(Object.entries(doc.fields || {}).map(([key, value]) => [key, decode(value)]))]));
  for (const [key, value] of Object.entries(fields)) {
    if (['updatedAt', 'activeUser', '__projectCollectionsSplit', 'projects'].includes(key)) continue;
    if (!shared.has(key)) {issues.push(`sharedData: missing field ${key}`);continue;}
    if (key === 'logs' && Array.isArray(value)) {
      // Logs have their own authoritative collection. The shared array can
      // trim older entries while the individual log documents remain intact.
      const byId = new Map(logDocs.map(doc => [doc.name.split('/').at(-1), Object.fromEntries(Object.entries(doc.fields || {}).map(([field, item]) => [field, decode(item)]))]));
      for (const row of value) {
        if (!row?.id) continue;
        const current = byId.get(String(row.id));
        if (!current) {issues.push(`logs: missing document ${row.id}`);continue;}
        const paths = [];
        missingPaths(row, current, '', paths);
        paths.forEach(field => issues.push(`logs/${row.id}: missing field ${field}`));
      }
    }
    else if (Array.isArray(value)) auditArray(value, shared.get(key), `sharedData/${key}`, issues);
    else if (value && typeof value === 'object') missingPaths(value, shared.get(key), `sharedData/${key}`, issues);
  }
  for (const project of fields.projects || []) {
    if (!project?.id) {issues.push('workspace: project without ID');continue;}
    const current = projects.get(String(project.id));
    if (!current) {issues.push(`projects: missing project ${project.id}`);continue;}
    const paths = [];
    missingPaths(project, current, '', paths);
    paths.forEach(field => issues.push(`projects/${project.id}: missing field ${field}`));
    for (const [key, value] of Object.entries(project)) if (Array.isArray(value)) auditArray(value, current[key], `projects/${project.id}/${key}`, issues);
  }
  for (const [name, docs] of [['users', userDocs], ['logs', logDocs]]) {
    const byId = new Map(docs.map(doc => [doc.name.split('/').at(-1), doc]));
    for (const row of fields[name] || []) if (row?.id && !byId.has(String(row.id))) issues.push(`${name}: missing document ${row.id}`);
  }
  console.log(JSON.stringify({backup: files.at(-1),backupProjects:(fields.projects || []).length,liveProjects:projectDocs.length,sharedFields:sharedDocs.length,liveUsers:userDocs.length,liveLogs:logDocs.length,issues:issues.length}, null, 2));
  issues.slice(0, 100).forEach(issue => console.log(issue));
  if (issues.length > 100) console.log(`${issues.length - 100} additional issues omitted`);
  if (issues.length) process.exitCode = 2;
}
main().catch(error => {console.error(error.message);process.exitCode = 1;});
