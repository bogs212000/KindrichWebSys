'use strict';
const assert=require('node:assert/strict');

const project='demo-kindrich-sync';
const authPort=Number(process.env.KR_AUTH_PORT||19099);
const firestorePort=Number(process.env.KR_FS_PORT||18090);
const authUrl=`http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`;
const documentsUrl=`http://127.0.0.1:${firestorePort}/v1/projects/${project}/databases/(default)/documents`;
const fields=value=>Object.fromEntries(Object.entries(value).map(([key,item])=>[key,
  typeof item==='boolean'?{booleanValue:item}:{stringValue:String(item)}
]));
async function createAuthUser(name){
  const response=await fetch(authUrl,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:`${name}@example.test`,password:'Synthetic-Only-671!',returnSecureToken:true})});
  const body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body.error));
  return body;
}
async function patchAuthorization(id,token){
  const headers={'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  return fetch(`${documentsUrl}/authorizedUsers/${id}`,{method:'PATCH',headers,
    body:JSON.stringify({fields:fields({userId:id,active:true,admin:false})})});
}
async function getAuthorization(id,token){
  return fetch(`${documentsUrl}/authorizedUsers/${id}`,{headers:{Authorization:'Bearer '+token}});
}
async function seedAdmin(id){
  const response=await fetch(`${documentsUrl}/authorizedUsers/${id}`,{method:'PATCH',
    headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
    body:JSON.stringify({fields:fields({userId:id,active:true,admin:true})})});
  assert.equal(response.status,200,await response.text());
}

(async()=>{
  const admin=await createAuthUser('synthetic-admin');
  const member=await createAuthUser('synthetic-member');
  await seedAdmin(admin.localId);
  assert.equal((await getAuthorization(admin.localId,admin.idToken)).status,200,
    'approved Firebase admin should be able to verify their authorization');
  assert.equal((await getAuthorization(member.localId,member.idToken)).status,403,
    'unapproved Firebase user must not pass administrator preflight');
  assert.equal((await patchAuthorization('synthetic-target',admin.idToken)).status,200,
    'approved Firebase admin should create a user authorization');
  assert.equal((await patchAuthorization('synthetic-target',admin.idToken)).status,200,
    'approved Firebase admin should update an existing user authorization');
  assert.equal((await patchAuthorization('unauthorized-target',member.idToken)).status,403,
    'ordinary authenticated user must not authorize users');
  assert.equal((await patchAuthorization('anonymous-target',null)).status,403,
    'unauthenticated client must not authorize users');
  console.log('Firebase authorization rules passed: approved admin allowed; ordinary and unauthenticated clients denied.');
})().catch(error=>{console.error(error);process.exitCode=1});
