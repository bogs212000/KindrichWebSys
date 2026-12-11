'use strict';
const assert=require('node:assert/strict');
const {projectTotals}=require('../assets/project-finance');
const {mergeProjectSources}=require('../assets/sync-core');
const p={id:'road',company:'finebuild',budget:'1,000.00',taxAmount:'25',retentionAmount:50};
const rows=(...records)=>records.map(r=>({project:'road',...r}));
const db={
  purchases:rows({id:'cement',qty:2,unitCost:'12.345'},{id:'cement',qty:2,unitCost:'12.345'},{id:'deleted',amount:80,deleted:true}),
  expenses:rows({id:'fee',amount:'100'},{id:'credit',amount:-5},{id:'bad',amount:25,status:'Cancelled'},{id:'removed',amount:999}),
  deleteRequests:[{status:'Deleted',type:'expenses',recordId:'removed',project:'road'}],
  heavyEquipment:rows({id:'truck',amount:200},{id:'other',project:'elsewhere',amount:500}),
  manpower:rows({id:'labor',days:2,rate:15,valeAmount:4},{id:'pending',salary:999,approvalStatus:'Requested'}),
  forwarded:rows({id:'in',direction:'in',amount:6},{id:'out',direction:'out',amount:9}),
  payed:rows({id:'payment',amount:400}),sop:rows({id:'change',amount:10}),
  itemConversions:rows({id:'cash',conversionType:'cash',entityAmount:3,conversionAmount:5}),
  items:rows({id:'boq',poQty:3,poMc:20}),
  vouchering:rows({id:'voucher',amount:100}),purchaseRequests:rows({id:'request',amount:80})
};
const expected={budget:1000,materials:24.69,equipment:200,labor:30,other:95,tax:25,change:10,cashout:3,
  retentionHeld:50,balance:562.31,total:443.69,estimatedActualProfit:612.31,forwardedIn:6,forwardedOut:9,
  outstanding:600,payed:400,boq:60};
const serialized=JSON.stringify(db);
for(let i=0;i<12;i++){
  const source=i%2?JSON.parse(serialized):db;
  const totals=projectTotals(p,source);
  for(const [key,want] of Object.entries(expected))assert.equal(totals[key],want,key);
}
assert.equal(JSON.stringify(db),serialized);
assert.equal(projectTotals({...p,retentionCollected:true},db).balance,612.31);
assert.equal(projectTotals({...p,id:'elsewhere'},db).equipment,500);
// Same ID in separate projects, older parent array plus normalized document.
const parents=[{id:'road',data:p},{id:'other',data:{id:'other',budget:1000,expenses:[]}}];
const docs=[{projectId:'road',type:'expenses',data:{id:'fee',amount:125}},{projectId:'other',type:'expenses',data:{id:'fee',amount:250}}];
for(const order of [docs,[...docs].reverse(),[...docs,...docs]]){
  const view=mergeProjectSources(db,parents,order,['expenses']);
  assert.equal(projectTotals(p,view).other,120);
  assert.equal(projectTotals(parents[1].data,view).other,250);
}
// Rounding applies at the summary boundary. Three eighth-cent rows remain precise through addition.
assert.equal(projectTotals(p,{expenses:rows(...[1,2,3].map(id=>({id,amount:'.008'})))}).other,.02);
console.log('PASS deterministic summary ledger, stable scope across projects and representations, signed/decimal amounts, retention, approvals, finalized deletions, purchase/voucher separation.');

// A finalized request must not remove an unrelated project or module sharing an ID.
const collisions={expenses:[{id:'same',project:'road',amount:12},{id:'same',project:'other',amount:24}],purchases:[{id:'same',project:'road',amount:9}],deleteRequests:[{status:'Deleted',type:'expenses',recordId:'same',project:'road'}]};
assert.equal(projectTotals(p,collisions).other,0);assert.equal(projectTotals({...p,id:'other'},collisions).other,24);assert.equal(projectTotals(p,collisions).materials,9);
collisions.deleteRequests[0].project='';assert.equal(projectTotals(p,collisions).other,12);assert.equal(projectTotals({...p,id:'other'},collisions).other,24);
console.log('PASS scoped deletion financial isolation and ambiguous historical request handling');
