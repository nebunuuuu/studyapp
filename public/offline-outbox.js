/* Orbivyx 32.2 — durable per-account edits. No credentials in this database. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports) module.exports=api;
  else root.OrbivyxOutbox=api;
})(globalThis,function(){
  "use strict";
  const DB="orbivyx-offline-edits", STORE="changes";
  const campus=typeof module==="object"&&module.exports?require("./offline-campus-model"):globalThis.OrbivyxOfflineCampusModel;
  const keyOf=(owner,kind,id,courseId)=>JSON.stringify(kind==="grade"?[owner,kind,courseId,id]:[owner,kind,id]);
  const value=(kind,row)=>row==null?null:kind==="schedule"?{entries:campus.scheduleValue(row.entries)}:kind==="attendance"?campus.attendanceValue(row):kind==="note"
    ? {title:row.title||"",content:row.content||"",course_id:row.course_id||null}
    : kind==="grade"?{categoryId:row.categoryId,label:row.label??"",value:Number(row.value),maxValue:Number(row.maxValue??10)}:{status:row.status};
  const baseline=(kind,row)=>row==null?null:({...value(kind,row),...(kind==="note"?{updated_at:row.updated_at}:kind==="grade"?{addedAt:row.addedAt||row.added_at||row.addedat||null}:{})});
  const equal=(kind,a,b)=>JSON.stringify(value(kind,a))===JSON.stringify(value(kind,b));
  const clone=v=>JSON.parse(JSON.stringify(v));
  const seed=(kind,row,owner)=>["schedule","attendance"].includes(kind)?{...value(kind,row),id:row.id,user_id:owner}:kind==="note"
    ? {id:row.id,user_id:owner,...baseline(kind,row)}
    : kind==="grade"?{id:row.id,user_id:owner,course_id:row.course_id,...baseline(kind,row)}:{id:row.id,user_id:owner,title:row.title,course_id:row.course_id||null,type:row.type||"tema",due:row.due,status:row.status,source:row.source||"manual",spAwarded:!!row.spAwarded};
  function newRecord(owner,kind,row,base){
    return {key:keyOf(owner,kind,row.id,row.course_id),owner,kind,id:row.id,...(kind==="grade"?{courseId:row.course_id,queuedAt:Date.now()}:{}),base,seed:seed(kind,row,owner),attempt:null,conflict:null};
  }
  function createRecord(old,owner,kind,row){
    if(old)throw Error("Duplicate local ID");
    return {...newRecord(owner,kind,row,null),desired:value(kind,row)};
  }
  function enqueueRecord(old,owner,kind,row,desired){
    if(old?.desired===null)throw Error("Item is pending deletion");
    if(old&&["schedule","attendance"].includes(kind)&&!equal(kind,old.desired,row))
      throw Error("Local campus item changed; reopen the editor");
    const record=old||newRecord(owner,kind,row,baseline(kind,row));
    if(!record.seed)record.seed=seed(kind,row,owner);
    record.desired=value(kind,desired);
    if(kind==="grade"&&!record.attempt)record.queuedAt=Date.now();
    if(!record.attempt&&!record.conflict&&equal(kind,record.base,record.desired)) return null;
    return record;
  }
  function removeRecord(old,owner,kind,row){
    if(old?.conflict)throw Error("Resolve the pending conflict first");
    if(old&&["schedule","attendance"].includes(kind)&&!equal(kind,old.desired,row))
      throw Error("Local campus item changed; reopen the editor");
    const record=old||newRecord(owner,kind,row,baseline(kind,row));
    // Never sent: discard a local-only creation without touching the server.
    if(record.base===null&&!record.attempt)return null;
    if(!record.seed)record.seed=seed(kind,row,owner);
    record.desired=null;
    if(kind==="grade"&&!record.attempt)record.queuedAt=Date.now();
    return record;
  }
  function prepareRecord(r,attemptId){
    if(!r||r.conflict) return r;
    if(!r.attempt){
      const operation=r.base===null?"create":r.desired===null?"delete":"update";
      const full=(x)=>r.kind==="task"&&x!==null
        ? {...r.seed,...x}:x;
      r.attempt={id:attemptId,operation,base:clone(operation==="delete"?full(r.base):r.base),
        desired:clone(operation==="create"?full(r.desired):r.desired)};
    }
    return r;
  }
  function ackRecord(r,attemptId,row){
    if(!r||r.attempt?.id!==attemptId) return r;
    r.base=baseline(r.kind,row);
    if(row)r.seed=seed(r.kind,row,r.owner);
    r.attempt=null;r.conflict=null;
    return equal(r.kind,r.base,r.desired)?null:r;
  }
  function conflictRecord(r,attemptId,current,error){
    if(!r||r.attempt?.id!==attemptId) return r;
    r.attempt=null;r.conflict={current,error};return r;
  }
  function mergeScheduleRecord(r){
    if(r?.kind!=="schedule"||r.conflict?.error!=="offline_conflict"||!r.base||!r.desired||!r.conflict.current)return null;
    return campus.mergeSchedule(r.base.entries,r.desired.entries,r.conflict.current.entries);
  }
  function resolveRecord(r,choice,expected){
    if(expected&&(!r?.conflict||JSON.stringify(r)!==JSON.stringify(expected)))throw Error("Conflict changed; review again");
    if(!r?.conflict)return r;
    if(choice==="server")return null;
    if(choice==="merge"){
      const combined=mergeScheduleRecord(r);
      if(!combined)throw Error("Schedule edits overlap; cannot merge");
      r.base=baseline(r.kind,r.conflict.current);r.seed=seed(r.kind,r.conflict.current,r.owner);
      r.desired={entries:combined};r.conflict=null;r.attempt=null;
      return equal(r.kind,r.base,r.desired)?null:r;
    }
    if(choice!=="local"||!r.conflict.current||["schedule","attendance"].includes(r.kind))throw Error("Cannot rebase");
    // A create collision is not a request to overwrite an unrelated item.
    if(r.base===null)throw Error("Cannot overwrite a collided ID");
    r.base=baseline(r.kind,r.conflict.current);
    r.seed=seed(r.kind,r.conflict.current,r.owner);
    r.conflict=null;r.attempt=null;
    return equal(r.kind,r.base,r.desired)?null:r;
  }
  function displayRow(r,current){
    if(r.desired===null)return null;
    if(!current&&!r.seed)return null;
    return {...(current||r.seed),...r.desired,id:r.id,user_id:r.owner,...(r.kind==="grade"?{course_id:r.courseId}:{})};
  }
  function open(){
    return new Promise((resolve,reject)=>{
      if(!globalThis.indexedDB)return reject(Error("IndexedDB unavailable"));
      const req=indexedDB.open(DB,1);let ended=false;
      const fail=()=>{if(!ended){ended=true;reject(req.error||Error("Offline storage unavailable"));}};
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:"key"});};
      req.onerror=fail;req.onblocked=fail;
      req.onsuccess=()=>{if(ended)req.result.close();else{ended=true;resolve(req.result);}};
    });
  }
  async function transaction(mode,work){
    const db=await open();
    try{return await new Promise((resolve,reject)=>{
      let result, failure;
      let tx;
      // Ask the browser to flush durable edits before reporting completion.
      // Older browsers may reject the optional transaction options.
      try{tx=mode==="readwrite"?db.transaction(STORE,mode,{durability:"strict"}):db.transaction(STORE,mode);}
      catch(error){if(mode!=="readwrite"||!(error instanceof TypeError))throw error;tx=db.transaction(STORE,mode);}
      const store=tx.objectStore(STORE);
      tx.oncomplete=()=>resolve(result);
      tx.onerror=()=>reject(failure||tx.error||Error("Storage write failed"));
      tx.onabort=()=>reject(failure||tx.error||Error("Storage aborted"));
      const fail=e=>{failure=e;try{tx.abort();}catch{reject(e);}};
      try{work(store,v=>{result=v;},fail);}catch(e){fail(e);}
    });}finally{db.close();}
  }
  const list=owner=>transaction("readonly",(s,done)=>{
    const req=s.getAll();req.onsuccess=()=>done(req.result.filter(r=>r.owner===owner));
  });
  const get=(owner,key)=>transaction("readonly",(s,done)=>{
    const req=s.get(key);req.onsuccess=()=>done(req.result?.owner===owner?req.result:null);
  });
  // Return whether this transaction actually accepted the response. A stale
  // response from a second tab must not render it or repeat a reward.
  const ackChecked=(owner,key,id,row)=>transaction("readwrite",(s,done,fail)=>{
    const req=s.get(key);
    req.onsuccess=()=>{try{
      const r=req.result;
      if(r?.owner!==owner||r.attempt?.id!==id){done({applied:false,next:null});return;}
      const next=ackRecord(r,id,row);
      if(next)s.put(next);else s.delete(key);
      done({applied:true,next});
    }catch(error){fail(error);}};
  });
  const mutate=(key,owner,fn)=>transaction("readwrite",(s,done,fail)=>{
    const req=s.get(key);
    req.onsuccess=()=>{try{
      const old=req.result||null;
      if(old&&old.owner!==owner)throw Error("Invalid owner");
      const next=fn(old);
      if(next)s.put(next);else s.delete(key);
      done(next);
    }catch(e){fail(e);}};
  });
  return {value,baseline,equal,keyOf,list,get,ackChecked,enqueueRecord,createRecord,removeRecord,displayRow,prepareRecord,ackRecord,conflictRecord,resolveRecord,mergeScheduleRecord,
    create:(owner,kind,row)=>mutate(keyOf(owner,kind,row.id,row.course_id),owner,r=>createRecord(r,owner,kind,row)),
    remove:(owner,kind,row)=>mutate(keyOf(owner,kind,row.id,row.course_id),owner,r=>removeRecord(r,owner,kind,row)),
    enqueue:(owner,kind,row,desired)=>mutate(keyOf(owner,kind,row.id,row.course_id),owner,r=>enqueueRecord(r,owner,kind,row,desired)),
    prepare:(owner,key,id)=>mutate(key,owner,r=>prepareRecord(r,id)),
    ack:(owner,key,id,row)=>mutate(key,owner,r=>ackRecord(r,id,row)),
    conflict:(owner,key,id,row,error)=>mutate(key,owner,r=>conflictRecord(r,id,row,error)),
    resolve:(owner,key,choice,expected)=>mutate(key,owner,r=>resolveRecord(r,choice,expected))};
});
