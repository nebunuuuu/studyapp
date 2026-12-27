"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),M=require("./public/exam-center-model"),{createExamCenterStore,attachExamCenterRoutes}=require("./exam-center-store");
const task=(id,due,status="todo",type="examen")=>({id,title:"Exam "+id,due,status,type,course_id:"c"});
const topic=(id,minutes,done=0)=>({id,title:"Topic "+id,minutes,done});
const raw=(dailyMinutes,plans,spentDay=null,spent=0)=>({dailyMinutes,plans,spentDay,spent});
const date="2027-01-01",courses=[{id:"c",name:"Course"}];
let tests=0;const pass=t=>{console.log("PASS: "+t);tests++;};
(async()=>{
 assert(Number.isNaN(M.dayNumber("2027-02-29")));assert(Number.isNaN(M.dayNumber("0000-01-01")));assert.equal(M.dayNumber("2028-02-29")-M.dayNumber("2028-02-28"),1);
 const tasks=[task("A","2027-01-03"),task("B","2027-01-04"),task("C","2027-01-01","done"),task("D","2026-12-30"),task("E","2027-01-01","todo","tema"),task("F","2027-01-05")];
 const p=raw(60,[{id:"B",topics:[topic("b",90)]},{id:"A",topics:[topic("a",90)]},{id:"D",topics:[topic("d",60)]},{id:"gone",topics:[topic("x",20)]}]);
 let s=M.schedule(tasks,courses,p,date);
 assert.deepEqual(s.live.map(x=>x.id),["A","B","F"]);assert.deepEqual(s.past.map(x=>x.id),["D","C"]);assert.equal(s.live[0].course,"Course");assert.equal(s.unplanned[0].id,"F");assert.equal(s.orphan[0].id,"gone");
 assert.deepEqual(s.days.map(d=>[d.offset,d.minutes,d.items.map(i=>i.examId)]),[[0,60,["A"]],[1,60,["A","B"]],[2,60,["B"]]]);assert(!s.unallocated.length);
 pass("Existing exam tasks only, local calendar day, completed/past/orphan separation, earliest deadline allocation");
 let changed=M.study(p,"A","a",25,date);s=M.schedule(tasks,courses,changed,date);
 assert.equal(s.spent,25);assert.equal(s.today.minutes,35);assert.equal(s.live[0].percent,28);assert.equal(p.plans[1].topics[0].done,0);
 const tomorrow=M.schedule(tasks,courses,changed,"2027-01-02");assert.equal(tomorrow.spent,0);assert.equal(tomorrow.today.minutes,60);assert.equal(tomorrow.unallocated.reduce((n,x)=>n+x.minutes,0),35);
 assert.throws(()=>M.study(changed,"A","a",66,date));
 pass("Logging a session updates readiness, consumes today's budget, resets daily logged time tomorrow, no over-credit");
 s=M.schedule([task("A","2027-01-02"),task("B","2027-01-04")],courses,raw(60,[{id:"A",topics:[topic("a",120)]},{id:"B",topics:[topic("b",60)]}]),date);
 assert.equal(s.unallocated[0].examId,"A");assert.equal(s.unallocated[0].minutes,60);assert.equal(s.days[1].offset,1);assert.equal(s.days[1].items[0].examId,"B");
 s=M.schedule([task("A",date)],courses,raw(60,[{id:"A",topics:[topic("a",120)]}]),date);assert.equal(s.today.minutes,60);assert.equal(s.unallocated[0].minutes,60);
 pass("Overload explicitly exposed rather than scheduled after exam; today-only emergency slot");
 assert.throws(()=>M.plan(raw(31,[])));assert.throws(()=>M.plan(raw(60,[{id:"A",topics:[topic("x",60,61)]}])));assert.throws(()=>M.plan(raw(60,[{id:"A",topics:[topic("x",60),topic("x",60)]}])));assert.throws(()=>M.plan(raw(60,[],null,1)));assert(!M.revision(-1));
 const cleaned=M.plan({...p,secret:"ignored",plans:[{id:"A",topics:[{...topic("x",25),title:"  test  ",secret:"ignored"}],other:"ignored"}]});assert.equal(cleaned.plans[0].topics[0].title,"test");assert(!("secret" in cleaned));assert(!("secret" in cleaned.plans[0].topics[0]));
 pass("Bounded payload validation, stable canonical shape and duplicate ID rejection");
 let rows={},users={A:true,B:true,C:true},active={A:true,B:false,C:false},pro={C:true},queries=[],fail=false,checkpoint;
 const query=async(sql,args=[])=>{queries.push(sql);const id=args[0];
  if(sql==="BEGIN"){checkpoint=structuredClone(rows);return {rows:[]};}
  if(sql==="ROLLBACK"){rows=checkpoint;return {rows:[]};}
  if(sql==="COMMIT")return {rows:[]};
  if(sql.includes("LEFT JOIN exam_center_vault"))return {rows:users[id]?[{id,...(rows[id]||{revision:null,plan:null})}]:[]};
  if(sql.includes("active_pro"))return {rows:users[id]?[{id,active_pro:!!pro[id]}]:[]};
  if(sql.includes("SELECT revision,plan"))return {rows:rows[id]?[structuredClone(rows[id])]:[]};
  if(sql.startsWith("INSERT INTO exam_center_vault")){rows[id]={revision:args[1],plan:JSON.parse(args[2])};if(fail)throw Error("write failed");return {rows:[]};}
  throw Error(sql);
 };
 const store=createExamCenterStore({query,connect:async()=>({query,release(){}})},{hasActivePass:async(_,id)=>!!active[id]});
 assert.equal((await store.get("A")).data.revision,0);assert.equal((await store.put("B",{revision:0,plan:p})).status,403);assert.equal((await store.put("A",{revision:0,plan:p})).data.revision,1);assert.equal((await store.get("B")).data.revision,0);assert.equal((await store.get("MISSING")).status,401);
 assert.equal((await store.put("C",{revision:0,plan:p})).status,200);active.A=false;assert.equal((await store.put("A",{revision:0,plan:p})).data.revision,1);assert.equal((await store.put("A",{revision:1,plan:changed})).status,403);active.A=true;
 const conflict=await store.put("A",{revision:0,plan:changed});assert.equal(conflict.status,409);assert(M.same(conflict.data.plan,p));assert.equal((await store.put("A",{revision:1,plan:changed})).data.revision,2);
 fail=true;await assert.rejects(store.put("A",{revision:2,plan:p}));assert.equal((await store.get("A")).data.revision,2);assert(M.same((await store.get("A")).data.plan,changed));
 pass("Per-account cloud CAS, paid write gate, Pro compatibility, lost-response idempotency, conflicts and rollback");
 const routes={};attachExamCenterRoutes({get:(p,h)=>routes.GET=h,put:(p,h)=>routes.PUT=h},store);
 async function invoke(method,req){let code=200,headers={},data;await routes[method](req,{set(k,v){headers[k]=v;return this;},status(c){code=c;return this;},json(v){data=v;return this;}});return {code,headers,data};}
 assert.equal((await invoke("GET",{userId:"A",headers:{}})).code,401);const a=await invoke("GET",{userId:"A",headers:{authorization:"Bearer test"}});assert.equal(a.headers["Cache-Control"],"private, no-store");assert.equal(a.data.revision,2);
 const html=fs.readFileSync("public/index.html","utf8"),sw=fs.readFileSync("public/sw.js","utf8"),app=fs.readFileSync("public/app.js","utf8");
 for(const asset of ["exam-center.js","exam-center-model.js","exam-center.css"]){assert(html.includes(asset+"?v=market-35.2.1"));assert(sw.includes(asset+"?v=market-35.2.1"));}
 assert(html.includes('data-tab="exam-center"'));assert(html.includes('id="tab-exam-center"'));assert(app.includes("OrbivyxExamCenter?.guardLogout"));assert(app.includes("OrbivyxExamCenter?.open"));
 pass("Bearer-only private API, native sidebar entry point, shell caching and logout integration");
 console.log("ALL EXAM CENTER MODEL AND STORE TESTS PASSED ("+tests+")");
})().catch(e=>{console.error(e);process.exitCode=1;});
