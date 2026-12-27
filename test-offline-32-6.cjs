"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const core=require("./public/offline-store"),q=require("./public/offline-outbox");
const clone=x=>structuredClone(x);
let count=0;const pass=s=>{count++;console.log("PASS: "+s);};
function fakeIDB({legacy=false}={}){
  const records=new Map();let exists=false,tail=Promise.resolve(),fail=false;
  const optionsSeen=[];
  return {fail(){fail=true;},records,optionsSeen,open(){
    const req={};
    const db={close(){},objectStoreNames:{contains:()=>exists},createObjectStore(){exists=true;},
      transaction(store,mode,options){
        if(options){optionsSeen.push(options.durability);if(legacy)throw new TypeError("Unsupported options");}
        let aborted=false,ops=[],writes=[],done;
        const prior=tail;tail=new Promise(r=>done=r);
        const tx={error:null,abort(){aborted=true;},objectStore(){return {
          get(key){const r={};ops.push(()=>{r.result=records.has(key)?clone(records.get(key)):undefined;r.onsuccess?.();});return r;},
          getAll(){const r={};ops.push(()=>{r.result=[...records.values()].map(clone);r.onsuccess?.();});return r;},
          put(v){writes.push(()=>records.set(v.key,clone(v)));},delete(k){writes.push(()=>records.delete(k));}
        };}};
        prior.then(()=>setImmediate(()=>{
          ops.forEach(fn=>fn());
          if(aborted||(fail&&writes.length)){fail=false;tx.error=Error("Write failed");tx.onabort?.();}
          else{writes.forEach(fn=>fn());tx.oncomplete?.();}
          done();
        }));
        return tx;
      }};
    queueMicrotask(()=>{req.result=db;if(!exists)req.onupgradeneeded?.();req.onsuccess?.();});
    return req;
  }};
}

const note={id:"n1",user_id:"A",title:"Old",content:"Text",course_id:null,updated_at:"2026-12-27T10:00:00.000Z"};
const desired={title:"Recovered",content:"Text",course_id:null};
const shared=new Map([["studyapp_token","tokenA"]]);
const localStorage={getItem:k=>shared.get(k)||null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)};
function page({failRead=false,failPatch=false}={}){
  const nodes=new Map(),events={},listeners={},timers=new Map(),requests=[],overlays=[],applied=[];
  let id=0, reloads=0, reads=0, patchFails=failPatch;
  const get=k=>{if(!nodes.has(k))nodes.set(k,{hidden:false,dataset:{},textContent:"",disabled:false,addEventListener(e,fn){this[e]=fn;},close(){this.open=false;},showModal(){this.open=true;}});return nodes.get(k);};
  const document={documentElement:{lang:"ro"},hidden:false,getElementById:get,addEventListener:(e,fn)=>listeners[e]=fn};
  const navigator={onLine:true};
  const window={OrbivyxOutbox:{...q,list:async owner=>{if(failRead&&++reads===1)throw Error("temporary IndexedDB failure");return q.list(owner);}},
    OrbivyxOfflineStore:{identity:async(token,owner)=>({userId:owner,fingerprint:"finger-"+owner,expiry:Date.now()+3600000}),enableDefault:core.enableDefault},
    OrbivyxOfflineBridge:{overlay:r=>overlays.push(clone(r)),apply:(...a)=>applied.push(a)},
    OrbivyxOffline:{revoke(){},connected(){},confirmedChange:async()=>{if(patchFails){patchFails=false;return false;}return true;}},
    location:{reload(){reloads++;}},logout(){},alert(){},addEventListener:(e,fn)=>events[e]=fn,confirm:()=>true};
  const fetch=async(url,opts)=>{
    if(url==="/auth/me")return{ok:true,status:200,json:async()=>({user:{id:"A"}})};
    const request=JSON.parse(opts.body);requests.push(request);
    return {ok:true,status:200,json:async()=>({ok:true,row:{...note,...request.desired}})};
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./public/offline-edit.js"),"utf8"),{
    window,document,navigator,localStorage,fetch,AbortController,crypto:global.crypto,
    MutationObserver:class{observe(){}},setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:i=>timers.delete(i),Date,console});
  const c=window.OrbivyxOfflineEdit;
  return {c,get,navigator,requests,overlays,applied,reloads:()=>reloads,timers};
}
async function run(){
  global.indexedDB=fakeIDB({legacy:true});
  const first=page();await first.c.attach("tokenA","A");first.c.disconnect();
  await first.c.save("note",note,desired,"tokenA");
  const [record]=await q.list("A");assert.equal(record.desired.title,"Recovered");assert(global.indexedDB.optionsSeen.includes("strict"));
  await q.prepare("A",record.key,"original-attempt");
  first.c.detach();
  const cold=page();cold.navigator.onLine=false;await cold.c.attach("tokenA","A",false,true);
  assert.equal(cold.c.recoveryStatus().count,1);assert(!cold.c.canQueue());
  const snap={notes:[note],tasks:[],courses:[]};cold.c.overlaySnapshot(snap);
  assert.equal(snap.notes[0].title,"Recovered");assert(!cold.c.beforeLogout(false));
  cold.navigator.onLine=true;await cold.c.reconnect();assert.equal(cold.reloads(),1);
  assert.equal((await q.list("A"))[0].attempt.id,"original-attempt");cold.c.detach();
  pass("Cold reopen recovers durable pending content and attempt; does not write before authentication");
  const online=page({failPatch:true});await online.c.attach("tokenA","A");
  await online.get("offline-sync-retry").click();
  assert.equal(online.requests.length,1);assert.equal((await q.list("A"))[0].attempt.id,"original-attempt");
  await online.c.reconnect();await online.get("offline-sync-retry").click();
  assert.equal(online.requests.length,2);assert.equal(online.requests[0].attemptId,online.requests[1].attemptId);
  assert.equal((await q.list("A")).length,0);online.c.detach();
  pass("Failed snapshot patch retains attempt; replay uses identical ID and clears only after local recovery");
  await q.enqueue("A","note",note,desired);
  const retry=page({failRead:true});await retry.c.attach("tokenA","A");
  assert(!retry.c.canQueue());assert(retry.c.recoveryStatus().error);assert(!retry.c.beforeLogout(false));
  await retry.get("offline-sync-retry").click();assert(retry.c.canQueue());assert(!retry.c.recoveryStatus().error);
  assert.equal(retry.overlays.at(-1).desired.title,"Recovered");assert.equal((await q.list("A")).length,0);
  retry.c.detach();pass("Transient IndexedDB read failure is recoverable without reload");
  await q.enqueue("A","note",note,desired);
  shared.set(core.DEVICE_PREF,"off");const off=page();await off.c.attach("tokenA","A");
  assert.equal(off.overlays.length,0);assert(!off.c.canQueue());await off.get("offline-sync-retry").click();
  assert.equal(off.requests.length,0);assert.equal((await q.list("A")).length,1);
  shared.delete(core.DEVICE_PREF);core.enableDefault({fingerprint:"finger-A",expiry:Date.now()+10000},localStorage);
  assert(await off.c.resume());assert.equal(off.overlays.length,1);
  await off.get("offline-sync-retry").click();assert.equal((await q.list("A")).length,0);off.c.detach();
  pass("Device opt-out pauses replay and overlay; explicit re-enable recovers pending changes");
  await q.enqueue("A","note",note,desired);shared.set("studyapp_token","tokenB");const b=page();await b.c.attach("tokenB","B");
  assert.equal(b.c.recoveryStatus().count,0);assert.equal(b.overlays.length,0);assert.equal((await q.list("A")).length,1);
  b.c.detach();pass("Other account cannot view or send recovered changes");
  global.indexedDB=fakeIDB();await q.enqueue("A","note",note,desired);
  assert(global.indexedDB.optionsSeen.includes("strict"));assert.equal((await q.list("A")).length,1);
  pass("Strict durability requested where supported and legacy browsers can still commit");
  console.log("ALL OFFLINE PERSISTENCE TESTS PASSED ("+count+")");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
