/* Pure, deterministic operation planning; also loaded by Node regression tests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.KindrichSyncCore=api})(globalThis,function(){
'use strict';
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const ignored=new Set(['updatedAt','totalsUpdatedAt','projectId','recordType','recordStorage']);
function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object'){return Object.fromEntries(Object.keys(x).filter(k=>!ignored.has(k)).sort().map(k=>[k,canonical(x[k])]))}return x}
const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function conflict(path){const e=new Error('Concurrent change: '+path);e.code='sync/conflict';throw e}
function reconcile(current,before,after,path){
 if(eq(current,after))return current;
 if(eq(current,before))return clone(after);
 if(before==null||after==null||current==null)conflict(path);
 if([current,before,after].every(x=>typeof x==='object'&&!Array.isArray(x))){
   const result=clone(current);for(const k of new Set([...Object.keys(before),...Object.keys(after)])){if(ignored.has(k)||eq(before[k],after[k]))continue;const v=reconcile(current[k],before[k],after[k],path+'.'+k);if(v===undefined)delete result[k];else result[k]=v}return result;
 }
 conflict(path);
}
function keyed(a){return Array.isArray(a)&&a.every(x=>x&&typeof x==='object'&&x.id!=null)&&new Set(a.map(x=>String(x.id))).size===a.length}
function fingerprint(x){return JSON.stringify(canonical(x))}
function changes(before,after){const out=[];for(const key of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){if(['activeUser','updatedAt','__projectCollectionsSplit'].includes(key))continue;const a=before[key],b=after[key];if(eq(a,b))continue;for(const rows of [a,b])if(Array.isArray(rows)&&rows.some(x=>x&&typeof x==='object'&&x.id!=null)&&!keyed(rows))conflict(key+': ambiguous record identifiers');if(keyed(a||[])&&keyed(b||[])&&(Array.isArray(a)||Array.isArray(b))){const old=new Map((a||[]).map(x=>[String(x.id),x])),next=new Map((b||[]).map(x=>[String(x.id),x]));for(const id of new Set([...old.keys(),...next.keys()])){if(!eq(old.get(id),next.get(id))){if(key==='logs'&&!next.has(id))continue;out.push({key,id,before:clone(old.get(id))??null,after:clone(next.get(id))??null})}}}else out.push({key,id:null,before:clone(a)??null,after:clone(b)??null});}return out}
function applyChange(current,c){if(c.id===null)return reconcile(current??null,c.before,c.after,c.key);const rows=Array.isArray(current)?clone(current):[],i=rows.findIndex(r=>String(r?.id)===c.id),old=i<0?null:rows[i],next=reconcile(old,c.before,c.after,c.key+'/'+c.id);if(next==null){if(i>=0)rows.splice(i,1)}else if(i>=0)rows[i]=next;else rows.push(next);return rows}
function overlay(workspace,operations){const result=clone(workspace);for(const op of operations){for(const c of op.changes){try{result[c.key]=applyChange(result[c.key],c)}catch{ /* Keep confirmed record visible on conflict; queue retains intended edit. */ }}}return result}
// Reconstruct the read model by project AND record type. Historical arrays may
// contain identical record identifiers in different projects.
function mergeProjectSources(shared, parents, documents, types) {
  const result={...shared}, projects=new Map((shared.projects||[]).map(p=>[String(p.id),p]));
  const byType=new Map();
  const scope=r=>String(r.project ?? r.projectId ?? '');
  function group(type,owner) {
    const groups=byType.get(type);
    if(!groups.has(owner)) groups.set(owner,new Map());
    return groups.get(owner);
  }
  function put(map,row) {
    map.set(row.id==null ? Symbol() : String(row.id),row);
  }
  for(const type of types) {
    byType.set(type,new Map());
    for(const row of shared[type]||[]) if(row)put(group(type,scope(row)),row);
  }
  for(const {id,data} of parents) {
    const owner=String(id),meta={...data,id};
    for(const type of types) {
      delete meta[type];
      if(!Array.isArray(data[type]))continue;
      const records=group(type,owner);
      records.clear(); // An explicitly supplied legacy array supersedes that project's shared copy.
      for(const row of data[type]) if(row)put(records,{...row,project:id});
    }
    projects.set(owner,{...projects.get(owner),...meta});
  }
  for(const {projectId,type,data} of documents) {
    if(byType.has(type)&&data?.id!=null)put(group(type,String(projectId)),{...data,project:projectId,projectId});
  }
  result.projects=[...projects.values()];
  for(const [type,groups] of byType)result[type]=Array.from(groups.values()).flatMap(records=>[...records.values()]);
  return result;
}
return {clone,eq,fingerprint,reconcile,changes,applyChange,overlay,mergeProjectSources};
});
