"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {PLAN,simulationEnabled,createSemesterPassStore,attachSemesterPassRoutes}=require("./semester-pass-store");
const {createMathNotebookStore}=require("./math-notebook-store");
const clone=v=>JSON.parse(JSON.stringify(v));let count=0;const pass=t=>{count++;console.log("PASS: "+t);};
function fixture(){
 let users={A:{id:"A",sp_balance:20000,is_pro:false},B:{id:"B",sp_balance:10,is_pro:true}},entitlements={},receipts={},ledger=[],allow=true,failLedger=false;
 const run=async(sql,args=[])=>{
  const id=args[0],user=users[id],current=entitlements[id],receipt=receipts[id+":"+args[1]];
  if(sql.includes("LEFT JOIN semester_pass_entitlements"))return {rows:user?[{id,sp_balance:user.sp_balance,legacy_pro:user.is_pro,expires_at:current||null,active:!!current&&Date.parse(current)>Date.now()}]:[]};
  if(sql.includes("to_regclass"))return {rows:[{table_name:"semester_pass_entitlements"}]};
  if(sql.startsWith("SELECT method,granted_until"))return {rows:receipt?[clone(receipt)]:[]};
  if(sql.includes("FROM semester_pass_entitlements"))return {rows:current?[{expires_at:current,active:Date.parse(current)>Date.now()}]:[]};
  if(sql.startsWith("INSERT INTO semester_pass_entitlements")){entitlements[id]=args[1];return {rows:[]};}
  if(sql.startsWith("INSERT INTO semester_pass_purchases")){receipts[id+":"+args[1]]={method:args[2],points_spent:args[3],simulated_price_bani:args[4],granted_until:args[5]};return {rows:[]};}
  throw Error("Unexpected SQL "+sql);
 };
 const withWalletTransaction=async(id,fn)=>{
  if(!users[id])return {error:"unknown"};const snapshot=clone({users,entitlements,receipts,ledger});
  try{const r=await fn({query:run},clone(users[id]));if(r.error){({users,entitlements,receipts,ledger}=snapshot);}return r;}catch(e){({users,entitlements,receipts,ledger}=snapshot);throw e;}
 };
 const store=createSemesterPassStore({pool:{query:run},withWalletTransaction,enabled:()=>allow,
  updateUserPg:async(id,patch)=>{Object.assign(users[id],patch);return users[id];},
  addStudyPointsTransactionPg:async(id,amount,after,type,desc,ref)=>{if(failLedger)throw Error("ledger failed");ledger.push({id,amount,after,type,desc,ref});}
 });
 return {store,state:()=>clone({users,entitlements,receipts,ledger}),enable:v=>allow=v,fail:v=>failLedger=v,query:run};
}
const body=(method,id)=>({planId:PLAN.id,method,requestId:id.padEnd(16,"x")});
(async()=>{
 const valid={ORBIVYX_SEMESTER_PASS_SIMULATION:"1",ORBIVYX_SEMESTER_PASS_DEV_HOST:"dev.example",DATABASE_URL:"postgres://u:p@dev.example/db"};
 assert(simulationEnabled(valid));assert(!simulationEnabled({...valid,NODE_ENV:"production"}));assert(!simulationEnabled({...valid,ORBIVYX_SEMESTER_PASS_DEV_HOST:"prod.example"}));assert(!simulationEnabled({}));
 const f=fixture();f.enable(false);assert.equal((await f.store.purchase("A",body("demo_ron","disabled"))).status,403);assert.equal(Object.keys(f.state().entitlements).length,0);f.enable(true);
 assert.equal((await f.store.purchase("A",{...body("orbit_points","tamper"),price:1})).status,400);
 pass("Simulation is disabled by default, requires matching development host and rejects price tampering");
 const first=await f.store.purchase("A",body("demo_ron","first"));assert.equal(first.status,200);assert.equal(first.data.balance,20000);assert.equal(first.data.pointsSpent,0);assert(first.data.active);const expiry=Date.parse(first.data.expiresAt);assert(Math.abs(expiry-Date.now()-180*86400000)<2000);
 const replay=await f.store.purchase("A",body("demo_ron","first"));assert(replay.data.replayed);assert.equal(replay.data.expiresAt,first.data.expiresAt);
 assert.equal((await f.store.purchase("A",body("orbit_points","first"))).status,409);
 const op=await f.store.purchase("A",body("orbit_points","second"));assert.equal(op.status,200);assert.equal(op.data.balance,11000);assert.equal(op.data.pointsSpent,9000);assert.equal(Date.parse(op.data.expiresAt)-expiry,180*86400000);assert.equal(f.state().users.A.is_pro,false);assert.equal(f.state().ledger.length,1);
 const opRetry=await f.store.purchase("A",body("orbit_points","second"));assert(opRetry.data.replayed);assert.equal(opRetry.data.balance,11000);assert.equal(f.state().ledger.length,1);
 assert.equal((await f.store.get("B")).data.active,false);assert.equal((await f.store.get("B")).data.legacyProActive,true);assert.equal((await f.store.purchase("B",body("orbit_points","third"))).status,402);
 pass("Persistent distinct entitlement, 180 days, free RON simulation, atomic OP debit and idempotent retry; legacy Pro unchanged");
 // Force a ledger failure and verify entire transaction rolls back.
 const before=f.state();f.fail(true);await assert.rejects(f.store.purchase("A",body("orbit_points","failure")));assert.deepEqual(f.state(),before);f.fail(false);
 assert(await f.store.hasActivePass({query:f.query},"A"));assert.equal(await f.store.hasActivePass({query:f.query},"B"),false);
 assert.equal(await f.store.hasActivePass({query:async()=>({rows:[{table_name:null}]})},"A"),false);
 // Cloud vault checks the new entitlement inside its locked transaction.
 const vault={revision:0,books:[]};const client={release(){},query:async(sql,args=[])=>{if(["BEGIN","COMMIT","ROLLBACK"].includes(sql))return {rows:[]};if(sql.includes("active_pro"))return {rows:[{id:"A",active_pro:false}]};if(sql.includes("SELECT revision,books"))return {rows:vault.revision?[clone(vault)]:[]};if(sql.startsWith("INSERT INTO math_notebook_vault")){vault.revision=args[1];vault.books=JSON.parse(args[2]);return {rows:[]};}return f.query(sql,args);}};
 const store=createMathNotebookStore({connect:async()=>client},{hasActivePass:f.store.hasActivePass});const written=await store.put("A",{revision:0,books:[{id:"1",title:"Book",courseId:"",source:"2+2"}]});assert.equal(written.status,200);
 pass("Ledger rollback, missing-migration compatibility and real Pass access to cloud notebooks without legacy Pro");
 const routes={};attachSemesterPassRoutes({get:(p,h)=>routes.GET=h,post:(p,h)=>routes.POST=h},f.store);
 const invoke=async(method,req)=>{let code=200,data,headers={};await routes[method](req,{set(k,v){headers[k]=v;return this;},status(c){code=c;return this;},json(v){data=v;return this;}});return {code,data,headers};};
 assert.equal((await invoke("GET",{userId:"A",headers:{}})).code,401);const status=await invoke("GET",{userId:"A",headers:{authorization:"Bearer synthetic"}});assert.equal(status.code,200);assert.equal(status.headers["Cache-Control"],"private, no-store");assert(status.data.active);assert.equal(status.data.balance,11000);
 pass("Authenticated no-store status route and owner isolation");
 console.log("ALL SEMESTER PASS SERVER TESTS PASSED ("+count+")");
})().catch(e=>{console.error(e);process.exitCode=1;});
