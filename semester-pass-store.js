"use strict";
const {createHash}=require("node:crypto");
const PLAN=Object.freeze({id:"semester-180-demo",durationDays:180,priceBani:1999,orbitPoints:9000,currency:"RON"});
function simulationEnabled(env=process.env){
 if(env.ORBIVYX_SEMESTER_PASS_SIMULATION!=="1"||env.NODE_ENV==="production")return false;
 try{return !!env.ORBIVYX_SEMESTER_PASS_DEV_HOST&&new URL(env.DATABASE_URL).hostname===env.ORBIVYX_SEMESTER_PASS_DEV_HOST;}catch{return false;}
}
const iso=value=>value?new Date(value).toISOString():null;
function createSemesterPassStore({pool,withWalletTransaction,updateUserPg,addStudyPointsTransactionPg,enabled=()=>simulationEnabled()}){
 async function entitlement(userId){
  try{const r=await pool.query("SELECT expires_at,(expires_at>NOW()) AS active FROM semester_pass_entitlements WHERE user_id=$1",[userId]);return r.rows[0]?{expiresAt:iso(r.rows[0].expires_at),active:r.rows[0].active===true}:null;}
  catch(e){if(e.code==="42P01")return null;throw e;}
 }
 async function hasActivePass(client,userId){
  // The earlier Math Studio migration can remain functional before this one.
  const table=await client.query("SELECT to_regclass('semester_pass_entitlements') AS table_name");if(!table.rows[0]?.table_name)return false;
  const r=await client.query("SELECT (expires_at>NOW()) AS active FROM semester_pass_entitlements WHERE user_id=$1",[userId]);return r.rows[0]?.active===true;
 }
 async function get(userId){
  const q=await pool.query("SELECT u.id,u.sp_balance,(u.is_pro IS TRUE AND u.pro_expires_at>NOW()) AS legacy_pro,e.expires_at,(e.expires_at>NOW()) AS active FROM users u LEFT JOIN semester_pass_entitlements e ON e.user_id=u.id WHERE u.id=$1",[userId]);
  if(!q.rows.length)return {status:401,data:{error:"unauthorized"}};
  const u=q.rows[0];return {status:200,data:{plan:PLAN,simulationEnabled:enabled(),active:u.active===true,expiresAt:iso(u.expires_at),legacyProActive:u.legacy_pro===true,balance:Number(u.sp_balance||0)}};
 }
 async function purchase(userId,body){
  if(!enabled())return {status:403,data:{error:"simulation_disabled"}};
  if(!body||Object.keys(body).some(k=>!["planId","method","requestId"].includes(k))||body.planId!==PLAN.id||!["demo_ron","orbit_points"].includes(body.method)||typeof body.requestId!=="string"||!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId))return {status:400,data:{error:"invalid_purchase"}};
  const result=await withWalletTransaction(userId,async(client,u)=>{
   const receipt=await client.query("SELECT method,granted_until,points_spent FROM semester_pass_purchases WHERE user_id=$1 AND request_id=$2",[userId,body.requestId]);
   const current=await client.query("SELECT expires_at,(expires_at>NOW()) AS active FROM semester_pass_entitlements WHERE user_id=$1 FOR UPDATE",[userId]);
   const existing=current.rows[0],balance=Number(u.sp_balance||0);
   if(receipt.rows.length){
    const r=receipt.rows[0];if(r.method!==body.method)return {error:"request_conflict",status:409};
    return {active:existing?.active===true,expiresAt:iso(existing?.expires_at),balance,method:r.method,pointsSpent:r.points_spent,grantedUntil:iso(r.granted_until),replayed:true};
   }
   if(!Number.isSafeInteger(balance)||balance<0)return {error:"invalid_balance",status:409};
   const cost=body.method==="orbit_points"?PLAN.orbitPoints:0;
   if(balance<cost)return {error:"insufficient_funds",status:402,needed:cost-balance};
   const now=new Date(),base=existing&&new Date(existing.expires_at)>now?new Date(existing.expires_at):now;
   // No indefinite simulated stacking. Allows activation and a second extension in development.
   if(base.getTime()-now.getTime()>365*86400000)return {error:"extension_limit",status:409};
   const granted=new Date(base);granted.setUTCDate(granted.getUTCDate()+PLAN.durationDays);
   let after=balance;
   if(cost){
    const updated=await updateUserPg(userId,{sp_balance:balance-cost},client);if(!updated)throw Error("wallet update failed");
    after=Number(updated.sp_balance);if(after!==balance-cost)throw Error("wallet balance mismatch");
    await addStudyPointsTransactionPg(userId,-cost,after,"pro_purchase","Semester Pass (simulare)",createHash("sha256").update("semester-pass:"+body.requestId).digest("hex").slice(0,18),client);
   }
   await client.query("INSERT INTO semester_pass_entitlements(user_id,expires_at,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(user_id) DO UPDATE SET expires_at=EXCLUDED.expires_at,updated_at=NOW()",[userId,granted.toISOString()]);
   await client.query("INSERT INTO semester_pass_purchases(user_id,request_id,method,points_spent,simulated_price_bani,granted_until) VALUES($1,$2,$3,$4,$5,$6)",[userId,body.requestId,body.method,cost,body.method==="demo_ron"?PLAN.priceBani:0,granted.toISOString()]);
   return {active:true,expiresAt:granted.toISOString(),balance:after,method:body.method,pointsSpent:cost,grantedUntil:granted.toISOString(),replayed:false};
  });
  if(result?.error)return {status:result.status||401,data:{error:result.status?result.error:"unauthorized",...(result.needed?{needed:result.needed}:{})}};
  return {status:200,data:{...result,plan:PLAN,simulationEnabled:true}};
 }
 return {get,purchase,entitlement,hasActivePass};
}
function attachSemesterPassRoutes(router,store){
 const handler=method=>async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  if(typeof req.userId!=="string"||!/^Bearer\s+\S+$/.test(req.headers.authorization||""))return res.status(401).json({error:"unauthorized"});
  try{const r=await store[method](req.userId,req.body);return res.status(r.status).json(r.data);}
  catch(e){return res.status(e?.code==="42P01"?503:500).json({error:e?.code==="42P01"?"semester_pass_migration_required":"semester_pass_unavailable"});}
 };
 router.get("/semester-pass",handler("get"));router.post("/semester-pass/purchase",handler("purchase"));
}
module.exports={PLAN,simulationEnabled,createSemesterPassStore,attachSemesterPassRoutes};
