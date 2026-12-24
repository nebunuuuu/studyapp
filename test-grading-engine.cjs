"use strict";
const assert=require("node:assert/strict");
const E=require("./grading-engine");
const {createGradingStore,policyCandidate,attachGradingRoutes}=require("./grading-store");
const cat=(id,weight)=>({id,name:id,weight});
const g=(id,categoryId,value,maxValue)=>({id,categoryId,value,maxValue});
const course={id:"c",user_id:"A",gradingCategories:[cat("lab",60),cat("exam",40)],
  grades:[g("1","lab",8,10),g("2","exam",15,20)],gradingPolicy:null};
const policy=(mode,patch={})=>({...E.defaultPolicy(),mode,...patch});
const weighted=E.calculate(course);assert.equal(weighted.score,7.8);assert.equal(weighted.legacy,true);
assert.equal(E.calculate({...course,grades:[]}).score,null);
assert.equal(E.calculate({...course,grades:[g("z","lab",0,10)]}).score,0);
assert.equal(E.calculate(course,policy("average")).score,7.75);
assert.equal(E.calculate(course,policy("points",{pointsTarget:30})).score,7.66666667);
assert.equal(E.calculate({...course,grades:[g("1","lab",8,10)]}).score,8);
const bc={...course,gradingCategories:[...course.gradingCategories,cat("bonus",0)],
  grades:[...course.grades,g("3","bonus",0.5,1)]};
const bonusPolicy=policy("points",{pointsTarget:30,passMark:5,minimums:[{categoryId:"exam",minPercent:80}],
  bonus:{categoryIds:["bonus"],maxExtra:1}});
const b=E.calculate(bc,bonusPolicy);
assert.equal(b.score,8.16666667);assert.equal(b.bonusEarned,0.5);assert.equal(b.requirements[0].status,"below_so_far");
assert.equal(b.globalThreshold.status,"met_so_far");assert.equal(b.provisional,true);
assert.equal(E.calculate(bc,policy("weighted",{bonus:{categoryIds:["bonus"],maxExtra:1}})).score,8.3);
assert.equal(E.calculate(course,policy("average",{scaleMax:100})).score,77.5);
assert.throws(()=>E.normalizePolicy(policy("points"),course.gradingCategories),{code:"invalid_points_target"});
assert.throws(()=>E.normalizePolicy(policy("average",{minimums:[{categoryId:"other",minPercent:50}]}),course.gradingCategories),{code:"invalid_minimums"});
assert.throws(()=>E.normalizePolicy(policy("weighted",{bonus:{categoryIds:["lab"],maxExtra:1},minimums:[{categoryId:"lab",minPercent:50}]}),course.gradingCategories),{code:"invalid_bonus"});
assert.throws(()=>E.validateGrade(null,10));assert.throws(()=>E.validateGrade(1,0));assert.throws(()=>E.validateGrade(11,10));
assert.deepEqual(E.validateGrade(0,10),{value:0,maxValue:10});
assert.throws(()=>policyCandidate(course,{policy:policy("points",{pointsTarget:25})}),{code:"points_target_exceeded"});
assert.throws(()=>policyCandidate(bc,{policy:null}),{code:"invalid_weight"});
const reset=policyCandidate(bc,{policy:null,categoryWeights:[{categoryId:"lab",weight:50},{categoryId:"bonus",weight:10}]});
assert.equal(reset.gradingPolicy,null);
assert.equal(reset.grades.length,3);

// Transaction/ownership mock: a query can see records only after matching user+course;
// transaction lock serializes changes. Updates only mutate listed JSON columns.
const raw=structuredClone(course);
let locked=false, waits=[], uid=0, rollback=0;
function matches(v){return v[0]===raw.id&&v[1]===raw.user_id;}
const pool={
  async query(sql,vals){assert.match(sql,/WHERE id=\$1 AND user_id=\$2/);return {rows:matches(vals)?[structuredClone(raw)]:[]};},
  async connect(){
    let owns=false;
    const unlock=()=>{if(owns){owns=false;if(waits.length)waits.shift()();else locked=false;}};
    return {
      async query(sql,v){
        if(sql==="BEGIN")return {};
        if(sql==="ROLLBACK"){rollback++;unlock();return {};}
        if(sql==="COMMIT"){unlock();return {};}
        if(sql.startsWith("SELECT")){
          assert.match(sql,/FOR UPDATE/);
          if(locked)await new Promise(r=>waits.push(r));else locked=true;
          owns=true;return {rows:matches(v)?[structuredClone(raw)]:[]};
        }
        assert(owns);assert(matches(v));assert.match(sql,/WHERE id=\$1 AND user_id=\$2/);
        const cols={grading_policy:"gradingPolicy",grading_categories:"gradingCategories",grades:"grades"};
        for(const m of sql.matchAll(/(grading_policy|grading_categories|grades)=\$(\d+)::jsonb/g))
          raw[cols[m[1]]]=v[Number(m[2])-1]===null?null:JSON.parse(v[Number(m[2])-1]);
        return {rows:[structuredClone(raw)]};
      },release(){unlock();}
    };
  }
};
const S=createGradingStore(pool,x=>x,()=>String(++uid+100));
(async()=>{
  assert.equal(await S.getResult("c","B"),null);
  assert.equal(await S.savePolicy("c","B",{policy:policy("average")}),null);
  assert.equal(await S.addGrade("c","B",{categoryId:"lab",value:5}),null);
  assert.equal(raw.grades.length,2);
  await assert.rejects(S.updateCategory("c","A","lab",{weight:70}),{code:"weight_exceeds_total"});
  assert.equal(raw.gradingCategories[0].weight,60);
  await Promise.all([S.addGrade("c","A",{categoryId:"lab",value:0,maxValue:10}),S.addGrade("c","A",{categoryId:"lab",value:5,maxValue:10})]);
  assert.equal(raw.grades.length,4);
  const p=await S.preview("c","A",{policy:policy("average")});
  assert.equal(p.custom,true);assert.equal(raw.gradingPolicy,null);
  await S.savePolicy("c","A",{policy:policy("points",{pointsTarget:50,minimums:[{categoryId:"lab",minPercent:50}]})});
  await assert.rejects(S.addGrade("c","A",{categoryId:"exam",value:1,maxValue:1}),{code:"points_target_exceeded"});
  await assert.rejects(S.deleteCategory("c","A","lab"),{code:"category_in_policy"});
  assert.equal(raw.grades.length,4);
  await S.savePolicy("c","A",{policy:null});assert.equal(raw.gradingPolicy,null);
  assert(rollback>=5);
  const routes=new Map(), router={};for(const m of ["get","post","put","patch","delete"])router[m]=(path,fn)=>routes.set(m+" "+path,fn);
  attachGradingRoutes(router,S);
  let status=0,body;
  const res={status(x){status=x;return this;},json(x){body=x;return this;}};
  await routes.get("get /courses/:courseId/grading-result")({params:{courseId:"c"},userId:"B"},res);
  assert.equal(status,404);
  await routes.get("patch /courses/:courseId/grading-categories/:categoryId")({params:{courseId:"c",categoryId:"lab"},userId:"A",body:{weight:99}},res);
  assert.equal(status,400);assert.equal(body.code,"weight_exceeds_total");
  console.log("PASS: formulas, 0, legacy behavior, scale, bonus, thresholds, strict policy, atomic validation, parallel writes, isolation, preview, reset, route statuses.");
})().catch(e=>{console.error(e);process.exitCode=1;});
