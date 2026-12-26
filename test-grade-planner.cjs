"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const core=require("./grading-engine");
const planner=require("./public/grade-planner");
const course=(mode="weighted",options={})=>({
 id:"course1",gradingCategories:[{id:"lab",name:"Lab",weight:60},{id:"exam",name:"Exam",weight:40},{id:"bonus",name:"Bonus",weight:0}],
 grades:[{id:"g1",categoryId:"lab",value:8,maxValue:10}],
 gradingPolicy:{...core.defaultPolicy(),mode,pointsTarget:mode==="points"?100:null,bonus:{categoryIds:["bonus"],maxExtra:1},...options}
});
const row=(categoryId,value,maxValue=10)=>({categoryId,value,maxValue});
let passed=0;
const test=(name,fn)=>{fn();passed++;console.log("PASS:",name);};
test("weighted simulation uses real and future assessments, without modifying either",()=>{
 const c=course(),a=[row("exam",9),row("lab",10)],clone=structuredClone(c),original=structuredClone(a);
 assert.equal(planner.simulate(c,a).score,9);assert.deepEqual(c,clone);assert.deepEqual(a,original);
 assert.equal(core.calculate(c).score,8);
});
test("legacy weighted mode",()=>{
 const c=course();c.gradingPolicy=null;c.gradingCategories.pop();
 assert.equal(planner.simulate(c,[row("exam",10)]).score,8.8);
});
test("average normalizes scales",()=>{
 const c=course("average");assert.equal(planner.simulate(c,[row("exam",10,20)]).score,6.5);
 assert.equal(planner.simulate(c,[row("exam",0)]).score,4);
});
test("points total and cap",()=>{
 const c=course("points");assert.equal(planner.simulate(c,[row("exam",50,90)]).score,5.8);
 assert.throws(()=>planner.simulate(c,[row("exam",90,91)]),{code:"points_target_exceeded"});
});
test("bonus cap and category thresholds use existing engine",()=>{
 const c=course("weighted",{passMark:5,minimums:[{categoryId:"exam",minPercent:70}]});
 const r=planner.simulate(c,[row("exam",6),row("bonus",2,3)]);
 assert.equal(r.score,8.2);assert.equal(r.bonusApplied,1);assert.equal(r.requirements[0].status,"below_so_far");
 assert.equal(r.globalThreshold.status,"met_so_far");
});
test("empty, bonus-only course has no base grade",()=>{
 const c=course();c.grades=[];
 assert.equal(planner.simulate(c,[row("bonus",1,1)]).score,null);
 assert.equal(planner.solve(c,{categoryId:"bonus",maxValue:1},1).status,"no_base");
});
test("required grade for weighted course",()=>{
 const c=course(),x=planner.solve(c,{categoryId:"exam",maxValue:10},8.5);
 assert.equal(x.status,"reachable");assert.equal(x.required,9.25);assert.equal(x.result.score,8.5);
 assert(planner.simulate(c,[row("exam",9.24)]).score<8.5);
});
test("required grade rounds upward in arithmetic mode",()=>{
 const c=course("average"),x=planner.solve(c,{categoryId:"exam",maxValue:3},7.33333333);
 assert.equal(x.required,2);assert(x.result.score>=7.33333333);
 assert(planner.simulate(c,[row("exam",1.99,3)]).score<7.33333333);
});
test("points target and different final scales",()=>{
 const c=course("points",{scaleMax:20});
 const x=planner.solve(c,{categoryId:"exam",maxValue:90},12);
 assert.equal(x.required,52);assert.equal(x.result.score,12);
});
test("unreachable target preserves best achievable result",()=>{
 const c=course(),x=planner.solve(c,{categoryId:"exam",maxValue:10},10);
 assert.equal(x.status,"unreachable");assert.equal(x.required,null);assert.equal(x.result.score,8.8);
});
test("a future zero still changes an average; solver never uses only current score",()=>{
 const c=course("average");
 assert.equal(planner.solve(c,{categoryId:"exam",maxValue:10},7).required,6);
 assert.equal(planner.solve(c,{categoryId:"exam",maxValue:10},3).required,0);
});
test("tiny assessment maximum and fractional last possible grade",()=>{
 const c=course();c.grades=[];const x=planner.solve(c,{categoryId:"exam",maxValue:0.005},10);
 assert.equal(x.required,0.005);assert.equal(x.result.score,10);
 const y=planner.solve(c,{categoryId:"exam",maxValue:3.333},10);
 assert.equal(y.required,3.333);
});
test("target bonus: lower than cap, no false promotion guarantee",()=>{
 const c=course("weighted",{minimums:[{categoryId:"exam",minPercent:50}]});
 const x=planner.solve(c,{categoryId:"bonus",maxValue:2},8.75);
 assert.equal(x.required,0.75);assert.equal(x.result.requirements[0].status,"pending");
});
test("invalid inputs rejected, including missing maxima, unknown category and over-limit list",()=>{
 const c=course();
 for(const a of [row("exam",11),row("exam",-1),row("exam",1,0),row("unknown",1),{categoryId:"exam",value:1},row("exam",NaN),row("exam",1,Infinity)])
   assert.throws(()=>planner.simulate(c,[a]));
 assert.throws(()=>planner.solve(c,{categoryId:"exam",maxValue:10},11),{code:"planner_target"});
 assert.throws(()=>planner.solve(c,{categoryId:"exam"},5),{code:"grade_out_of_range"});
 assert.throws(()=>planner.simulate(c,Array.from({length:31},()=>row("exam",1))),{code:"planner_limit"});
});
test("invalid policy is not silently replaced",()=>{
 const c=course();c.gradingCategories[0].weight=100;
 assert.throws(()=>planner.simulate(c,[row("exam",7)]),{code:"weight_exceeds_total"});
 c.gradingCategories[0].weight=60;c.gradingPolicy.mode="bad";
 assert.throws(()=>planner.solve(c,{categoryId:"exam",maxValue:10},7),{code:"invalid_grading_policy"});
});
test("grid minimum verified across varied categories/scales/modes",()=>{
 for(const mode of ["weighted","average","points"])for(const categoryId of ["lab","exam","bonus"])for(const maxValue of [1,3.5,10,20])for(const target of [0,2.1,7.99,8,8.13,9,10]){
  const c=course(mode),x=planner.solve(c,{categoryId,maxValue},target);
  if(x.status==="reachable"){
    assert(x.result.score>=target);
    assert(x.required>=0&&x.required<=maxValue);
    if(x.required>0){const prev=Math.max(0,Math.ceil(x.required*100-1e-8)/100-0.01);if(prev<x.required-1e-9)assert(planner.simulate(c,[row(categoryId,prev,maxValue)]).score<target);}
  }else if(x.status==="unreachable")assert(x.result.score<target);
 }
});
test("browser build matches server engine, with no DOM, network or storage",()=>{
 const ctx=vm.createContext({window:{},console});
 for(const name of ["grading-engine.js","grade-planner.js"])vm.runInContext(fs.readFileSync(__dirname+"/public/"+name,"utf8"),ctx);
 const c=course("average"),a=[row("exam",7),row("bonus",0.5,1)];
 const result=ctx.window.OrbivyxGradePlanner.simulate(c,a);
 assert.deepEqual(JSON.parse(JSON.stringify(result)),planner.simulate(c,a));
 const x=ctx.window.OrbivyxGradePlanner.solve(c,{categoryId:"exam",maxValue:10},8.5);
 assert.deepEqual(JSON.parse(JSON.stringify(x)),planner.solve(c,{categoryId:"exam",maxValue:10},8.5));
});
test("solve one unknown among several planned subjects assessments",()=>{
 const c=course(),a=[row("lab",10),row("exam",NaN)];
 const original=structuredClone(a),x=planner.solveScenario(c,a,1,9);
 assert.equal(x.required,9);assert.equal(x.result.score,9);assert.deepEqual(a,original);
 const y=planner.solveScenario(c,[row("lab",NaN),row("exam",10)],0,9.2);
 assert.equal(y.required,9.34);assert(y.result.score>=9.2);
 assert(planner.simulate(c,[row("lab",9.33),row("exam",10)]).score<9.2);
});
test("points mode multi-assessment target",()=>{
 const c=course("points"),a=[row("lab",20,30),row("exam",NaN,60)];
 assert.equal(planner.solveScenario(c,a,1,6).required,32);
 assert.throws(()=>planner.solveScenario(c,[row("lab",20,31),row("exam",NaN,60)],1,6),{code:"points_target_exceeded"});
});
test("target bonus with other future assessments; threshold statuses retained",()=>{
 const c=course("weighted",{minimums:[{categoryId:"exam",minPercent:50}]});
 const x=planner.solveScenario(c,[row("exam",4),row("bonus",NaN,1)],1,7);
 assert.equal(x.required,0.6);assert.equal(x.result.requirements[0].status,"below_so_far");
});
test("range of possible outcomes uses all planned assessments without editing recorded grades",()=>{
 const c=course(),a=[{categoryId:"lab",maxValue:10},{categoryId:"exam",maxValue:10}];
 const clone=structuredClone(c);assert.deepEqual(planner.range(c,a),{minimum:2.4,maximum:9.4});
 assert.deepEqual(c,clone);assert.equal(core.calculate(c).score,8);
});
test("reject invalid missing or ambiguous unknown assessment",()=>{
 const c=course();
 for(const x of [-1,1,0.5])assert.throws(()=>planner.solveScenario(c,[row("exam",NaN)],x,8),{code:"planner_category"});
 assert.throws(()=>planner.solveScenario(c,[row("lab",NaN),row("exam",NaN)],1,8),{code:"grade_out_of_range"});
 assert.throws(()=>planner.range(c,[{categoryId:"bad",maxValue:10}]),{code:"planner_category"});
});
test("range and multi-solver browser parity",()=>{
 const ctx=vm.createContext({window:{},console});
 for(const name of ["grading-engine.js","grade-planner.js"])vm.runInContext(fs.readFileSync(__dirname+"/public/"+name,"utf8"),ctx);
 const c=course(),a=[row("lab",9),row("exam",NaN)];
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.window.OrbivyxGradePlanner.solveScenario(c,a,1,8.5))),planner.solveScenario(c,a,1,8.5));
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.window.OrbivyxGradePlanner.range(c,a))),planner.range(c,a));
});
console.log("RESULT:",passed,"grade planner tests passed");
