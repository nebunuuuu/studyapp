"use strict";
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const m=require("./public/offline-campus-model"),q=require("./public/offline-outbox"),sync=require("./offline-campus-sync"),store=require("./public/offline-store");
const clone=x=>structuredClone(x);let n=0;const pass=s=>{n++;console.log("PASS: "+s);};
const date="2026-01-05", course={id:"c",name:"Calcul",color:"#123456",attendance:{present:2,absent:1}};
const sched={id:"s",course_id:"c",title:"Calcul",color:"#123456",day:1,startTime:"08:00",endTime:"10:00",room:"A",type:"lab",parity:"all"};
const a={id:"111111111111111111",courseId:"c",scheduleEntryId:"s",activityType:"lab",sessionDate:date,startTime:"08:00",endTime:"10:00",title:"Calcul",status:"absent",notes:"",recoveryDate:null,recoveryNotes:""};
const recovery={...a,recoveryDate:"2026-01-06",recoveryNotes:"makeup"};
const rule={id:"r",courseId:"c",activityType:"lab",totalSessions:10,minPresent:8,recoveryAllowed:true,requiredForExam:true};
const scheduled=(r,patch={})=>({...r,...patch});
const body=(kind,id,base,desired,attemptId="attempt")=>({kind,id,operation:base===null?"create":desired===null?"delete":"update",base,desired,attemptId});
const schedBody=(base,desired,attemptId="sched")=>body("schedule","timetable",{entries:base},{entries:desired},attemptId);
function snapshotTests(){
 const now=Date.now(),ident={userId:"A",fingerprint:"fingerprint",expiry:now+3600000};
 const data={courses:[course],notes:[],tasks:[],scheduleEntries:[sched],sessions:[recovery],rules:[rule]};
 const snap=store.createSnapshot(ident,{id:"A",name:"Synthetic"},data,now);
 assert(snap.data.campusReady);assert.equal(snap.data.attendance[0].recoveryNotes,"makeup");
 assert.equal(snap.data.attendance[0].scheduleEntryId,"s");assert.equal(snap.data.schedule[0].color,"#123456");
 assert.equal(snap.data.rules[0].minPresent,8);
 assert(!store.createSnapshot(ident,{id:"A"}, {...data,rules:undefined},now).data.campusReady);
 assert(!store.createSnapshot(ident,{id:"A"}, {...data,scheduleEntries:[{...sched,type:"unknown"}]},now).data.campusReady);
 pass("Campus snapshot preserves linked sessions, recovery notes and rules; old or invalid copies remain read-only");
}
function tests(){
 const changes={updates:[{id:"s",expected:sched,entry:{...sched,name:"Calcul",room:"B"}}],additions:[{...sched,name:"Calcul",day:2}],deletions:[]};
 const result=m.applyEditor([sched],changes,[course],()=>"222222222222222222");
 assert.equal(result.desired.length,2);assert.equal(result.desired.find(x=>x.id==="s").room,"B");
 assert.throws(()=>m.applyEditor([sched],{...changes,updates:[{...changes.updates[0],expected:{...sched,room:"other"}}]},[course],()=>"222222222222222222"));
 assert.throws(()=>m.applyEditor([sched],{...changes,additions:[{...sched,name:"unknown"}]},[course],()=>"222222222222222222"));
 assert.throws(()=>m.applyEditor([sched],{updates:[],additions:[{...sched,name:"Calcul"}],deletions:[]},[course],()=>"222222222222222222"));
 pass("Schedule editor preserves IDs, validates expected state, duplicate entries and existing subjects");
 let r=q.enqueueRecord(null,"A","schedule",{id:"timetable",entries:[sched]},{entries:result.desired});
 r=q.prepareRecord(r,"first");assert.equal(r.attempt.id,"first");
 const latest=result.desired.map(x=>({...x,room:"C"}));
 r=q.enqueueRecord(r,"A","schedule",{id:"timetable",entries:result.desired},{entries:latest});
 assert.throws(()=>q.enqueueRecord(r,"A","schedule",{id:"timetable",entries:[sched]},{entries:[]}));
 r=q.ackRecord(r,"first",{id:"timetable",entries:result.desired});
 assert.deepEqual(r.desired.entries,m.scheduleValue(latest));assert.equal(r.attempt,null);
 pass("Schedule replay preserves edits made during an in-flight save; stale local tab cannot overwrite");
 r=q.createRecord(null,"A","attendance",a);r=q.enqueueRecord(r,"A","attendance",a,recovery);
 assert.equal(r.desired.status,"absent");assert.equal(r.desired.recoveryDate,"2026-01-06");
 assert.equal(q.removeRecord(r,"A","attendance",recovery),null);
 assert.notEqual(q.keyOf("A","attendance",a.id),q.keyOf("B","attendance",a.id));
 const ov=m.overview([course],[sched],[rule],[recovery]).courses[0];
 assert.equal(ov.legacyAttendance.present,2);assert.equal(ov.activities[0].absent,1);assert.equal(ov.activities[0].recovered,1);assert.equal(ov.activities[0].credited,1);
 pass("Local recovery credits exactly once and keeps legacy attendance separate");
 assert(sync.validate(body("attendance",a.id,null,a)));
 assert(!sync.validate(body("attendance",a.id,a,{...a,courseId:"other"})));
 assert(!sync.validate(body("attendance",a.id,null,{...a,status:"present",recoveryDate:date})));
 assert(!sync.validate(schedBody([sched],[{...sched,id:"bad new id"}])));
 pass("Server rejects malformed data, immutable attendance reassignment and non-absence recovery");
}
function fixture(){
 const state={schedule:[{...sched,user_id:"A"}],sessions:[],recoveries:[],receipts:[]};
 let live=state;
 const campus=sync.create({mapScheduleRow:x=>x,mapAttendanceSessionRow:r=>({...r,recoveryDate:r.recovery_date||null,recoveryNotes:r.recovery_notes||""})});
 const tx={query:async(sql,args)=>{
  const rows=list=>({rows:clone(list)});
  if(sql.startsWith("SELECT payload_hash"))return rows(live.receipts.filter(r=>r.user===args[0]&&r.kind===args[1]&&r.attempt===args[2]));
  if(sql.startsWith("INSERT INTO offline_campus_receipts")){live.receipts.push({user:args[0],kind:args[1],attempt:args[2],payload_hash:args[3]});return rows([]);}
  if(sql.startsWith("SELECT * FROM schedule_entries WHERE user_id"))return rows(live.schedule.filter(r=>r.user_id===args[0]));
  if(sql.startsWith("SELECT id FROM courses"))return rows(args[0]==="c"&&args[1]==="A"?[{id:"c"}]:[]);
  if(sql.startsWith("SELECT id FROM attendance_sessions WHERE user_id=$1 AND schedule_entry_id"))return rows(live.sessions.filter(r=>r.user_id===args[0]&&r.scheduleEntryId===args[1]));
  if(sql.startsWith("DELETE FROM schedule_entries")){live.schedule=live.schedule.filter(r=>r.user_id!==args[0]||r.id!==args[1]);return rows([]);}
  if(sql.startsWith("UPDATE schedule_entries")||sql.startsWith("INSERT INTO schedule_entries")){
   const [id,user_id,course_id,title,day,startTime,endTime,room,type,parity,color]=args;
   live.schedule=live.schedule.filter(r=>r.id!==id);live.schedule.push({id,user_id,course_id,title,day,startTime,endTime,room,type,parity,color});return rows([{id}]);
  }
  if(sql.startsWith("SELECT * FROM attendance_sessions WHERE id"))return rows(live.sessions.filter(r=>r.id===args[0]&&r.user_id===args[1]));
  if(sql.startsWith("SELECT recovery_date"))return rows(live.recoveries.filter(r=>r.session_id===args[0]&&r.user_id===args[1]).map(r=>({recovery_date:r.recovery_date,recovery_notes:r.notes})));
  if(sql.startsWith("SELECT * FROM schedule_entries WHERE id"))return rows(live.schedule.filter(r=>r.id===args[0]&&r.user_id===args[1]));
  if(sql.startsWith("SELECT recovery_allowed"))return rows(args[0]==="A"&&args[1]==="c"&&args[2]==="lab"?[{recovery_allowed:true}]:[]);
  if(sql.startsWith("SELECT id FROM attendance_sessions WHERE user_id=$1 AND course_id"))return rows(live.sessions.filter(r=>r.user_id===args[0]&&r.courseId===args[1]&&r.sessionDate===args[2]&&((args[3]!==null&&r.scheduleEntryId===args[3])||(r.activityType===args[4]&&r.startTime===args[5]))));
  if(sql.startsWith("INSERT INTO attendance_sessions")){
   const [id,user_id,courseId,scheduleEntryId,activityType,sessionDate,startTime,endTime,title,status,notes]=args;
   if(live.sessions.some(r=>r.id===id))return rows([]);
   live.sessions.push({id,user_id,courseId,scheduleEntryId,activityType,sessionDate,startTime,endTime,title,status,notes});return rows([{id}]);
  }
  if(sql.startsWith("UPDATE attendance_sessions")){
   const r=live.sessions.find(r=>r.id===args[0]&&r.user_id===args[1]);assert(r);r.status=args[2];r.notes=args[3];return rows([]);
  }
  if(sql.startsWith("DELETE FROM attendance_recoveries")){live.recoveries=live.recoveries.filter(r=>r.session_id!==args[0]||r.user_id!==args[1]);return rows([]);}
  if(sql.startsWith("DELETE FROM attendance_sessions")){live.sessions=live.sessions.filter(r=>r.id!==args[0]||r.user_id!==args[1]);return rows([]);}
  if(sql.startsWith("INSERT INTO attendance_recoveries")){const [session_id,user_id,original_date,recovery_date,notes]=args;live.recoveries.push({session_id,user_id,original_date,recovery_date,notes});return rows([{session_id}]);}
  throw Error("Unexpected SQL "+sql);
 }};
 return {state,async apply(user,b){const c=sync.validate(b);if(!c)return {error:"offline_invalid"};live=clone(state);const res=await campus.apply(tx,user,c);if(!res.error)Object.assign(state,live);return res;}};
}
async function backend(){
 const f=fixture();
 const create=body("attendance",a.id,null,a,"create");
 assert.equal((await f.apply("B",create)).error,"offline_course_missing");
 assert((await f.apply("A",create)).ok);assert((await f.apply("A",create)).ok);assert.equal(f.state.sessions.length,1);
 const duplicate={...a,id:"333333333333333333"};
 assert.equal((await f.apply("A",body("attendance",duplicate.id,null,duplicate,"dup"))).error,"offline_attendance_duplicate");
 pass("Attendance insert and replay idempotent; another user and separate duplicate rejected");
 const rec=body("attendance",a.id,a,recovery,"recover");
 assert((await f.apply("A",rec)).ok);assert((await f.apply("A",rec)).ok);assert.equal(f.state.recoveries.length,1);
 assert.equal(f.state.sessions[0].status,"absent");
 assert.equal((await f.apply("A",body("attendance",a.id,a,{...a,status:"present"},"stale"))).error,"offline_conflict");
 pass("Recovery replay credits once and preserves absence; stale edit conflicts");
 const changed={...sched,room:"B"},change=schedBody([sched],[changed],"room");
 assert((await f.apply("A",change)).ok);assert((await f.apply("A",change)).ok);assert.equal(f.state.schedule.length,1);
 assert.equal((await f.apply("A",schedBody([sched],[{...sched,room:"C"}],"stale"))).error,"offline_conflict");
 assert.equal((await f.apply("A",schedBody([changed],[],"delete"))).error,"offline_schedule_history");
 assert.equal(f.state.sessions[0].startTime,"08:00");
 assert.equal(f.state.schedule[0].room,"B");
 pass("Schedule compare-and-set is atomic; history prevents deletion and stale device cannot overwrite");
 const undo=body("attendance",a.id,recovery,a,"undo");
 assert((await f.apply("A",undo)).ok);assert.equal(f.state.recoveries.length,0);
 const del=body("attendance",a.id,a,null,"delete");assert((await f.apply("A",del)).ok);
 assert((await f.apply("A",del)).ok);assert.equal(f.state.sessions.length,0);
 assert.equal((await f.apply("A",create)).error,"offline_conflict");
 pass("Undo and delete replay safely; old creation never resurrects deleted session");
}
async function browserModule(){
 const data={campusReady:true,attendance:[],rules:[rule],schedule:[sched],courses:[course],notes:[],tasks:[]};
 const records=[],calls=[];let schedule=[sched];
 const edit={canQueue:()=>true,offline:()=>true,campusRecords:k=>records.filter(r=>r.kind===k),overlaySnapshot:d=>{d.attendance=records.filter(r=>r.kind==="attendance"&&r.desired).map(r=>r.desired);},async campusChange(kind,op,row,desired,token){
  calls.push({kind,op,row,desired,token});
  if(kind==="schedule"){records.splice(0,records.length,...records.filter(r=>r.kind!==kind),{kind,desired});schedule=desired.entries;}
  else {const idx=records.findIndex(r=>r.kind===kind&&r.desired?.id===row.id);if(idx>=0)records.splice(idx,1);if(op!=="delete")records.push({kind,desired:op==="create"?row:desired});}
 }};
 const window={OrbivyxOfflineCampusModel:m,OrbivyxOfflineEdit:edit,OrbivyxOffline:{readCopy:async()=>({data:clone(data)})}};
 vm.runInNewContext(fs.readFileSync(require.resolve("./public/offline-campus.js"),"utf8"),{window,navigator:{onLine:false},crypto:global.crypto,URLSearchParams,console,Date});
 const req=(method,path,body)=>window.OrbivyxOfflineCampus.handle(method,path,body,{token:"fake",user:{id:"A"},courses:[course],schedule,current:()=>true});
 let res=await req("POST","/schedule/changes",{additions:[],updates:[{id:"s",expected:sched,entry:{...sched,name:"Calcul",room:"B"}}],deletions:[]});
 assert(res.data.queued);assert.equal(schedule[0].room,"B");
 res=await req("POST","/attendance/v2/courses/c/sessions",{scheduleEntryId:"s",sessionDate:date,status:"absent"});
 const marked=res.data.session;
 assert.equal(marked.scheduleEntryId,"s");assert.equal(marked.status,"absent");
 assert((await req("POST","/attendance/v2/sessions/"+marked.id+"/recovery",{recoveryDate:"2026-01-06"})).data.queued);
 const overview=(await req("GET","/attendance/v2/overview")).data;assert.equal(overview.courses[0].activities[0].credited,1);
 assert.equal((await req("GET","/attendance/v2/sessions?courseId=c")).data.sessions.length,1);
 assert.equal(calls.length,3);pass("Actual browser integration routes editor, mark, recovery and local overview through durable controller");
}
(async()=>{snapshotTests();tests();await backend();await browserModule();console.log("ALL OFFLINE CAMPUS TESTS PASSED ("+n+")");})().catch(e=>{console.error(e);process.exitCode=1;});
