"use strict";
const model=require("./public/math-notebook-cloud");
function createMathNotebookStore(pool,{hasActivePass=async()=>false}={}){
 const snapshot=row=>row?{revision:row.revision,books:model.books(row.books)}:{revision:0,books:[]};
 async function get(userId){
  const q=await pool.query("SELECT u.id, v.revision, v.books FROM users u LEFT JOIN math_notebook_vault v ON v.user_id=u.id WHERE u.id=$1",[userId]);
  if(!q.rows.length)return {status:401};return {status:200,data:snapshot(q.rows[0].revision===null?null:q.rows[0])};
 }
 async function put(userId,body){
  let desired;try{if(!model.revision(body?.revision))throw Error("revision");desired=model.books(body.books);}catch{return {status:400,data:{error:"invalid_notebook"}};}
  const client=await pool.connect();try{
   await client.query("BEGIN");
   const u=await client.query("SELECT id,(is_pro IS TRUE AND pro_expires_at > NOW()) AS active_pro FROM users WHERE id=$1 FOR UPDATE",[userId]);
   if(!u.rows.length){await client.query("ROLLBACK");return {status:401,data:{error:"unauthorized"}};}
   const q=await client.query("SELECT revision,books FROM math_notebook_vault WHERE user_id=$1 FOR UPDATE",[userId]),current=snapshot(q.rows[0]);
   // Idempotent retry: unchanged desired payload requires no write.
   if(model.same(current.books,desired)){await client.query("COMMIT");return {status:200,data:current};}
   if(!u.rows[0].active_pro&&!await hasActivePass(client,userId)){await client.query("ROLLBACK");return {status:403,data:{error:"pass_required"}};}
   if(current.revision!==body.revision){await client.query("ROLLBACK");return {status:409,data:{error:"notebook_conflict",...current}};}
   const next=current.revision+1;if(!model.revision(next)){await client.query("ROLLBACK");return {status:409,data:{error:"revision_limit"}};}
   await client.query("INSERT INTO math_notebook_vault(user_id,revision,books,updated_at) VALUES($1,$2,$3::jsonb,NOW()) ON CONFLICT(user_id) DO UPDATE SET revision=EXCLUDED.revision,books=EXCLUDED.books,updated_at=NOW()",[userId,next,JSON.stringify(desired)]);
   await client.query("COMMIT");return {status:200,data:{revision:next,books:desired}};
  }catch(e){try{await client.query("ROLLBACK");}catch{}throw e;}finally{client.release();}
 }
 return {get,put};
}
function attachMathNotebookRoutes(router,store){
 const handler=method=>async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  if(typeof req.userId!=="string"||!/^Bearer\s+\S+$/.test(req.headers.authorization||""))return res.status(401).json({error:"unauthorized"});
  try{const r=await store[method](req.userId,req.body);return res.status(r.status).json(r.data||{error:"unauthorized"});}
  catch(e){return res.status(e?.code==="42P01"?503:500).json({error:e?.code==="42P01"?"notebook_migration_required":"notebook_unavailable"});}
 };
 router.get("/math-notebooks",handler("get"));router.put("/math-notebooks",handler("put"));
}
module.exports={createMathNotebookStore,attachMathNotebookRoutes};
