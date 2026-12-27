"use strict";
const M=require("./public/exam-center-model");
function createExamCenterStore(pool,{hasActivePass=async()=>false}={}){
 const snapshot=r=>r?M.response({revision:r.revision,plan:r.plan}):{revision:0,plan:M.empty()};
 async function get(userId){
  const q=await pool.query("SELECT u.id,v.revision,v.plan FROM users u LEFT JOIN exam_center_vault v ON v.user_id=u.id WHERE u.id=$1",[userId]);
  if(!q.rows.length)return {status:401};return {status:200,data:snapshot(q.rows[0].revision===null?null:q.rows[0])};
 }
 async function put(userId,body){
  let desired;try{if(!M.revision(body?.revision))throw Error("revision");desired=M.plan(body.plan);}catch{return {status:400,data:{error:"invalid_plan"}};}
  const client=await pool.connect();try{
   await client.query("BEGIN");
   const u=await client.query("SELECT id,(is_pro IS TRUE AND pro_expires_at > NOW()) AS active_pro FROM users WHERE id=$1 FOR UPDATE",[userId]);
   if(!u.rows.length){await client.query("ROLLBACK");return {status:401};}
   const q=await client.query("SELECT revision,plan FROM exam_center_vault WHERE user_id=$1 FOR UPDATE",[userId]),current=snapshot(q.rows[0]);
   // Idempotent retry of a committed request, even if access has since expired.
   if(M.same(current.plan,desired)){await client.query("COMMIT");return {status:200,data:current};}
   if(!u.rows[0].active_pro&&!await hasActivePass(client,userId)){await client.query("ROLLBACK");return {status:403,data:{error:"pass_required"}};}
   if(current.revision!==body.revision||!M.revision(current.revision+1)){await client.query("ROLLBACK");return {status:409,data:{error:"plan_conflict",...current}};}
   const next=current.revision+1;
   await client.query("INSERT INTO exam_center_vault(user_id,revision,plan,updated_at) VALUES($1,$2,$3::jsonb,NOW()) ON CONFLICT(user_id) DO UPDATE SET revision=EXCLUDED.revision,plan=EXCLUDED.plan,updated_at=NOW()",[userId,next,JSON.stringify(desired)]);
   await client.query("COMMIT");return {status:200,data:{revision:next,plan:desired}};
  }catch(e){try{await client.query("ROLLBACK");}catch{}throw e;}finally{client.release();}
 }
 return {get,put};
}
function attachExamCenterRoutes(router,store){
 const handler=method=>async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  if(typeof req.userId!=="string"||!/^Bearer\s+\S+$/.test(req.headers.authorization||""))return res.status(401).json({error:"unauthorized"});
  try{const r=await store[method](req.userId,req.body);return res.status(r.status).json(r.data||{error:"unauthorized"});}
  catch(e){return res.status(e?.code==="42P01"?503:500).json({error:e?.code==="42P01"?"exam_migration_required":"exam_unavailable"});}
 };
 router.get("/exam-center",handler("get"));router.put("/exam-center",handler("put"));
}
module.exports={createExamCenterStore,attachExamCenterRoutes};
