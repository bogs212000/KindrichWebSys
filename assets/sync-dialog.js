/* Functional Firebase synchronization recovery dialog. */
(function () {
  'use strict';
  if (typeof syncStatus !== 'function') return;

  const runtimeErrors = [];
  let activeOperation = null;
  let diagnosticToken = 0;
  let dialog = null;

  window.addEventListener('error', event => {
    runtimeErrors.push({
      type: 'runtime',
      message: String(event.message || 'JavaScript runtime error'),
      source: String(event.filename || ''),
      line: event.lineno || null,
      timestamp: new Date().toISOString()
    });
    if (runtimeErrors.length > 20) runtimeErrors.shift();
  });
  window.addEventListener('unhandledrejection', event => {
    runtimeErrors.push({
      type: 'promise',
      message: String(event.reason?.message || event.reason || 'Unhandled promise rejection'),
      timestamp: new Date().toISOString()
    });
    if (runtimeErrors.length > 20) runtimeErrors.shift();
  });

  const text = value => String(value ?? '');
  const escape = value => typeof esc === 'function' ? esc(value) : text(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const authUser = () => typeof firebaseAuth !== 'undefined' ? firebaseAuth.currentUser : null;
  const isAuthenticated = () => Boolean(authUser() && !authUser().isAnonymous && typeof syncIdentity === 'function' && syncIdentity());
  const currentScope = () => {
    const companyRecord = typeof companies !== 'undefined' ? companies.find(item => String(item.id) === String(company)) : null;
    const projectRecord = typeof project === 'function' ? project() : null;
    return {
      company: companyRecord?.name || company || 'Unknown company',
      project: projectRecord?.name || projectRecord?.code || (typeof projectId !== 'undefined' && projectId) || 'None'
    };
  };
  const errorCode = () => text(syncError || syncDraft?.error || '').split(':')[0] || 'none';
  const errorMessage = () => syncActionError || syncErrorLabel?.(syncError) || syncDraft?.error || 'No active synchronization error.';
  const listenerCount = () => Number(window.firestoreDiagnostics?.listeners || 0) || ((syncListeners?.length || 0) + (syncProjectListeners?.size || 0));
  const failedCount = () => (syncDiagnostics || []).filter(item => item.outcome && item.outcome !== 'acknowledged').length + (syncError || syncActionError ? 1 : 0);
  const conflictCount = () => syncDraft?.error === 'sync/conflict' || String(syncActionError).toLowerCase().includes('conflict') ? 1 : 0;
  const statusText = () => {
    if (syncRunning) return 'Awaiting Firebase Acknowledgement';
    if (syncDraft && syncActionError) return String(syncActionError).toLowerCase().includes('conflict') ? 'Conflict Detected' : 'Save Failed';
    if (!navigator.onLine) return 'Connection Lost';
    if (syncError) return errorCode() === 'permission-denied' ? 'Permission Denied' : 'Listener Error';
    if (!syncServerReady) return 'Loading Firebase Data';
    if (window.realtimeStatus !== 'live') return 'Realtime Connection Issue';
    return 'Up to Date';
  };
  const statusTone = () => /Up to Date/i.test(statusText()) ? 'success' : /Loading|Reconnecting|Diagnosing|Repairing/i.test(statusText()) ? 'info' : 'error';

  function setBusy(button, value) {
    if (!button) return;
    button.disabled = value;
    button.dataset.busy = value ? '1' : '0';
    if (value) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
  }
  function waitFor(predicate, timeout = 10000, token = diagnosticToken) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      const check = () => {
        if (token !== diagnosticToken) return reject(Object.assign(new Error('Operation cancelled'), {code:'sync/cancelled'}));
        if (predicate()) return resolve(true);
        if (Date.now() - started >= timeout) return reject(Object.assign(new Error('Firebase did not confirm listener recovery in time'), {code:'sync/timeout'}));
        setTimeout(check, 100);
      };
      check();
    });
  }
  async function reconnectFirebase(label = 'Reconnect Firebase', internal = false) {
    if (activeOperation && !internal) throw Object.assign(new Error('Another synchronization recovery operation is already running'), {code:'sync/in-flight'});
    if (!isAuthenticated()) throw Object.assign(new Error('Sign in with an authenticated Firebase account before reconnecting'), {code:'auth/required'});
    if (!navigator.onLine) throw Object.assign(new Error('The browser is offline. Reconnect when internet access is available.'), {code:'sync/offline'});
    if (!internal) { activeOperation = {type:'reconnect',label,started:Date.now()}; diagnosticToken += 1; }
    const token = diagnosticToken;
    const draft = syncDraft, actionError = syncActionError, lastAck = syncLastAck;
    try {
      syncError = '';
      if (typeof firebaseAuth.currentUser.getIdToken === 'function') await firebaseAuth.currentUser.getIdToken(true);
      clearSyncListeners();
      syncOwner = null;
      syncDraft = draft;
      syncActionError = actionError;
      syncLastAck = lastAck;
      startFirestoreListeners();
      syncStatus();
      await waitFor(() => syncServerReady || Boolean(syncError), 12000, token);
      if (syncError) throw new Error(syncErrorLabel(syncError));
      return true;
    } finally {
      if (!internal) activeOperation = null;
      syncStatus();
    }
  }
  window.kindrichReconnectFirebase = reconnectFirebase;

  async function refreshFromFirebase() {
    if (syncRunning) throw new Error('The operation has already been submitted to Firebase. Its final status must be verified before refreshing or retrying.');
    await reconnectFirebase('Refresh from Firebase');
    if (typeof scheduleRealtimeSummary === 'function') scheduleRealtimeSummary();
    if (typeof render === 'function' && typeof loggedIn !== 'undefined' && loggedIn && !document.querySelector('.modal.show')) render();
  }

  async function retrySynchronization() {
    if (syncRunning) throw new Error('The operation has already been submitted to Firebase. Its final status must be verified before retrying.');
    if (syncDraft?.error) throw new Error('The previous write was submitted before its final result was known. Refresh from Firebase and review the record before retrying.');
    if (syncDraft && syncActionError) throw new Error('The pending change requires review. Use Resolve Conflicts or Refresh from Firebase.');
    return reconnectFirebase('Retry synchronization');
  }

  function diagnosticRows() {
    const user = authUser();
    const scope = currentScope();
    return [
      ['Internet connection',navigator.onLine,'Browser online status verified.'],
      ['Firebase Authentication',Boolean(user&&!user.isAnonymous),'Authenticated Firebase user is required.'],
      ['Account authorization',isAuthenticated(),'Current account matches the authorized Firebase user.'],
      ['Firestore listeners',Boolean(syncServerReady&&!syncError&&listenerCount()>0),'Confirmed Firestore data and active listener state.'],
      ['Realtime Database',window.realtimeStatus==='live',text(window.realtimeStatus||'connecting')],
      ['Company scope',Boolean(scope.company&&scope.company!=='Unknown company'),'Current company context is available.'],
      ['Project scope',typeof projectId==='undefined'||projectId==null||Boolean(project()),'Current project reference is valid when a project is selected.'],
      ['Pending write',!syncRunning,'No business write is currently awaiting acknowledgement.'],
      ['Runtime errors',runtimeErrors.length===0,runtimeErrors.length ? runtimeErrors.at(-1).message : 'No captured runtime errors.']
    ];
  }
  async function diagnose() {
    if (activeOperation) throw new Error('Another synchronization recovery operation is already running');
    activeOperation = {type:'diagnose',started:Date.now()};
    diagnosticToken += 1;
    const token = diagnosticToken;
    try {
      if (dialog) renderDialogBody(dialog, 'Diagnosing');
      let rows = diagnosticRows();
      const needsRepair = rows.some(row => !row[1] && ['Internet connection','Firestore listeners','Realtime Database'].includes(row[0]));
      if (needsRepair && navigator.onLine && isAuthenticated() && !syncRunning) {
        try { await reconnectFirebase('Diagnose and Fix', true); } catch (_) {}
        if (token !== diagnosticToken) throw Object.assign(new Error('Diagnosis cancelled'), {code:'sync/cancelled'});
        rows = diagnosticRows();
      }
      renderDiagnosticResults(dialog, rows);
      return rows;
    } finally {
      activeOperation = null;
      syncStatus();
    }
  }

  function safeDiagnosticPayload() {
    const scope = currentScope();
    return {
      applicationVersion: window.KINDRICH_APP_VERSION || document.getElementById('appVersion')?.textContent || 'unknown',
      timestamp: new Date().toISOString(),
      user: authUser()?.uid ? 'authenticated' : 'not authenticated',
      company: scope.company,
      project: scope.project,
      online: navigator.onLine,
      auth: Boolean(authUser()&&!authUser().isAnonymous),
      firestoreListenerStatus: syncError ? 'error' : syncServerReady ? 'confirmed' : 'loading',
      realtimeDatabaseStatus: window.realtimeStatus || 'unknown',
      synchronizationStatus: statusText(),
      activeWrites: syncRunning ? 1 : 0,
      failedOperations: failedCount(),
      conflicts: conflictCount(),
      unacknowledgedChanges: syncDraft ? (syncDraft.changes?.length || 1) : 0,
      lastFirebaseAcknowledgement: syncLastAck || null,
      errorCode: errorCode(),
      errorMessage: syncError || syncActionError || null,
      listenerCount: listenerCount(),
      diagnostics: (syncDiagnostics || []).slice(-20).map(item => ({id:item.id,modules:item.modules,attempt:item.attempt,durationMs:item.durationMs,outcome:item.outcome})),
      runtimeErrors: runtimeErrors.slice(-10).map(item => ({type:item.type,message:item.message,source:item.source,line:item.line,timestamp:item.timestamp}))
    };
  }
  function exportDiagnostics() {
    const payload = JSON.stringify(safeDiagnosticPayload(), null, 2);
    if (typeof download === 'function') download('firebase-sync-diagnostics.json', payload, 'application/json');
    return payload;
  }
  async function copyDiagnostics() {
    const payload = JSON.stringify(safeDiagnosticPayload(), null, 2);
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable. Use Export Diagnostic Report instead.');
    await navigator.clipboard.writeText(payload);
  }

  function conflictRows() {
    return (syncDraft?.changes || []).map(change => ({
      module: change.key,
      id: change.id == null ? 'collection settings' : change.id,
      company: currentScope().company,
      project: change.after?.project || change.before?.project || change.after?.projectId || change.before?.projectId || currentScope().project,
      fields: Object.keys(change.after || change.before || {}).filter(key => !['id','project','projectId'].includes(key)).join(', ') || 'record',
      original: change.before,
      intended: change.after,
      reason: syncDraft.error || 'Concurrent change or failed acknowledgement'
    }));
  }
  function restoreFirebaseVersion() {
    restoreConfirmedAfterFailure();
    syncDraft = null;
    syncActionError = '';
    syncStatus();
    renderDialogBody(dialog, 'Firebase version restored locally. No Firebase record was modified.');
  }
  async function keepMyChanges() {
    if (!isAuthenticated() || !syncServerReady || !navigator.onLine) throw new Error('An authenticated online account and confirmed Firebase data are required.');
    const rows = conflictRows();
    if (!rows.length) throw new Error('There are no unresolved changes to review.');
    if (rows.some(row => row.intended === null)) throw new Error('A deletion conflict cannot be restored through this action. Review the deletion request separately.');
    if (!confirm('Submit the reviewed changes using Firebase transaction conflict validation?')) return;
    const candidate = syncCore.overlay(syncCore.clone(syncConfirmed), [{changes: rows.map(row => syncDraft.changes.find(change => String(change.id) === String(row.id) && change.key === row.module)).filter(Boolean)}]);
    window.kindrichApplyingRemoteSnapshot = applyingRemote = true;
    try { window.applyFirebaseWorkspace(candidate); } finally { window.kindrichApplyingRemoteSnapshot = applyingRemote = false; }
    syncDraft = null;
    syncActionError = '';
    await commitKindrichChanges(db);
    renderDialogBody(dialog, 'Your reviewed changes were acknowledged by Firebase.');
  }
  function mergeNonConflicting() {
    const candidate = syncCore.clone(syncConfirmed);
    const accepted = [];
    for (const change of syncDraft?.changes || []) {
      try { candidate[change.key] = syncCore.applyChange(candidate[change.key], change); accepted.push(change); }
      catch (_) {}
    }
    if (!accepted.length) throw new Error('No non-conflicting fields were found. Review the Firebase version instead.');
    if (!confirm('Apply only non-conflicting fields and submit them through Firebase transaction validation?')) return;
    window.kindrichApplyingRemoteSnapshot = applyingRemote = true;
    try { window.applyFirebaseWorkspace(candidate); } finally { window.kindrichApplyingRemoteSnapshot = applyingRemote = false; }
    syncDraft = null;
    syncActionError = '';
    return commitKindrichChanges(db).then(() => renderDialogBody(dialog, 'Non-conflicting fields were acknowledged by Firebase.'));
  }
  function reviewConflicts() {
    const rows = conflictRows();
    if (!rows.length) return renderDialogBody(dialog, 'No unresolved conflicts are available.');
    const body = rows.map((row,index) => '<tr><td>'+escape(row.module)+'</td><td>'+escape(row.id)+'</td><td>'+escape(row.project)+'</td><td>'+escape(row.fields)+'</td><td><code>'+escape(JSON.stringify(row.original??null))+'</code></td><td><code>'+escape(JSON.stringify(row.intended??null))+'</code></td><td>'+escape(row.reason)+'</td></tr>').join('');
    dialog.querySelector('[data-sync-body]').innerHTML='<div class="sync-dialog-section"><h4>Conflict review</h4><p class="sub">No value is changed until you explicitly choose an action. Financial deletions remain blocked here.</p><div class="sync-conflict-table"><table><thead><tr><th>Module</th><th>Record ID</th><th>Project</th><th>Fields</th><th>Original confirmed</th><th>Intended change</th><th>Reason</th></tr></thead><tbody>'+body+'</tbody></table></div></div>';
    dialog.querySelector('[data-sync-actions]').innerHTML='';
    addButton('Use Firebase Version', restoreFirebaseVersion, 'secondary');
    addButton('Keep My Changes', ()=>keepMyChanges().catch(showActionError), 'primary');
    addButton('Merge Non-conflicting Fields', ()=>Promise.resolve(mergeNonConflicting()).catch(showActionError), 'secondary');
    addButton('Review Changes', reviewConflicts, 'secondary');
    addButton('Cancel Resolution', ()=>renderDialogBody(dialog, ''), 'secondary');
  }

  function addButton(label, action, tone = 'secondary') {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'btn '+tone; button.textContent = label;
    button.onclick = async () => { if (button.disabled) return; setBusy(button, true); try { await action(); } catch (error) { showActionError(error); } finally { setBusy(button, false); } };
    dialog?.querySelector('[data-sync-actions]')?.append(button);
    return button;
  }
  function showActionError(error) {
    const node = dialog?.querySelector('[data-sync-action-error]');
    if (node) { node.hidden = false; node.textContent = text(error?.message || error); }
  }
  function renderDiagnosticResults(host, rows) {
    if (!host) return;
    const body = host.querySelector('[data-sync-body]');
    if (body) body.innerHTML='<div class="sync-dialog-section"><h4>Diagnostic checklist</h4><div class="sync-checklist">'+rows.map(row=>'<div class="sync-check '+(row[1]?'pass':'attention')+'"><b>'+(row[1]?'Passed':'Requires Attention')+'</b><span>'+escape(row[0])+'</span><small>'+escape(row[2])+'</small></div>').join('')+'</div></div>';
  }
  function renderDialogBody(host, notice = '') {
    if (!host) return;
    const scope = currentScope(), user = authUser();
    const details = safeDiagnosticPayload();
    const failed = failedCount(), conflicts = conflictCount();
    const body = host.querySelector('[data-sync-body]');
    if (body) body.innerHTML='<div class="sync-status-banner '+statusTone()+'"><strong>'+escape(statusText())+'</strong><span>'+escape(errorMessage())+'</span></div><div class="sync-metric-grid"><div><small>Internet</small><b>'+escape(navigator.onLine?'Online':'Offline')+'</b></div><div><small>Authentication</small><b>'+escape(user&&!user.isAnonymous?'Authenticated':'Unavailable')+'</b></div><div><small>Firestore</small><b>'+escape(syncError?'Error':syncServerReady?'Confirmed':'Loading')+'</b></div><div><small>Realtime DB</small><b>'+escape(window.realtimeStatus||'Unknown')+'</b></div><div><small>Active writes</small><b>'+String(syncRunning?1:0)+'</b></div><div><small>Failed operations</small><b>'+String(failed)+'</b></div><div><small>Conflicts</small><b>'+String(conflicts)+'</b></div><div><small>Unacknowledged changes</small><b>'+String(details.unacknowledgedChanges)+'</b></div></div><dl class="sync-details-list"><div><dt>Company / Project</dt><dd>'+escape(scope.company)+' / '+escape(scope.project)+'</dd></div><div><dt>Last Firebase acknowledgement</dt><dd>'+escape(syncLastAck||'None this session')+'</dd></div><div><dt>Last confirmed server update</dt><dd>'+escape(syncServerReady?'Current listener snapshot confirmed':'Not confirmed')+'</dd></div><div><dt>Synchronization duration</dt><dd>'+escape(activeOperation?Math.round(Date.now()-activeOperation.started)+' ms':syncDiagnostics.at(-1)?.durationMs?syncDiagnostics.at(-1).durationMs+' ms':'Not active')+'</dd></div><div><dt>Error code</dt><dd>'+escape(errorCode())+'</dd></div><div><dt>Explanation</dt><dd>'+escape(errorMessage())+'</dd></div></dl>'+(notice?'<p class="sync-dialog-notice">'+escape(notice)+'</p>':'');
    const actions = host.querySelector('[data-sync-actions]');
    if (actions) actions.innerHTML='';
    addButton('Retry Synchronization', ()=>retrySynchronization().then(()=>renderDialogBody(host,'Listener synchronization recovered.')), 'secondary');
    addButton('Diagnose & Fix', ()=>diagnose(), 'secondary');
    addButton('Continue Working', ()=>host.close(), 'primary');
    addButton('Cancel Synchronization', ()=>{if(syncRunning){showActionError(new Error('The operation has already been submitted to Firebase. Its final status must be verified before retrying.'));return}diagnosticToken+=1;activeOperation=null;syncStatus();renderDialogBody(host,'Recovery activity cancelled. No Firebase record was modified.');}, 'secondary');
    addButton('Refresh from Firebase', ()=>refreshFromFirebase().then(()=>renderDialogBody(host,'Latest authorized Firebase data requested.')), 'secondary');
    if (conflicts) addButton('Resolve Conflicts', reviewConflicts, 'secondary');
    addButton('View Error Details', ()=>{const node=host.querySelector('[data-sync-error-details]');node.hidden=!node.hidden;node.textContent=JSON.stringify(safeDiagnosticPayload(),null,2)}, 'secondary');
    addButton('Copy Error Details', ()=>copyDiagnostics().then(()=>renderDialogBody(host,'Diagnostic details copied.')), 'secondary');
    addButton('Export Diagnostic Report', exportDiagnostics, 'secondary');
    addButton('Reconnect Firebase', ()=>reconnectFirebase().then(()=>renderDialogBody(host,'Firebase listeners recovered.')), 'secondary');
    const errorNode=host.querySelector('[data-sync-action-error]'); if (errorNode) errorNode.hidden=true;
  }
  function showSyncDetails() {
    if (document.getElementById('kindrichSyncRecoveryDialog')) return;
    dialog=document.createElement('dialog'); dialog.id='kindrichSyncRecoveryDialog'; dialog.className='kindrich-sync-dialog'; dialog.setAttribute('aria-labelledby','kindrichSyncRecoveryTitle');
    dialog.innerHTML='<div class="sync-dialog-header"><div><div class="eyebrow">Firebase synchronization</div><h3 id="kindrichSyncRecoveryTitle">Synchronization and recovery</h3><p class="sub">Recovery actions inspect listeners and confirmed data without replaying historical local operations.</p></div><button type="button" class="btn secondary" data-sync-close aria-label="Close synchronization dialog">×</button></div><div data-sync-body></div><pre data-sync-error-details hidden></pre><div data-sync-action-error class="sync-dialog-error" hidden></div><div data-sync-actions class="sync-dialog-actions"></div><div class="sync-dialog-footer"><span>Application data remains authoritative only after Firebase acknowledgement.</span><button type="button" class="btn secondary" data-sync-close>Close</button></div>';
    document.body.append(dialog);
    dialog.querySelectorAll('[data-sync-close]').forEach(button=>button.onclick=()=>dialog.close());
    dialog.onclose=()=>{dialog.remove();dialog=null};
    renderDialogBody(dialog);
    dialog.showModal();
  }
  window.showSyncDetails=showSyncDetails;
  const style=document.createElement('style');
  style.textContent='.kindrich-sync-dialog{width:min(920px,calc(100vw - 28px));max-height:min(90vh,850px);border:1px solid var(--line,#e4eaf1);border-radius:14px;padding:0;background:var(--card,#fff);color:var(--ink,#18283f);box-shadow:0 24px 70px rgba(14,35,62,.25)}.kindrich-sync-dialog::backdrop{background:rgba(13,30,52,.58);backdrop-filter:blur(3px)}.sync-dialog-header{display:flex;justify-content:space-between;gap:16px;padding:20px 22px;border-bottom:1px solid var(--line,#e4eaf1)}.sync-dialog-header h3{margin:5px 0}.sync-dialog-header .btn{font-size:20px;line-height:1;padding:6px 10px}.sync-dialog-body{padding:0}.sync-status-banner{display:flex;flex-direction:column;gap:4px;margin:18px 22px 12px;padding:12px 14px;border:1px solid #d5e0ea;border-radius:10px;background:#f7fafc}.sync-status-banner.success{border-color:#b8e3cc;background:#effaf4;color:#176b4d}.sync-status-banner.info{border-color:#bcd5f5;background:#f1f7ff;color:#205b9d}.sync-status-banner.error{border-color:#efc9cf;background:#fff3f3;color:#9e3341}.sync-metric-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:0 22px 14px}.sync-metric-grid div{padding:9px 10px;border:1px solid var(--line,#e4eaf1);border-radius:8px;background:var(--soft,#f7f9fb)}.sync-metric-grid small,.sync-details-list dt{display:block;color:var(--muted,#718096);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}.sync-metric-grid b{display:block;margin-top:4px;font-size:12px}.sync-details-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;margin:0;padding:0 22px 14px}.sync-details-list div{min-width:0}.sync-details-list dd{margin:3px 0 0;font-size:12px;overflow-wrap:anywhere}.sync-dialog-section{padding:0 22px 14px}.sync-dialog-section h4{margin:8px 0}.sync-dialog-actions{display:flex;gap:8px;flex-wrap:wrap;padding:14px 22px;border-top:1px solid var(--line,#e4eaf1)}.sync-dialog-actions .btn{font-size:12px;padding:8px 10px}.sync-dialog-footer{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:12px 22px;border-top:1px solid var(--line,#e4eaf1);color:var(--muted,#718096);font-size:11px}.sync-dialog-error{margin:0 22px 12px;padding:9px 11px;border-radius:8px;background:#fff1f1;color:#a33442;font-size:12px}.sync-dialog-notice{margin:0 22px 14px;padding:10px;border-radius:8px;background:#f1f7ff;color:#205b9d;font-size:12px}.sync-checklist{display:grid;gap:7px}.sync-check{display:grid;grid-template-columns:150px 180px 1fr;gap:9px;align-items:center;border:1px solid var(--line,#e4eaf1);border-radius:8px;padding:8px 10px;font-size:12px}.sync-check.pass b{color:#138060}.sync-check.attention b{color:#bd4553}.sync-check small{color:var(--muted,#718096);overflow-wrap:anywhere}.sync-conflict-table{overflow:auto;max-height:350px;border:1px solid var(--line,#e4eaf1)}.sync-conflict-table table{margin:0;min-width:850px}.sync-conflict-table code{white-space:pre-wrap;overflow-wrap:anywhere;font-size:10px}.kindrich-sync-dialog pre{margin:0 22px 14px;max-height:220px;overflow:auto;padding:10px;border:1px solid var(--line,#e4eaf1);border-radius:8px;background:#111827;color:#e5e7eb;font-size:10px;white-space:pre-wrap}@media(max-width:700px){.sync-metric-grid{grid-template-columns:repeat(2,minmax(0,1fr));padding:0 14px 12px}.sync-dialog-header,.sync-dialog-actions,.sync-dialog-footer,.sync-dialog-section{padding-left:14px;padding-right:14px}.sync-details-list{grid-template-columns:1fr;padding-left:14px;padding-right:14px}.sync-status-banner{margin-left:14px;margin-right:14px}.sync-dialog-error,.sync-dialog-notice,.kindrich-sync-dialog pre{margin-left:14px;margin-right:14px}.sync-check{grid-template-columns:1fr}.sync-dialog-footer{align-items:flex-start;flex-direction:column}}body.dark-mode .kindrich-sync-dialog{--card:#202630;--soft:#29313d;--line:#3d4654;--ink:#eff3f8;--muted:#b1bdca}.dark-mode .sync-dialog-header,.dark-mode .sync-dialog-actions,.dark-mode .sync-dialog-footer{border-color:#3d4654}.dark-mode .sync-status-banner{background:#29313d}.dark-mode .sync-status-banner.success{background:#19392f}.dark-mode .sync-status-banner.info{background:#1d3553}.dark-mode .sync-status-banner.error{background:#46252b}';
  document.head.appendChild(style);
})();
