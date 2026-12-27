"use strict";
// Course-row CAS; uses the same grading engine as the normal catalog.
const {GradingError,validateGrade,boundedText,calculate}=require("./grading-engine");
const validId=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
function gradeValue(g){
  return {categoryId:g.categoryId,label:g.label??"",value:g.value,maxValue:g.maxValue??10};
}
function baseline(g){return {...gradeValue(g),addedAt:g.addedAt||g.added_at||g.addedat||null};}
function read(g,base=false){
  if(!g||!validId(g.categoryId))throw Error("Invalid grade");
  // Base allows valid legacy dates or missing dates; desired grade passes the same rules as online.
  const label=base?(typeof g.label==="string"&&g.label.length<=160?g.label:(g.label==null?"":null)):boundedText(g.label,false,160);
  if(label===null)throw Error("Invalid label");
  const v={categoryId:g.categoryId,label,...validateGrade(g.value,g.maxValue)};
  if(base){
    if(g.addedAt!==null&&(typeof g.addedAt!=="string"||g.addedAt.length>128))throw Error("Invalid date");
    v.addedAt=g.addedAt;
  }
  return v;
}
const equal=(a,b)=>JSON.stringify(gradeValue(a))===JSON.stringify(gradeValue(b));
const sameBase=(a,b)=>equal(a,b)&&baseline(a).addedAt===b.addedAt;
function validate(body){
  try{
    if(body?.kind!=="grade"||!validId(body.id)||!validId(body.courseId)||!validId(body.attemptId)||
      !["create","update","delete"].includes(body.operation))return null;
    const c={kind:"grade",id:body.id,courseId:body.courseId,attemptId:body.attemptId,operation:body.operation};
    if(c.operation==="create"){
      if(body.base!==null||!(/^[a-f0-9]{18}$/.test(c.id)))return null;
      return {...c,base:null,desired:read(body.desired)};
    }
    const base=read(body.base,true);
    if(c.operation==="delete")return body.desired===null?{...c,base,desired:null}:null;
    return {...c,base,desired:read(body.desired)};
  }catch{return null;}
}
async function applyGrade(client,userId,c,mapCourseRow){
  const found=await client.query("SELECT * FROM public.courses WHERE id=$1 AND user_id=$2 FOR UPDATE",[c.courseId,userId]);
  if(!found.rows.length)return {error:"offline_course_missing",current:null};
  const course=mapCourseRow(found.rows[0]),grades=course.grades||[];
  const existing=grades.find(g=>g.id===c.id);
  const wrap=g=>g?{id:g.id,user_id:userId,course_id:c.courseId,...baseline(g)}:null;
  const current=wrap(existing);
  const conflict=(error="offline_conflict")=>({error,current});
  const deleted=()=>({ok:true,row:null,deleted:true,kind:"grade",id:c.id,courseId:c.courseId});
  const ok=g=>({ok:true,row:wrap(g)});
  // Receipt key includes the course, because grades live inside a course JSON array.
  const key=[userId,"grade",JSON.stringify([c.courseId,c.id]),c.operation];
  let receipt=null;
  if(c.operation!=="update"){
    const r=await client.query("SELECT attempt_id FROM offline_lifecycle_receipts WHERE user_id = $1 AND kind = $2 AND entity_id = $3 AND operation = $4",key);
    receipt=r.rows[0]||null;
  }
  const record=()=>client.query("INSERT INTO offline_lifecycle_receipts (user_id,kind,entity_id,operation,attempt_id) VALUES ($1,$2,$3,$4,$5)",[...key,c.attemptId]);
  if(c.operation==="create"){
    if(receipt){
      if(!existing)return conflict("offline_missing");
      return receipt.attempt_id===c.attemptId&&equal(existing,c.desired)?ok(existing):conflict();
    }
    if(existing)return conflict("offline_id_collision");
    if(grades.length>=5000)return conflict("offline_grade_limit");
  }else if(c.operation==="delete"){
    if(!existing)return deleted();
    if(receipt||!sameBase(existing,c.base))return conflict();
  }else{
    if(!existing)return conflict("offline_missing");
    if(equal(existing,c.desired))return ok(existing);
    if(!sameBase(existing,c.base))return conflict();
  }
  let next,grade;
  if(c.operation==="delete")next=grades.filter(g=>g.id!==c.id);
  else{
    if(!course.gradingCategories.some(cat=>cat.id===c.desired.categoryId))return conflict("offline_category_missing");
    grade={...(existing||{}),id:c.id,...c.desired,addedAt:existing?(baseline(existing).addedAt||null):new Date().toISOString()};
    next=existing?grades.map(g=>g.id===c.id?grade:g):[...grades,grade];
    try{
      const result=calculate({...course,grades:next});
      if(result.warnings.includes("recorded_max_exceeds_target"))return conflict("offline_grade_rule");
    }catch(e){if(e instanceof GradingError)return conflict("offline_grade_rule");throw e;}
  }
  await client.query("UPDATE public.courses SET grades=$3::jsonb WHERE id=$1 AND user_id=$2",[c.courseId,userId,JSON.stringify(next)]);
  if(c.operation!=="update")await record();
  return c.operation==="delete"?deleted():ok(grade);
}
module.exports={validate,applyGrade,gradeValue,baseline};
