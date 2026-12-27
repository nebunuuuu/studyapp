"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const q=require("./public/offline-outbox"),{validate,createOfflineSync}=require("./offline-sync");
const clone=x=>structuredClone(x);
let count=0;const pass=s=>{count++;console.log("PASS: "+s);};
const id="0123456789abcdef01", id2="0123456789abcdef02", id3="0123456789abcdef03", id4="0123456789abcdef04";
const note={id,user_id:"A",title:"",content:"",course_id:null,updated_at:"2026-12-27T10:00:00.000Z"};
const task={id:id2,user_id:"A",title:"Exam",course_id:null,type:"examen",due:"2030-01-02",status:"todo",source:"manual",spAwarded:false};
function transitionTests(){
  let r=q.createRecord(null,"A","note",note);
  assert.equal(q.displayRow(r,null).id,id);
  r=q.enqueueRecord(r,"A","note",note,{title:"Local",content:"abc",course_id:null});
  assert.equal(r.base,null);
  assert.equal(q.prepareRecord(clone(r),"create1").attempt.desired.content,"abc");
  assert.equal(q.removeRecord(clone(r),"A","note",note),null);
  pass("New note is immediately visible, edits coalesce, and unsent creation/deletion cancels");
  r=q.prepareRecord(r,"try");
  const canonical={...note,...r.attempt.desired,updated_at:"2026-12-27T11:00:00.000Z"};
  r=q.removeRecord(r,"A","note",note);assert.equal(r.attempt.operation,"create");assert.equal(q.displayRow(r,canonical),null);
  r=q.ackRecord(r,"try",canonical);assert.equal(r.desired,null);
  r=q.prepareRecord(r,"delete");assert.equal(r.attempt.operation,"delete");assert.equal(r.attempt.base.updated_at,canonical.updated_at);
  assert.equal(q.ackRecord(r,"delete",null),null);
  pass("Deleting a creation already in flight waits for the create receipt, then deletes the canonical row");
  r=q.createRecord(null,"A","task",task);r=q.enqueueRecord(r,"A","task",task,{status:"done"});
  r=q.prepareRecord(r,"try");assert.equal(r.attempt.desired.title,"Exam");assert.equal(r.attempt.desired.status,"done");
  r=q.enqueueRecord(r,"A","task",task,{status:"todo"});
  assert.equal(r.attempt.desired.status,"done");r=q.ackRecord(r,"try",{...task,status:"done",spAwarded:true});
  r=q.removeRecord(r,"A","task",task);r=q.prepareRecord(r,"delete");assert.equal(r.attempt.base.spAwarded,true);assert.equal(r.attempt.base.status,"done");
  pass("Task status and subsequent delete retain canonical reward status and immutable in-flight request");
  r=q.removeRecord(null,"A","task",task);assert.throws(()=>q.enqueueRecord(r,"A","task",task,{status:"done"}));
  r=q.prepareRecord(r,"delete");const remote={...task,title:"Changed"};
  r=q.conflictRecord(r,"delete",remote,"offline_conflict");
  assert.equal(q.resolveRecord(clone(r),"server"),null);
  r=q.resolveRecord(r,"local");assert.equal(q.prepareRecord(r,"delete2").attempt.base.title,"Changed");
  pass("Pending deletion cannot be overwritten by stale editing; explicit conflict rebase uses full remote baseline");
  let old={key:q.keyOf("A","task",id2),owner:"A",kind:"task",id:id2,base:{status:"todo"},desired:{status:"done"},attempt:null,conflict:null};
  old=q.removeRecord(old,"A","task",{...task,status:"done"});
  assert.equal(q.prepareRecord(old,"delete").attempt.base.status,"todo");
  pass("Existing 32.3 outbox records remain compatible");
}
function fixture(){
  const notes=new Map(),tasks=new Map(),receipts=new Map();let rewardCount=0,tail=Promise.resolve(),failReceipt=false;
  const result=r=>({rows:r?[clone(r)]:[]});
  const lookup=(map,a)=>map.get(a[0])?.user_id===a[1]?map.get(a[0]):null;
  const client={async query(sql,a){
    if(sql.startsWith("SELECT * FROM notes"))return result(lookup(notes,a));
    if(sql.startsWith("SELECT * FROM tasks"))return result(lookup(tasks,a));
    if(sql.startsWith("SELECT id FROM courses"))return result(a[0]==="courseA"&&a[1]==="A"?{id:a[0]}:null);
    if(sql.startsWith("SELECT attempt_id FROM offline_lifecycle_receipts"))return result(receipts.get(JSON.stringify(a)));
    if(sql.startsWith("INSERT INTO offline_lifecycle_receipts")){
      if(failReceipt){failReceipt=false;throw Error("transaction failure");}
      const key=JSON.stringify(a.slice(0,4));assert(!receipts.has(key));receipts.set(key,{attempt_id:a[4]});return result(null);
    }
    if(sql.startsWith("INSERT INTO notes")){
      if(notes.has(a[0]))return result(null);
      const n={id:a[0],user_id:a[1],title:a[2],content:a[3],course_id:a[4],updated_at:"2026-12-27T11:00:00.000Z"};notes.set(n.id,n);return result(n);
    }
    if(sql.startsWith("INSERT INTO tasks")){
      if(tasks.has(a[0]))return result(null);
      const t={id:a[0],user_id:a[1],title:a[2],course_id:a[3],type:a[4],due:a[5],status:a[6],source:"manual",spAwarded:false};tasks.set(t.id,t);return result(t);
    }
    if(sql.startsWith("DELETE FROM ")){
      const map=sql.includes("DELETE FROM notes")?notes:tasks;if(lookup(map,a))map.delete(a[0]);return result(null);
    }
    if(sql.startsWith("UPDATE notes")){const n=lookup(notes,a);Object.assign(n,{title:a[2],content:a[3],course_id:a[4],updated_at:"2026-12-27T12:00:00.000Z"});return result(n);}
    if(sql.startsWith("UPDATE tasks")){const t=lookup(tasks,a);t.status=a[2];return result(t);}
    throw Error("Unexpected SQL "+sql);
  }};
  const service=createOfflineSync({withWalletTransaction:async(owner,fn)=>{
    const prior=tail;let unlock;tail=new Promise(r=>unlock=r);await prior;
    const saved=[clone(notes),clone(tasks),clone(receipts),rewardCount];
    const restore=()=>{for(const [target,copy] of [[notes,saved[0]],[tasks,saved[1]],[receipts,saved[2]]]){target.clear();for(const [k,v] of copy)target.set(k,v);}rewardCount=saved[3];};
    try{const x=await fn(client,{id:owner});if(x.error)restore();return x;}catch(e){restore();throw e;}finally{unlock();}
  },mapNoteRow:clone,mapTaskRow:clone,awardTaskOnTimeLocked:async(_,__,id,owner)=>{const t=lookup(tasks,[id,owner]);if(t.spAwarded)return null;t.spAwarded=true;rewardCount++;return {gained:5,balance:rewardCount*5};}});
  return {service,notes,tasks,receipts,rewards:()=>rewardCount,fail:()=>failReceipt=true};
}
const change=(r)=>({kind:r.kind,id:r.id,operation:r.attempt.operation,attemptId:r.attempt.id,base:r.attempt.base,desired:r.attempt.desired});
async function serverTests(){
  const f=fixture(),apply=f.service.apply;
  let c=change(q.prepareRecord(q.createRecord(null,"A","note",note),"create1"));
  assert.equal(validate({...c,id:"bad"}),null);
  assert.equal(validate({...c,attemptId:""}),null);
  assert.equal(validate({...c,base:{}}),null);
  assert.equal((await apply("A",{...c,desired:{...c.desired,course_id:"foreign"}})).error,"offline_course_missing");
  f.fail();await assert.rejects(apply("A",c));assert.equal(f.notes.size,0);assert.equal(f.receipts.size,0);
  const responses=await Promise.all([apply("A",c),apply("A",c)]);
  assert(responses.every(r=>r.ok));assert.equal(f.notes.size,1);assert.equal(f.receipts.size,1);
  assert.equal((await apply("B",c)).error,"offline_id_collision");
  pass("Creation validates inputs and course ownership, rolls back with receipt failure, and duplicate concurrent retries create one row");
  const created=responses[0].row;
  const d=change(q.prepareRecord(q.removeRecord(null,"A","note",created),"delete1"));
  f.notes.get(id).title="Remote";
  assert.equal((await apply("A",d)).error,"offline_conflict");assert.equal(f.notes.get(id).title,"Remote");
  f.notes.get(id).title="";
  assert.equal((await apply("B",d)).deleted,true);assert(f.notes.has(id));
  assert.equal((await apply("A",d)).deleted,true);assert.equal((await apply("A",d)).deleted,true);assert(!f.notes.has(id));
  assert.equal((await apply("A",c)).error,"offline_missing");assert(!f.notes.has(id));
  pass("Delete uses ownership and full baseline, retry is harmless, and replayed create never resurrects deleted note");
  c=change(q.prepareRecord(q.createRecord(null,"A","task",{...task,status:"done"}),"taskCreate"));
  assert.equal(validate({...c,desired:{...c.desired,due:"2026-02-30"}}),null);
  assert.equal(validate({...c,desired:{...c.desired,type:"bad"}}),null);
  const t=await apply("A",c);assert(t.ok);assert.equal(t.reward.gained,5);
  assert((await apply("A",c)).ok);assert.equal(f.rewards(),1);
  const td=change(q.prepareRecord(q.removeRecord(null,"A","task",t.row),"taskDelete"));
  f.tasks.get(id2).due="2030-01-03";assert.equal((await apply("A",td)).error,"offline_conflict");
  f.tasks.get(id2).due=task.due;assert((await apply("A",td)).deleted);assert((await apply("A",td)).deleted);
  assert.equal((await apply("A",c)).error,"offline_missing");assert.equal(f.rewards(),1);
  pass("Task creation/deletion retries never duplicate reward or overwrite remotely changed due dates");
}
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
          put(v){writes.push(()=>records.set(v.key||v.id,clone(v)));},delete(k){writes.push(()=>records.delete(k));}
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
async function browserTests(){
  global.indexedDB=fakeIDB();
  const data=new Map([["studyapp_token","tokenA"]]),localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const core=require("./public/offline-store");
  const nodes=new Map(),events={},listeners={},timers=new Map();let seq=0,live=true,loseAck=false;
  function get(k){if(!nodes.has(k))nodes.set(k,{hidden:false,dataset:{},textContent:"",disabled:false,addEventListener(e,fn){this[e]=fn;},close(){this.open=false;},showModal(){this.open=true;}});return nodes.get(k);}
  const document={documentElement:{lang:"ro"},hidden:false,getElementById:get,addEventListener:(e,fn)=>listeners[e]=fn};
  const navigator={onLine:true},view={notes:[],tasks:[]};
  const apply=(kind,row,r,reward,id)=>{const rows=kind==="note"?view.notes:view.tasks;id=id||row?.id||r?.id;const at=rows.findIndex(x=>x.id===id);const next=r?q.displayRow(r,row):row;if(at>=0)rows.splice(at,1);if(next)rows.push(next);};
  const f=fixture();
  const window={OrbivyxOutbox:q,OrbivyxOfflineStore:{identity:async(token,owner)=>({userId:owner,fingerprint:"finger-"+owner,expiry:Date.now()+3600000}),enableDefault:core.enableDefault},
    OrbivyxOfflineBridge:{overlay:r=>apply(r.kind,null,r),apply},OrbivyxOffline:{revoke(){},changed(){},connected(){}},
    location:{reload(){}},logout(){},alert(){},addEventListener:(e,fn)=>events[e]=fn,confirm:()=>true};
  const fetch=async(url,opts)=>{
    if(!live)throw Error("Network");
    if(url==="/auth/me")return{ok:true,status:200,json:async()=>({user:{id:"A"}})};
    const result=await f.service.apply("A",JSON.parse(opts.body));
    if(loseAck){loseAck=false;throw Error("Response lost");}
    return {ok:!!result.ok,status:result.ok?200:409,json:async()=>result};
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./public/offline-edit.js"),"utf8"),{
    window,document,navigator,localStorage,fetch,AbortController,crypto:global.crypto,Uint8Array,
    MutationObserver:class{observe(){}},setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;},clearTimeout:i=>timers.delete(i),Date,console});
  const c=window.OrbivyxOfflineEdit,settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));};
  function timer(ms){const pair=[...timers].find(([,x])=>x.ms===ms);assert(pair,"Missing timer "+ms);timers.delete(pair[0]);pair[1].fn();}
  await c.attach("tokenA","A");live=false;c.disconnect();
  global.indexedDB.fail();await assert.rejects(c.create("note",{},"tokenA"));assert.equal(view.notes.length,0);
  const n=await c.create("note",{},"tokenA");assert.equal(view.notes.length,1);
  await c.save("note",n,{title:"Offline note",content:"draft",course_id:null},"tokenA");
  const t=await c.create("task",{title:"Offline task",type:"tema",due:"2030-01-02"},"tokenA");
  await c.save("task",t,{status:"done"},"tokenA");
  assert.equal(view.notes[0].title,"Offline note");assert.equal(view.tasks[0].status,"done");
  const overlay={notes:[],tasks:[]};c.overlaySnapshot(overlay);assert.equal(overlay.notes[0].content,"draft");assert.equal(overlay.tasks[0].status,"done");
  const cancel=await c.create("note",{},"tokenA");await c.remove("note",cancel,"tokenA");assert.equal((await q.list("A")).length,2);
  pass("Controller persists creation/status/edit before UI, rejects failed writes, and overlays new items into offline copy");
  live=true;await c.reconnect();loseAck=true;timer(0);await settle();
  assert.equal(f.notes.size,1);assert.equal((await q.list("A")).length,2);
  await c.remove("note",view.notes[0],"tokenA");assert.equal(view.notes.length,0);
  await c.reconnect();timer(0);await settle();
  // First create acknowledgement leaves a pending delete, then the next sync sends it.
  timer(600);await settle();assert.equal(f.notes.size,0);assert.equal(f.tasks.size,1);assert.equal(f.rewards(),1);
  assert.equal((await q.list("A")).length,0);
  assert.equal(view.notes.length,0);
  live=false;c.disconnect();await c.remove("task",view.tasks[0],"tokenA");assert.equal(view.tasks.length,0);
  const old={notes:[],tasks:[{...t,status:"done"}]};c.overlaySnapshot(old);assert.equal(old.tasks.length,0);
  live=true;await c.reconnect();timer(0);await settle();assert.equal(f.tasks.size,0);assert.equal(f.rewards(),1);
  pass("Reconnect replays lost create acknowledgement, then pending delete, and removes offline task with no duplicate reward");
  c.detach();
  // Test snapshot patch independently, including account guard and unchanged expiry.
  global.indexedDB=fakeIDB();
  const ident={userId:"A",fingerprint:"finger-A",expiry:Date.now()+3600000};
  const rec=core.createSnapshot(ident,{id:"A",name:"Student"},{courses:[],notes:[],tasks:[],scheduleEntries:[],sessions:[]});
  await core.write(rec);
  await core.patchRow(ident,"note",id,note);
  let patched=await core.read();assert.equal(patched.data.notes[0].id,id);assert.equal(patched.savedAt,rec.savedAt);assert.equal(patched.expiresAt,rec.expiresAt);
  assert.equal(await core.patchRow({...ident,fingerprint:"B"},"note",id,null),false);
  assert.equal((await core.read()).data.notes.length,1);
  await core.patchRow(ident,"note",id,null);assert.equal((await core.read()).data.notes.length,0);
  pass("Confirmed lifecycle changes patch the cold snapshot without changing its age or other account data");
}
(async()=>{transitionTests();await serverTests();await browserTests();console.log("ALL OFFLINE LIFECYCLE TESTS PASSED ("+count+")");})().catch(err=>{console.error(err);process.exitCode=1;});
