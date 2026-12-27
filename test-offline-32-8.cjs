"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const core=require("./public/offline-store"),q=require("./public/offline-outbox");
const clone=x=>structuredClone(x);
let count=0;const pass=s=>{count++;console.log("PASS: "+s);};
function fakeIDB(){
  const records=new Map();let exists=false,tail=Promise.resolve(),fail=false;
  return {fail(){fail=true;},records,open(){
    const req={};
    const db={close(){},objectStoreNames:{contains:()=>exists},createObjectStore(){exists=true;},
      transaction(){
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
function fakeSnapshotDB() {
  let record=null, exists=false, failWrite=false;
  const api={
    failNextWrite(){failWrite=true;},
    open(){
      const req={};
      const db={
        objectStoreNames:{contains:()=>exists},createObjectStore(){exists=true;},close(){},
        transaction(){
          let aborted=false, writes=[];
          const tx={error:null, abort(){aborted=true;tx.error=new Error("Aborted");queueMicrotask(()=>tx.onabort?.());},
            objectStore(){return {
              get(){const r={};queueMicrotask(()=>{r.result=record?structuredClone(record):undefined;r.onsuccess?.();});return r;},
              put(v){writes.push(()=>record=structuredClone(v));},
              delete(){writes.push(()=>record=null);}
            }}};
          setImmediate(()=>{
            if(aborted)return;
            if(failWrite&&writes.length){failWrite=false;tx.error=new Error("Quota exceeded");tx.onabort?.();return;}
            writes.forEach(fn=>fn());tx.oncomplete?.();
          });
          return tx;
        }
      };
      queueMicrotask(()=>{req.result=db;if(!exists)req.onupgradeneeded?.();req.onsuccess?.();});
      return req;
    }
  };return api;
}

const note={id:"n1",user_id:"A",title:"Old",content:"Text",course_id:null,updated_at:"2026-12-27T10:00:00.000Z"};
const desired={title:"New",content:"Text",course_id:null};
const shared=new Map();
const localStorage={getItem:k=>shared.get(k)||null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)};
function reset(){global.indexedDB=fakeIDB();shared.clear();shared.set("studyapp_token","tokenA");}
const ok=row=>({ok:true,status:200,json:async()=>({ok:true,row})});
const auth=()=>({ok:true,status:200,json:async()=>({user:{id:"A"}})});
const err=(status,data)=>({ok:false,status,json:async()=>data});
const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));};
function page({locks,handler,Channel,patch}={}){
 const nodes=new Map(),events={},listeners={},timers=new Map(),requests=[],applied=[],overlays=[];
 let id=0, reloads=0,denied=0,alerts=0;
 const get=k=>{if(!nodes.has(k))nodes.set(k,{hidden:false,dataset:{},textContent:"",disabled:false,addEventListener(e,fn){this[e]=fn;},close(){this.open=false;},showModal(){this.open=true;}});return nodes.get(k);};
 const document={documentElement:{lang:"ro"},hidden:false,getElementById:get,addEventListener:(e,fn)=>listeners[e]=fn};
 const navigator={onLine:true,locks};
 const window={OrbivyxOutbox:q,OrbivyxOfflineStore:{identity:async(token,owner)=>({userId:owner,fingerprint:"finger-"+owner,expiry:Date.now()+3600000}),enableDefault:core.enableDefault},
    OrbivyxOfflineBridge:{overlay:r=>overlays.push(clone(r)),apply:(...a)=>applied.push(a)},
    OrbivyxOffline:{revoke:()=>denied++,connected(){},confirmedChange:patch||(()=>true)},
    location:{reload(){reloads++;}},logout(){},alert(){alerts++;},addEventListener:(e,fn)=>events[e]=fn,confirm:()=>true};
 const fetch=async(url,opts)=>{
  if(url==="/auth/me")return auth();
  const request=JSON.parse(opts.body);requests.push(request);
  return handler?handler(request):ok({...note,id:request.id,...request.desired});
 };
 const ctx={window,document,navigator,localStorage,fetch,AbortController,crypto:global.crypto,structuredClone,
    MutationObserver:class{observe(){}},setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:i=>timers.delete(i),Date,console};
 if(Channel)ctx.BroadcastChannel=Channel;
 vm.runInNewContext(fs.readFileSync(require.resolve("./public/offline-edit.js"),"utf8"),ctx);
 const c=window.OrbivyxOfflineEdit;
 function fire(ms){const t=[...timers.entries()].find(([,x])=>x.ms===ms);assert(t,"missing timer "+ms);timers.delete(t[0]);t[1].fn();}
 return {c,get,requests,applied,overlays,events,listeners,timers,fire,reloads:()=>reloads,denied:()=>denied,alerts:()=>alerts};
}
function fakeLocks(){
 let held=false,max=0,calls=0;
 return {async request(name,opts,fn){assert(name.startsWith("orbivyx-sync:"));assert(opts.ifAvailable);calls++;
  if(held)return fn(null);held=true;max=Math.max(max,1);
  try{return await fn({name});}finally{held=false;}
 },calls:()=>calls,max:()=>max};
}
async function testLock(){
 reset();await q.enqueue("A","note",note,desired);
 const locks=fakeLocks();let release,started;
 const reached=new Promise(r=>started=r);
 const p1=page({locks,handler:async()=>{started();await new Promise(r=>release=r);return ok({...note,...desired});}});
 const p2=page({locks});
 await p1.c.attach("tokenA","A");await p2.c.attach("tokenA","A");
 const running=p1.get("offline-sync-retry").click();await reached;
 await p2.get("offline-sync-retry").click();
 assert.equal(p2.requests.length,0);assert([...p2.timers.values()].some(t=>t.ms===1500));
 release();await running;
 await p2.get("offline-sync-retry").click();assert.equal(p2.requests.length,0);assert.equal((await q.list("A")).length,0);
 assert.equal(locks.max(),1);assert(locks.calls()>=3);p1.c.detach();p2.c.detach();
 pass("Two same-account tabs use one network replay; second tab waits and refreshes without duplicate POST");
}
async function testMalformed(){
 reset();await q.enqueue("A","note",note,desired);
 let mode=0;
 const p=page({handler:()=>mode===0?err(409,{}):mode===1?err(400,{error:"proxy"}):mode===2?ok({...note,title:"Wrong"}):ok({...note,...desired})});
 await p.c.attach("tokenA","A");
 await p.get("offline-sync-retry").click();
 let r=(await q.list("A"))[0],attempt=r.attempt.id;
 assert(!r.conflict);assert.equal(p.applied.length,0);
 mode=1;await p.c.reconnect();await p.get("offline-sync-retry").click();
 r=(await q.list("A"))[0];assert.equal(r.attempt.id,attempt);assert(!r.conflict);
 mode=2;await p.c.reconnect();await p.get("offline-sync-retry").click();
 r=(await q.list("A"))[0];assert.equal(r.attempt.id,attempt);assert(!r.conflict);
 assert([...p.timers.values()].some(t=>t.ms===60000),"retry should back off after repeated sync failures");
 mode=3;await p.c.reconnect();await p.get("offline-sync-retry").click();
 assert.equal((await q.list("A")).length,0);assert(p.requests.every(r=>r.attemptId===attempt));p.c.detach();
 pass("Malformed 400/409 and wrong success cannot discard a pending edit; retries back off and preserve attempt ID");
}
async function testStarvation(){
 reset();for(let i=0;i<105;i++){
  const n={...note,id:"bad"+i},r=await q.enqueue("A","note",n,desired);
  await q.prepare("A",r.key,"bad-attempt"+i);await q.conflict("A",r.key,"bad-attempt"+i,n,"offline_conflict");
 }
 await q.enqueue("A","note",note,desired);const p=page();await p.c.attach("tokenA","A");await p.get("offline-sync-retry").click();
 const list=await q.list("A");assert.equal(list.length,105);assert(list.every(x=>x.conflict));assert.equal(p.requests.length,1);p.c.detach();
 pass("More than 100 conflicts cannot starve independent ready edits or create a tight replay loop");
}
async function testStale(){
 reset();let r=await q.enqueue("A","note",note,desired);await q.prepare("A",r.key,"first");
 const a=await q.ackChecked("A",r.key,"first",{...note,...desired});assert(a.applied);
 assert.equal((await q.ackChecked("A",r.key,"first",{...note,...desired})).applied,false);
 r=await q.enqueue("A","note",note,desired);await q.prepare("A",r.key,"conf");await q.conflict("A",r.key,"conf",note,"offline_conflict");
 const observed=await q.get("A",r.key);await q.enqueue("A","note",note,{...desired,title:"Newer"});
 await assert.rejects(q.resolve("A",r.key,"server",observed));
 assert.equal((await q.get("A",r.key)).desired.title,"Newer");
 pass("Stale acknowledgement and stale conflict selection cannot remove newer edits");
}
async function testOptout(){
 reset();await q.enqueue("A","note",note,desired);
 let release,started;const reached=new Promise(r=>started=r);let patches=0;
 const p=page({handler:async()=>{started();await new Promise(r=>release=r);return ok({...note,...desired});},patch:()=>{patches++;return true;}});
 await p.c.attach("tokenA","A");const running=p.get("offline-sync-retry").click();await reached;
 shared.set(core.DEVICE_PREF,"off");p.events.storage({key:core.DEVICE_PREF,newValue:"off"});release();await running;
 assert.equal(patches,0);assert.equal((await q.list("A")).length,1);assert.equal(p.applied.length,0);p.c.detach();
 pass("Opt-out while HTTP is in flight keeps durable attempt; no snapshot or UI update after revocation");
}
async function testSnapshot(){
 global.indexedDB=fakeSnapshotDB();const now=Date.now(),ident={userId:"A",fingerprint:"finger-a",expiry:now+3600000};
 const fixture={courses:[],notes:[note],tasks:[],scheduleEntries:[],sessions:[]};
 const saved=core.createSnapshot(ident,{id:"A"},fixture,now-2000);
 assert(await core.write(saved));const stale=core.createSnapshot(ident,{id:"A"},fixture,now+1);
 assert(await core.patchRow(ident,"note",note.id,{...note,...desired}));
 assert.equal(await core.write(stale,()=>true,now-1000),false);
 const current=await core.read();assert.equal(current.data.notes[0].title,"New");assert.equal(current.savedAt,saved.savedAt);
 pass("Slow full refresh from another tab cannot restore older data over a confirmed mutation");
}
async function testChannel(){
 reset();const all=[],messages=[];
 class Channel{constructor(name){assert.equal(name,"orbivyx-offline-change-v1");all.push(this);}
 postMessage(message){messages.push(clone(message));for(const c of all)if(c!==this)c.onmessage?.({data:message});}}
 const p1=page({Channel}),p2=page({Channel});
 await p1.c.attach("tokenA","A");await p2.c.attach("tokenA","A");
 await p1.c.save("note",note,desired,"tokenA");
 p2.fire(500);await settle();assert.equal(p2.c.recoveryStatus().count,1);assert.equal(p2.overlays.at(-1).desired.title,"New");
 await p1.get("offline-sync-retry").click();p2.fire(500);await settle();
 assert.equal(p2.c.recoveryStatus().count,0);assert.equal(p2.get("offline-sync-retry").textContent,"Reîncarcă");
 assert(messages.length>0&&messages.every(m=>JSON.stringify(m)==='{"type":"queue-changed"}'));
 assert.equal(p2.reloads(),0);p1.c.detach();p2.c.detach();
 pass("Cross-tab invalidation carries no personal data, restores queue view, and never auto-reloads an editor");
}
async function testMerge(){
 const m=require("./public/offline-campus-model");
 const a={id:"a",course_id:"c",title:"Calcul",day:1,startTime:"08:00",endTime:"10:00",room:"A",type:"lab",parity:"all",color:"#123456"};
 const b={...a,id:"b",day:2,room:"B"};
 const base=[a,b],mine=[{...a,room:"C"},b],other=[a,{...b,room:"D"}];
 const expected=[{...a,room:"C"},{...b,room:"D"}];
 assert.deepEqual(m.mergeSchedule(base,mine,other),expected);
 assert.equal(m.mergeSchedule(base,mine,[{...a,room:"E"},b]),null);
 assert.equal(m.mergeSchedule(base,[a],[a,{...b,room:"E"}]),null);
 // Different new IDs creating the same activity are not merged as duplicates.
 const newRow={...a,id:"111111111111111111",day:3};
 assert.equal(m.mergeSchedule(base,[...base,newRow],[...base,{...newRow,id:"222222222222222222"}]),null);
 reset();
 const r=await q.enqueue("A","schedule",{id:"timetable",entries:base},{entries:mine});
 await q.prepare("A",r.key,"first");await q.conflict("A",r.key,"first",{id:"timetable",user_id:"A",entries:other},"offline_conflict");
 const p=page({handler:req=>ok({id:"timetable",user_id:"A",entries:req.desired.entries})});
 await p.c.attach("tokenA","A");p.get("offline-sync-review").click();
 assert.equal(p.get("offline-conflict-keep").disabled,false);
 assert.equal(p.get("offline-conflict-keep").textContent,"Combină modificările");
 p.get("offline-conflict-keep").onclick();await settle();
 const pending=(await q.list("A"))[0];
 assert.deepEqual(pending.base.entries,other);assert.deepEqual(pending.desired.entries,expected);assert.equal(pending.conflict,null);
 await p.get("offline-sync-retry").click();assert.equal((await q.list("A")).length,0);
 assert.equal(p.requests.length,1);assert.deepEqual(p.requests[0].base.entries,other);assert.deepEqual(p.requests[0].desired.entries,expected);
 p.c.detach();
 pass("Explicit timetable merge preserves disjoint remote/local activities and rejects overlapping edits or duplicates");
}
(async()=>{await testMerge();await testLock();await testMalformed();await testStarvation();await testStale();await testOptout();await testSnapshot();await testChannel();console.log("ALL OFFLINE STABILITY TESTS PASSED ("+count+")");})().catch(err=>{console.error(err);process.exitCode=1;});
