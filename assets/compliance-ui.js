/* Compact Document Compliance & Retention monitoring UI. */
(function () {
  'use strict';

  const projectState = new Map();
  let wrapped = false;
  let lastProject = '';
  let lastDetailHadMonitor = false;
  let observer;

  const text = value => String(value == null ? '' : value).trim();
  const lower = value => text(value).toLowerCase();
  const escValue = value => typeof esc === 'function' ? esc(value) : text(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const moneyValue = value => typeof money === 'function' ? money(value) : `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const currentProject = () => typeof project === 'function' ? project() : null;
  const projectKey = current => text(current?.id || current?.code || current?.name);
  const dataFor = current => window.kindrichProjectMonitoring?.complianceData?.(current) || { rows: [], states: [], applicable: [], complied: 0, pending: 0, percent: null };
  const retentionFor = current => window.kindrichProjectMonitoring?.retentionData?.(current) || { total: 0, collected: 0, outstanding: 0, expectedDate: '', days: null, status: 'Not Applicable', label: 'Not Applicable', tone: 'muted' };
  const dateKey = value => typeof window.kindrichProjectMonitoring?.normalizeDate === 'function' ? window.kindrichProjectMonitoring.normalizeDate(value) : (/^\d{4}-\d{2}-\d{2}/.test(text(value)) ? text(value).slice(0, 10) : '');
  const dateLabel = value => { const normalized = dateKey(value); if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return 'Not set'; const [year, month, day] = normalized.split('-'); return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(Number(year), Number(month) - 1, Number(day))); };
  const stateFor = current => { const id = projectKey(current); if (!projectState.has(id)) projectState.set(id, { expanded: false }); return projectState.get(id); };
  const badgeClass = value => /collected|scheduled|fully/i.test(value) ? 'success' : /upcoming|approaching|partial/i.test(value) ? 'warning' : /due|overdue/i.test(value) ? 'danger' : 'muted';
  const statusText = value => value === 'Collected' ? 'Fully Collected' : value;

  function rowStatus(row) {
    const status = lower(row.status);
    if (row.notApplicable === true || row.applicable === false || ['not applicable', 'n/a', 'na', 'not_applicable'].includes(status)) return { key: 'not-applicable', icon: 'bi-dash-circle', label: 'Not Applicable' };
    if (row.compliant === true || row.checked === true || ['completed', 'complied', 'approved'].includes(status)) return { key: 'complied', icon: 'bi-check-square-fill', label: 'Complied' };
    return { key: 'pending', icon: 'bi-square', label: 'Pending' };
  }

  function detailMarkup(current) {
    const data = dataFor(current), retention = retentionFor(current);
    const checklist = data.states.map(({ row }) => { const status = rowStatus(row); return `<li class="kindrich-simple-document ${status.key}"><i class="bi ${status.icon}" aria-hidden="true"></i><span>${escValue(row.documentName || 'Unnamed document')}</span></li>`; }).join('');
    const days = retention.status === 'Collected' || retention.total <= 0 ? '—' : retention.days == null ? '—' : retention.days < 0 ? `${Math.abs(retention.days)} day${Math.abs(retention.days) === 1 ? '' : 's'} overdue` : `${retention.days} day${retention.days === 1 ? '' : 's'}`;
    const retentionLabel = statusText(retention.label || retention.status || 'Not Applicable');
    return `<div class="kindrich-simple-details"><section class="kindrich-simple-checklist"><div class="kindrich-simple-section-head"><div><h4><i class="bi bi-file-earmark-check" aria-hidden="true"></i> Document Checklist</h4><span>${data.applicable.length ? `${data.complied}/${data.applicable.length} complied` : 'No required documents configured'}</span></div></div>${checklist ? `<ul>${checklist}</ul>` : '<div class="kindrich-simple-empty">No required documents configured.</div>'}</section><div class="kindrich-simple-divider" role="separator"></div><section class="kindrich-simple-retention"><div class="kindrich-simple-section-head"><div><h4><i class="bi bi-calendar-check" aria-hidden="true"></i> Retention Monitoring</h4><span class="kindrich-simple-status ${badgeClass(retentionLabel)}">${escValue(retentionLabel)}</span></div></div><div class="kindrich-simple-retention-grid"><div><small>Outstanding Retention</small><strong>${moneyValue(retention.outstanding)}</strong></div><div><small>Expected Collection</small><strong>${escValue(dateLabel(retention.expectedDate))}</strong></div><div class="kindrich-simple-days"><small>Days Remaining</small><strong>${escValue(days)}</strong></div><div><small>Status</small><strong class="kindrich-simple-status ${badgeClass(retentionLabel)}">${escValue(retentionLabel)}</strong></div></div></section></div>`;
  }

  function enhance(panel) {
    if (!panel || panel.dataset.kindrichSimpleMonitor === '1') return;
    const current = currentProject(); if (!current) return;
    const state = stateFor(current), header = panel.querySelector('.kindrich-monitor-header'), grid = panel.querySelector('.kindrich-monitor-grid');
    if (!header || !grid) return;
    panel.dataset.kindrichSimpleMonitor = '1';
    panel.classList.add('kindrich-simple-monitor');
    const titleBlock = header.firstElementChild;
    const toolbar = header.querySelector('.toolbar');
    titleBlock?.querySelector('.sub')?.remove();
    if (toolbar) toolbar.innerHTML = '';
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'btn secondary kindrich-monitor-toggle'; button.dataset.kindrichMonitorToggle = '1'; button.setAttribute('aria-controls', 'kindrichMonitorDetails');
    grid.id = 'kindrichMonitorDetails';
    toolbar?.appendChild(button);
    const setExpanded = open => {
      state.expanded = !!open;
      button.setAttribute('aria-expanded', String(state.expanded));
      button.innerHTML = `<i class="bi bi-chevron-${state.expanded ? 'up' : 'down'}" aria-hidden="true"></i> ${state.expanded ? 'Hide Details' : 'Show Details'}`;
      grid.classList.toggle('kindrich-simple-details-hidden', !state.expanded);
      grid.innerHTML = state.expanded ? detailMarkup(current) : '';
    };
    button.addEventListener('click', event => { event.stopPropagation(); setExpanded(!state.expanded); });
    titleBlock?.setAttribute('role', 'button'); titleBlock?.setAttribute('tabindex', '0');
    titleBlock?.addEventListener('click', () => setExpanded(!state.expanded));
    titleBlock?.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setExpanded(!state.expanded); } });
    setExpanded(state.expanded);
  }

  function scheduleEnhance() { const panel = document.getElementById('kindrichProjectMonitoring'); if (panel) enhance(panel); }

  function install() {
    if (wrapped || typeof detail !== 'function') return;
    wrapped = true;
    const baseDetail = detail;
    detail = function () {
      const before = document.getElementById('kindrichProjectMonitoring');
      const current = currentProject(), id = projectKey(current);
      if (!before || id !== lastProject || !lastDetailHadMonitor) projectState.set(id, { expanded: false });
      lastProject = id;
      const result = baseDetail.apply(this, arguments);
      lastDetailHadMonitor = !!document.getElementById('kindrichProjectMonitoring');
      scheduleEnhance();
      return result;
    };
    observer = new MutationObserver(mutations => {
      const panelChanged = mutations.some(mutation => [...(mutation.addedNodes || [])].some(node => node.nodeType === 1 && (node.matches?.('#kindrichProjectMonitoring') || node.querySelector?.('#kindrichProjectMonitoring'))));
      if (panelChanged) scheduleEnhance();
    });
    observer.observe(document.getElementById('content') || document.body, { childList: true, subtree: true });
    window.kindrichComplianceUi = { enhance: scheduleEnhance };
    scheduleEnhance();
  }

  const style = document.createElement('style');
  style.textContent = `.kindrich-simple-monitor{padding:10px;margin-top:10px}.kindrich-simple-monitor .kindrich-monitor-header{align-items:center}.kindrich-simple-monitor .kindrich-monitor-header h3{font-size:14px;margin:0}.kindrich-simple-monitor .kindrich-monitor-header .eyebrow{font-size:9px}.kindrich-simple-monitor .kindrich-monitor-header .toolbar{margin-left:auto}.kindrich-simple-monitor .kindrich-monitor-grid{display:block;margin-top:9px}.kindrich-simple-details-hidden{display:none!important}.kindrich-simple-details{display:block}.kindrich-simple-checklist,.kindrich-simple-retention{padding:8px 0}.kindrich-simple-section-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.kindrich-simple-section-head h4{font-size:12px;margin:0}.kindrich-simple-section-head h4 i{color:var(--blue,#4880ff);margin-right:4px}.kindrich-simple-section-head span{color:var(--muted);font-size:10px}.kindrich-simple-checklist ul{list-style:none;padding:0;margin:8px 0 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 16px}.kindrich-simple-document{display:flex;align-items:center;gap:7px;font-size:11px;min-width:0}.kindrich-simple-document i{font-size:15px;flex:0 0 auto}.kindrich-simple-document.complied i{color:#138060}.kindrich-simple-document.pending i{color:var(--muted)}.kindrich-simple-empty{color:var(--muted);font-size:10px;padding-top:7px}.kindrich-simple-divider{height:1px;background:var(--line);margin:2px 0}.kindrich-simple-retention-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:8px}.kindrich-simple-retention-grid>div{min-width:0}.kindrich-simple-retention-grid small{display:block;color:var(--muted);font-size:9px}.kindrich-simple-retention-grid strong{display:block;font-size:12px;margin-top:3px}.kindrich-simple-days strong{font-size:16px;color:var(--blue,#4880ff)}.kindrich-simple-status{font-weight:800}.kindrich-simple-status.success{color:#138060}.kindrich-simple-status.warning{color:#a86700}.kindrich-simple-status.danger{color:#bd4553}.kindrich-simple-status.muted{color:var(--muted)}@media(max-width:760px){.kindrich-simple-checklist ul{grid-template-columns:1fr}.kindrich-simple-retention-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(prefers-reduced-motion:no-preference){.kindrich-simple-details{animation:kindrich-simple-open .14s ease-out}@keyframes kindrich-simple-open{from{opacity:0}to{opacity:1}}}body.dark-mode .kindrich-simple-monitor{background:#202630;border-color:#46515f}body.dark-mode .kindrich-simple-divider{background:#46515f}`;
  document.head.appendChild(style);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true }); else setTimeout(install, 0);
})();
