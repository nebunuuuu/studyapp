/* 33.6: shared notebook validation, three-way merge and CAS sync. No tokens in records. */
(function(root,factory){const v=factory();if(typeof module==="object"&&module.exports)module.exports=v;else root.OrbivyxMathCloud=v;})(globalThis,function(){
"use strict";
const LIMIT=20,MAX_BYTES=256000;
const empty=()=>({revision:0,base:[],pending:null});
function books(value){
 if(!Array.isArray(value)||value.length>LIMIT)throw Error("notebook_limit");
 const ids=new Set(),out=value.map(b=>{
  if(!b||typeof b.id!=="string"||!/^[a-zA-Z0-9-]{1,80}$/.test(b.id)||ids.has(b.id)||typeof b.title!=="string"||b.title.length>100||typeof b.courseId!=="string"||b.courseId.length>128||typeof b.source!=="string"||b.source.split("\n").length>40||b.source.split("\n").some(x=>x.length>512))throw Error("invalid_notebook");
  ids.add(b.id);return {id:b.id,title:b.title,courseId:b.courseId,source:b.source};
 });
 if(JSON.stringify(out).length>MAX_BYTES)throw Error("notebook_limit");return out;
}
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
function metadata(v){
 if(v==null)return empty();
 if(!revision(v.revision))throw Error("invalid_revision");
 const base=books(v.base),pending=v.pending===null?null:books(v.pending);
 return {revision:v.revision,base,pending};
}
function record(v){if(!v||v.version!==1)throw Error("invalid_notebook");const b=books(v.books);return {version:1,books:b,active:b.some(x=>x.id===v.active)?v.active:"demo",cloud:metadata(v.cloud)};}
const eq=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const sort=a=>a.slice().sort((x,y)=>x.id<y.id?-1:x.id>y.id?1:0);
const same=(a,b)=>eq(sort(a),sort(b));
function merge(base,local,remote){
 const bm=new Map(base.map(b=>[b.id,b])),lm=new Map(local.map(b=>[b.id,b])),rm=new Map(remote.map(b=>[b.id,b]));
 const merged=[],conflicts=[];
 for(const id of new Set([...local,...remote,...base].map(b=>b.id))){
  const b=bm.get(id),l=lm.get(id),r=rm.get(id);let chosen;
  if(eq(l,r))chosen=l;else if(eq(l,b))chosen=r;else if(eq(r,b))chosen=l;else{conflicts.push({id,local:l||null,remote:r||null});continue;}
  if(chosen)merged.push(chosen);
 }
 return {merged,conflicts};
}
function preserveBoth(result,idFactory,suffix){
 const merged=result.merged.slice(),ids=new Set(merged.map(b=>b.id));
 for(const c of result.conflicts){
  const keep=c.remote||c.local;if(keep){merged.push(keep);ids.add(keep.id);}
  if(c.remote&&c.local){
   const id=idFactory();if(ids.has(id))throw Error("invalid_notebook");ids.add(id);
   merged.push({...c.local,id,title:c.local.title.slice(0,Math.max(0,100-suffix.length))+suffix});
  }
 }
 return books(merged);
}
const response=v=>{if(!v||!revision(v.revision))throw Error("invalid_revision");return {revision:v.revision,books:books(v.books)};};
const makeRecord=(old,b,cloud)=>record({version:1,books:b,active:old.books.length===0&&b.length?b[0].id:old.active,cloud});
/* read() returns {record, ...identity}; commit(snapshot, next) must compare-and-set
   the local record and reject stale session/unsaved editor changes. PUT is CAS. */
async function syncOnce({read,commit,get,put,canWrite,keepBoth=false,idFactory,suffix=" (local)",current=()=>true}){
 const remote=response(await get());if(!current())return {status:"stale"};
 const snap=read();if(!snap)return {status:"stale"};const old=record(snap.record);
 let meta=old.cloud;
 if(meta.pending&&same(meta.pending,remote.books))meta={revision:remote.revision,base:remote.books,pending:null};
 const mergeResult=merge(meta.base,old.books,remote.books);
 if(mergeResult.conflicts.length&&!keepBoth)return {status:"conflict",conflicts:mergeResult.conflicts};
 let desired;
 try{desired=mergeResult.conflicts.length?preserveBoth(mergeResult,idFactory,suffix):books(mergeResult.merged);}catch(e){if(e.message==="notebook_limit")return {status:"limit"};throw e;}
 const needsWrite=!same(desired,remote.books);
 if(!needsWrite){
  const next=makeRecord(old,desired,{revision:remote.revision,base:remote.books,pending:null});
  return {status:commit(snap,next)?"synced":"retry"};
 }
 // Persist the merged local state and exact pending payload BEFORE contacting the server.
 const next=makeRecord(old,desired,{revision:remote.revision,base:remote.books,pending:canWrite()?desired:null});
 if(!commit(snap,next))return {status:"retry"};
 if(!canWrite())return {status:"locked"};
 const ack=await put({revision:remote.revision,books:desired});if(!current())return {status:"stale"};
 if(ack.conflict)return {status:"retry"};
 const confirmed=response(ack);
 if(!same(confirmed.books,desired))return {status:"retry"};
 // The user may have edited again while PUT ran. Preserve those edits, only advance base.
 const latest=read();if(!latest)return {status:"stale"};
 const rec=record(latest.record);
 if(!rec.cloud.pending||!same(rec.cloud.pending,desired))return {status:"retry"};
 const updated=makeRecord(rec,rec.books,{revision:confirmed.revision,base:confirmed.books,pending:null});
 return {status:commit(latest,updated)?(same(updated.books,confirmed.books)?"synced":"retry"):"retry"};
}
return Object.freeze({books,record,metadata,empty,revision,same,merge,preserveBoth,syncOnce});
});
