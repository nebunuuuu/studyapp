"use strict";
const engine = require("./grading-engine");
const {GradingError,normalizePolicy,checkCategoryWeights,parseNumber,boundedText,validateGrade,calculate} = engine;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const fail = (code,message,status=400) => { throw new GradingError(code,message,status); };
function object(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k=>!keys.includes(k))) fail("invalid_grading_body","Date de evaluare nevalide.");
  return value;
}
const MAX_CATEGORIES=100;
const MAX_GRADES=5000;
function categoryExists(course,id) { return course.gradingCategories.some(x=>x.id===id); }
function ensurePointCapacity(course) {
  if (course.gradingPolicy?.mode !== "points") return;
  const r=calculate(course);
  if (r.warnings.includes("recorded_max_exceeds_target"))
    fail("points_target_exceeded","Maximul notelor înregistrate depășește punctajul planificat.");
}
function policyCandidate(course, body) {
  object(body,["policy","categoryWeights"]);
  if (!own(body,"policy")) fail("invalid_grading_policy","Configurația policy este necesară.");
  let categories=course.gradingCategories;
  if (body.categoryWeights !== undefined) {
    if (!Array.isArray(body.categoryWeights) || body.categoryWeights.length>MAX_CATEGORIES)
      fail("invalid_weight","Lista ponderilor este nevalidă.");
    const weights=new Map();
    for (const w of body.categoryWeights) {
      object(w,["categoryId","weight"]);
      if (typeof w.categoryId!=="string" || !categoryExists(course,w.categoryId) || weights.has(w.categoryId))
        fail("invalid_weight","Categorie nevalidă sau duplicată.");
      weights.set(w.categoryId,parseNumber(w.weight,"invalid_weight"));
    }
    categories=categories.map(c=>weights.has(c.id)?{...c,weight:weights.get(c.id)}:c);
  }
  const policy=normalizePolicy(body.policy,categories);
  checkCategoryWeights(categories,policy);
  const candidate={...course,gradingCategories:categories,gradingPolicy:policy};
  ensurePointCapacity(candidate);
  return candidate;
}
function result(course) {
  return {ok:true,custom:course.gradingPolicy!==null,courseId:course.id,result:calculate(course)};
}

function createGradingStore(pool,mapCourseRow,uid) {
  async function get(courseId,userId) {
    const {rows}=await pool.query("SELECT * FROM public.courses WHERE id=$1 AND user_id=$2",[courseId,userId]);
    return rows.length?mapCourseRow(rows[0]):null;
  }
  async function mutate(courseId,userId,fn) {
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const {rows}=await client.query("SELECT * FROM public.courses WHERE id=$1 AND user_id=$2 FOR UPDATE",[courseId,userId]);
      if (!rows.length) { await client.query("ROLLBACK"); return null; }
      const course=mapCourseRow(rows[0]);
      const patch=fn(course);
      if (patch===null) { await client.query("ROLLBACK"); return null; }
      const allowed={gradingCategories:"grading_categories",grades:"grades",gradingPolicy:"grading_policy"};
      const values=[courseId,userId],assignments=[];
      for (const [k,v] of Object.entries(patch)) {
        if (!own(allowed,k)) throw new Error("Unexpected grading write");
        values.push(v===null?null:JSON.stringify(v));
        assignments.push(allowed[k]+"=$"+values.length+"::jsonb");
      }
      const updated=assignments.length
        ? (await client.query("UPDATE public.courses SET "+assignments.join(",")+" WHERE id=$1 AND user_id=$2 RETURNING *",values)).rows[0]
        : rows[0];
      if (!updated) throw new Error("Grading write lost target");
      await client.query("COMMIT");
      return mapCourseRow(updated);
    } catch (e) {
      try { await client.query("ROLLBACK"); } catch {}
      throw e;
    } finally { client.release(); }
  }

  async function getResult(id,userId) {
    const c=await get(id,userId);
    return c?result(c):null;
  }
  async function preview(id,userId,body) {
    const c=await get(id,userId);
    return c?result(policyCandidate(c,body)):null;
  }
  async function savePolicy(id,userId,body) {
    const updated=await mutate(id,userId,c=>{
      const candidate=policyCandidate(c,body);
      return {gradingPolicy:candidate.gradingPolicy,gradingCategories:candidate.gradingCategories};
    });
    return updated?{...result(updated),course:updated}:null;
  }
  async function addCategory(id,userId,body) {
    return mutate(id,userId,c=>{
      object(body,["name","weight"]);
      if (c.gradingCategories.length>=MAX_CATEGORIES) fail("category_limit","Prea multe categorii.");
      const name=boundedText(body.name,true,160);
      const weight=body.weight===undefined && c.gradingPolicy && c.gradingPolicy.mode!=="weighted"
        ? 0 : parseNumber(body.weight,"invalid_weight");
      const categories=[...c.gradingCategories,{id:uid(),name,weight,createdAt:new Date().toISOString()}];
      checkCategoryWeights(categories,c.gradingPolicy);
      return {gradingCategories:categories};
    });
  }
  async function updateCategory(id,userId,categoryId,body) {
    return mutate(id,userId,c=>{
      if (!categoryExists(c,categoryId)) return null;
      object(body,["name","weight"]);
      const patch={};
      if (own(body,"name")) patch.name=boundedText(body.name,true,160);
      if (own(body,"weight")) patch.weight=parseNumber(body.weight,"invalid_weight");
      const categories=c.gradingCategories.map(x=>x.id===categoryId?{...x,...patch}:x);
      checkCategoryWeights(categories,c.gradingPolicy);
      return {gradingCategories:categories};
    });
  }
  async function deleteCategory(id,userId,categoryId) {
    return mutate(id,userId,c=>{
      if (!categoryExists(c,categoryId)) return null;
      if (c.gradingPolicy?.minimums?.some(x=>x.categoryId===categoryId) ||
          c.gradingPolicy?.bonus?.categoryIds?.includes(categoryId))
        fail("category_in_policy","Elimină mai întâi referința din configurația evaluării.",409);
      return {gradingCategories:c.gradingCategories.filter(x=>x.id!==categoryId),
        grades:c.grades.filter(x=>x.categoryId!==categoryId)};
    });
  }
  async function addGrade(id,userId,body) {
    return mutate(id,userId,c=>{
      object(body,["categoryId","label","value","maxValue"]);
      if (!categoryExists(c,body.categoryId)) return null;
      if (c.grades.length>=MAX_GRADES) fail("grade_limit","Prea multe note.");
      const grade={id:uid(),categoryId:body.categoryId,label:boundedText(body.label,false,160),
        ...validateGrade(body.value,body.maxValue),addedAt:new Date().toISOString()};
      const grades=[...c.grades,grade];
      ensurePointCapacity({...c,grades});
      return {grades};
    });
  }
  async function updateGrade(id,userId,gradeId,body) {
    return mutate(id,userId,c=>{
      const existing=c.grades.find(g=>g.id===gradeId);
      if(!existing)return null;
      object(body,["categoryId","label","value","maxValue"]);
      if(!categoryExists(c,body.categoryId))return null;
      const grade={...existing,categoryId:body.categoryId,label:boundedText(body.label,false,160),
        ...validateGrade(body.value,body.maxValue)};
      const grades=c.grades.map(g=>g.id===gradeId?grade:g);
      ensurePointCapacity({...c,grades});
      return {grades};
    });
  }
  async function deleteGrade(id,userId,gradeId) {
    return mutate(id,userId,c=>c.grades.some(x=>x.id===gradeId)
      ? {grades:c.grades.filter(x=>x.id!==gradeId)} : null);
  }
  return {getResult,preview,savePolicy,addCategory,updateCategory,deleteCategory,addGrade,updateGrade,deleteGrade};
}

function attachGradingRoutes(router,store) {
  const handler=(fn,status=200)=>async(req,res)=>{
    try {
      const result=await fn(req);
      if (result===null) return res.status(404).json({error:"Materie sau evaluare inexistentă.",code:"grading_not_found"});
      res.status(status).json(result);
    } catch (e) {
      if(e instanceof GradingError) return res.status(e.status).json({error:e.message,code:e.code});
      console.error("Grading operation failed:",e?.code||e?.name||"unknown");
      res.status(500).json({error:"Operațiunea de evaluare nu a putut fi finalizată.",code:"grading_internal_error"});
    }
  };
  const path="/courses/:courseId";
  router.get(path+"/grading-result",handler(r=>store.getResult(r.params.courseId,r.userId)));
  router.post(path+"/grading-preview",handler(r=>store.preview(r.params.courseId,r.userId,r.body)));
  router.put(path+"/grading-policy",handler(r=>store.savePolicy(r.params.courseId,r.userId,r.body)));
  router.post(path+"/grading-categories",handler(r=>store.addCategory(r.params.courseId,r.userId,r.body),201));
  router.patch(path+"/grading-categories/:categoryId",handler(r=>store.updateCategory(r.params.courseId,r.userId,r.params.categoryId,r.body)));
  router.delete(path+"/grading-categories/:categoryId",handler(r=>store.deleteCategory(r.params.courseId,r.userId,r.params.categoryId)));
  router.post(path+"/grades",handler(r=>store.addGrade(r.params.courseId,r.userId,r.body),201));
  router.patch(path+"/grades/:gradeId",handler(r=>store.updateGrade(r.params.courseId,r.userId,r.params.gradeId,r.body)));
  router.delete(path+"/grades/:gradeId",handler(r=>store.deleteGrade(r.params.courseId,r.userId,r.params.gradeId)));
}
module.exports={createGradingStore,attachGradingRoutes,policyCandidate};
