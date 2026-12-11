'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const requireFunctions = createRequire(require.resolve('../functions/package.json'));
const { initializeApp } = requireFunctions('firebase-admin/app');
const { getAuth } = requireFunctions('firebase-admin/auth');
const { getFirestore } = requireFunctions('firebase-admin/firestore');

const projectId = 'demo-kindrich-sync';
const authPort = Number((process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099').split(':').pop());
const firestorePort = Number((process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':').pop());
const functionsPort = Number((process.env.KINDRICH_FUNCTIONS_EMULATOR_PORT || '63001'));
const app = initializeApp({ projectId }, 'deletion-emulator-test');
const auth = getAuth(app);
const firestore = getFirestore(app);
const firestoreRest = `http://127.0.0.1:${firestorePort}/v1/projects/${projectId}/databases/(default)/documents`;
const ignored = new Set(['updatedAt', 'totalsUpdatedAt', 'projectId', 'recordType', 'recordStorage']);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).filter(key => !ignored.has(key)).sort()
      .map(key => [key, canonical(value[key])]));
  }
  return value;
}

function fingerprint(record, project) {
  const scoped = { ...record, project, projectId: project };
  return createHash('sha256').update(JSON.stringify(canonical(scoped))).digest('hex');
}

function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, firestoreValue(item)])) } };
}

async function createIdentity(role, companyAccess, suffix = role.toLowerCase()) {
  const email = `deletion-${suffix}@example.test`;
  const user = await auth.createUser({ email, password: 'Synthetic-Only-671!' });
  const idTokenResponse = await fetch(`http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Synthetic-Only-671!', returnSecureToken: true })
  });
  const idToken = await idTokenResponse.json();
  assert.equal(idTokenResponse.status, 200, JSON.stringify(idToken.error));
  return {
    uid: user.uid,
    idToken: idToken.idToken,
    user: {
      id: `app-${suffix}`,
      username: role,
      authUid: user.uid,
      role: `role-${role.toLowerCase()}`,
      companyAccess
    }
  };
}

async function seedData(identities) {
  const roles = identities.map(identity => ({
    id: identity.user.role,
    name: identity.user.username
  }));
  await Promise.all([
    ...identities.map(identity => firestore.doc(`authorizedUsers/${identity.uid}`).set({
      userId: identity.user.id,
      active: true,
      admin: false
    })),
    firestore.doc('sharedData/users').set({ value: identities.map(identity => identity.user) }),
    firestore.doc('sharedData/roles').set({ value: roles }),
    firestore.doc('sharedData/deleteRequests').set({ value: [] }),
    firestore.doc('sharedData/logs').set({ value: [] }),
    firestore.doc('sharedData/purchaseRequests').set({ value: [] }),
    firestore.doc('sharedData/vouchering').set({ value: [] })
  ]);
}

async function createCanvassRequest(id, projectId, options = {}) {
  const record = {
    id: `canvass-${id}`,
    project: projectId,
    amount: options.amount || 250,
    supplier: 'Synthetic supplier'
  };
  const request = {
    id: `request-${id}`,
    type: 'canvassing',
    recordId: record.id,
    project: projectId,
    targetVersion: fingerprint(record, projectId),
    label: `Synthetic ${id}`,
    status: 'Pending'
  };
  await firestore.doc(`projects/${projectId}`).set({
    id: projectId,
    company: options.company || 'company-one',
    canvassing: [record],
    purchaseRequests: [],
    vouchering: []
  });
  await firestore.doc(`projects/${projectId}/records/canvassing__${record.id}`).set({
    ...record,
    projectId,
    recordType: 'canvassing'
  });
  const sharedRef = firestore.doc('sharedData/canvassing');
  const sharedSnapshot = await sharedRef.get();
  await sharedRef.set({ value: [...(sharedSnapshot.data()?.value || []), record] });
  const requestRef = firestore.doc('sharedData/deleteRequests');
  const requestSnapshot = await requestRef.get();
  await requestRef.set({ value: [...(requestSnapshot.data()?.value || []), request] });
  return { record, request };
}

async function invokeDeletion(identity, requestId) {
  const headers = { 'Content-Type': 'application/json' };
  if (identity?.idToken) headers.Authorization = `Bearer ${identity.idToken}`;
  return fetch(`http://127.0.0.1:${functionsPort}/demo-kindrich-sync/us-central1/approveKindrichDeletion`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data: { requestId } })
  });
}

async function expectDenied(response, message) {
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    assert.fail(`${message}: expected a callable JSON error, got HTTP ${response.status}: ${text}`);
  }
  assert.notEqual(response.status, 200, `${message}: ${JSON.stringify(body)}`);
  return body;
}

async function clientRequest(path, identity, method, body, query = '') {
  return fetch(`${firestoreRest}/${path}${query}`, {
    method,
    headers: {
      Authorization: `Bearer ${identity.idToken}`,
      'Content-Type': 'application/json'
    },
    body: body == null ? undefined : JSON.stringify(body)
  });
}

(async () => {
  const admin = await createIdentity('Admin', ['company-one']);
  const it = await createIdentity('IT', ['company-one']);
  const superadmin = await createIdentity('Superadmin', ['company-one']);
  const viewer = await createIdentity('Viewer', ['company-one']);
  const wrongCompany = await createIdentity('IT', ['company-two'], 'it-other-company');
  await seedData([admin, it, superadmin, viewer, wrongCompany]);

  const adminTarget = await createCanvassRequest('admin', 'project-admin');
  const sharedRef = firestore.doc('sharedData/canvassing');
  const initialShared = (await sharedRef.get()).data().value;
  await sharedRef.set({ value: [...initialShared, { ...adminTarget.record, project: 'project-other' }] });
  const itTarget = await createCanvassRequest('it', 'project-it');
  const superadminTarget = await createCanvassRequest('superadmin', 'project-superadmin');
  const viewerTarget = await createCanvassRequest('viewer', 'project-viewer');
  const companyTarget = await createCanvassRequest('company', 'project-company');

  const directDelete = await clientRequest(
    `projects/project-admin/records/canvassing__${adminTarget.record.id}`,
    admin,
    'DELETE'
  );
  assert.equal(directDelete.status, 403, 'clients, including Admin, cannot bypass the audited deletion Function');
  const directLegacyUpdate = await clientRequest('projects/project-admin', it, 'PATCH', {
    fields: { canvassing: firestoreValue([]) }
  }, '?updateMask.fieldPaths=canvassing');
  assert.equal(directLegacyUpdate.status, 403, 'IT cannot delete via legacy project arrays');
  const roleSpoof = await clientRequest('sharedData/roles', it, 'PATCH', {
    fields: { value: firestoreValue([{ id: it.user.role, name: 'Superadmin' }]) }
  }, '?updateMask.fieldPaths=value');
  assert.equal(roleSpoof.status, 403, 'IT cannot elevate its protected application role');

  for (const [identity, target] of [[admin, adminTarget], [it, itTarget], [superadmin, superadminTarget]]) {
    const response = await invokeDeletion(identity, target.request.id);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.result.request.status, 'Deleted');
    assert.equal(body.result.audit.actorUid, identity.uid);
    assert.equal((await firestore.doc(`projects/${target.request.project}/records/canvassing__${target.record.id}`).get()).exists, false);
    assert.equal((await firestore.doc(`projects/${target.request.project}`).get()).data().canvassing.length, 0);
    const storedLogs = (await firestore.doc('sharedData/logs').get()).data().value;
    assert(storedLogs.some(log => log.id === body.result.audit.id), 'the audit entry is committed with the deletion');
    assert((await firestore.doc(`logs/${body.result.audit.id}`).get()).exists, 'the audit document is persisted');
  }

  const viewerResult = await expectDenied(await invokeDeletion(viewer, viewerTarget.request.id), 'Viewer must be denied');
  assert.match(JSON.stringify(viewerResult), /Admin, IT, or Superadmin/);
  const unauthenticatedResult = await expectDenied(await invokeDeletion(null, viewerTarget.request.id), 'unauthenticated caller must be denied');
  assert.match(JSON.stringify(unauthenticatedResult), /Sign in with an authenticated account/);
  const companyResult = await expectDenied(await invokeDeletion(wrongCompany, companyTarget.request.id), 'wrong-company user must be denied');
  assert.match(JSON.stringify(companyResult), /company/);

  const dependentTarget = await createCanvassRequest('dependent', 'project-dependent');
  await firestore.doc('sharedData/purchaseRequests').set({
    value: [{ id: 'dependent-pr', project: 'project-dependent', sourceCanvassIds: [dependentTarget.record.id] }]
  });
  const dependencyResult = await expectDenied(await invokeDeletion(it, dependentTarget.request.id), 'linked canvassing must remain');
  assert.match(JSON.stringify(dependencyResult), /referenced by a purchase request or voucher/);
  assert((await firestore.doc(`projects/project-dependent/records/canvassing__${dependentTarget.record.id}`).get()).exists);
  await firestore.doc('sharedData/purchaseRequests').set({ value: [] });

  const staleTarget = await createCanvassRequest('stale', 'project-stale');
  const updatedStaleRecord = { ...staleTarget.record, amount: 999 };
  await Promise.all([
    firestore.doc(`projects/project-stale/records/canvassing__${staleTarget.record.id}`).set({
      ...updatedStaleRecord,
      projectId: 'project-stale',
      recordType: 'canvassing'
    }),
    firestore.doc('projects/project-stale').set({ canvassing: [updatedStaleRecord] }, { merge: true })
  ]);
  const canvassingSnapshot = await firestore.doc('sharedData/canvassing').get();
  await firestore.doc('sharedData/canvassing').set({
    value: canvassingSnapshot.data().value.map(row => row.id === staleTarget.record.id ? updatedStaleRecord : row)
  });
  const staleResult = await expectDenied(await invokeDeletion(it, staleTarget.request.id), 'stale record versions must be rejected');
  assert.match(JSON.stringify(staleResult), /changed after the deletion request/);

  const shared = (await firestore.doc('sharedData/canvassing').get()).data().value;
  assert(shared.some(row => row.id === adminTarget.record.id && row.project === 'project-other'),
    'a same-ID record belonging to another project is preserved');
  console.log('Deletion Function emulator checks passed: Admin/IT/Superadmin authorization, transactionally audited deletion, direct-write denial, company scope, dependencies, and stale versions.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
