"use strict";
const C=require("./public/course-customization");
function hasPro(user,now=Date.now()){return user?.is_pro===true&&Date.parse(user.pro_expires_at)>now;}
function createCustomization({withWalletTransaction,hasActivePass,insertCourse,updateCourse}){
 const access=async(client,user)=>hasPro(user)||!!await hasActivePass(client,user.id);
 async function create(userId,data){
  if(data.iconKey===undefined)return insertCourse(userId,data);
  if(!C.valid(data.iconKey))return {error:"invalid_icon"};
  return withWalletTransaction(userId,async(client,user)=>{
   if(!C.allowed(data.iconKey,!C.get(data.iconKey).pass||await access(client,user)))return {error:"pass_required"};
   return insertCourse(userId,data,client);
  });
 }
 async function update(id,userId,patch){
  if(patch.iconKey===undefined)return updateCourse(id,userId,patch);
  if(!C.valid(patch.iconKey))return {error:"invalid_icon"};
  return withWalletTransaction(userId,async(client,user)=>{
   if(!C.allowed(patch.iconKey,!C.get(patch.iconKey).pass||await access(client,user)))return {error:"pass_required"};
   return await updateCourse(id,userId,patch,client)||{error:"course_not_found"};
  });
 }
 return {create,update,access};
}
module.exports={createCustomization,hasPro};
