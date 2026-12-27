"use strict";
const {createHash}=require("node:crypto");
const {SP_PACKAGES}=require("./shop-catalog");
const {simulationEnabled}=require("./semester-pass-store");
const reference=id=>createHash("sha256").update("orbit-points-package:"+id).digest("hex").slice(0,18);
const description=p=>"OrbitPoints demo: "+p.id+" ("+p.priceBani+" bani RON)";
function createOrbitPointsStore({withWalletTransaction,updateUserPg,addStudyPointsTransactionPg,enabled=()=>simulationEnabled()}){
 const offers=()=>SP_PACKAGES.map(p=>({...p,simulationEnabled:enabled()}));
 async function purchase(userId,body){
  if(!enabled())return {status:403,data:{error:"simulation_disabled"}};
  if(!body||Object.keys(body).some(k=>!["packageId","requestId"].includes(k))||typeof body.requestId!=="string"||!/^[A-Za-z0-9-]{16,80}$/.test(body.requestId))return {status:400,data:{error:"invalid_purchase"}};
  const pkg=SP_PACKAGES.find(p=>p.id===body.packageId);if(!pkg)return {status:400,data:{error:"invalid_package"}};
  const ref=reference(body.requestId),desc=description(pkg);
  const result=await withWalletTransaction(userId,async(client,user)=>{
   const balance=Number(user.sp_balance||0);
   if(!Number.isSafeInteger(balance)||balance<0||balance>2000000000)return {error:"invalid_balance",status:409};
   const existing=await client.query("SELECT type,amount,description FROM study_points_transactions WHERE user_id=$1 AND reference_id=$2",[userId,ref]);
   if(existing.rows.length){
    const row=existing.rows[0];
    if(row.type!=="sp_package"||Number(row.amount)!==pkg.sp||row.description!==desc)return {error:"request_conflict",status:409};
    return {balance,gained:pkg.sp,package:pkg,simulated:true,replayed:true,chargedBani:0};
   }
   if(balance+pkg.sp>2000000000)return {error:"balance_limit",status:409};
   const changed=await updateUserPg(userId,{sp_balance:balance+pkg.sp},client);
   if(!changed||Number(changed.sp_balance)!==balance+pkg.sp)throw Error("wallet update mismatch");
   await addStudyPointsTransactionPg(userId,pkg.sp,balance+pkg.sp,"sp_package",desc,ref,client);
   return {balance:balance+pkg.sp,gained:pkg.sp,package:pkg,simulated:true,replayed:false,chargedBani:0};
  });
  if(result?.error)return {status:result.status||401,data:{error:result.status?result.error:"unauthorized"}};
  return {status:200,data:result};
 }
 return {offers,purchase,enabled};
}
module.exports={createOrbitPointsStore,reference,description};
