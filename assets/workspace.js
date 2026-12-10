/* Presentation for the existing Kindrich routes. The renderers own data, permissions and writes. */
(() => {
  'use strict';
  const content = document.getElementById('content');
  const nav = document.getElementById('nav');
  const modal = document.getElementById('modal');
  // The public supplier contact route renders a standalone address card.
  if (!content || !nav || !modal) return;
  const byId = id => document.getElementById(id);
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const icon = name => {
    const node = el('i', undefined, 'bi bi-' + name);
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const navItem = key => nav.querySelector('[data-nav="' + key + '"]');
  const go = key => {
    if (!canNav(key)) return;
    document.querySelectorAll('.kr-popover[open]').forEach(menu => menu.open = false);
    navItem(key)?.click();
  };

  function updateHeader() {
    if (!loggedIn || !content.isConnected) return;
    const crumbs = byId('krCrumbs');
    const detailPage = page === 'detail';
    const entries = [];
    if (page !== 'dashboard' && navItem('dashboard')) entries.push(['Dashboard', 'dashboard']);
    if (detailPage && navItem('projects')) entries.push(['Projects', 'projects']);
    entries.push([detailPage ? (project()?.code || project()?.name || 'Project') : byId('heading').textContent]);
    const activeTab = detailPage && content.querySelector('.tabs .tab.active');
    if (activeTab) {
      const name = [...activeTab.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent.trim()).join(' ').trim();
      if (name) entries.push([name]);
    }
    const signature = JSON.stringify(entries);
    if (crumbs.dataset.route !== signature) {
      crumbs.dataset.route = signature;
      crumbs.replaceChildren();
      entries.forEach(([name, key], index) => {
        if (index) crumbs.append(icon('chevron-right'));
        const link = el(key ? 'button' : 'span', name);
        if (key) link.onclick = () => go(key);
        else if (index === entries.length-1) link.setAttribute('aria-current', 'page');
        crumbs.append(link);
      });
    }
    byId('krUser').textContent = currentUser().username;
    byId('krRole').textContent = currentRole().name;
    nav.querySelectorAll('[data-nav]').forEach(button => {
      const label = navDefs.find(([key]) => key === button.dataset.nav)?.[1];
      if (label) button.title = label;
      if (button.classList.contains('active')) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    updateNotifications();
  }

  function requestCounts() {
    return [['approval','Pending approvals'], ['confirmation','Deletion requests']]
      .filter(([key]) => canNav(key) && navItem(key))
      .map(([key,label]) => [key,label,navItem(key).querySelector('.nav-badge')?.textContent || '0']);
  }
  function requestButton([key,label,count]) {
    const button = el('button', undefined, 'kr-notice-row');
    button.type = 'button';
    button.append(el('span', label), el('b', count));
    button.onclick = () => go(key);
    return button;
  }
  function updateNotifications() {
    if (!nav.isConnected) return;
    const items = requestCounts();
    byId('krNotifications').hidden = !items.length;
    byId('krNoticeDot').hidden = !items.some(item => parseInt(item[2],10) > 0);
    [byId('krNoticeList'),byId('krDashboardQueue')].filter(Boolean).forEach(list => {
      const signature = JSON.stringify(items);
      if (list.dataset.counts === signature) return;
      list.replaceChildren(...items.map(requestButton));
      list.dataset.counts = signature;
    });
  }
  document.addEventListener('click', e => {
    document.querySelectorAll('.kr-popover[open]').forEach(menu => {
      if (!menu.contains(e.target)) menu.open = false;
    });
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const menu = document.querySelector('.kr-popover[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  new MutationObserver(updateNotifications).observe(nav,{subtree:true,childList:true,characterData:true});

  byId('krPasswordToggle').onclick = e => {
    const field = byId('loginPassword');
    const visible = field.type === 'password';
    field.type = visible ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-pressed', String(visible));
    e.currentTarget.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    e.currentTarget.replaceChildren(icon(visible ? 'eye-slash' : 'eye'));
  };
  byId('krResetPassword').onclick = async e => {
    const button = e.currentTarget;
    const identifier = byId('loginUsername');
    const status = byId('krRecoveryStatus');
    status.hidden = false;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier.value.trim())) {
      status.textContent = 'Enter your account email above to request a password reset.';
      identifier.focus();
      return;
    }
    button.disabled = true;
    try {
      if (!window.firebaseResetPassword) throw new Error();
      await window.firebaseResetPassword(identifier.value.trim());
      status.textContent = 'If this email has an account, check your inbox for a reset link.';
    } catch {
      status.textContent = 'Password recovery is unavailable. Please try again later.';
    } finally { button.disabled = false; }
  };

  const metricIcons = [
    [/contract value|project budget/i,'briefcase'], [/uncollected/i,'hourglass-split'],
    [/profit/i,'graph-up-arrow'], [/remaining/i,'wallet2'], [/retention/i,'shield-check'],
    [/payed|collected/i,'cash-coin'], [/cost|expense/i,'receipt']
  ];
  function decorateMetrics() {
    content.querySelectorAll('.dashboard-summary .card label:not([data-kr-icon])').forEach(label => {
      const glyph = metricIcons.find(([match]) => match.test(label.textContent))?.[1] || 'currency-exchange';
      label.dataset.krIcon = glyph;
      label.prepend(icon(glyph));
    });
  }

  // List dated transactions from allowed project tabs, using the same deletion filter as their tables.
  function dashboardActivity() {
    const summary = content.querySelector('.dashboard-summary');
    if (page !== 'dashboard' || !summary || byId('krDashboardOperations')) return;
    const block = el('section', undefined, 'kr-operations');
    block.id = 'krDashboardOperations';
    const listPanel = el('section', undefined, 'panel');
    listPanel.append(el('h3','Recent project activity'));
    const types = [['purchases','Purchase'],['expenses','Expense'],['manpower','Manpower entry'],['payed','Payment']];
    const rows = [];
    if (canNav('projects')) {
      for (const p of projects()) {
        for (const [type,label] of types.filter(([type]) => canTab(type))) {
          for (const record of linked(type,p.id)) {
            const date = String(record.createdAt || record.date || '');
            if (date && Number.isFinite(Date.parse(date))) rows.push({date,name:p.name || p.code,label});
          }
        }
      }
    }
    rows.sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
    if (rows.length) {
      const list = el('ul');
      rows.slice(0,5).forEach(row => {
        const item = el('li');
        item.append(icon('clock-history'),el('span',row.label + ' · ' + row.name),el('time',row.date.slice(0,10)));
        list.append(item);
      });
      listPanel.append(list);
    } else listPanel.append(el('p','No dated project activity available.','sub'));
    block.append(listPanel);
    if (requestCounts().length) {
      const queue = el('section',undefined,'panel');
      const buttons = el('div');
      buttons.id = 'krDashboardQueue';
      queue.append(el('h3','Pending requests'),buttons);
      block.append(queue);
    }
    content.append(block);
    updateNotifications();
  }
  let foldedProject = '';
  let lastActiveTab;
  function revealActiveTab() {
    const active = content.querySelector('.tabs .tab.active');
    if (!active || active === lastActiveTab) return;
    lastActiveTab = active;
    const strip = active.closest('.tabs');
    const bounds = strip.getBoundingClientRect();
    const tabBounds = active.getBoundingClientRect();
    if (tabBounds.right > bounds.right) strip.scrollLeft += tabBounds.right - bounds.right + 6;
    else if (tabBounds.left < bounds.left) strip.scrollLeft += tabBounds.left - bounds.left - 6;
  }
  function decorateBreakdown() {
    const panel = content.querySelector('.detail-summary-right');
    const head = panel?.querySelector('.summary-column-heading');
    if (!head || head.querySelector('.kr-breakdown-toggle')) return;
    const button = el('button',undefined,'btn secondary kr-breakdown-toggle');
    button.type = 'button';
    const cards = panel.querySelector('.cards');
    if (!cards) return;
    cards.id = 'krCostCards';
    button.setAttribute('aria-controls',cards.id);
    const paint = () => {
      const folded = foldedProject === String(projectId);
      panel.classList.toggle('kr-folded',folded);
      button.setAttribute('aria-expanded',String(!folded));
      button.setAttribute('aria-label',folded ? 'Expand cost breakdown' : 'Collapse cost breakdown');
      button.title = button.getAttribute('aria-label');
      button.replaceChildren(icon(folded ? 'chevron-down' : 'chevron-up'));
    };
    button.onclick = () => { foldedProject = foldedProject === String(projectId) ? '' : String(projectId); paint(); };
    head.append(button);
    paint();
  }

  const numericHeader = /\b(qty|quantity|cost|price|amount|budget|total|balance|paid|payed|profit|rate|days|markup|difference|salary|actual delivered)\b/i;
  const filters = new WeakMap();
  function filterGrid(table, controls) {
    const term = controls.search.value.toLocaleLowerCase().trim();
    const status = controls.status.value;
    const statusIndex = [...table.tHead.rows[0].cells].findIndex(th => th.textContent.trim().toLowerCase() === 'status');
    let count = 0, group, groupMatches = 0;
    const finishGroup = () => group?.classList.toggle('kr-filtered',Boolean(term || status) && groupMatches === 0);
    for (const row of table.tBodies[0]?.rows || []) {
      if (row.cells.length === 1 && row.cells[0].colSpan > 1) {
        if (!row.matches('tr[class*="group"],.category-row')) continue;
        finishGroup();
        group = row;
        groupMatches = 0;
        continue;
      }
      const matches = (!term || (row.textContent+' '+(group?.textContent || '')).toLocaleLowerCase().includes(term)) &&
        (!status || row.cells[statusIndex]?.textContent.trim() === status);
      row.classList.toggle('kr-filtered', !matches);
      if (matches) { count++; groupMatches++; }
    }
    finishGroup();
    controls.output.textContent = term || status ? (count ? count+' matching rows' : 'No matching rows') : '';
  }
  function decorateTable(table) {
    if (!table.tHead?.rows.length || !table.tBodies.length) return;
    const headers = [...table.tHead.rows[0].cells];
    // Multi-level and merged headers keep their own alignment and grouping.
    if (table.tHead.rows.length !== 1 || headers.some(cell => cell.colSpan > 1)) return;
    const numeric = headers.map(th => numericHeader.test(th.textContent) && !/date|name|by|status/i.test(th.textContent));
    const actions = headers.findIndex(th => /^actions?$/i.test(th.textContent.trim()));
    const statusCol = headers.findIndex(th => /^status$/i.test(th.textContent.trim()));
    const mark = row => {
      if (row.cells.length !== headers.length) return;
      [...row.cells].forEach((cell,col) => {
        cell.classList.toggle('kr-number',numeric[col]);
        cell.classList.toggle('kr-fixed-actions',col === actions && col === headers.length-1);
        if (cell.tagName === 'TD' && col === statusCol && !cell.childElementCount && cell.textContent.trim()) {
          cell.replaceChildren(el('span',cell.textContent.trim(),'pill'));
        }
      });
    };
    mark(table.tHead.rows[0]);
    for (const row of table.tBodies[0].rows) mark(row);
    const box = table.closest('.scroll');
    if (!box || !content.contains(box) || table.closest('#projectCards') || table.querySelector('tbody input:not([type=checkbox]),tbody select,tbody textarea')) return;
    // Some renderers keep the scroll container and replace just the table.
    const oldBar = box.previousElementSibling;
    if (oldBar?.classList.contains('kr-grid-tools') && oldBar !== filters.get(table)?.bar) oldBar.remove();
    const panel = box.closest('.panel,section') || box.parentElement;
    if (panel.querySelector('input[placeholder*="earch"]:not(.kr-grid-search),input[type=search]:not(.kr-grid-search)')) return;
    let controls = filters.get(table);
    if (!controls && table.tBodies[0].rows.length && !table.querySelector('td.empty')) {
      const bar = el('div',undefined,'kr-grid-tools');
      const search = el('input',undefined,'field kr-grid-search');
      search.type = 'search'; search.placeholder = 'Find in this table'; search.setAttribute('aria-label',search.placeholder);
      const status = el('select',undefined,'field');
      status.setAttribute('aria-label','Filter table by status');
      const output = el('output'); output.setAttribute('aria-live','polite');
      bar.append(search,status,output);
      box.before(bar);
      controls = {search,status,output,bar};
      filters.set(table,controls);
      search.oninput = status.onchange = () => filterGrid(table,controls);
    }
    if (controls) {
      const index = headers.findIndex(th => /^status$/i.test(th.textContent.trim()));
      const statuses = index < 0 ? [] : [...new Set([...table.tBodies[0].rows].map(row=>row.cells[index]?.textContent.trim()).filter(Boolean))].sort();
      const key = JSON.stringify(statuses);
      if (controls.status.dataset.options !== key) {
        const old = controls.status.value;
        controls.status.replaceChildren(new Option('All statuses',''),...statuses.map(value=>new Option(value,value)));
        controls.status.value = statuses.includes(old) ? old : '';
        controls.status.hidden = !statuses.length;
        controls.status.dataset.options = key;
      }
      if (controls.search.value || controls.status.value) filterGrid(table,controls);
    }
  }

  const fieldErrors = new WeakMap();
  let fieldId = 0;
  function clearError(field) {
    const error = fieldErrors.get(field);
    if (!error) return;
    field.removeAttribute('aria-invalid');
    const refs = (field.getAttribute('aria-describedby') || '').split(' ').filter(ref => ref !== error.id).join(' ');
    if (refs) field.setAttribute('aria-describedby',refs); else field.removeAttribute('aria-describedby');
    error.remove(); fieldErrors.delete(field);
  }
  document.addEventListener('invalid', event => {
    const field = event.target;
    if (!field.closest('form') || !field.validationMessage) return;
    clearError(field);
    const error = el('small',field.validationMessage,'kr-validation');
    error.id = 'kr-error-'+(++fieldId);
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',[field.getAttribute('aria-describedby'),error.id].filter(Boolean).join(' '));
    (field.closest('.kr-password') || field).after(error); fieldErrors.set(field,error);
  },true);
  document.addEventListener('input', e => { if (e.target.validity?.valid) clearError(e.target); });

  let frame = 0;
  const tables = new Set();
  function refresh() {
    frame = 0;
    updateHeader();
    decorateMetrics();
    dashboardActivity();
    decorateBreakdown();
    revealActiveTab();
    tables.forEach(table => { if (table.isConnected) decorateTable(table); });
    tables.clear();
    const dialog = modal.querySelector('.dialog');
    if (dialog && modal.classList.contains('show')) {
      dialog.classList.toggle('kr-small', !dialog.querySelector('table') && dialog.querySelectorAll('input:not([type=hidden]),select,textarea').length < 4);
      dialog.querySelectorAll('.group,.mini').forEach(group=>{
        const label = group.querySelector(':scope > label:not([for])');
        const fields = group.querySelectorAll(':scope > input:not([type=hidden]),:scope > select,:scope > textarea');
        if (!label || fields.length !== 1 || label.childElementCount) return;
        const field = fields[0];
        if (!field.id) field.id = 'kr-control-'+(++fieldId);
        label.htmlFor = field.id;
      });
    }
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(refresh); }
  // React to rendered structure, ignoring timestamps, currency animation frames and keystrokes.
  function changed(records) {
    let structural = false;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('table,tr,th,td')) {
          const table = node.closest('table'); if (table) tables.add(table);
        }
        if (node.matches('.panel,.cards,.card,.detail-summary,.detail-summary-layout,.detail-summary-right,.summary-column-heading,.dialog,.scroll,table,thead,tbody,tr,th,td,#records') || node.querySelector('.panel,.card,table,.dialog')) {
          node.querySelectorAll('table').forEach(table=>tables.add(table));
          structural = true;
        }
      }
      if (record.target === content || record.target === byId('heading')) structural = true;
    }
    if (structural) schedule();
  }
  const observer = new MutationObserver(changed);
  observer.observe(content,{childList:true,subtree:true});
  observer.observe(modal,{childList:true,subtree:true});
  observer.observe(byId('heading'),{childList:true});
  document.querySelectorAll('#content table,#modal table').forEach(table=>tables.add(table));
  const openers = new WeakMap();
  function manageOverlay(overlay) {
    const state = () => {
      const dialog = overlay.querySelector('.dialog,.supplier-qr-dialog');
      if (!dialog) return;
      if (!overlay.classList.contains('show')) {
        const opener = openers.get(overlay);
        if (opener?.isConnected) opener.focus({preventScroll:true});
        openers.delete(overlay);
        return;
      }
      dialog.setAttribute('role','dialog');
      dialog.setAttribute('aria-modal','true');
      const title = dialog.querySelector('h2,h3,h4');
      if (title) {
        if (!title.id) title.id = 'kr-dialog-title-'+(++fieldId);
        dialog.setAttribute('aria-labelledby',title.id);
      }
      if (!openers.has(overlay)) {
        openers.set(overlay,document.activeElement);
        if (!dialog.contains(document.activeElement)) {
          dialog.tabIndex = -1;
          dialog.focus({preventScroll:true});
        }
      }
      schedule();
    };
    new MutationObserver(state).observe(overlay,{attributes:true,attributeFilter:['class']});
    overlay.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.key !== 'Tab') return;
      const focusable = [...overlay.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')]
        .filter(node=>!node.disabled && node.getClientRects().length);
      const first = focusable[0], last = focusable.at(-1);
      if (first && event.shiftKey && (document.activeElement === first || document.activeElement.matches('.dialog'))) {
        event.preventDefault(); last.focus();
      } else if (first && !event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    });
    state();
  }
  document.querySelectorAll('.modal,.supplier-qr-modal').forEach(manageOverlay);
  new MutationObserver(records=>{
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1 && node.matches('.modal,.supplier-qr-modal')) manageOverlay(node);
    }
  }).observe(document.body,{childList:true});
  schedule();
})();
