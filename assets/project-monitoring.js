/* Project Details: document compliance and retention monitoring. */
(function () {
  'use strict';
  if (typeof db === 'undefined' || typeof project !== 'function') return;

  const text = value => String(value ?? '').trim();
  const lower = value => text(value).toLowerCase();
  const moneyValue = value => typeof money === 'function' ? money(value) : '₱' + Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const escValue = value => typeof esc === 'function' ? esc(value) : text(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const dateKey = value => {
    if (!value) return '';
    let date = null;
    try {
      if (typeof value?.toMillis === 'function') date = new Date(value.toMillis());
      else if (typeof value?.toDate === 'function') date = value.toDate();
      else if (typeof value?.seconds === 'number' || typeof value?._seconds === 'number' || typeof value?.seconds === 'string' || typeof value?._seconds === 'string') date = new Date(Number(value.seconds ?? value._seconds) * 1000);
      else if (value instanceof Date) date = value;
      else if (/^\d{4}-\d{2}-\d{2}/.test(text(value))) return text(value).slice(0, 10);
      else if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
        const numeric = Number(value);
        date = numeric > 100000000000 ? new Date(numeric) : numeric > 100000000 ? new Date(numeric * 1000) : null;
      } else date = new Date(text(value));
    } catch (_) { return ''; }
    if (!date || Number.isNaN(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    return values.year && values.month && values.day ? `${values.year}-${values.month}-${values.day}` : '';
  };
  const dateLabel = value => {
    const valueText = dateKey(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valueText)) return valueText || 'Not set';
    const [year, month, day] = valueText.split('-');
    return `${month}/${day}/${year}`;
  };
  const projectMatches = (record, current) => {
    const references = new Set([current?.id, current?.code, current?.name].map(text).filter(Boolean));
    return [record?.project, record?.projectId, record?.projectCode, record?.projectName].some(value => references.has(text(value)));
  };
  const isDeleted = record => record?.deleted === true || lower(record?.status) === 'deleted';

  function complianceRows(current) {
    const records = (Array.isArray(db.complianceDocuments) ? db.complianceDocuments : []).filter(record => projectMatches(record, current) && !isDeleted(record));
    const templates = Array.isArray(db.complianceDocumentTemplates) ? db.complianceDocumentTemplates : [];
    const rows = [], used = new Set();
    const isNotApplicable = record => record?.notApplicable === true || record?.applicable === false || ['not applicable', 'n/a', 'na', 'not_applicable'].includes(lower(record?.status));
    const findRecord = template => records.find(record =>
      !used.has(record.id) &&
      ((record.templateId && text(record.templateId) === text(template.id)) ||
       (!record.templateId && lower(record.documentName || record.name) === lower(template.name)))
    );
    templates.forEach(template => {
      const record = findRecord(template);
      if (record?.id) used.add(record.id);
      rows.push({ ...(record || {}), template, documentName: text(record?.documentName || record?.name || template.name), status: record?.status || 'Not Started', notApplicable: isNotApplicable(record || template) });
    });
    records.filter(record => !used.has(record.id)).forEach(record => rows.push({ ...record, documentName: text(record.documentName || record.name), status: record.status || (record.compliant ? 'Completed' : 'Not Started'), notApplicable: isNotApplicable(record) }));
    return rows;
  }

  function complianceState(row) {
    const status = lower(row.status);
    if (row.notApplicable) return { key: 'not-applicable', label: 'Not Applicable', icon: 'bi-dash-circle' };
    if (row.compliant === true || row.checked === true || row.isCompliant === true || ['completed', 'complied', 'approved'].includes(status)) return { key: 'complied', label: 'Complied', icon: 'bi-check-circle-fill' };
    const due = dateKey(row.dueDate || row.deadline || row.documentDueDate);
    const overdue = due && /^\d{4}-\d{2}-\d{2}$/.test(due) && calendarDaysFromToday(due) < 0;
    if (overdue || ['expired', 'overdue'].includes(status)) return { key: 'overdue', label: 'Overdue', icon: 'bi-exclamation-triangle-fill' };
    if (['under review', 'for review', 'submitted', 'ongoing'].includes(status)) return { key: 'review', label: 'For Review', icon: 'bi-clock-fill' };
    return { key: 'pending', label: 'Pending', icon: 'bi-circle' };
  }

  function todayManila() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }
  function calendarDaysFromToday(date) {
    const normalized = dateKey(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null;
    const [year, month, day] = normalized.split('-').map(Number);
    const [todayYear, todayMonth, todayDay] = todayManila().split('-').map(Number);
    return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(todayYear, todayMonth - 1, todayDay)) / 86400000);
  }
  function collectionRecords(current) {
    const sources = [db.retentionCollections, db.retentionRecords].filter(Array.isArray).flat();
    return sources.filter(record => projectMatches(record, current) && !isDeleted(record));
  }
  function retentionData(current) {
    const total = Math.max(0, num(current?.retentionAmount) || num(current?.budget) * num(current?.retentionPercent) / 100);
    const records = collectionRecords(current);
    const explicitCollected = current?.retentionCollectedAmount ?? current?.collectedRetentionAmount ?? current?.retentionCollectedValue;
    const recordCollected = records.reduce((sum, record) => sum + Math.max(0, num(record.collectedAmount ?? record.amountCollected ?? (['collected', 'paid', 'released'].includes(lower(record.status)) ? record.amount : 0))), 0);
    const collected = Math.min(total, explicitCollected !== undefined && explicitCollected !== '' ? Math.max(0, num(explicitCollected)) : current?.retentionCollected === true ? total : recordCollected);
    const outstanding = Math.max(0, total - collected);
    const expectedDateValue = current?.retentionDueDate || current?.expectedRetentionCollectionDate || current?.retentionCollectionDate || current?.retentionExpectedDate || records.find(record => dateKey(record.expectedDate || record.collectionDate || record.dueDate))?.expectedDate || records.find(record => dateKey(record.collectionDate || record.dueDate))?.collectionDate || records.find(record => dateKey(record.dueDate))?.dueDate;
    const actualDateValue = current?.retentionCollectedDate || current?.retentionCollectionDateActual || records.find(record => dateKey(record.collectedDate || record.collectionDateActual || record.date))?.collectedDate;
    const expectedDate = dateKey(expectedDateValue), actualDate = dateKey(actualDateValue);
    const days = expectedDate ? calendarDaysFromToday(expectedDate) : null;
    let status = 'Collection Date Not Set', tone = 'muted', label = status;
    if (total <= 0) { status = 'Not Applicable'; label = status; }
    else if (outstanding <= 0) { status = 'Collected'; label = status; tone = 'success'; }
    else if (collected > 0) { status = 'Partially Collected'; label = status; tone = 'warning'; }
    else if (days === null) { status = 'Collection Date Not Set'; label = status; }
    else if (days > 30) { status = 'Scheduled'; label = status; tone = 'success'; }
    else if (days >= 16) { status = 'Upcoming'; label = status; tone = 'info'; }
    else if (days >= 8) { status = 'Approaching'; label = status; tone = 'warning'; }
    else if (days >= 1) { status = 'Due Soon'; label = status; tone = 'danger'; }
    else if (days === 0) { status = 'Due Today'; label = status; tone = 'danger'; }
    else { status = 'Overdue'; label = `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`; tone = 'danger'; }
    const countdown = outstanding <= 0 ? 'Collected' : days === null ? 'Collection date not set' : days > 0 ? `${days} day${days === 1 ? '' : 's'} remaining` : days === 0 ? 'Due today' : `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
    const retentionDocuments = complianceRows(current).filter(row => row.retentionRequired === true || row.requiredForRetention === true || row.retentionReleaseRequired === true || ['retention', 'retention release'].includes(lower(row.category || row.type)));
    const ready = retentionDocuments.length === 0 || retentionDocuments.every(row => complianceState(row).key === 'complied' || complianceState(row).key === 'not-applicable');
    return { total, collected, outstanding, expectedDate, actualDate, days, status, label, tone, countdown, progress: total ? Math.min(100, Math.round(collected / total * 100)) : 0, retentionDocuments, ready };
  }

  function complianceData(current) {
    const rows = complianceRows(current), applicable = rows.filter(row => !row.notApplicable), states = rows.map(row => ({ row, state: complianceState(row) }));
    const complied = applicable.filter(row => complianceState(row).key === 'complied').length;
    const pending = applicable.length - complied;
    const percent = applicable.length ? Math.round(complied / applicable.length * 100) : null;
    const lastUpdated = rows.map(row => dateKey(row.updatedAt || row.complianceDate || row.date || row.createdAt)).filter(Boolean).sort().at(-1) || '';
    return { rows, states, applicable, complied, pending, percent, lastUpdated, status: percent === null ? 'Not Configured' : percent === 100 ? 'Fully Complied' : percent > 0 ? 'Partially Complied' : 'Not Yet Complied' };
  }

  function panelMarkup(current) {
    const compliance = complianceData(current), retention = retentionData(current);
    const statusBadge = (label, tone) => `<span class="kindrich-monitor-badge ${tone}" role="status">${escValue(label)}</span>`;
    const checklist = compliance.states.map(({ row, state }) => `<li class="kindrich-compliance-item ${state.key}"><span class="kindrich-compliance-icon" aria-label="${escValue(state.label)}"><i class="bi ${state.icon}" aria-hidden="true"></i></span><span class="kindrich-compliance-name">${escValue(row.documentName || 'Unnamed document')}<small>${escValue(state.label)}${row.complianceDate || row.date ? ' · ' + escValue(dateLabel(row.complianceDate || row.date)) : ''}${row.remarks ? ' · ' + escValue(row.remarks) : ''}</small></span>${row.attachmentUrl || row.fileUrl || row.attachment || (Array.isArray(row.attachments) && row.attachments.length) ? '<i class="bi bi-paperclip kindrich-attachment" aria-label="Attachment available"></i>' : ''}</li>`).join('');
    const retentionDocs = retention.retentionDocuments.map(row => { const state = complianceState(row); return `<li class="kindrich-retention-doc ${state.key}"><i class="bi ${state.icon}" aria-hidden="true"></i>${escValue(row.documentName || 'Retention document')} <small>${escValue(state.label)}</small></li>`; }).join('');
    const retentionMessage = retention.status === 'Collected' ? 'Retention has been fully collected.' : retention.status === 'Partially Collected' ? `Retention has been partially collected; ${moneyValue(retention.outstanding)} remains outstanding.` : retention.status === 'Not Applicable' ? 'No retention is applicable to this project.' : retention.expectedDate ? `Retention collection is ${retention.days < 0 ? 'overdue' : retention.days === 0 ? 'due today' : 'expected'} ${retention.days > 0 ? 'in ' + retention.countdown : retention.days < 0 ? 'by ' + Math.abs(retention.days) + ' day(s)' : ''}.` : 'Expected retention collection date has not been configured.';
    return `<section id="kindrichProjectMonitoring" class="panel kindrich-project-monitoring" aria-label="Project compliance and retention monitoring"><div class="kindrich-monitor-header"><div><div class="eyebrow">Project monitoring</div><h3>Document Compliance &amp; Retention</h3><p class="sub">Live indicators from the selected project records.</p></div><div class="toolbar"><button class="btn secondary" type="button" data-kindrich-view-documents><i class="bi bi-file-earmark-check" aria-hidden="true"></i> View Document Compliance</button><button class="btn secondary" type="button" data-kindrich-toggle-documents aria-expanded="false"><i class="bi bi-list-check" aria-hidden="true"></i> Show Checklist</button></div></div><div class="kindrich-monitor-grid"><article class="kindrich-monitor-card kindrich-compliance-monitor"><div class="kindrich-monitor-card-head"><div><h4>Document Compliance</h4><span class="sub">${compliance.applicable.length ? `${compliance.complied} of ${compliance.applicable.length} applicable documents complied` : 'No required documents configured'}</span></div>${statusBadge(compliance.status, compliance.status === 'Fully Complied' ? 'success' : compliance.status === 'Not Configured' ? 'muted' : compliance.status === 'Not Yet Complied' ? 'danger' : 'warning')}</div><div class="kindrich-compliance-kpis"><div><b>${compliance.applicable.length}</b><span>Required</span></div><div><b>${compliance.complied}</b><span>Complied</span></div><div><b>${compliance.pending}</b><span>Pending</span></div><div><b>${compliance.percent === null ? '—' : compliance.percent + '%'}</b><span>Progress</span></div></div><div class="kindrich-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${compliance.percent ?? 0}" aria-label="Document compliance progress"><span style="width:${compliance.percent ?? 0}%"></span></div><div class="kindrich-monitor-meta">${compliance.lastUpdated ? 'Last updated ' + escValue(dateLabel(compliance.lastUpdated)) : 'No compliance update recorded'}</div><div class="kindrich-checklist" hidden><ul>${checklist || '<li class="kindrich-empty">No project-specific checklist records.</li>'}</ul></div></article><article class="kindrich-monitor-card kindrich-retention-monitor"><div class="kindrich-monitor-card-head"><div><h4>Retention Collection</h4><span class="sub">${escValue(retentionMessage)}</span></div>${statusBadge(retention.label, retention.tone)}</div><div class="kindrich-retention-amounts"><div><span>Contract Amount</span><b>${moneyValue(current.budget)}</b></div><div><span>Total Retention</span><b>${moneyValue(retention.total)}</b></div><div><span>Collected</span><b class="positive">${moneyValue(retention.collected)}</b></div><div><span>Outstanding</span><b class="${retention.outstanding ? 'negative' : 'positive'}">${moneyValue(retention.outstanding)}</b></div></div><div class="kindrich-retention-progress"><span><i style="width:${retention.progress}%"></i></span><b>${retention.progress}% collected</b></div><dl class="kindrich-retention-details"><div><dt>Project completion</dt><dd>${escValue(dateLabel(current.end || current.completionDate || current.completedDate))}</dd></div><div><dt>Expected collection</dt><dd>${escValue(dateLabel(retention.expectedDate))}${retention.expectedDate ? ' <small>(configured)</small>' : ''}</dd></div><div><dt>Actual collection</dt><dd>${escValue(dateLabel(retention.actualDate))}</dd></div><div><dt>Countdown</dt><dd class="${retention.tone}">${escValue(retention.countdown)}</dd></div></dl>${retention.retentionDocuments.length ? `<div class="kindrich-retention-readiness"><strong>Retention-release documents</strong>${retention.ready ? statusBadge('Ready', 'success') : statusBadge('Missing required documents', 'warning')}<ul>${retentionDocs}</ul></div>` : ''}</article></div></section>`;
  }

  function bind(panel, current) {
    panel.querySelector('[data-kindrich-toggle-documents]')?.addEventListener('click', event => { const list = panel.querySelector('.kindrich-checklist'); const open = list?.hasAttribute('hidden'); if (!list) return; if (open) list.removeAttribute('hidden'); else list.setAttribute('hidden', ''); event.currentTarget.setAttribute('aria-expanded', String(open)); event.currentTarget.innerHTML = open ? '<i class="bi bi-chevron-up" aria-hidden="true"></i> Hide Checklist' : '<i class="bi bi-list-check" aria-hidden="true"></i> Show Checklist'; });
    panel.querySelector('[data-kindrich-view-documents]')?.addEventListener('click', () => { if (typeof page !== 'undefined') page = 'detail'; if (typeof tab !== 'undefined') tab = 'documents'; if (typeof detail === 'function') detail(); });
  }

  let lastKey = '';
  function renderSafe(force = false) {
    if (typeof page === 'undefined' || page !== 'detail' || typeof project !== 'function') return;
    const current = project(), summary = document.querySelector('.project-summary');
    if (!current || !summary) { document.getElementById('kindrichProjectMonitoring')?.remove(); lastKey = ''; return; }
    const compliance = complianceData(current), retention = retentionData(current), key = JSON.stringify([current.id, compliance.states.map(item => [item.row.id, item.state.key, item.row.complianceDate, item.row.remarks]), retention.total, retention.collected, retention.expectedDate, retention.status, retention.days]);
    const shouldShow = retention.total > 0 || Boolean(retention.expectedDate) || retention.collected > 0 || compliance.complied > 0;
    // Older releases added separate compliance/retention overlays. Remove
    // those legacy nodes so projects never receive duplicate or mis-sized
    // monitoring sections when the active project changes.
    document.querySelectorAll('.kindrich-monitor-row,.kindrich-retention-summary,.project-compliance-inline,#kindrichCheckedComplianceSummary').forEach(node => node.remove());
    if (!shouldShow) { document.getElementById('kindrichProjectMonitoring')?.remove(); lastKey = ''; return; }
    let panel = document.getElementById('kindrichProjectMonitoring');
    if (!panel) { panel = document.createElement('div'); panel.innerHTML = panelMarkup(current); panel = panel.firstElementChild; summary.insertAdjacentElement('afterend', panel); bind(panel, current); }
    if (force || key !== lastKey) { const wasOpen = panel.querySelector('.kindrich-checklist') && !panel.querySelector('.kindrich-checklist').hasAttribute('hidden'); panel.outerHTML = panelMarkup(current); panel = document.getElementById('kindrichProjectMonitoring'); bind(panel, current); if (wasOpen) { panel.querySelector('.kindrich-checklist')?.removeAttribute('hidden'); panel.querySelector('[data-kindrich-toggle-documents]')?.setAttribute('aria-expanded', 'true'); } lastKey = key; }
  }
  let lastRenderErrorKey = '';
  function render(force = false) {
    try { return renderSafe(force); }
    catch (error) {
      const key = `${project()?.id || 'none'}:${error?.message || error}`;
      if (key !== lastRenderErrorKey) { lastRenderErrorKey = key; console.error('Project monitoring render failed', error); }
      return undefined;
    }
  }
  function install() {
    const baseDetail = detail;
    detail = function () { const result = baseDetail.apply(this, arguments); requestAnimationFrame(() => render(true)); return result; };
    const baseApply = typeof applyFirebaseWorkspace === 'function' ? applyFirebaseWorkspace : null;
    if (baseApply) applyFirebaseWorkspace = function () { const result = baseApply.apply(this, arguments); requestAnimationFrame(() => render()); return result; };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) render(true); });
    setInterval(() => render(), 60000);
    window.addEventListener('focus', () => render(true));
    window.kindrichProjectMonitoring = { render, complianceData, retentionData, calendarDaysFromToday, normalizeDate: dateKey, formatDate: dateLabel };
    requestAnimationFrame(() => render(true));
  }
  const style = document.createElement('style');
  style.textContent = `.kindrich-project-monitoring{margin-top:10px;padding:12px;max-width:100%;overflow:hidden}.kindrich-monitor-header{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.kindrich-monitor-header h3{margin:2px 0;font-size:15px}.kindrich-monitor-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(300px,.85fr);gap:8px;margin-top:10px}.kindrich-monitor-card{border:1px solid var(--line);background:var(--surface,#fff);border-radius:9px;padding:10px;min-width:0}.kindrich-monitor-card-head{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.kindrich-monitor-card h4{margin:0 0 2px;font-size:13px}.kindrich-monitor-badge{display:inline-flex;align-items:center;white-space:nowrap;border-radius:999px;padding:3px 7px;font-size:9px;font-weight:800;border:1px solid currentColor}.kindrich-monitor-badge.success{color:#138060;background:#e6f5ec}.kindrich-monitor-badge.info{color:#2864b5;background:#eaf3ff}.kindrich-monitor-badge.warning{color:#a86700;background:#fff5d9}.kindrich-monitor-badge.danger{color:#bd4553;background:#fff1f1}.kindrich-monitor-badge.muted{color:var(--muted);background:var(--surface-2,#f5f7fa)}.kindrich-compliance-kpis,.kindrich-retention-amounts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:9px}.kindrich-compliance-kpis div,.kindrich-retention-amounts div{border:1px solid var(--line);border-radius:7px;padding:6px;min-width:0}.kindrich-compliance-kpis b,.kindrich-retention-amounts b{display:block;font-size:13px}.kindrich-compliance-kpis span,.kindrich-retention-amounts span,.kindrich-retention-details dt{display:block;color:var(--muted);font-size:9px}.kindrich-progress,.kindrich-retention-progress{display:flex;align-items:center;gap:7px;margin-top:9px}.kindrich-progress{height:7px;background:var(--surface-2,#eef2f6);border-radius:8px;overflow:hidden}.kindrich-progress span,.kindrich-retention-progress i{display:block;height:100%;background:#2e8bce;border-radius:8px}.kindrich-retention-progress span{display:block;flex:1;height:7px;background:var(--surface-2,#eef2f6);border-radius:8px;overflow:hidden}.kindrich-retention-progress i{background:#e09b18}.kindrich-retention-progress b{font-size:9px;white-space:nowrap}.kindrich-monitor-meta{margin-top:6px;color:var(--muted);font-size:9px}.kindrich-checklist{margin-top:8px;border-top:1px solid var(--line);padding-top:7px}.kindrich-checklist ul,.kindrich-retention-readiness ul{list-style:none;padding:0;margin:0;display:grid;gap:4px;max-height:190px;overflow:auto}.kindrich-compliance-item,.kindrich-retention-doc{display:flex;align-items:flex-start;gap:6px;font-size:10px;padding:4px 0}.kindrich-compliance-icon{width:15px;text-align:center}.kindrich-compliance-item.complied .kindrich-compliance-icon{color:#138060}.kindrich-compliance-item.pending .kindrich-compliance-icon{color:var(--muted)}.kindrich-compliance-item.review .kindrich-compliance-icon{color:#a86700}.kindrich-compliance-item.overdue .kindrich-compliance-icon{color:#bd4553}.kindrich-compliance-item.not-applicable .kindrich-compliance-icon{color:var(--muted)}.kindrich-compliance-name{min-width:0;flex:1}.kindrich-compliance-name small,.kindrich-retention-doc small{display:block;color:var(--muted);font-size:9px}.kindrich-attachment{color:#2864b5}.kindrich-retention-details{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:9px 0 0}.kindrich-retention-details div{border-top:1px solid var(--line);padding-top:6px}.kindrich-retention-details dd{margin:2px 0 0;font-size:10px;font-weight:700}.kindrich-retention-details dd.success{color:#138060}.kindrich-retention-details dd.info{color:#2864b5}.kindrich-retention-details dd.warning{color:#a86700}.kindrich-retention-details dd.danger{color:#bd4553}.kindrich-retention-readiness{border-top:1px solid var(--line);margin-top:8px;padding-top:7px;font-size:10px}.kindrich-retention-readiness>strong{margin-right:6px}.kindrich-empty{color:var(--muted);font-size:10px;padding:4px 0}@media(max-width:900px){.kindrich-monitor-grid{grid-template-columns:1fr}}@media(max-width:650px){.kindrich-monitor-header{display:block}.kindrich-monitor-header .toolbar{margin-top:8px}.kindrich-compliance-kpis,.kindrich-retention-amounts{grid-template-columns:repeat(2,minmax(0,1fr))}.kindrich-retention-details{grid-template-columns:1fr}.kindrich-monitor-card{padding:9px}}body.dark-mode .kindrich-monitor-card{background:#202630;border-color:#46515f;color:#e3e8ee}body.dark-mode .kindrich-monitor-badge.success{background:#173d31}body.dark-mode .kindrich-monitor-badge.info{background:#1c3555}body.dark-mode .kindrich-monitor-badge.warning{background:#4a3712}body.dark-mode .kindrich-monitor-badge.danger{background:#4b252c}body.dark-mode .kindrich-monitor-badge.muted{background:#2c3541}`;
  document.head.appendChild(style);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true }); else install();
})();
