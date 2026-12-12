/* Central deletion-request UX. Permanent deletion remains inside the trusted Firebase callable. */
(function () {
  'use strict';
  const text = value => String(value == null ? '' : value).trim();
  const escValue = value => typeof esc === 'function' ? esc(value) : text(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const parseTarget = button => { const [type, id] = text(button?.dataset.delete).split(':'); return { type, id }; };
  const rowLabel = (row, type) => text(row?.querySelector('td:nth-child(2)')?.textContent || row?.querySelector('td')?.textContent || type || 'Record');

  async function requestBulkDeleteSafe(type, ids, button) {
    const valid = [...new Set(ids.map(String))].filter(id => {
      const row = (db[deleteKey(type)] || []).find(item => String(item.id) === id && !item.deleted);
      return row && !(db.deleteRequests || []).some(request => sameDeleteRequest(request, type, id));
    });
    if (!valid.length) { alert('All selected records already have a pending deletion request.'); return; }
    const records = valid.map(id => (db[deleteKey(type)] || []).find(item => String(item.id) === id)).filter(Boolean);
    const amount = records.reduce((sum, row) => sum + num(row.amount ?? row.totalAmount ?? row.totalCost ?? 0), 0);
    if (!confirm(`Request deletion for ${valid.length} selected ${type} record(s)?${amount ? ` Total amount: ${money(amount)}` : ''}`)) return;
    const reason = prompt('Enter the reason for deletion. This will be recorded for administrator review:', '');
    if (reason === null || !reason.trim()) { alert('A deletion reason is required.'); return; }
    if (button) { button.disabled = true; button.dataset.originalText = button.textContent; button.textContent = 'Submitting Request...'; }
    const requests = valid.map(id => {
      const row = records.find(item => String(item.id) === id) || {};
      return { id: uid(), type, recordId: id, label: deleteLabel(type, id), requestedBy: currentUser().username, requestedAt: new Date().toISOString().slice(0, 19).replace('T', ' '), status: 'Pending', reason: reason.trim(), project: row.project ?? row.projectId ?? '', company: row.company ?? db.projects.find(project => String(project.id) === String(row.project ?? row.projectId))?.company ?? company, amount: num(row.amount ?? row.totalAmount ?? row.totalCost ?? 0) };
    });
    db.deleteRequests = db.deleteRequests || [];
    requests.forEach(request => db.deleteRequests.unshift(request));
    window.pendingEditUndo = { type: 'deleteRequest', requestIds: requests.map(request => request.id), label: `${requests.length} ${type} record(s)`, expires: Date.now() + 10000 };
    writeLog('Update', 'Delete Request', `Requested deletion for ${requests.length} ${type} record(s)`);
    try { await save(); notifySuccess(`${requests.length} deletion request(s) submitted successfully`); }
    catch (error) { const idsToRemove = new Set(requests.map(request => request.id)); db.deleteRequests = db.deleteRequests.filter(request => !idsToRemove.has(request.id)); if (button) { button.disabled = false; button.textContent = button.dataset.originalText || 'Request Bulk Deletion'; } alert('Deletion request was not confirmed: ' + (error?.message || error)); }
  }

  function bindTableSelection() {
    if (typeof page === 'undefined' || page !== 'detail') return;
    document.querySelectorAll('#records table').forEach(table => {
      const deleteButtons = [...table.querySelectorAll('[data-delete]')].filter(button => !button.closest('.category-row'));
      if (!deleteButtons.length || table.dataset.deletionSelectionBound === '1') return;
      // Items, purchases, and manpower already have specialized bulk workflows.
      // Do not add a second selection column or submit two competing requests.
      if (table.querySelector('[data-item-select],[data-purchase-select],[data-manpower-select]')) return;
      table.dataset.deletionSelectionBound = '1';
      const head = table.tHead?.rows[0], body = table.tBodies[0];
      if (!head || !body) return;
      head.insertAdjacentHTML('afterbegin', '<th class="deletion-select-column"><input type="checkbox" data-deletion-select-all aria-label="Select all visible records"></th>');
      deleteButtons.forEach(button => { const row = button.closest('tr'); if (!row) return; const target = parseTarget(button); row.dataset.deletionType = target.type; row.dataset.deletionId = target.id; row.insertAdjacentHTML('afterbegin', `<td class="deletion-select-column"><input type="checkbox" data-deletion-select="${escValue(target.id)}" aria-label="Select ${escValue(rowLabel(row, target.type))}"></td>`); });
      const toolbar = table.closest('.records-panel')?.querySelector('.toolbar') || table.parentElement?.previousElementSibling;
      if (!toolbar || toolbar.querySelector('[data-deletion-bulk-toolbar]')) return;
      const bulk = document.createElement('span'); bulk.className = 'toolbar deletion-bulk-toolbar'; bulk.dataset.deletionBulkToolbar = '1'; bulk.innerHTML = '<span class="sub" data-deletion-selected-count>0 selected</span><button type="button" class="btn secondary" data-deletion-clear hidden>Clear Selection</button><button type="button" class="btn danger" data-deletion-request-bulk hidden>Request Bulk Deletion</button>'; toolbar.appendChild(bulk);
      const checks = () => [...table.querySelectorAll('[data-deletion-select]')];
      const refresh = () => { const selected = checks().filter(check => check.checked), count = bulk.querySelector('[data-deletion-selected-count]'); if (count) count.textContent = `${selected.length} selected`; bulk.querySelector('[data-deletion-clear]').hidden = !selected.length; bulk.querySelector('[data-deletion-request-bulk]').hidden = !selected.length; };
      table.querySelector('[data-deletion-select-all]').onchange = event => { checks().forEach(check => { check.checked = event.target.checked; }); refresh(); };
      checks().forEach(check => check.onchange = refresh);
      bulk.querySelector('[data-deletion-clear]').onclick = () => { checks().forEach(check => { check.checked = false; }); table.querySelector('[data-deletion-select-all]').checked = false; refresh(); };
      bulk.querySelector('[data-deletion-request-bulk]').onclick = event => { const ids = checks().filter(check => check.checked).map(check => check.dataset.deletionSelect); const type = table.querySelector('[data-deletion-type]')?.dataset.deletionType || table.querySelector('tbody tr[data-deletion-type]')?.dataset.deletionType; if (type) requestBulkDeleteSafe(type, ids, event.currentTarget); else alert('Unable to determine the selected record type.'); };
      refresh();
    });
  }

  function bindAdminRequests() {
    if (typeof page === 'undefined' || page !== 'confirmation') return;
    const table = document.querySelector('#content .panel table'); if (!table || table.dataset.deletionAdminBound === '1') return;
    table.dataset.deletionAdminBound = '1';
    const pending = (db.deleteRequests || []).filter(request => request.status === 'Pending');
    const head = table.tHead?.rows[0], rows = [...table.tBodies[0]?.rows || []];
    if (!head) return;
    head.insertAdjacentHTML('afterbegin', '<th class="deletion-select-column">Select</th>');
    rows.forEach((row, index) => { const request = pending[index]; if (request && !row.querySelector('.empty')) row.insertAdjacentHTML('afterbegin', `<td class="deletion-select-column"><input type="checkbox" data-admin-deletion-select="${escValue(request.id)}" aria-label="Select deletion request"></td>`); });
    const toolbar = table.closest('.panel')?.querySelector('.toolbar'); if (!toolbar) return;
    const controls = document.createElement('span'); controls.className = 'toolbar deletion-admin-toolbar'; controls.innerHTML = '<span class="sub" data-admin-delete-count>0 selected</span><button type="button" class="btn secondary" data-admin-delete-clear hidden>Clear Selection</button><button type="button" class="btn danger" data-admin-delete-approve hidden>Approve Selected</button><button type="button" class="btn secondary" data-admin-delete-reject hidden>Reject Selected</button>'; toolbar.appendChild(controls);
    const checks = () => [...table.querySelectorAll('[data-admin-deletion-select]')], refresh = () => { const selected = checks().filter(check => check.checked); controls.querySelector('[data-admin-delete-count]').textContent = `${selected.length} selected`; controls.querySelector('[data-admin-delete-clear]').hidden = !selected.length; controls.querySelector('[data-admin-delete-approve]').hidden = !selected.length; controls.querySelector('[data-admin-delete-reject]').hidden = !selected.length; };
    checks().forEach(check => check.onchange = refresh);
    controls.querySelector('[data-admin-delete-clear]').onclick = () => { checks().forEach(check => { check.checked = false; }); refresh(); };
    controls.querySelector('[data-admin-delete-approve]').onclick = event => { const ids = checks().filter(check => check.checked).map(check => check.dataset.adminDeletionSelect); event.currentTarget.disabled = true; event.currentTarget.textContent = 'Processing...'; window.approveKindrichDelete(ids).finally(() => { event.currentTarget.disabled = false; }); };
    controls.querySelector('[data-admin-delete-reject]').onclick = async event => { const ids = new Set(checks().filter(check => check.checked).map(check => check.dataset.adminDeletionSelect)); if (!ids.size || !confirm(`Reject ${ids.size} selected deletion request(s)?`)) return; event.currentTarget.disabled = true; event.currentTarget.textContent = 'Rejecting...'; try { for (const request of db.deleteRequests.filter(item => ids.has(item.id) && item.status === 'Pending')) { request.status = 'Rejected'; request.confirmedBy = currentUser().username; request.confirmedAt = new Date().toISOString(); } await save(); notifySuccess('Deletion requests rejected'); } catch (error) { alert('Rejection was not confirmed: ' + (error?.message || error)); } finally { event.currentTarget.disabled = false; } };
    table.querySelectorAll('[data-confirm-delete]').forEach(button => { const requestId = button.dataset.confirmDelete; button.onclick = async () => { if (button.disabled) return; button.disabled = true; button.textContent = 'Deleting Record...'; try { await window.approveKindrichDelete([requestId]); } finally { button.disabled = false; } }; });
    refresh();
  }

  const originalRequestBulkDelete = typeof requestBulkDelete === 'function' ? requestBulkDelete : null;
  if (typeof requestDelete === 'function') requestDelete = async function (type, id, button) {
    const key = deleteKey(type), row = (db[key] || []).find(item => String(item.id) === String(id) && !item.deleted);
    if (!row) { alert('Record not found.'); return; }
    const label = deleteLabel(type, id);
    if (!confirm('Request delete for ' + label + '?')) return;
    const reason = prompt('Enter the reason for deletion. This will be recorded for administrator review:', '');
    if (reason === null || !reason.trim()) { alert('A deletion reason is required.'); return; }
    db.deleteRequests = db.deleteRequests || [];
    if (db.deleteRequests.some(request => sameDeleteRequest(request, type, id))) { alert('This data is already requested for deletion.'); return; }
    if (button) { button.disabled = true; button.dataset.originalText = button.textContent; button.textContent = 'Submitting Request...'; }
    const request = { id: uid(), type, recordId: id, label, reason: reason.trim(), requestedBy: currentUser().username, requestedAt: new Date().toISOString().slice(0, 19).replace('T', ' '), status: 'Pending', project: row.project ?? row.projectId ?? '', company: row.company ?? db.projects.find(project => String(project.id) === String(row.project ?? row.projectId))?.company ?? company, amount: num(row.amount ?? row.totalAmount ?? row.totalCost ?? 0) };
    db.deleteRequests.unshift(request); window.pendingEditUndo = { type: 'deleteRequest', requestIds: [request.id], label, expires: Date.now() + 10000 }; writeLog('Update', 'Delete Request', type + ': ' + label);
    try { await save(); notifySuccess('Deletion request submitted successfully'); }
    catch (error) { db.deleteRequests = db.deleteRequests.filter(item => item.id !== request.id); if (button) { button.disabled = false; button.textContent = button.dataset.originalText || 'Delete'; } alert('Deletion request was not confirmed: ' + (error?.message || error)); }
  };
  if (typeof requestBulkDelete === 'function') requestBulkDelete = (type, ids, button) => requestBulkDeleteSafe(type, ids, button);
  if (typeof bindActions === 'function') {
    const baseBindActions = bindActions;
    bindActions = function () {
      baseBindActions.apply(this, arguments);
      document.querySelectorAll('[data-delete]').forEach(button => {
        if (button.dataset.deletionBound === '1') return;
        button.dataset.deletionBound = '1';
        button.onclick = () => { const target = parseTarget(button); requestDelete(target.type, target.id, button); };
      });
    };
  }
  const baseRender = typeof render === 'function' ? render : null;
  if (baseRender) render = function () { const result = baseRender.apply(this, arguments); requestAnimationFrame(() => { bindTableSelection(); bindAdminRequests(); }); return result; };
  const style = document.createElement('style'); style.textContent = `.deletion-select-column{width:38px;text-align:center}.deletion-bulk-toolbar,.deletion-admin-toolbar{margin-left:auto;gap:6px}.deletion-bulk-toolbar [data-deletion-selected-count],.deletion-admin-toolbar [data-admin-delete-count]{white-space:nowrap}.deletion-bulk-toolbar button,.deletion-admin-toolbar button{padding:6px 9px;font-size:11px}`; document.head.appendChild(style);
  requestAnimationFrame(() => { bindTableSelection(); bindAdminRequests(); });
})();
