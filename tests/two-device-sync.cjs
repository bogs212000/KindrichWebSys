'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright-core');
const project='demo-kindrich-sync';
const fsPort=Number(process.env.KR_FS_PORT||8090), authPort=Number(process.env.KR_AUTH_PORT||9099), dbPort=Number(process.env.KR_DB_PORT||9000);
const root=path.resolve(__dirname,'..'),sdk=process.env.KR_FIREBASE_SDK;
const url='http://127.0.0.1:'+fsPort+'/v1/projects/'+project+'/databases/(default)/documents/';
function field(v){
  if(Array.isArray(v))return {arrayValue:{values:v.map(field)}};
  if(v && typeof v==='object')return {mapValue:{fields:fields(v)}};
  if(typeof v==='boolean')return {booleanValue:v};
  if(typeof v==='number')return {doubleValue:v};
  return {stringValue:v};
}
const fields=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,field(v)]));
async function seed(doc,data){
  const r=await fetch(url+doc,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:fields(data)})});
  assert.equal(r.status,200,await r.text());
}
async function account(email,password){
  const r=await fetch('http://127.0.0.1:'+authPort+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  const body=await r.json();assert.equal(r.status,200,JSON.stringify(body.error));return body.localId;
}
async function run(){
  const tag=randomUUID(),pid='qa-'+tag, password='Synthetic-Only-671!';
  // Refuse to seed an emulator that is not dedicated to this test.
  const existing=await fetch(url+'sharedData?limit=1',{headers:{Authorization:'Bearer owner'}});
  assert.equal(existing.status,200);
  const rows=(await existing.json()).documents||[];
  for(const doc of rows)assert.ok(doc.fields?.qaSuite?.stringValue==='two-device-sync','Use an empty dedicated demo emulator');
  const users=[];
  for(const name of ['Writer','Viewer']){
    const email=name+'-'+tag+'@example.test',id=await account(email,password);
    users.push({id,authUid:id,email,username:name,role:'admin',status:'Approved'});
    await seed('authorizedUsers/'+id,{active:true,admin:true,userId:id});
  }
  await seed('sharedData/users',{value:users,qaSuite:'two-device-sync'});
  await seed('sharedData/roles',{value:[{id:'admin',name:'Admin',nav:['dashboard','projects','configuration'],tabs:['items','expenses','heavyEquipment','purchases']}],qaSuite:'two-device-sync'});
  await seed('projects/'+pid,{id:pid,company:'finebuild',code:pid,name:'Synthetic road',budget:1000,taxAmount:25,retentionAmount:50});
  await seed('projects/'+pid+'/records/expenses__fixed',{id:'fixed',recordType:'expenses',project:pid,amount:100,description:'Stationery',date:'2026-01-10'});
  await seed('projects/'+pid+'/records/heavyEquipment__truck',{id:'truck',recordType:'heavyEquipment',project:pid,amount:200});
  const server=http.createServer((req,res)=>{
    const uri=new URL(req.url,'http://127.0.0.1').pathname;
    const type=path.extname(uri);
    const sdkMatch=/^\/sdk\/(firebase-(?:app|auth|firestore|analytics|database)\.js)$/.exec(uri);
    const local=uri==='/'?'index.html':uri.slice(1);
    const file=sdkMatch?path.join(sdk,sdkMatch[1]):path.resolve(root,local);
    if(!sdkMatch && !(local==='index.html'||(file.startsWith(root+path.sep+'assets'+path.sep)))){res.writeHead(404).end();return}
    if(!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404).end();return}
    let data=fs.readFileSync(file);
    if(sdkMatch||local==='index.html'){
      data=data.toString('utf8').replaceAll('https://www.gstatic.com/firebasejs/10.14.1/','/sdk/');
      if(!sdkMatch)data=data.replaceAll('127.0.0.1:9099','127.0.0.1:'+authPort).replaceAll('127.0.0.1:9000','127.0.0.1:'+dbPort).replaceAll('"127.0.0.1",9000','"127.0.0.1",'+dbPort).replaceAll('"127.0.0.1",8090','"127.0.0.1",'+fsPort);
    }
    res.setHeader('Content-Type',sdkMatch||type==='.js'?'application/javascript':type==='.css'?'text/css':local==='index.html'?'text/html; charset=utf-8':'application/octet-stream');res.end(data);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  try{
    const pages=[];
    for(const user of users){
      const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
      await ctx.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
      const p=await ctx.newPage();
      p.on('pageerror',e=>{errors.push(e.message);console.error('Browser error',e.message)});
      p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))console.error(m.text().slice(0,320))});
      p.on('dialog',d=>d.dismiss());
      p.setDefaultTimeout(12000);
      await p.goto(origin,{waitUntil:'domcontentloaded'});
      await p.waitForFunction(()=>typeof window.firebaseSignIn==='function');
      await p.evaluate(async([email,pw])=>{await window.firebaseSignIn(email,pw)},[user.email,password]);
      await p.waitForFunction(id=>window.firebaseWorkspaceReady&&loggedIn&&db.activeUser===id,user.id).catch(async e=>{
        console.error(await p.evaluate(()=>({ready:window.firebaseWorkspaceReady,loggedIn,matched:db.activeUser===window.firebaseAuthUser?.uid,users:db.users.length,status:document.getElementById('kindrichSyncStatus')?.textContent,detail:window.getFirebaseSyncState?.()})));
        throw e;
      });
      await p.evaluate(id=>{page='detail';projectId=id;tab='expenses';render()},pid);
      await p.waitForFunction(()=>document.querySelector('#records')?.textContent.includes('Stationery'));
      assert.deepEqual(await p.evaluate(()=>[totals(project()).balance,totals(project()).estimatedActualProfit]),[625,675]);
      pages.push(p);
    }
    const [a,b]=pages;
    await b.evaluate(()=>{
      window.qaRow=[...document.querySelectorAll('#records tbody tr')].find(r=>r.textContent.includes('Stationery'));
      window.qaTable=window.qaRow.closest('table');
    });
    const write=async(page,id,amount)=>page.evaluate(async args=>{
      db.expenses.push({id:args.id,project:projectId,amount:args.amount,description:args.id,date:'2026-01-10'});
      await window.commitKindrichChanges(db);
    },{id,amount});
    await write(a,'remote-25',25);
    await b.waitForFunction(()=>document.querySelector('#records').textContent.includes('remote-25'));
    assert.deepEqual(await b.evaluate(()=>[qaRow.isConnected,qaTable===document.querySelector('#records table'),totals(project()).balance]),[true,true,600]);
    const saved=await fetch(url+'projects/'+pid+'/records/expenses__remote-25',{headers:{Authorization:'Bearer owner'}});
    assert.equal(saved.status,200);const actual=(await saved.json()).fields.amount;assert.equal(Number(actual.integerValue??actual.doubleValue),25);
    await b.evaluate(()=>{openForm('expenses');const field=document.querySelector('#fields [name=description]');field.value='Unsaved draft';field.focus()});
    await write(a,'remote-10',10);
    assert.equal(await b.locator('#fields [name=description]').inputValue(),'Unsaved draft');
    assert.ok(await b.locator('#modal.show').isVisible());
    await b.evaluate(()=>document.getElementById('modal').classList.remove('show'));
    await b.waitForFunction(()=>totals(project()).balance===590);
    await b.reload({waitUntil:'domcontentloaded'});
    await b.waitForFunction(id=>window.firebaseWorkspaceReady&&db.projects.some(p=>p.id===id),pid);
    assert.deepEqual(await b.evaluate(id=>{const t=totals(db.projects.find(p=>p.id===id));return [t.balance,t.estimatedActualProfit]},pid),[590,640]);
    assert.deepEqual(errors,[]);
    console.log('PASS two authenticated browser contexts, normalized emulator document, stable receiver table/row, modal draft, confirmed refresh balance and profit.');
  }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
}
run().catch(e=>{console.error(e);process.exitCode=1});
