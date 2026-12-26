const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const sharing=require("./schedule-sharing");
const planner=require("./schedule-import-plan");
const code=sharing.generateShareCode(),shareId=randomUUID(),user="accountB";
const grading=require("./grading-engine");
const source={
 courses:[{id:"private-source-course-id",name:"SHARING_TEST",period:null,professor:"Professor",color:"#123456",
  grading_categories:[{id:"private-source-exam-id",name:"Exam",weight:100,createdAt:"PRIVATE_TIMESTAMP"},
   {id:"private-source-bonus-id",name:"Bonus",weight:0,private:"PRIVATE_CATEGORY"}],
  grading_policy:{version:1,mode:"weighted",scaleMax:20,pointsTarget:null,passMark:10,
   minimums:[{categoryId:"private-source-exam-id",minPercent:50}],bonus:{categoryIds:["private-source-bonus-id"],maxExtra:2}},
  grades:[{value:17,categoryId:"private-source-exam-id"}],notes:"PRIVATE_NOTE",attendance:"PRIVATE_ATTENDANCE"}],
 entries:[{course_id:"private-source-course-id",title:"Lab",day:2,start_time:"10:00",end_time:"12:00",type:"lab",parity:"odd",room:"TEST",color:"#123456"}],
 rules:[{course_id:"private-source-course-id",activity_type:"lab",total_sessions:14,min_present:12,recovery_allowed:true,required_for_exam:true}]
};
const snapshot=sharing.buildSnapshot(source), legacySource=structuredClone(source);
legacySource.courses[0].grading_categories=legacySource.courses[0].grading_categories.slice(0,1);
legacySource.courses[0].grading_policy=null;
const legacy=sharing.buildSnapshot(legacySource);
const empty=()=>({courses:[],entries:[],rules:[],receipts:[]});
function fake(initial=empty(),snap=snapshot){
 let db=structuredClone(initial),available=true,failAt=null,retryCommit=false,rate=0,releases=0,rollbacks=0;
 const pool={
  async query(sql,args){
   if(sql.includes("schedule_share_lookup_limits")){assert.equal(args[0],user);rate++;return {rows:[{attempts:rate,retry_after:900}]};}
   throw new Error("Unrecognized pool SQL");
  },
  async connect(){
   let tx=null,released=false;
   const reply=rows=>({rows,rowCount:rows.length});
   return {
    release(){assert(!released);released=true;releases++;},
    async query(sql,args=[]){
     const n=sql.replace(/\s+/g," ").trim();
     if(n.startsWith("BEGIN")){tx=structuredClone(db);return reply([]);}
     if(n.startsWith("SET LOCAL"))return reply([]);
     if(n==="ROLLBACK"){tx=null;rollbacks++;return reply([]);}
     if(n==="COMMIT"){
      if(retryCommit){retryCommit=false;const e=new Error("serialization");e.code="40001";throw e;}
      db=tx;tx=null;return reply([]);
     }
     assert(tx);
     if(failAt && n.includes(failAt))throw new Error("injected SQL failure");
     if(n.startsWith("SELECT id FROM public.users")){assert.equal(args[0],user);return reply([{id:user}]);}
     if(n.includes("FROM public.schedule_shares WHERE code_hash"))return reply(args[0]===sharing.hashShareCode(code)?[{id:shareId,schema_version:snap.schemaVersion||1,snapshot:snap,available}]:[]);
     if(n.startsWith("SELECT request_fingerprint")){assert.equal(args[1],user);return reply(tx.receipts.filter(r=>r.requestId===args[2]));}
     if(n.startsWith("SELECT u.week_parity_anchor_date")){
      assert.equal(args[0],user);
      return reply([{courses:tx.courses,entries:tx.entries,rules:tx.rules,week_parity_anchor_date:null,week_parity_anchor:null}]);
     }
     if(n.startsWith("SELECT id FROM public.courses WHERE id=")){assert.equal(args[1],user);return reply(tx.courses.filter(c=>c.id===args[0]));}
     if(n.startsWith("SELECT id FROM public.") && n.includes("WHERE user_id=")){
      assert.equal(args[0],user);
      const table=n.match(/public\.(\w+)/)[1];
      return reply(tx[({courses:"courses",schedule_entries:"entries",attendance_rules:"rules"})[table]]);
     }
     if(n.startsWith("INSERT INTO public.courses")){
      const [id,owner,name,professor,color,period,json,policy]=args;assert.equal(owner,user);
      const cats=JSON.parse(json);tx.courses.push({id,name,period,professor,color,cats,category_count:cats.length,grade_count:0,has_grading_policy:!!policy,policy:policy?JSON.parse(policy):null});return reply([{id}]);
     }
     if(n.startsWith("UPDATE public.courses")){
      const [id,owner,json,policy]=args;assert.equal(owner,user);
      const c=tx.courses.find(x=>x.id===id && x.category_count===0 && x.grade_count===0 && x.has_grading_policy!==true);
      if(!c)return reply([]);
      c.cats=JSON.parse(json);c.category_count=c.cats.length;if(policy){c.policy=JSON.parse(policy);c.has_grading_policy=true;}return reply([{id}]);
     }
     if(n.startsWith("INSERT INTO public.attendance_rules")){
      const [id,owner,course_id,activity_type,total_sessions,min_present,recovery_allowed,required_for_exam]=args;assert.equal(owner,user);
      assert(tx.courses.some(c=>c.id===course_id));
      if(tx.rules.some(r=>r.course_id===course_id&&r.activity_type===activity_type))return reply([]);
      tx.rules.push({id,course_id,activity_type,total_sessions,min_present,recovery_allowed,required_for_exam});return reply([{id}]);
     }
     if(n.startsWith("INSERT INTO public.schedule_entries")){
      const [id,owner,course_id,title,day,start_time,end_time,room,type,parity,color]=args;assert.equal(owner,user);
      assert(tx.courses.some(c=>c.id===course_id));tx.entries.push({id,course_id,title,day,start_time,end_time,room,type,parity,color});return reply([{id}]);
     }
     if(n.startsWith("SELECT id FROM public.schedule_shares"))return reply(available?[{id:shareId}]:[]);
     if(n.startsWith("INSERT INTO public.schedule_share_imports")){
      const [s,owner,requestId,request_fingerprint,json]=args;assert.equal(s,shareId);assert.equal(owner,user);
      if(tx.receipts.some(r=>r.requestId===requestId))return reply([]);
      tx.receipts.push({requestId,request_fingerprint,result:JSON.parse(json)});return reply([{requestId}]);
     }
     throw new Error("Unrecognized SQL: "+n);
    }
   };
  }
 };
 return {snap,service:sharing.createScheduleSharing(pool),db:()=>db,expire:()=>available=false,fail:sql=>failAt=sql,
  retry:()=>retryCommit=true,stats:()=>({rate,releases,rollbacks})};
}
function request(f,options={keepUnknownParity:true},userId=user){
 const normalized=planner.normalizeOptions(options);
 const plan=planner.buildImportPlan(f.snap,{...f.db(),weekParity:null},normalized);
 return {code,options:normalized,planFingerprint:planner.fingerprint(userId,shareId,plan),requestId:randomUUID(),confirm:true};
}
let passed=0;
async function test(name,fn){await fn();passed++;console.log("PASS:",name);}
(async()=>{
 await test("atomic creation, fresh IDs and no private data",async()=>{
  const f=fake(),r=await f.service.importShare(user,request(f));
  assert.equal(r.replayed,false);assert.deepEqual(r.result.counts,{coursesCreated:1,coursesReused:0,entriesCreated:1,gradingCategoriesCreated:2,attendanceRulesCreated:1,gradingPoliciesCreated:1});
  assert.equal(f.db().courses[0].grade_count,0);
  assert(!JSON.stringify(f.db()).includes("PRIVATE"));
  const c=f.db().courses[0];
  assert.equal(c.policy.minimums[0].categoryId,c.cats[0].id);
  assert.equal(c.policy.bonus.categoryIds[0],c.cats[1].id);
  const score=grading.calculate({gradingCategories:c.cats,gradingPolicy:c.policy,grades:[{categoryId:c.cats[0].id,value:8,maxValue:10},{categoryId:c.cats[1].id,value:1,maxValue:2}]});
  assert.equal(score.score,17);assert.equal(score.requirements[0].status,"met_so_far");
  assert(!JSON.stringify(f.db()).includes("private-source-"));
  for(const id of [...r.result.createdCourseIds,...r.result.createdEntryIds,...r.result.createdRuleIds,...r.result.createdGradingCategoryIds])assert.match(id,/^[a-f0-9]{18}$/);
  assert.equal(f.db().entries[0].course_id,r.result.createdCourseIds[0]);
  assert.equal(f.db().rules[0].course_id,r.result.createdCourseIds[0]);
  assert.equal(f.db().entries[0].parity,"odd");assert.equal(f.db().receipts.length,1);
 });
 await test("same request replay returns identical result even after expiration",async()=>{
  const f=fake(),q=request(f),a=await f.service.importShare(user,q);f.expire();
  const b=await f.service.importShare(user,q);
  assert(b.replayed);assert.deepEqual(a.result,b.result);assert.equal(f.db().courses.length,1);
 });
 await test("same request ID with changed options rejected",async()=>{
  const f=fake(),q=request(f);await f.service.importShare(user,q);
  await assert.rejects(f.service.importShare(user,{...q,options:{...q.options,details:false}}),{status:409,code:"import_request_reused"});
  assert.equal(f.db().courses.length,1);
 });
 await test("stale plan rejected without writes",async()=>{
  const f=fake(),q=request(f);await f.service.importShare(user,q);
  await assert.rejects(f.service.importShare(user,{...q,requestId:randomUUID()}),{status:409,code:"import_plan_changed"});
  assert.equal(f.db().receipts.length,1);
 });
 await test("wrong account fingerprint rejected",async()=>{
  const f=fake(),q=request(f,{},"accountA");
  await assert.rejects(f.service.importShare(user,q),{status:409,code:"import_plan_changed"});
  assert.deepEqual(f.db(),empty());
 });
 await test("unconfirmed request rejected before lookup",async()=>{
  const f=fake(),q=request(f);await assert.rejects(f.service.importShare(user,{...q,confirm:false}),{status:400});assert.equal(f.stats().rate,0);
 });
 await test("revoked or expired share cannot make new import",async()=>{
  const f=fake(),q=request(f);f.expire();await assert.rejects(f.service.importShare(user,q),{status:404});assert.deepEqual(f.db(),empty());
 });
 await test("bad code rejected",async()=>{
  const f=fake(),q=request(f);await assert.rejects(f.service.importShare(user,{...q,code:"invalid"}),{status:404});assert.deepEqual(f.db(),empty());
 });
 await test("SQL failure after course and rules rolls back all",async()=>{
  const f=fake(),q=request(f);f.fail("INSERT INTO public.schedule_entries");
  await assert.rejects(f.service.importShare(user,q),/injected/);assert.deepEqual(f.db(),empty());assert.equal(f.stats().rollbacks,1);assert.equal(f.stats().releases,1);
 });
 await test("receipt failure also rolls back all writes",async()=>{
  const f=fake(),q=request(f);f.fail("INSERT INTO public.schedule_share_imports");await assert.rejects(f.service.importShare(user,q),/injected/);assert.deepEqual(f.db(),empty());
 });
 await test("serialization failure retries once and releases connections",async()=>{
  const f=fake();f.retry();const r=await f.service.importShare(user,request(f));assert.equal(r.result.counts.coursesCreated,1);
  assert.deepEqual(f.stats(),{rate:1,releases:2,rollbacks:1});assert.equal(f.db().courses.length,1);
 });
 await test("existing own grading and rules preserved, duplicate skipped",async()=>{
  const f=fake(),q=request(f);await f.service.importShare(user,q);
  const old=structuredClone(f.db());const r=await f.service.importShare(user,request(f));
  assert.equal(r.result.counts.coursesCreated,0);assert.equal(r.result.counts.coursesReused,1);assert.equal(r.result.counts.entriesCreated,0);
  assert.deepEqual(f.db().courses,old.courses);assert.deepEqual(f.db().rules,old.rules);assert.deepEqual(f.db().entries,old.entries);
 });
 await test("unchecked categories and attendance remain empty",async()=>{
  const f=fake();const r=await f.service.importShare(user,request(f,{keepUnknownParity:true,grading:false,attendance:false,details:false}));
  assert.equal(r.result.counts.gradingCategoriesCreated,0);assert.equal(r.result.counts.attendanceRulesCreated,0);
  assert.deepEqual(f.db().courses[0].cats,[]);assert.equal(f.db().courses[0].professor,"");assert.equal(f.db().entries[0].room,"");
 });
 await test("fill missing grading for reused course without personal record overwrite",async()=>{
  const initial=empty();initial.courses.push({id:"old",name:"SHARING_TEST",period:null,category_count:0,grade_count:0});
  const f=fake(initial);const r=await f.service.importShare(user,request(f));assert.equal(r.result.counts.coursesCreated,0);assert.equal(r.result.counts.gradingCategoriesCreated,2);assert.equal(r.result.counts.gradingPoliciesCreated,1);
  assert.equal(f.db().courses[0].id,"old");assert.equal(f.db().courses[0].grade_count,0);
 });
 await test("v1 snapshot remains identical and legacy import receipts retain v1",async()=>{
  assert.equal(legacy.schemaVersion,undefined);
  assert.deepEqual(sharing.sanitizeStoredSnapshot(legacy,1),legacy);
  const f=fake(empty(),legacy),r=await f.service.importShare(user,request(f));
  assert.equal(r.result.version,1);assert.equal(r.result.counts.gradingCategoriesCreated,1);
  assert(!Object.hasOwn(r.result.counts,"gradingPoliciesCreated"));assert.equal(f.db().courses[0].policy,null);
 });
 await test("v2 allowlist strips grades, IDs, timestamps and unrelated fields",()=>{
  assert.equal(snapshot.schemaVersion,2);
  assert.deepEqual(snapshot.courses[0].gradingCategories,[{ref:"g1",name:"Exam",weight:100},{ref:"g2",name:"Bonus",weight:0}]);
  assert.equal(snapshot.courses[0].gradingPolicy.minimums[0].categoryId,"g1");
  assert.deepEqual(snapshot.courses[0].gradingPolicy.bonus.categoryIds,["g2"]);
  assert(!JSON.stringify(snapshot).includes("PRIVATE"));
  assert(!JSON.stringify(snapshot).includes("private-source-"));
  const dirty=structuredClone(snapshot);dirty.courses[0].grades=[{value:666}];dirty.courses[0].gradingCategories[0].notes="PRIVATE";
  assert.deepEqual(sharing.sanitizeStoredSnapshot(dirty,2),snapshot);
  assert.throws(()=>sharing.sanitizeStoredSnapshot(snapshot,1));
  assert.throws(()=>sharing.sanitizeStoredSnapshot(legacy,2));
  assert.throws(()=>sharing.sanitizeStoredSnapshot(snapshot,3));
 });
 await test("reject invalid category references, weights and non-allowlisted policy",()=>{
  for(const mutate of [
   x=>x.courses[0].grading_policy.minimums[0].categoryId="missing",
   x=>x.courses[0].grading_categories[1].id=x.courses[0].grading_categories[0].id,
   x=>x.courses[0].grading_policy.bonus.categoryIds=["private-source-exam-id"],
   x=>x.courses[0].grading_categories[0].weight=0,
   x=>x.courses[0].grading_policy.grades=[{value:10}]
  ]){const x=structuredClone(source);mutate(x);assert.throws(()=>sharing.buildSnapshot(x));}
  const bad=structuredClone(snapshot);bad.courses[0].gradingCategories[1].ref="g1";assert.throws(()=>sharing.sanitizeStoredSnapshot(bad,2));
  const unknown=structuredClone(snapshot);unknown.courses[0].gradingPolicy.minimums[0].categoryId="g17";assert.throws(()=>sharing.sanitizeStoredSnapshot(unknown,2));
 });
 await test("average and points can carry zero weights; points target is retained",()=>{
  for(const mode of ["average","points"]){
   const x=structuredClone(source);x.courses[0].grading_policy.mode=mode;x.courses[0].grading_policy.pointsTarget=mode==="points"?75:null;
   x.courses[0].grading_categories[0].weight=0;
   const snap=sharing.buildSnapshot(x);
   assert.equal(snap.courses[0].gradingCategories[0].weight,0);
   assert.deepEqual(sharing.sanitizeStoredSnapshot(snap,2),snap);
   assert.equal(snap.courses[0].gradingPolicy.pointsTarget,mode==="points"?75:null);
  }
 });
 await test("custom policy with no categories imports into empty existing course",async()=>{
  const x=structuredClone(source);x.courses[0].grading_categories=[];x.courses[0].grading_policy={...grading.defaultPolicy(),mode:"average",scaleMax:100};
  x.entries=[];x.rules=[];
  const snap=sharing.buildSnapshot(x),initial=empty();initial.courses.push({id:"old",name:"SHARING_TEST",period:null,category_count:0,grade_count:0,has_grading_policy:false});
  const f=fake(initial,snap),p=planner.buildImportPlan(snap,{...f.db(),weekParity:null},{});
  assert.equal(p.hasChanges,true);assert.equal(p.summary.gradingCategoriesToCreate,0);assert.equal(p.summary.gradingPoliciesToCreate,1);
  const r=await f.service.importShare(user,request(f));assert.equal(r.result.counts.gradingPoliciesCreated,1);
  assert.equal(f.db().courses[0].policy.scaleMax,100);
  const again=planner.buildImportPlan(snap,{...f.db(),weekParity:null},{});
  assert.equal(again.hasChanges,false);assert.equal(again.summary.gradingConfigurationsPreserved,1);
 });
 await test("existing category, personal grade or custom policy prevents overwrite",async()=>{
  for(const fields of [{category_count:1},{grade_count:1},{has_grading_policy:true}]){
   const initial=empty();initial.courses.push({id:"old",name:"SHARING_TEST",period:null,category_count:0,grade_count:0,has_grading_policy:false,...fields});
   const f=fake(initial),p=planner.buildImportPlan(snapshot,{...f.db(),weekParity:null},{});
   assert.equal(p.summary.gradingConfigurationsPreserved,1);assert.equal(p.summary.gradingPoliciesToCreate,0);
   await f.service.importShare(user,request(f));assert.deepEqual(f.db().courses,initial.courses);
  }
 });
 await test("disabled grading excludes custom policy and fingerprint includes policy",async()=>{
  const f=fake(),r=await f.service.importShare(user,request(f,{grading:false,keepUnknownParity:true}));
  assert.equal(r.result.counts.gradingPoliciesCreated,0);assert.equal(f.db().courses[0].policy,null);
  const a=planner.buildImportPlan(snapshot,{...empty(),weekParity:null},{});
  const changed=structuredClone(snapshot);changed.courses[0].gradingPolicy.passMark=11;
  const b=planner.buildImportPlan(changed,{...empty(),weekParity:null},{});
  assert.notEqual(planner.fingerprint(user,shareId,a),planner.fingerprint(user,shareId,b));
 });
 await test("share creation stores explicit schema version; v2 preview sanitizes server JSON",async()=>{
  for(const [fixture,expected] of [[source,2],[legacySource,1]]){
   let row;
   const pool={
    async connect(){return {release(){},async query(sql,args=[]){
     if(["BEGIN","COMMIT"].includes(sql))return {rows:[]};
     if(sql.includes("FROM public.users"))return {rows:[{}]};
     if(sql.includes("COUNT(*) FILTER"))return {rows:[{active:0,daily:0}]};
     if(sql.includes("jsonb_agg")){assert.equal(args[0],"sender");assert.deepEqual(args[1],["private-source-course-id"]);assert(!/\bgrades\b/.test(sql));return {rows:[fixture]};}
     if(sql.includes("INSERT INTO public.schedule_shares")){assert.equal(args[5],expected);assert(sql.includes("schema_version"));row={id:args[0],schema_version:args[5],snapshot:JSON.parse(args[4]),course_count:1,entry_count:1};return {rows:[row]};}
     throw new Error("unexpected create SQL");
    }};},
    async query(sql,args){if(sql.includes("lookup_limits"))return {rows:[{attempts:1}]};assert(sql.includes("SELECT"));return {rows:[row]};}
   };
   const service=sharing.createScheduleSharing(pool);
   const made=await service.createShare("sender",{courseIds:["private-source-course-id"]});
   const preview=await service.previewShare("receiver",{code:made.code});
   assert.equal(preview.share.schemaVersion,expected);assert.deepEqual(preview.snapshot,expected===2?snapshot:legacy);
  }
 });
 console.log("RESULT:",passed,"grading sharing tests passed (database operations simulated)");
})().catch(e=>{console.error(e);process.exitCode=1;});
