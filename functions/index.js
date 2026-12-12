'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { initializeApp, getApps } = require('firebase-admin/app');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');

if (!getApps().length) initializeApp();
const firestore = getFirestore();

const deleteCollections = new Set([
  'items', 'purchases', 'manpower', 'manpowerApprovals', 'expenses', 'canvassing',
  'forwarded', 'vouchering', 'payed', 'deliveries', 'heavyEquipment',
  'itemConversions', 'purchaseRequests', 'savedRfqs', 'warranties', 'sop',
  'complianceDocuments'
]);
const fingerprintIgnored = new Set(['updatedAt', 'totalsUpdatedAt', 'projectId', 'recordType', 'recordStorage']);

function deleteKey(type) {
  return type === 'expense' ? 'expenses' : type;
}

function recordDocId(type, id) {
  return encodeURIComponent(String(type || 'record')) + '__' + encodeURIComponent(String(id || ''));
}

function normalizedRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const clean = { ...record };
  delete clean.updatedAt;
  delete clean.projectId;
  delete clean.recordType;
  delete clean.recordStorage;
  return clean;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value)
      .filter(key => !fingerprintIgnored.has(key))
      .sort()
      .map(key => [key, canonical(value[key])]));
  }
  return value;
}

function targetVersion(record, projectId) {
  const scoped = { ...record, project: projectId, projectId };
  return createHash('sha256')
    .update(JSON.stringify(canonical(normalizedRecord(scoped))))
    .digest('hex');
}

function sameRecord(left, right, projectId) {
  const scopedLeft = projectId == null ? left : { ...left, project: projectId, projectId };
  const scopedRight = projectId == null ? right : { ...right, project: projectId, projectId };
  return JSON.stringify(canonical(normalizedRecord(scopedLeft))) === JSON.stringify(canonical(normalizedRecord(scopedRight)));
}

function sharedRows(snapshot, label) {
  if (!snapshot.exists) return [];
  const rows = snapshot.data()?.value;
  if (rows == null) return [];
  if (!Array.isArray(rows)) throw new HttpsError('failed-precondition', 'Unexpected legacy ' + label + ' data; nothing was deleted.');
  return rows;
}

function recordReferencesCanvass(record, canvassId) {
  return String(record?.sourceCanvassId || '') === canvassId
    || (Array.isArray(record?.sourceCanvassIds) && record.sourceCanvassIds.some(id => String(id) === canvassId))
    || (Array.isArray(record?.lines) && record.lines.some(line => String(line?.sourceCanvassId || '') === canvassId));
}

function projectAliases(projectId, project) {
  return new Set([projectId, project?.id, project?.code, project?.name]
    .filter(value => value != null && String(value).trim() !== '')
    .map(String));
}

function hasCanvassDependency(records, projectId, canvassId, project) {
  const aliases = projectAliases(projectId, project);
  return records.some(record => {
    const recordProject = record?.project ?? record?.projectId;
    return (recordProject == null || aliases.has(String(recordProject)))
      && recordReferencesCanvass(record, canvassId);
  });
}

function normalizeRole(value) {
  return String(value || '').toLowerCase().replace(/[\s_.-]/g, '');
}

function isDeleteApprover(roleName) {
  const normalized = normalizeRole(roleName);
  return ['admin', 'administrator', 'it', 'informationtechnology', 'superadmin'].includes(normalized);
}

function replaceSharedRow(rows, recordId, aliases) {
  return rows.filter(row => {
    const owner = row?.project ?? row?.projectId;
    return String(row?.id) !== recordId || owner == null || !aliases.has(String(owner));
  });
}

exports.approveKindrichDeletion = onCall({ region: 'us-central1' }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in with an authenticated account before confirming deletion.');

  const requestId = String(request.data?.requestId || '').trim();
  if (!requestId || requestId.length > 200) throw new HttpsError('invalid-argument', 'A valid deletion request ID is required.');

  const authRef = firestore.doc('authorizedUsers/' + uid);
  const usersRef = firestore.doc('sharedData/users');
  const rolesRef = firestore.doc('sharedData/roles');
  const deletionRequestsRef = firestore.doc('sharedData/deleteRequests');
  const requestSnapshot = await deletionRequestsRef.get();
  const requests = requestSnapshot.data()?.value;
  if (!Array.isArray(requests)) throw new HttpsError('failed-precondition', 'Deletion requests are unavailable.');
  const requestMatches = requests.filter(item => String(item?.id) === requestId);
  if (requestMatches.length !== 1 || requestMatches[0].status !== 'Pending') {
    throw new HttpsError('failed-precondition', 'The deletion request is missing, duplicated, or no longer pending.');
  }
  const deletionRequest = requestMatches[0];
  const type = deleteKey(deletionRequest.type);
  if (!deleteCollections.has(type)) {
    throw new HttpsError('failed-precondition', 'Permanent deletion is not supported for this record type.');
  }
  if (!deletionRequest.project || !deletionRequest.targetVersion) {
    throw new HttpsError('failed-precondition', 'The deletion request target must be verified before confirmation.');
  }
  const projectId = String(deletionRequest.project);
  const recordId = String(deletionRequest.recordId || '');
  if (!recordId) throw new HttpsError('failed-precondition', 'The deletion request has no record ID.');

  const projectRef = firestore.doc('projects/' + projectId);
  const recordRef = projectRef.collection('records').doc(recordDocId(type, recordId));
  const sharedTargetRef = firestore.doc('sharedData/' + type);
  const sharedLogsRef = firestore.doc('sharedData/logs');
  const auditId = randomUUID();
  const auditRef = firestore.doc('logs/' + auditId);
  const purchaseRequestsRef = firestore.doc('sharedData/purchaseRequests');
  const voucheringRef = firestore.doc('sharedData/vouchering');
  const records = projectRef.collection('records');
  const dependentQueries = type === 'canvassing'
    ? [
      records.where('recordType', '==', 'purchaseRequests'),
      records.where('recordType', '==', 'vouchering')
    ]
    : [];

  const result = await firestore.runTransaction(async transaction => {
    const [authSnapshot, usersSnapshot, rolesSnapshot, projectSnapshot, recordSnapshot, sharedTargetSnapshot, sharedLogsSnapshot, requestDocSnapshot, purchaseRequestsSnapshot, voucheringSnapshot, ...dependentSnapshots] = await Promise.all([
      transaction.get(authRef),
      transaction.get(usersRef),
      transaction.get(rolesRef),
      transaction.get(projectRef),
      transaction.get(recordRef),
      transaction.get(sharedTargetRef),
      transaction.get(sharedLogsRef),
      transaction.get(deletionRequestsRef),
      type === 'canvassing' ? transaction.get(purchaseRequestsRef) : Promise.resolve(null),
      type === 'canvassing' ? transaction.get(voucheringRef) : Promise.resolve(null),
      ...dependentQueries.map(query => transaction.get(query))
    ]);
    const authorization = authSnapshot.data();
    if (!authSnapshot.exists || authorization?.active !== true || typeof authorization.userId !== 'string') {
      throw new HttpsError('permission-denied', 'This Firebase account is not an active authorized user.');
    }
    const users = usersSnapshot.data()?.value;
    const roles = rolesSnapshot.data()?.value;
    if (!Array.isArray(users) || !Array.isArray(roles)) {
      throw new HttpsError('failed-precondition', 'The authorized user and role directory is unavailable.');
    }
    const actor = users.find(user => String(user?.id) === authorization.userId);
    if (!actor || String(actor.authUid || '') !== uid) {
      throw new HttpsError('permission-denied', 'The signed-in Firebase account is not linked to the active application user.');
    }
    const role = roles.find(item => String(item?.id) === String(actor.role));
    if (!role || !isDeleteApprover(role.name)) {
      throw new HttpsError('permission-denied', 'Only Admin, IT, or Superadmin can confirm permanent deletion.');
    }
    if (!projectSnapshot.exists || projectSnapshot.data()?.deleted === true) {
      throw new HttpsError('failed-precondition', 'The project is unavailable or deleted.');
    }
    const project = projectSnapshot.data();
    const companyAccess = actor.companyAccess ?? actor.companies;
    if (Array.isArray(companyAccess) && !companyAccess.some(id => String(id) === String(project.company))) {
      throw new HttpsError('permission-denied', 'You are not authorized for this project company.');
    }

    const currentRequestRows = requestDocSnapshot.data()?.value;
    if (!Array.isArray(currentRequestRows)) throw new HttpsError('failed-precondition', 'Deletion requests are unavailable.');
    const currentRequests = currentRequestRows.filter(item => String(item?.id) === requestId);
    if (currentRequests.length !== 1 || currentRequests[0].status !== 'Pending'
      || !sameRecord(currentRequests[0], deletionRequest)) {
      throw new HttpsError('aborted', 'The deletion request changed while confirmation was in progress.');
    }

    if (project[type] != null && !Array.isArray(project[type])) {
      throw new HttpsError('failed-precondition', 'The legacy project record collection is malformed; nothing was deleted.');
    }
    const projectRows = Array.isArray(project[type]) ? project[type] : [];
    const projectMatches = projectRows.filter(row => String(row?.id) === recordId);
    if (projectMatches.length > 1) throw new HttpsError('failed-precondition', 'The project contains duplicate IDs for this record.');
    const projectRecord = projectMatches[0] || null;
    const aliases = projectAliases(projectId, project);
    if (projectRecord && [projectRecord.project, projectRecord.projectId]
      .some(value => value != null && !aliases.has(String(value)))) {
      throw new HttpsError('failed-precondition', 'The legacy project record has conflicting project references.');
    }

    const shared = sharedRows(sharedTargetSnapshot, type);
    const sameIdSharedRows = shared.filter(row => String(row?.id) === recordId);
    const sharedMatches = sameIdSharedRows.filter(row => {
      const owner = row?.project ?? row?.projectId;
      return owner != null && aliases.has(String(owner));
    });
    if (sameIdSharedRows.some(row => row?.project == null && row?.projectId == null)
      || sharedMatches.length > 1) {
      throw new HttpsError('failed-precondition', 'The shared legacy record has an ambiguous project identity.');
    }
    const sharedRecord = sharedMatches[0] || null;

    const normalized = recordSnapshot.exists ? recordSnapshot.data() : null;
    if (normalized && (normalized.id != null && String(normalized.id) !== recordId
      || normalized.projectId != null && String(normalized.projectId) !== projectId
      || normalized.recordType != null && String(normalized.recordType) !== type)) {
      throw new HttpsError('failed-precondition', 'The normalized record identity does not match the request.');
    }
    const target = normalized || projectRecord;
    if (!target) throw new HttpsError('not-found', 'The requested record is no longer available.');
    if (normalized && projectRecord && !sameRecord(normalized, projectRecord, projectId)) {
      throw new HttpsError('failed-precondition', 'The normalized and legacy project records disagree.');
    }
    if (sharedRecord && !sameRecord(target, sharedRecord, projectId)) {
      throw new HttpsError('failed-precondition', 'The shared and authoritative records disagree.');
    }
    if (targetVersion(target, projectId) !== deletionRequest.targetVersion) {
      throw new HttpsError('aborted', 'The record changed after the deletion request was submitted.');
    }

    if (type === 'canvassing') {
      const purchaseRequests = sharedRows(purchaseRequestsSnapshot, 'purchase request');
      const vouchers = sharedRows(voucheringSnapshot, 'voucher');
      if (project.purchaseRequests != null && !Array.isArray(project.purchaseRequests)
        || project.vouchering != null && !Array.isArray(project.vouchering)) {
        throw new HttpsError('failed-precondition', 'Legacy canvassing dependencies could not be verified.');
      }
      const normalizedDependencies = dependentSnapshots.flatMap(snapshot =>
        snapshot?.docs?.map(item => item.data()) || []);
      if (hasCanvassDependency([
        ...(project.purchaseRequests || []),
        ...(project.vouchering || []),
        ...purchaseRequests,
        ...vouchers,
        ...normalizedDependencies
      ], projectId, recordId, project)) {
        throw new HttpsError('failed-precondition', 'This canvassing record is referenced by a purchase request or voucher; resolve those dependencies first.');
      }
    }

    const actorName = String(actor.username || actor.name || authorization.userId);
    const confirmedAt = new Date().toISOString();
    const updatedRequest = {
      ...currentRequests[0],
      status: 'Deleted',
      confirmedBy: actorName,
      confirmedAt
    };
    const nextRequests = currentRequestRows.map(item => String(item?.id) === requestId ? updatedRequest : item);
    const audit = {
      id: auditId,
      date: confirmedAt,
      user: actorName,
      action: 'Delete',
      target: type,
      details: String(deletionRequest.label || recordId),
      userId: authorization.userId,
      actorUid: uid,
      companyId: String(project.company || ''),
      projectId
    };
    const logs = sharedRows(sharedLogsSnapshot, 'audit log');
    const nextLogs = [audit, ...logs.filter(item => String(item?.id) !== auditId)].slice(0, 300);

    if (recordSnapshot.exists) transaction.delete(recordRef);
    if (projectRecord) {
      transaction.set(projectRef, {
        [type]: projectRows.filter(row => String(row?.id) !== recordId),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
    }
    if (sharedMatches.length) {
      transaction.set(sharedTargetRef, {
        value: replaceSharedRow(shared, recordId, aliases),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
    }
    transaction.set(deletionRequestsRef, { value: nextRequests, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(sharedLogsRef, { value: nextLogs, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(auditRef, { ...audit, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { request: updatedRequest, audit, projectId, recordId, type, removedProjectLegacy: Boolean(projectRecord), removedSharedLegacy: Boolean(sharedMatches.length), removedNormalized: recordSnapshot.exists };
  });

  return result;
});
