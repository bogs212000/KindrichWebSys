/* Monetary inputs retain their stored precision through multiplication and addition.
 * Rounding to pesos and centavos happens at the summary boundary. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KindrichFinance = api;
})(globalThis, function () {
  'use strict';
  const zero = { units: 0n, scale: 0 };
  function decimal(value) {
    const s = String(value ?? '').trim().replace(/[₱,\s]/g, '');
    const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
    if (!match || !(match[2] || match[3])) return zero;
    const scale = (match[3]?.length || 0) - Number(match[4] || 0);
    if (Math.abs(scale) > 308) throw new RangeError('Unsupported currency precision');
    const n = BigInt((match[2] || '0') + (match[3] || '')) * (match[1] === '-' ? -1n : 1n);
    return scale < 0 ? {units:n * 10n ** BigInt(-scale), scale:0} : {units:n, scale};
  }
  function add(a, b) {
    const scale = Math.max(a.scale, b.scale);
    return {units:a.units * 10n ** BigInt(scale-a.scale) + b.units * 10n ** BigInt(scale-b.scale), scale};
  }
  const mul = (a,b) => ({units:a.units*b.units, scale:a.scale+b.scale});
  const sub = (a,b) => add(a, {units:-b.units, scale:b.scale});
  const positive = a => a.units > 0n ? a : zero;
  const fallback = (a,b) => a.units ? a : b;
  const present = v => v != null && String(v).trim() !== '';
  function currency(a) {
    const absolute = a.units < 0n ? -a.units : a.units;
    const factor = 10n ** BigInt(Math.max(0,a.scale-2));
    const cents = a.scale > 2 ? (absolute + factor/2n)/factor : absolute*10n**BigInt(2-a.scale);
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Currency exceeds safe centavo range');
    return Number(a.units < 0n ? -cents : cents)/100;
  }
  function isFinalized(row,key,deletions,rows) {
    const scope=String(row.project??row.projectId??'');
    const alias=type=>({project:'projects',user:'users',role:'roles',documents:'complianceDocuments'}[type]||type);
    return (deletions||[]).some(r=>r&&String(r.status).toLowerCase()==='deleted'&&alias(r.type)===key&&String(r.recordId)===String(row.id)&&((r.project||r.projectId)?String(r.project||r.projectId)===scope:new Set((rows||[]).filter(x=>String(x?.id)===String(row.id)).map(x=>String(x.project??x.projectId??''))).size===1));
  }
  function activeRows(rows, projectId, key, deletions) {
    const scope = String(projectId ?? '');
    const seen = new Set();
    return (rows || []).filter(r => {
      if (!r || String(r.project ?? r.projectId ?? '') !== scope || !scope) return false;
      if (r.id != null) {
        const id=String(r.id);
        if (isFinalized(r,key,deletions,rows) || seen.has(id)) return false;
        seen.add(id);
      }
      return !r.deleted && ![r.status,r.deletionStatus,r.approvalStatus].some(s=>/^(deleted|cancelled|canceled)$/i.test(String(s||'').trim()));
    });
  }
  function projectTotals(p={}, data={}) {
    const rows = key => activeRows(data[key], p.id, key, data.deleteRequests);
    const sum = (list, fn) => list.reduce((s,r)=>add(s,fn(r)),zero);
    const amount = r=>decimal(r.amount);
    const materials=sum(rows('purchases'), r=>present(r.amount) ? amount(r) : mul(decimal(r.qty),decimal(present(r.unitCost)?r.unitCost:r.cost)));
    const labor=sum(rows('manpower').filter(r=>String(r.approvalStatus||'Approved').toLowerCase()==='approved'), r=>{
      const days=decimal(r.days),rate=decimal(r.rate),vale=decimal(r.valeAmount);
      const salary=days.units>0n && rate.units>0n ? sub(mul(days,rate),vale) : fallback(decimal(r.salary),sub(decimal(r.totalAmount),vale));
      return add(positive(salary),vale);
    });
    const budget=decimal(p.budget), tax=decimal(p.taxAmount);
    const equipment=sum(rows('heavyEquipment'),amount),other=sum(rows('expenses'),amount),change=sum(rows('sop'),amount);
    const retention=fallback(decimal(p.retentionAmount),mul(mul(budget,decimal(p.retentionPercent)),decimal('.01')));
    const retentionHeld=p.retentionCollected===true ? zero : retention;
    const cashout=sum(rows('itemConversions').filter(r=>r.conversionType==='cash'),r=>positive(decimal(r.entityAmount??r.conversionAmount)));
    const transfers=rows('forwarded'),forwardedIn=sum(transfers.filter(r=>r.direction==='in'),amount),forwardedOut=sum(transfers.filter(r=>r.direction==='out'),amount);
    const payed=sum(rows('payed'),amount);
    const boq=sum(rows('items'),r=>mul(fallback(decimal(r.poQty),decimal(r.qty)),fallback(decimal(r.poMc),decimal(r.mc))));
    const deductions=[materials,labor,equipment,other,change,tax,retentionHeld,cashout].reduce(add,zero);
    const balance=sub(budget,deductions),profit=add(balance,retentionHeld);
    const manpowerBudget=fallback(decimal(p.manpowerBudget),mul(budget,decimal('.4')));
    const values={budget,materials,labor,manpower:labor,equipment,other,tax,change,sop:change,cashout,retention,retentionHeld,
      forwardedIn,forwardedOut,payed,boq,manpowerBudget,manpowerBalance:sub(manpowerBudget,labor),outstanding:sub(budget,payed),
      balance,total:add(deductions,forwardedIn),balanceBeforeRetention:profit,estimatedActualProfit:profit};
    return Object.fromEntries(Object.entries(values).map(([key,value])=>[key,currency(value)]));
  }
  return {projectTotals, activeRows, isFinalized};
});
