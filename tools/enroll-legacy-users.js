// One-time migration: preserve username/password login while moving legacy
// accounts to Firebase Authentication. Never print or persist passwords here.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');

const token=process.env.KINDRICH_MIGRATION_TOKEN;
if(!token)throw new Error('KINDRICH_MIGRATION_TOKEN is required.');
const projectId='kindrich-8e2bd';
const base=`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const apiKey='AIzaSyAB6PaLqj3sdB7fTdhdCpSrvwIP2HqcQfo';
const mode=process.argv[2]||'preflight';
if(!['preflight','migrate','verify','authorize','verify-login'].includes(mode))throw new Error('Unknown mode.');

async function firestore(url,options={}){
  const response=await fetch(url,{...options,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});
  if(!response.ok)throw new Error(`Firestore ${options.method||'GET'} failed: HTTP ${response.status}`);
  return response.json();
}
async function identity(action,body){
  const response=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${apiKey}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok){const error=new Error(`Firebase Authentication ${action} failed: ${data.error?.message||response.status}`);error.code=data.error?.message;throw error}
  return data;
}
function text(fields,key){return fields?.[key]?.stringValue||''}
function legacyEmail(id){return `legacy-${crypto.createHash('sha256').update(String(id)).digest('hex').slice(0,32)}@${projectId}.firebaseapp.com`}
function legacyPassword(id,password){return crypto.createHash('sha256').update(String(id)+'\0'+String(password)).digest('hex')}
async function readUsers(){
  const shared=await firestore(`${base}/sharedData/users`);
  const rows=shared.fields?.value?.arrayValue?.values||[];
  return {shared,rows};
}
function legacyRows(rows){return rows.filter(row=>!text(row.mapValue?.fields,'authUid')&&text(row.mapValue?.fields,'password'))}
async function main(){
  const {shared,rows}=await readUsers(),legacy=legacyRows(rows);
  if(mode==='preflight'){
    console.log(JSON.stringify({users:rows.length,legacyAccountsToEnroll:legacy.length,alreadyEnrolled:rows.filter(row=>text(row.mapValue?.fields,'authUid')).length}));
    return;
  }
  if(mode==='verify'){
    const unfinished=rows.filter(row=>text(row.mapValue?.fields,'password')||!text(row.mapValue?.fields,'authUid'));
    if(unfinished.length)throw new Error(`${unfinished.length} users still have a legacy password or lack Firebase identity.`);
    for(const row of rows){
      const id=text(row.mapValue?.fields,'id');
      const user=await firestore(`${base}/users/${encodeURIComponent(id)}`);
      if(user.fields?.password)throw new Error(`users/${id} still contains a password.`);
      const uid=text(row.mapValue?.fields,'authUid');
      const authorization=await firestore(`${base}/authorizedUsers/${encodeURIComponent(uid)}`);
      if(authorization.fields?.active?.booleanValue!==true||authorization.fields?.userId?.stringValue!==id)throw new Error(`User ${id} is not authorized.`);
    }
    console.log(`Verified ${rows.length} accounts have Firebase identities, write authorization, and no Firestore passwords.`);
    return;
  }
  if(mode==='verify-login'){
    const dir=path.join(os.homedir(),'Downloads','kindrich-workspace-migration-backups');
    const backups=fs.readdirSync(dir).filter(name=>name.startsWith('users-before-auth-enrollment-')&&name.endsWith('.json')).sort();
    if(!backups.length)throw new Error('Pre-enrollment user backup is missing.');
    const original=JSON.parse(fs.readFileSync(path.join(dir,backups.at(-1)),'utf8'));
    const previous=original.fields?.value?.arrayValue?.values||[];
    let checked=0;
    for(const row of previous){
      const fields=row.mapValue?.fields||{},id=text(fields,'id'),password=text(fields,'password');
      if(!password||text(fields,'authUid'))continue;
      const live=rows.find(item=>text(item.mapValue?.fields,'id')===id);
      const result=await identity('signInWithPassword',{email:legacyEmail(id),password:legacyPassword(id,password),returnSecureToken:true});
      if(result.localId!==text(live?.mapValue?.fields,'authUid'))throw new Error(`Identity mismatch for ${id}.`);
      const authorization=await firestore(`${base}/authorizedUsers/${encodeURIComponent(result.localId)}`);
      if(authorization.fields?.active?.booleanValue!==true)throw new Error(`User ${id} is not authorized.`);
      checked++;
    }
    console.log(`Verified old username/password credentials for ${checked} legacy accounts, with authorized Firebase identities.`);
    return;
  }
  if(mode==='authorize'){
    for(const row of rows){
      const fields=row.mapValue?.fields||{},id=text(fields,'id'),uid=text(fields,'authUid'),role=text(fields,'role'),status=text(fields,'status');
      if(!id||!uid)throw new Error('Cannot authorize a user without an ID and Firebase identity.');
      if(status==='Disabled'||status==='Rejected')continue;
      const body={fields:{userId:{stringValue:id},active:{booleanValue:true},admin:{booleanValue:role==='admin'||role==='superadmin'}}};
      await firestore(`${base}/authorizedUsers/${encodeURIComponent(uid)}`,{method:'PATCH',body:JSON.stringify(body)});
    }
    console.log(`Authorized ${rows.filter(row=>!['Disabled','Rejected'].includes(text(row.mapValue?.fields,'status'))).length} existing users.`);
    return;
  }
  const backupDir=path.join(os.homedir(),'Downloads','kindrich-workspace-migration-backups');
  fs.mkdirSync(backupDir,{recursive:true,mode:0o700});
  const backupPath=path.join(backupDir,`users-before-auth-enrollment-${new Date().toISOString().replace(/[:.]/g,'-')}.json`);
  fs.writeFileSync(backupPath,JSON.stringify(shared),{flag:'wx',mode:0o600});
  console.log(`Private user backup saved: ${backupPath}`);
  const migrated=new Map();
  for(const row of legacy){
    const fields=row.mapValue.fields,id=text(fields,'id'),password=text(fields,'password');
    if(!id)throw new Error('Legacy account has no ID.');
    const email=legacyEmail(id),derived=legacyPassword(id,password);
    let result;
    try{result=await identity('signUp',{email,password:derived,returnSecureToken:true})}
    catch(error){if(error.code!=='EMAIL_EXISTS')throw error;result=await identity('signInWithPassword',{email,password:derived,returnSecureToken:true})}
    if(!result.localId)throw new Error(`Firebase identity missing for account ${id}.`);
    migrated.set(id,{uid:result.localId,email});
    console.log(`Enrolled account ID: ${id}`);
  }
  const updated=rows.map(row=>{
    const fields={...row.mapValue.fields},id=text(fields,'id'),entry=migrated.get(id);
    if(entry){fields.authUid={stringValue:entry.uid};fields.legacyAuthEmail={stringValue:entry.email}}
    delete fields.password;
    return {mapValue:{fields}};
  });
  const updateTime=encodeURIComponent(shared.updateTime);
  await firestore(`${base}/sharedData/users?updateMask.fieldPaths=value&currentDocument.updateTime=${updateTime}`,{method:'PATCH',body:JSON.stringify({fields:{value:{arrayValue:{values:updated}}}})});
  for(const row of updated){
    const fields=row.mapValue.fields,id=text(fields,'id'),entry=migrated.get(id);
    const user=await firestore(`${base}/users/${encodeURIComponent(id)}`);
    if(!entry&&!user.fields?.password)continue;
    const patch={fields:{}};
    const masks=['password'];
    if(entry){patch.fields.authUid={stringValue:entry.uid};patch.fields.legacyAuthEmail={stringValue:entry.email};masks.push('authUid','legacyAuthEmail')}
    const query=masks.map(field=>`updateMask.fieldPaths=${encodeURIComponent(field)}`).join('&');
    await firestore(`${base}/users/${encodeURIComponent(id)}?${query}&currentDocument.updateTime=${encodeURIComponent(user.updateTime)}`,{method:'PATCH',body:JSON.stringify(patch)});
  }
  console.log(`Enrolled ${migrated.size} legacy accounts. Run verify next.`);
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
