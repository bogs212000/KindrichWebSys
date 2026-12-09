// Live permission check. Every attempted write uses exists=false against an
// existing project document, so even an authorized request cannot change data.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');

const apiKey='AIzaSyAB6PaLqj3sdB7fTdhdCpSrvwIP2HqcQfo';
const dir=path.join(os.homedir(),'Downloads','kindrich-workspace-migration-backups');
const backup=fs.readdirSync(dir).filter(name=>name.startsWith('users-before-auth-enrollment-')&&name.endsWith('.json')).sort().at(-1);
if(!backup)throw new Error('Enrollment backup missing.');
const source=JSON.parse(fs.readFileSync(path.join(dir,backup),'utf8'));
const accounts=(source.fields?.value?.arrayValue?.values||[]).map(row=>row.mapValue?.fields||{});
const read=(fields,key)=>fields[key]?.stringValue||'';
const sample=accounts.find(fields=>read(fields,'id')==='admin'&&read(fields,'password'));
if(!sample)throw new Error('Legacy administrator account not found in private backup.');
const id=read(sample,'id'),email=`legacy-${crypto.createHash('sha256').update(id).digest('hex').slice(0,32)}@kindrich-8e2bd.firebaseapp.com`;
const password=crypto.createHash('sha256').update(id+'\0'+read(sample,'password')).digest('hex');
const project='d34522e1-2ac8-4cc8-bb65-d82b2c48eed0';
const firestoreUrl=`https://firestore.googleapis.com/v1/projects/kindrich-8e2bd/databases/(default)/documents/projects/${project}?currentDocument.exists=false`;
async function auth(action,body){
  const response=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${apiKey}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error(`Auth ${action} returned HTTP ${response.status}: ${data.error?.message||'unknown'}`);
  return data;
}
async function probe(idToken){
  const response=await fetch(firestoreUrl,{method:'PATCH',headers:{'Content-Type':'application/json',...(idToken?{Authorization:`Bearer ${idToken}`}:{})},body:JSON.stringify({fields:{permissionProbe:{booleanValue:true}}})});
  return response.status;
}
async function main(){
  const approved=await auth('signInWithPassword',{email,password,returnSecureToken:true});
  let anon;
  try{
    anon=await auth('signUp',{returnSecureToken:true});
    const results={noSession:await probe(),anonymous:await probe(anon.idToken),approvedUser:await probe(approved.idToken)};
    console.log(JSON.stringify(results));
    if(results.noSession!==403||results.anonymous!==403||results.approvedUser!==409)throw new Error('Firestore write rules did not match expectations.');
    console.log('Verified: visitors and anonymous sessions cannot write; an approved user passes permission checks.');
  }finally{
    if(anon?.idToken)await auth('delete',{idToken:anon.idToken});
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
