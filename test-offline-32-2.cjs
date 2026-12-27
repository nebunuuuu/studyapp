"use strict";
const assert=require("node:assert/strict"), fs=require("node:fs"),vm=require("node:vm");
const q=require("./public/offline-outbox"),{validate,createOfflineSync,attachOfflineSyncRoutes}=require("./offline-sync");
const clone=x=>structuredClone(x);
let count=0;const pass=s=>{count++;console.log("PASS: "+s);};
const note={id:"n1",user_id:"A",title:"Old",content:"Text",course_id:null,updated_at:"2026-12-27T10:00:00.000Z"};
const desired={title:"New",content:"Text",course_id:null};
const task={id:"t1",user_id:"A",status:"todo",title:"Exam",due:"2026-12-30",spAwarded:false};
function transitionTests(){
  let r=q.enqueueRecord(null,"A","note",note,desired);
  assert.equal(r.base.title,"Old");assert.equal(r.desired.title,"New");
  r=q.enqueueRecord(r,"A","note",{...note,title:"New"},{...desired,title:"Second"});
  assert.equal(r.base.title,"Old");assert.equal(r.desired.title,"Second");
  r=q.prepareRecord(r,"1");
  r=q.enqueueRecord(r,"A","note",note,{...desired,title:"Third"});
  assert.equal(r.attempt.desired.title,"Second");
  r=q.ackRecord(r,"1",{...note,title:"Second",updated_at:"2026-12-27T10:01:00.000Z"});
  assert.equal(r.base.title,"Second");assert.equal(r.desired.title,"Third");assert.equal(r.attempt,null);
  r=q.prepareRecord(r,"2");
  assert(r===q.ackRecord(r,"1",note));
  assert.equal(q.ackRecord(r,"2",{...note,title:"Third"}),null);
  pass("Coalescing preserves original baseline, in-flight attempt and newer input; stale acknowledgement ignored");
  r=q.enqueueRecord(null,"A","task",task,{status:"done"});
  assert.equal(q.enqueueRecord(r,"A","task",task,{status:"todo"}),null);
  r=q.prepareRecord(q.enqueueRecord(null,"A","note",note,desired),"3");
  const remote={...note,title:"Remote",updated_at:"2026-12-27T10:02:00.000Z"};
  r=q.conflictRecord(r,"3",remote,"offline_conflict");
  assert.equal(q.prepareRecord(r,"new").attempt,null);
  assert.equal(q.resolveRecord(clone(r),"server"),null);
  const local=q.resolveRecord(clone(r),"local");
  assert.equal(local.base.title,"Remote");assert.equal(local.desired.title,"New");
  assert.throws(()=>q.resolveRecord({...r,conflict:{current:null}},"local"));
  assert.notEqual(q.keyOf("A","note","n1"),q.keyOf("B","note","n1"));
  pass("Undo before sync removes redundant write; conflicts stop retries and require explicit choice");
}
// Minimal serial IndexedDB model, including durable transaction completion and failure.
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
async function storageTests(){
  global.indexedDB=fakeIDB();
  await Promise.all([q.enqueue("A","note",note,desired),q.enqueue("A","note",note,{...desired,title:"Latest"})]);
  const [r]=await q.list("A");assert.equal(r.desired.title,"Latest");assert.equal(r.base.title,"Old");
  await q.enqueue("B","task",task,{status:"done"});assert.equal((await q.list("A")).length,1);assert.equal((await q.list("B")).length,1);
  const a=await q.prepare("A",r.key,"attempt");
  assert.equal((await q.prepare("A",r.key,"retry")).attempt.id,a.attempt.id);
  global.indexedDB.fail();await assert.rejects(q.ack("A",r.key,"attempt",{...note,title:"Latest"}));
  assert.equal((await q.list("A"))[0].attempt.id,"attempt");
  await q.ack("A",r.key,"attempt",{...note,title:"Latest"});assert.equal((await q.list("A")).length,0);
  assert.equal((await q.list("B")).length,1);
  pass("Durable transaction failure retains attempt; owner isolation and retry persistence");
}
function serviceFixture(){
  let n=clone(note),t=clone(task),rewardCount=0,noteWrites=0,taskWrites=0;
  let owned=true;
  const client={async query(sql,args){
    if(sql.startsWith("SELECT * FROM notes"))return {rows:n&&n.id===args[0]&&n.user_id===args[1]?[clone(n)]:[]};
    if(sql.startsWith("SELECT id FROM courses"))return {rows:owned?[{id:args[0]}]:[]};
    if(sql.startsWith("UPDATE notes")){assert.equal(args[1],"A");noteWrites++;n={...n,title:args[2],content:args[3],course_id:args[4],updated_at:"2026-12-27T11:00:00.000Z"};return {rows:[clone(n)]};}
    if(sql.startsWith("SELECT * FROM tasks"))return {rows:t&&t.id===args[0]&&t.user_id===args[1]?[clone(t)]:[]};
    if(sql.startsWith("UPDATE tasks")){assert.equal(args[1],"A");taskWrites++;t.status=args[2];return {rows:[clone(t)]};}
    throw Error("Unexpected SQL "+sql);
  }};
  const service=createOfflineSync({withWalletTransaction:async(user,fn)=>fn(client,{id:user}),mapNoteRow:clone,mapTaskRow:clone,
    awardTaskOnTimeLocked:async()=>{if(t.spAwarded)return null;t.spAwarded=true;rewardCount++;return {gained:5,balance:5};}});
  return {service,changeNote:patch=>{n={...n,...patch};},removeNote:()=>n=null,denyCourse:()=>owned=false,
    stats:()=>({rewardCount,noteWrites,taskWrites})};
}
async function serverTests(){
  const f=serviceFixture(),apply=f.service.apply;
  const change={kind:"note",id:"n1",base:q.baseline("note",note),desired};
  assert(validate(change));assert.equal(validate({...change,base:{}}),null);
  assert.equal(validate({...change,id:"' OR 1=1"}),null);
  assert.equal(validate({...change,desired:{...desired,title:"x".repeat(513)}}),null);
  assert.equal(validate({kind:"task",id:"t1",base:{status:"todo"},desired:{status:"invalid"}}),null);
  assert.equal((await apply("B",change)).error,"offline_missing");
  assert.equal((await apply("A",change)).ok,true);
  assert.equal((await apply("A",change)).ok,true);
  assert.equal(f.stats().noteWrites,1);
  f.changeNote({title:"Other device",updated_at:"2026-12-27T12:00:00.000Z"});
  assert.equal((await apply("A",change)).error,"offline_conflict");
  assert.equal(f.stats().noteWrites,1);
  f.removeNote();assert.equal((await apply("A",change)).error,"offline_missing");
  const f2=serviceFixture();f2.denyCourse();
  assert.equal((await f2.service.apply("A",{...change,desired:{...desired,course_id:"not-owned"}})).error,"offline_course_missing");
  pass("Server rejects invalid input, other owners, deleted notes and unauthorized course; lost note acknowledgement is idempotent");
  const taskChange={kind:"task",id:"t1",base:{status:"todo"},desired:{status:"done"}};
  assert.equal((await apply("A",taskChange)).reward.gained,5);
  assert.equal((await apply("A",taskChange)).ok,true);
  assert.equal(f.stats().taskWrites,1);assert.equal(f.stats().rewardCount,1);
  await apply("A",{...taskChange,base:{status:"done"},desired:{status:"todo"}});
  await apply("A",taskChange);assert.equal(f.stats().rewardCount,1);
  pass("Task status retries and reopen/complete never award duplicate points");
  let handler;attachOfflineSyncRoutes({post(path,fn){assert.equal(path,"/offline/changes");handler=fn;}},f.service);
  const invoke=async(userId,body)=>{let code=200,data;await handler({userId,body},{status(c){code=c;return this;},json(v){data=v;return v;}});return {code,data};};
  assert.equal((await invoke("B",taskChange)).code,409);
  assert.equal((await invoke("A",{})).code,400);
  assert.equal((await invoke("A",taskChange)).code,200);
  pass("Route exposes controlled 200, 400 and 409 responses");
}
async function controllerTests(){
  global.indexedDB=fakeIDB();
  let requests=[],applied=[],overlaid=[],reloads=0,denied=0,live=true,loseAck=false;
  const data=new Map([["studyapp_token","tokenA"]]);
  const localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const core=require("./public/offline-store");
  const nodes=new Map(),events={},listeners={},timers=new Map();let id=0;
  function get(k){if(!nodes.has(k))nodes.set(k,{hidden:false,dataset:{},textContent:"",disabled:false,addEventListener(e,fn){this[e]=fn;},close(){this.open=false;},showModal(){this.open=true;}});return nodes.get(k);}
  const document={documentElement:{lang:"ro"},hidden:false,getElementById:get,addEventListener:(e,fn)=>listeners[e]=fn};
  const navigator={onLine:true};
  const window={OrbivyxOutbox:q,OrbivyxOfflineStore:{identity:async(token,owner)=>({userId:owner,fingerprint:"finger-"+owner,expiry:Date.now()+3600000}),enableDefault:core.enableDefault},
    OrbivyxOfflineBridge:{overlay:r=>overlaid.push(clone(r)),apply:(...a)=>applied.push(a)},
    OrbivyxOffline:{revoke:()=>denied++,changed(){},connected(){}},location:{reload(){reloads++;}},logout(){},alert(){},
    addEventListener:(e,fn)=>events[e]=fn,confirm:()=>true};
  const f=serviceFixture();
  const fetch=async(url,opts)=>{
    requests.push(url);
    if(!live)throw Error("Network");
    if(url==="/auth/me")return{ok:true,status:200,json:async()=>({user:{id:"A"}})};
    const result=await f.service.apply("A",JSON.parse(opts.body));
    if(loseAck){loseAck=false;throw Error("Response lost");}
    return {ok:!!result.ok,status:result.ok?200:409,json:async()=>result};
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./public/offline-edit.js"),"utf8"),{
    window,document,navigator,localStorage,fetch,AbortController,crypto:global.crypto,
    MutationObserver:class{observe(){}},setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:i=>timers.delete(i),Date,console});
  const c=window.OrbivyxOfflineEdit;
  const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));};
  function timer(ms){const pair=[...timers].find(([,x])=>x.ms===ms);assert(pair,"Missing timer "+ms);timers.delete(pair[0]);pair[1].fn();}
  await c.attach("tokenA","A",false,true);
  assert(!c.canQueue());assert.equal(localStorage.getItem(core.CONSENT),null);
  await c.attach("tokenA","A");assert(c.canQueue());assert(get("offline-sync-bar").hidden);
  assert.equal(localStorage.getItem(core.CONSENT),"finger-A");
  pass("Cold launch never grants permission; authenticated online launch enables outbox by default");
  live=false;c.disconnect();assert(!get("offline-sync-bar").hidden);assert(c.offline());
  await c.save("note",note,desired,"tokenA");assert.equal((await q.list("A")).length,1);assert.equal(requests.length,0);
  assert.equal(reloads,0);assert.equal(overlaid.at(-1).desired.title,"New");assert(!c.beforeLogout(false));
  timer(15000);await settle();timer(30000);await settle();timer(60000);await settle();
  assert([...timers.values()].some(t=>t.ms===60000));assert.equal(requests.length,3);
  document.hidden=true;listeners.visibilitychange();assert(![...timers.values()].some(t=>t.ms===60000));
  document.hidden=false;listeners.visibilitychange();
  pass("Warm disconnect remains nonblocking, saves locally, retries 15/30/60 seconds, and pauses background timers");
  live=true;events.online();await settle();loseAck=true;timer(0);await settle();
  assert.equal(f.stats().noteWrites,1);assert.equal((await q.list("A")).length,1);
  await c.reconnect();await settle();timer(0);await settle();
  assert.equal(f.stats().noteWrites,1);assert.equal((await q.list("A")).length,0);
  assert.equal(applied.at(-1)[1].title,"New");assert.equal(reloads,0);assert(get("offline-sync-bar").hidden);
  pass("Reconnect validates account and retries lost acknowledgement without duplicate server write or reload");
  // Multiple inputs must retain the first scheduled sync, not endlessly defer it.
  await c.save("note",{...note,title:"New",updated_at:"2026-12-27T11:00:00.000Z"},{...desired,title:"Next"},"tokenA");
  const firstTimer=[...timers.entries()].find(([,t])=>t.ms===600);assert(firstTimer);
  await c.save("note",{...note,title:"Next",updated_at:"2026-12-27T11:00:00.000Z"},{...desired,title:"Latest"},"tokenA");
  assert(timers.has(firstTimer[0]));timer(600);await settle();
  assert.equal((await q.list("A")).length,0);
  assert.equal(applied.at(-1)[1].title,"Latest");
  pass("Continuous typing retains the first sync deadline and sends latest durable value");
  c.disconnect();await c.save("task",task,{status:"done"},"tokenA");
  c.detach();data.set("studyapp_token","tokenB");data.set(core.DEVICE_PREF,"off");
  overlaid=[];await c.attach("tokenB","B");assert.equal(overlaid.length,0);assert(c.beforeLogout(false));
  assert(!c.canQueue());assert.equal(localStorage.getItem(core.CONSENT),null);
  assert.equal((await q.list("A")).length,1);assert.equal(denied,0);
  pass("Account switch hides pending changes from the other account and respects device opt-out");
}
(async()=>{transitionTests();await storageTests();await serverTests();await controllerTests();console.log("ALL OFFLINE OUTBOX TESTS PASSED ("+count+")");})().catch(err=>{console.error(err);process.exitCode=1;});
