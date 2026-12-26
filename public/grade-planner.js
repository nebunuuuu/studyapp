/* Orbivyx 30.5 — pure, local-only scenario calculations. */
(function(root,factory){
  "use strict";
  if(typeof module==="object" && module.exports)
    module.exports=factory(require("../grading-engine"));
  else root.OrbivyxGradePlanner=factory(root.OrbivyxGrading);
})(typeof window==="object"?window:globalThis,function(engine){
  "use strict";
  const MAX_ASSESSMENTS=30;
  function fail(code){throw Object.assign(new Error(code),{code});}
  const cats=c=>Array.isArray(c.gradingCategories)?c.gradingCategories:[];
  function policyFor(c){
    const categories=cats(c);
    if(categories.some(x=>!x || typeof x.id!=="string" || !x.id) ||
      new Set(categories.map(x=>x.id)).size!==categories.length)
      fail("invalid_grading_policy");
    const policy=engine.normalizePolicy(c.gradingPolicy??null,categories)||engine.defaultPolicy();
    engine.checkCategoryWeights(categories,policy);
    return policy;
  }
  function simulate(course,assessments){
    policyFor(course);
    if(!Array.isArray(assessments)||assessments.length>MAX_ASSESSMENTS)fail("planner_limit");
    const ids=new Set(cats(course).map(c=>c.id));
    const extra=assessments.map(a=>{
      if(!a || !ids.has(a.categoryId))fail("planner_category");
      if(typeof a.value!=="number"||typeof a.maxValue!=="number")fail("grade_out_of_range");
      const grade=engine.validateGrade(a.value,a.maxValue);
      // The calculation uses only these three fields. Never write into the catalog.
      return {categoryId:a.categoryId,...grade};
    });
    const recorded=Array.isArray(course.grades)?course.grades:[];
    const result=engine.calculate({...course,grades:[...recorded,...extra]});
    if(result.warnings.includes("recorded_max_exceeds_target"))fail("points_target_exceeded");
    return result;
  }
  // Solve the required grade for one planned assessment while retaining
  // all other hypothetical and recorded grades. Thresholds remain separate.
  function solveScenario(course,assessments,unknownIndex,target){
    const policy=policyFor(course);
    if(typeof target!=="number"||!Number.isFinite(target)||target<0||target>policy.scaleMax)
      fail("planner_target");
    if(!Array.isArray(assessments)||!assessments.length||assessments.length>MAX_ASSESSMENTS)
      fail("planner_limit");
    if(!Number.isInteger(unknownIndex)||unknownIndex<0||unknownIndex>=assessments.length||!assessments[unknownIndex])
      fail("planner_category");
    const assessment=assessments[unknownIndex];
    if(typeof assessment.maxValue!=="number")fail("grade_out_of_range");
    const {maxValue}=engine.validateGrade(0,assessment.maxValue);
    const at=value=>simulate(course,assessments.map((a,i)=>i===unknownIndex?{categoryId:assessment.categoryId,value,maxValue}:a));
    const reaches=r=>r.score!==null && r.score>=target;
    const best=at(maxValue);
    if(best.score===null)return {status:"no_base",required:null,result:best,maxValue};
    if(!reaches(best))return {status:"unreachable",required:null,result:best,maxValue};
    const zero=at(0);
    if(reaches(zero))return {status:"reachable",required:0,result:zero,maxValue};
    let lo=1,hi=Math.floor(maxValue*100);
    // Floating point multiplication may round just above the true maximum.
    if(hi/100>maxValue)hi--;
    if(hi<1||!reaches(at(hi/100)))return {status:"reachable",required:maxValue,result:best,maxValue};
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(reaches(at(mid/100)))hi=mid;
      else lo=mid+1;
    }
    const required=lo/100;
    return {status:"reachable",required,result:at(required),maxValue};
  }
  function solve(course,assessment,target){
    if(!assessment)fail("planner_category");
    return solveScenario(course,[assessment],0,target);
  }
  function range(course,assessments){
    if(!Array.isArray(assessments)||assessments.some(a=>!a||typeof a.maxValue!=="number"))fail("grade_out_of_range");
    const worst=simulate(course,assessments.map(a=>({categoryId:a.categoryId,value:0,maxValue:a.maxValue})));
    const best=simulate(course,assessments.map(a=>({categoryId:a.categoryId,value:a.maxValue,maxValue:a.maxValue})));
    return {minimum:worst.score,maximum:best.score};
  }
  return Object.freeze({MAX_ASSESSMENTS,policyFor,simulate,solve,solveScenario,range});
});
