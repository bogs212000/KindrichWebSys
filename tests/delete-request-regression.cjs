'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const syncCore=require('../assets/sync-core');

const source=fs.readFileSync('index.html','utf8');
const helperStart=source.indexOf('function canvassingDeleteDependencies(');
const start=source.indexOf('window.approveKindrichDelete=async ids=>{');
const end=source.indexOf('\nwindow.commitKindrichChanges=workspace=>',start);
assert(helperStart>=0&&start>helperStart&&end>start,'deletion approval handler and dependency check must exist');
const handler=source.slice(helperStart,end);

function setup(request,expenses,extra={}){
  const alerts=[];
  let saves=0,confirms=0,passwordChecks=0;
  const db={deleteRequests:[request],expenses,canvassing:extra.canvassing||[],manpower:extra.manpower||[],purchaseRequests:extra.purchaseRequests||[],vouchering:extra.vouchering||[],projects:[{id:'p1',company:'finebuild'}]};
  const context=vm.createContext({
    window:{isKindrichDeleteApprover:()=>true},
    permanentDeleteCollections:new Set(['items','purchases','manpower','manpowerApprovals','expenses','canvassing','forwarded','vouchering','payed','deliveries','heavyEquipment','itemConversions','purchaseRequests','savedRfqs','warranties','sop','complianceDocuments']),
    syncCore,
    syncRunning:false,syncActionError:'',syncServerReady:true,
    navigator:{onLine:true},syncIdentity:()=> 'firebase-admin',
    db,deleteKey:type=>type==='expense'?'expenses':type,
    canvassTotal:row=>Number(row?.amount||0),
    currentUser:()=>({companyAccess:['finebuild'],username:'admin'}),
    targetVersion:async()=> 'canonical-version',
    legacyTargetVersion:async()=> 'legacy-version',
    alert:message=>alerts.push(message),
    confirm:()=>{confirms++;return true},
    requireAdminDeletePassword:async()=>{passwordChecks++;return true},
    save:async()=>{saves++},
    money:value=>String(value),
    writeLog:()=>{}
  });
  vm.runInContext(handler,context);
  return {approve:ids=>context.window.approveKindrichDelete(ids),db,alerts,
    saves:()=>saves,confirms:()=>confirms,passwordChecks:()=>passwordChecks};
}

(async()=>{
  const expense={id:'e1',projectId:'p1',amount:100,description:'Legacy expense'};
  const legacy={id:'r1',type:'expenses',recordId:'e1',label:'Legacy expense',status:'Pending'};
  const review=setup(legacy,[expense]);
  await review.approve(['r1']);
  assert.equal(legacy.project,'p1');
  assert.equal(legacy.targetVersion,'canonical-version');
  assert.equal(legacy.status,'Deleted');
  assert.equal(review.db.expenses.length,0);
  assert.equal(review.saves(),2);
  assert.equal(review.confirms(),1);
  assert.equal(review.passwordChecks(),1);
  assert.equal(review.alerts.length,0);

  const unknownRequester={id:'r1b',type:'manpower',recordId:'m-legacy',requestedBy:'Legacy / Unknown',status:'Pending'};
  const unknownApproval=setup(unknownRequester,[],{manpower:[{id:'m-legacy',project:'p1',name:'Inactive requester worker',amount:700}]});
  await unknownApproval.approve(['r1b']);
  assert.equal(unknownRequester.status,'Deleted');
  assert.equal(unknownApproval.db.manpower.length,0);
  assert.equal(unknownApproval.confirms(),1);

  const ambiguous=setup({...legacy,id:'r2',project:undefined,targetVersion:undefined,status:'Pending'},
    [{...expense},{...expense,project:'p2',projectId:'p2'}]);
  await ambiguous.approve(['r2']);
  assert.equal(ambiguous.db.expenses.length,2);
  assert.equal(ambiguous.saves(),0);
  assert.equal(ambiguous.confirms(),0);
  assert.match(ambiguous.alerts[0],/Multiple matching records/);

  const unsupported=setup({id:'r3',type:'suppliers',recordId:'s1',status:'Pending'},[]);
  await unsupported.approve(['r3']);
  assert.equal(unsupported.saves(),0);
  assert.equal(unsupported.confirms(),0);
  assert.match(unsupported.alerts[0],/not supported/);

  const canvass={id:'c1',project:'p1',amount:250,supplier:'Synthetic supplier'};
  const canvassRequest={id:'r4',type:'canvassing',recordId:'c1',project:'p1',targetVersion:'canonical-version',label:'Canvass c1',status:'Pending'};
  const canvassApproval=setup(canvassRequest,[],{canvassing:[canvass]});
  await canvassApproval.approve(['r4']);
  assert.equal(canvassApproval.db.canvassing.length,0);
  assert.equal(canvassRequest.status,'Deleted');
  assert.equal(canvassApproval.confirms(),1);
  assert.equal(canvassApproval.passwordChecks(),1);

  const manpower={id:'m1',project:'p1',name:'Synthetic worker',days:2,rate:500,approvalStatus:'Approved'};
  const manpowerRequest={id:'r6',type:'manpower',recordId:'m1',project:'p1',targetVersion:'canonical-version',label:'Synthetic worker',status:'Pending'};
  const manpowerApproval=setup(manpowerRequest,[],{manpower:[manpower]});
  await manpowerApproval.approve(['r6']);
  assert.equal(manpowerApproval.db.manpower.length,0);
  assert.equal(manpowerRequest.status,'Deleted');
  assert.equal(manpowerApproval.confirms(),1);
  assert.equal(manpowerApproval.passwordChecks(),1);

  const dependentRequest={id:'r5',type:'canvassing',recordId:'c1',project:'p1',targetVersion:'canonical-version',status:'Pending'};
  const dependent=setup(dependentRequest,[],{canvassing:[canvass],purchaseRequests:[{id:'pr1',project:'p1',sourceCanvassIds:['c1']}]});
  await dependent.approve(['r5']);
  assert.equal(dependent.db.canvassing.length,1);
  assert.equal(dependent.saves(),0);
  assert.equal(dependent.confirms(),0);
  assert.match(dependent.alerts[0],/purchase request or voucher/);

  const roleStart=source.indexOf('function normalizedDeleteRoleName(');
  const roleEnd=source.indexOf('function canNav(',roleStart);
  const rolesContext=vm.createContext({});
  vm.runInContext(source.slice(roleStart,roleEnd),rolesContext);
  for(const name of ['Admin','IT','Superadmin'])assert.equal(rolesContext.isKindrichDeleteApproverRole(name),true);
  assert.equal(rolesContext.isKindrichDeleteApproverRole('Viewer'),false);
  console.log('PASS legacy request repair, canvassing confirmation flow, role allowlist, and dependency blocking.');
})().catch(error=>{console.error(error);process.exitCode=1});
