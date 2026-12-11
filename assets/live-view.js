/* Reconcile rows produced by the existing project table renderers. */
(function () {
  'use strict';
  const actionSelector='[data-edit],[data-delete],[data-view-delivery],input[type=checkbox][value]';
  function key(row,index) {
    const action=row.querySelector(actionSelector);
    if(action) return action.dataset.edit || action.dataset.delete || action.dataset.viewDelivery || action.value;
    const group=row.querySelector('.purchase-date-label,.manpower-date-label,.category-row span,.toolbar span');
    return group ? 'group:'+group.textContent.trim() : 'position:'+index;
  }
  function patchTable(current, next) {
    if(!current?.tBodies[0] || !next?.tBodies[0]) return false;
    const body=current.tBodies[0], fresh=next.tBodies[0];
    const old=new Map([...body.rows].map((r,i)=>[key(r,i),r]));
    let position=body.firstElementChild;
    for(const [index,source] of [...fresh.rows].entries()){
      const id=key(source,index);
      let row=old.get(id);
      if(row) {
        old.delete(id);
        const cells=[...row.cells].filter(c=>!c.hasAttribute('data-added-by-cell'));
        for(const [i,cell] of [...source.cells].entries()){
          if(!cells[i]) row.insertBefore(cell,row.querySelector('[data-added-by-cell]'));
          else if(cells[i].innerHTML!==cell.innerHTML){
            // Preserve selection on inputs for the same business record.
            const prior=cells[i].querySelector('input[type=checkbox]');
            const checked=prior?.checked;
            cells[i].replaceChildren(...cell.childNodes);
            const input=cells[i].querySelector('input[type=checkbox]');
            if(input && prior && input.value===prior.value) input.checked=checked;
          }
        }
      } else row=source;
      if(row!==position)body.insertBefore(row,position);
      position=row.nextElementSibling;
    }
    for(const row of old.values())row.remove();
    return true;
  }
  function amount(card,value) {
    if(!card||!Number.isFinite(value)||card.classList.contains('amount-summary-hidden-card'))return;
    const strong=card.querySelector('strong');
    if(!strong||strong.classList.contains('amount-summary-hidden'))return;
    const node=strong.querySelector(':scope > span:not(.amount-direction):not(.smooth-currency-number)')||strong;
    const text=money(value);
    if(node.dataset.currencyFinal!==text || (!node.dataset.currencyAnimating&&node.textContent!==text)){
      if(node.textContent!==text || node.dataset.currencyAnimating)node.textContent=text;
      window.kindrichCurrencyCounterScan?.(node);
    }
    const accessible=card.querySelector('label')?.textContent.trim()+': '+text;
    if(card.getAttribute('aria-label')!==accessible)card.setAttribute('aria-label',accessible);
  }
  function projectSummary(p) {
    const t=totals(p);
    const values={'Project Budget':t.budget,'Total BOQ Amount':t.boq,'Amount Payed':t.payed,'Uncollected':t.outstanding,
      'Retention Collected':t.retention,'Uncollected Retention':t.retentionHeld,'Remaining Budget':t.balance,'Manpower Expenses':t.labor,
      'Actual Materials Expenses':t.materials,'Actual Equipment Expenses':t.equipment,'Actual Purchase Items':t.materials,
      'Other Expenses':t.other,'Forward In':t.forwardedIn,'Forward Out':t.forwardedOut,'Tax Amount':t.tax,'Cashout Amount':t.cashout,
      'Total Change':t.change,'Total Project Costs':t.total,'Estimated Actual Profit':t.estimatedActualProfit};
    const differences={'Manpower Expenses':num(p.manpowerBudget)-t.labor,'Actual Materials Expenses':num(p.estimatedMaterialExpenses)-t.materials,
      'Actual Equipment Expenses':num(p.estimatedEquipmentExpenses)-t.equipment,'Actual Purchase Items':t.boq-t.materials};
    document.querySelectorAll('.detail-summary .card').forEach(card=>{
      const label=card.querySelector('label')?.textContent.trim();
      amount(card,values[label]);
      const note=card.querySelector('[data-estimate-difference]');
      if(note && label in differences){
        const d=differences[label],text=(label==='Actual Purchase Items'?'Total BOQ − Actual Purchase: ':'Estimated − Actual: ')+money(d);
        if(note.textContent!==text){note.textContent=text;note.classList.toggle('negative',d<0);note.classList.toggle('positive',d>=0)}
      }
    });
  }
  const simpleTabs=new Set(['expenses','sop','heavyEquipment','purchases','manpower','items']);
  function refreshProject(changed) {
    const p=project();
    if(!p || changed.has('projects') || ['roles','users','companySettings','companyTabs','summaryVisibility'].some(k=>changed.has(k)))return false;
    projectSummary(p);
    window.refreshProjectTabCounts?.();
    const dependencies={items:['purchases','itemConversions','deliveries','canvassing'],purchases:['items'],manpower:['manpowerApprovals'],
      bills:['purchases','items','deliveries'],purchaseOrder:['purchaseRequests','canvassing'],purchaseRequest:['canvassing','purchaseRequests'],approval:['canvassing','manpowerApprovals'],delivery:['deliveries']};
    if(![tab,'deleteRequests',...(dependencies[tab]||[])].some(k=>changed.has(k)))return true;
    if(!simpleTabs.has(tab))return false;
    let rows=linked(tab,projectId);
    const search=document.getElementById(({expenses:'expenseSearch',purchases:'purchaseSearch',manpower:'manpowerSearch'})[tab]);
    const query=search?.value.trim().toLowerCase();
    if(query)rows=rows.filter(r=>[...Object.values(r),...(tab==='purchases'?Object.values(purchaseItem(r)):[])].some(v=>String(v??'').toLowerCase().includes(query)));
    const date=tab==='manpower'&&document.getElementById('manpowerDateFilter')?.value;
    if(date)rows=rows.filter(r=>r.date===date);
    const template=document.createElement('template');template.innerHTML=recordTable(rows);
    const current=document.querySelector('#records table'),next=template.content.querySelector('table');
    if(!patchTable(current,next))return false;
    bindActions();window.kindrichBindLiveBulk?.(rows);window.decorateAddedByColumns?.();
    return true;
  }
  window.KindrichLiveView={refreshProject,refreshSummary:projectSummary,amount};
})();
