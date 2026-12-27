"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const q=require("./public/offline-outbox"),engine=require("./grading-engine"),{createOfflineSync}=require("./offline-sync"),{validate}=require("./offline-grade-sync");
const clone=x=>structuredClone(x);
let count=0;const pass=s=>{count++;console.log("PASS: "+s);};
const id="0123456789abcdef01", id2="0123456789abcdef02", id3="0123456789abcdef03";
const cat={id:"lab",name:"Lab",weight:100},g={id,categoryId:"lab",label:"Test",value:6,maxValue:10,addedAt:"2026-12-27T09:00:00.000Z"};
const course={id:"cA",user_id:"A",name:"Course",period:"Semester 1",gradingCategories:[cat],grades:[g],gradingPolicy:null};
const wrap=(c,g)=>({...g,user_id:c.user_id,course_id:c.id});
const payload=(r)=>({kind:r.kind,id:r.id,courseId:r.courseId,operation:r.attempt.operation,attemptId:r.attempt.id,base:r.attempt.base,desired:r.attempt.desired});
const points={...engine.defaultPolicy(),mode:"points",pointsTarget:10};
function transitions(){
  const row=wrap(course,g);
  let r=q.createRecord(null,"A","grade",wrap(course,{...g,id:id2,value:0}));
  assert.equal(q.displayRow(r,null).value,0);
  r=q.enqueueRecord(r,"A","grade",wrap(course,{...g,id:id2,value:0}),{...g,value:8});
  assert.equal(r.base,null);assert.equal(r.desired.value,8);
  assert.equal(q.removeRecord(clone(r),"A","grade",row),null);
  r=q.prepareRecord(r,"create");
  r=q.enqueueRecord(r,"A","grade",row,{...g,value:9});
  assert.equal(r.attempt.desired.value,8);
  r=q.ackRecord(r,"create",wrap(course,{...g,id:id2,value:8,addedAt:"2026-12-27T10:00:00.000Z"}));
  assert.equal(r.base.value,8);assert.equal(r.desired.value,9);
  r=q.prepareRecord(r,"edit");assert.equal(r.attempt.operation,"update");assert.equal(r.attempt.base.addedAt,"2026-12-27T10:00:00.000Z");
  r=q.ackRecord(r,"edit",wrap(course,{...g,id:id2,value:9}));assert.equal(r,null);
  assert.notEqual(q.keyOf("A","grade",id,"cA"),q.keyOf("A","grade",id,"cB"));
  pass("Create/edit coalesces, zero is valid, in-flight attempt is immutable and course-scoped");
  r=q.prepareRecord(q.removeRecord(null,"A","grade",row),"delete");
  const remote={...row,value:7};r=q.conflictRecord(r,"delete",remote,"offline_conflict");
  assert(q.resolveRecord(clone(r),"server")===null);
  assert.equal(q.prepareRecord(q.resolveRecord(r,"local"),"delete2").attempt.base.value,7);
  pass("Deletion is compare-and-set and explicit conflict resolution uses the new baseline");
}
function fixture(initial=course){
  let courses=new Map([[initial.id,clone(initial)],["cB",{...clone(course),id:"cB",user_id:"B"}]]);
  let receipts=new Map(),tail=Promise.resolve(),failReceipt=false,writes=0;
  const result=r=>({rows:r?[clone(r)]:[]});
  const client={async query(sql,a){
    if(sql.startsWith("SELECT * FROM public.courses")){const c=courses.get(a[0]);return result(c?.user_id===a[1]?c:null);}
    if(sql.startsWith("SELECT attempt_id FROM offline_lifecycle_receipts"))return result(receipts.get(JSON.stringify(a)));
    if(sql.startsWith("INSERT INTO offline_lifecycle_receipts")){
      if(failReceipt){failReceipt=false;throw Error("transaction failure");}
      const key=JSON.stringify(a.slice(0,4));assert(!receipts.has(key));receipts.set(key,{attempt_id:a[4]});return result(null);
    }
    if(sql.startsWith("UPDATE public.courses SET grades=")){
      const c=courses.get(a[0]);assert.equal(c.user_id,a[1]);c.grades=JSON.parse(a[2]);writes++;return result(null);
    }
    throw Error("Unexpected SQL "+sql);
  }};
  const service=createOfflineSync({withWalletTransaction:async(owner,fn)=>{
    const prior=tail;let unlock;tail=new Promise(r=>unlock=r);await prior;
    const saved=[clone(courses),clone(receipts),writes];const restore=()=>{[courses,receipts,writes]=saved;};
    try{const x=await fn(client,{id:owner});if(x.error)restore();return x;}catch(e){restore();throw e;}finally{unlock();}
  },mapCourseRow:clone});
  return {service,course:()=>courses.get(initial.id),other:()=>courses.get("cB"),receipts:()=>receipts.size,writes:()=>writes,fail:()=>failReceipt=true};
}
async function serverTests(){
  const f=fixture(),apply=f.service.apply;
  const row=wrap(course,{...g,id:id2,value:0,label:"Zero"});
  const create=payload(q.prepareRecord(q.createRecord(null,"A","grade",row),"create1"));
  assert.equal(validate({...create,desired:{...create.desired,value:11}}),null);
  assert.equal(validate({...create,desired:{...create.desired,maxValue:0}}),null);
  assert.equal(validate({...create,id:"invalid"}),null);
  assert.equal((await apply("B",create)).error,"offline_course_missing");
  assert.equal((await apply("A",{...create,courseId:"cB"})).error,"offline_course_missing");
  assert.equal((await apply("A",{...create,desired:{...create.desired,categoryId:"unknown"}})).error,"offline_category_missing");
  f.fail();await assert.rejects(apply("A",create));assert.equal(f.course().grades.length,1);assert.equal(f.receipts(),0);
  const responses=await Promise.all([apply("A",create),apply("A",create)]);
  assert(responses.every(r=>r.ok));assert.equal(f.course().grades.length,2);assert.equal(f.receipts(),1);assert.equal(f.writes(),1);
  assert.equal(f.other().grades.length,1);assert.equal(engine.calculate(f.course()).score,3);
  pass("Server rejects invalid values, unknown categories and foreign courses; concurrent lost-ack retries create one zero grade");
  const added=responses[0].row;
  const edit=payload(q.prepareRecord(q.enqueueRecord(null,"A","grade",added,{...added,value:10}),"edit1"));
  assert((await apply("A",edit)).ok);assert((await apply("A",edit)).ok);assert.equal(f.writes(),2);
  assert.equal(engine.calculate(f.course()).score,8);
  const stale={...edit,desired:{...edit.desired,value:5}};
  assert.equal((await apply("A",stale)).error,"offline_conflict");
  assert.equal(f.course().grades.find(g=>g.id===id2).value,10);
  pass("Updates are idempotent and compare-and-set, preserving unrelated grades and recalculating the weighted result");
  const live=wrap(course,f.course().grades.find(g=>g.id===id2));
  const del=payload(q.prepareRecord(q.removeRecord(null,"A","grade",live),"delete1"));
  f.course().grades.find(g=>g.id===id2).value=9;
  assert.equal((await apply("A",del)).error,"offline_conflict");
  f.course().grades.find(g=>g.id===id2).value=10;
  assert((await apply("A",del)).deleted);assert((await apply("A",del)).deleted);
  assert.equal((await apply("A",create)).error,"offline_missing");
  assert.equal(f.course().grades.length,1);assert.equal(engine.calculate(f.course()).score,6);
  pass("Deletion never removes a remotely modified grade silently and replayed create never resurrects it");
  const p=fixture({...course,grades:[],gradingPolicy:points});
  const p0={...create,desired:{...create.desired,value:5,maxValue:6}};
  assert((await p.service.apply("A",p0)).ok);
  const second={...p0,id:id3,attemptId:"second",desired:{...p0.desired,value:4,maxValue:5}};
  assert.equal((await p.service.apply("A",second)).error,"offline_grade_rule");
  assert.equal(p.course().grades.length,1);
  assert.equal(engine.calculate(p.course()).score,5);
  p.course().gradingPolicy={...points,pointsTarget:20};
  assert((await p.service.apply("A",second)).ok);
  assert.equal(p.course().grades.length,2);
  pass("Current points target is validated atomically, and blocked assessment remains retryable after rule correction");
}
async function onlineEditingTest(){
  const {createGradingStore,attachGradingRoutes}=require("./grading-store");
  let c=clone(course);const client={async query(sql,args){
    if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK")return {rows:[]};
    if(sql.startsWith("SELECT *"))return {rows:c.id===args[0]&&c.user_id===args[1]?[clone(c)]:[]};
    if(sql.startsWith("UPDATE public.courses SET grades=")){c.grades=JSON.parse(args[2]);return {rows:[clone(c)]};}
    throw Error(sql);
  },release(){}};
  const store=createGradingStore({connect:async()=>client},clone,()=>"unused");
  const next={categoryId:"lab",label:"edited",value:0,maxValue:10};
  assert.equal(await store.updateGrade("cA","B",id,next),null);
  const updated=await store.updateGrade("cA","A",id,next);assert.equal(updated.grades[0].value,0);assert.equal(updated.grades[0].addedAt,g.addedAt);
  c.gradingPolicy=points;
  await assert.rejects(store.updateGrade("cA","A",id,{...next,maxValue:11}),/depășește/);
  assert.equal(c.grades[0].maxValue,10);
  let route;attachGradingRoutes({get(){},post(){},put(){},delete(){},patch(path,fn){if(path.endsWith("/grades/:gradeId"))route=fn;}},store);
  assert.equal(typeof route,"function");
  pass("Shared-device online PATCH edits a grade without changing its ID or date; policy validation and ownership retained");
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
  const navigator={onLine:true};let shown=clone(course);
  const apply=(kind,row,r,reward,id,reviewed,courseId)=>{
    assert.equal(kind,"grade");assert.equal(courseId||r?.courseId,"cA");id=id||r?.id||row?.id;
    const grades=shown.grades.filter(x=>x.id!==id),next=r?q.displayRow(r,row):row;
    if(next)grades.push({id:next.id,...q.baseline("grade",next)});
    shown={...shown,grades};
  };
  const f=fixture();
  const window={OrbivyxOutbox:q,OrbivyxGrading:engine,OrbivyxOfflineStore:{identity:async(token,owner)=>({userId:owner,fingerprint:"finger-"+owner,expiry:Date.now()+3600000}),enableDefault:core.enableDefault},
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
  const c=window.OrbivyxOfflineEdit,settle=async()=>{for(let i=0;i<35;i++)await new Promise(r=>setImmediate(r));};
  function timer(ms){const pair=[...timers].find(([,x])=>x.ms===ms);assert(pair,"Missing timer "+ms);timers.delete(pair[0]);pair[1].fn();}
  await c.attach("tokenA","A");live=false;c.disconnect();
  global.indexedDB.fail();await assert.rejects(c.changeGrade(shown,"create",null,{...g,value:0},"tokenA"));assert.equal(shown.grades.length,1);
  await c.changeGrade(shown,"create",null,{...g,value:0},"tokenA");
  assert.equal(engine.calculate(shown).score,3);
  const local=shown.grades.find(x=>x.id!==id);
  await c.changeGrade(shown,"update",local,{...local,value:10},"tokenA");
  assert.equal(engine.calculate(shown).score,8);assert(c.pendingGradesFor("cA"));
  const stale=clone(course);assert.equal(engine.calculate(c.overlayGrades(stale)).score,8);
  assert.equal(c.overlayGrades({...stale,id:"other"}).grades.length,1);
  const copy={courses:[stale],notes:[],tasks:[]};c.overlaySnapshot(copy);assert.equal(copy.courses[0].grades.length,2);
  await assert.rejects(c.changeGrade(shown,"create",null,{...g,value:11},"tokenA"));
  assert.equal((await q.list("A")).length,1);
  pass("Warm offline grade CRUD updates the same engine immediately; pending overlay survives server refresh and failed storage");
  live=true;await c.reconnect();loseAck=true;timer(0);await settle();
  assert.equal(f.course().grades.length,2);assert(c.hasPending());
  await c.changeGrade(shown,"delete",shown.grades.find(x=>x.id!==id),null,"tokenA");
  assert.equal(engine.calculate(shown).score,6);
  await c.reconnect();timer(0);await settle();timer(600);await settle();
  assert.equal(f.course().grades.length,1);assert.equal((await q.list("A")).length,0);assert(!c.pendingGradesFor("cA"));assert.equal(shown.grades.length,1);
  pass("Lost create response followed by local deletion replays exactly once and then deletes; no resurrection");
  // Existing grade edit, server-side conflict, and server-choice resolution.
  live=false;c.disconnect();await c.changeGrade(shown,"update",shown.grades[0],{...g,value:5},"tokenA");
  f.course().grades[0].value=9;live=true;await c.reconnect();timer(0);await settle();
  assert((await q.list("A"))[0].conflict);assert.equal(f.course().grades[0].value,9);
  get("offline-sync-review").click();get("offline-conflict-use-server").onclick();await settle();
  assert.equal(shown.grades[0].value,9);assert.equal((await q.list("A")).length,0);
  pass("Remote grade edit produces a visible conflict; selecting the server restores its grade");
  c.detach();global.indexedDB=fakeIDB();
  const ident={userId:"A",fingerprint:"finger-A",expiry:Date.now()+3600000};
  const rec=core.createSnapshot(ident,{id:"A",name:"Student"},{courses:[course],notes:[],tasks:[],scheduleEntries:[],sessions:[]});
  await core.write(rec);await core.patchRow(ident,"grade",id2,wrap(course,{...g,id:id2,value:0}),()=>true,"cA");
  const patched=await core.read();assert.equal(patched.data.courses[0].grades.length,2);assert.equal(patched.savedAt,rec.savedAt);
  assert.equal(engine.calculate({gradingCategories:patched.data.courses[0].categories,gradingPolicy:patched.data.courses[0].gradingPolicy,grades:patched.data.courses[0].grades}).score,3);
  await core.patchRow(ident,"grade",id2,null,()=>true,"cA");assert.equal((await core.read()).data.courses[0].grades.length,1);
  pass("Confirmed grade edits patch the read-only snapshot with correct scale, weights and unchanged expiry");
}
function uiWiring(){
  const app=fs.readFileSync(require.resolve("./public/app.js"),"utf8"),hub=fs.readFileSync(require.resolve("./public/course-hub.js"),"utf8");
  assert(app.includes("edit.changeGrade(c,method"));assert(app.includes("data-edit-grade"));assert(hub.includes("data-chg-action=\"edit-grade\""));assert(hub.includes("await persistCourseGrade"));assert(hub.includes("form.gradeBaseline"));
  assert(app.includes("pendingGradesFor"));assert(app.includes("overlayGrades?.(updatedCourse)"));
  assert(fs.readFileSync(require.resolve("./public/smart-schedule.js"),"utf8").includes("overlayGrades?.(c)"));
  assert(fs.readFileSync(require.resolve("./public/schedule-sharing-ui.js"),"utf8").includes("overlayGrades?.(c)"));
  pass("Both catalog views, edit form, rules guard, and fresh schedule/import overlays are wired");
}
(async()=>{transitions();await serverTests();await onlineEditingTest();await browserTests();uiWiring();console.log("ALL OFFLINE GRADE TESTS PASSED ("+count+")");})().catch(err=>{console.error(err);process.exitCode=1;});
