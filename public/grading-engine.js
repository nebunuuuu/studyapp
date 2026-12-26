/* Generated from grading-engine.js — 30.3.3; do not edit independently. */
(()=>{
"use strict";

// Orbivyx Universal Grading — policy v1. No database or UI dependencies.
const EPS = 1e-8;
const MAX_INPUT = 1000000;
const isObject = x => x !== null && typeof x === "object" && !Array.isArray(x);
const finite = x => typeof x === "number" && Number.isFinite(x);
const number = (x, min, max) => finite(x) && x >= min && x <= max;
const clean = n => Math.round(n * 1e8) / 1e8;
const list = x => Array.isArray(x) ? x : [];
const sum = (arr, get) => arr.reduce((n,x) => n + get(x), 0);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);

class GradingError extends Error {
  constructor(code, message, status = 400) {
    super(message); this.code = code; this.status = status;
  }
}
function fail(code, message, status) { throw new GradingError(code, message, status); }
function fields(obj, allowed) {
  if (!isObject(obj) || Object.keys(obj).some(k => !allowed.includes(k)))
    fail("invalid_grading_policy", "Configurație de evaluare nevalidă.");
}
function defaultPolicy() {
  return {version:1, mode:"weighted", scaleMax:10, pointsTarget:null,
    passMark:null, minimums:[], bonus:{categoryIds:[],maxExtra:0}};
}

function normalizePolicy(value, categories) {
  if (value === null) return null;
  fields(value, ["version","mode","scaleMax","pointsTarget","passMark","minimums","bonus"]);
  if (value.version !== 1 || !["weighted","average","points"].includes(value.mode) ||
      !number(value.scaleMax, 1, MAX_INPUT))
    fail("invalid_grading_policy", "Versiune, mod sau scară de notare nevalidă.");
  const p = defaultPolicy();
  p.mode = value.mode; p.scaleMax = value.scaleMax;
  if (p.mode === "points") {
    if (!number(value.pointsTarget, 0.000001, MAX_INPUT))
      fail("invalid_points_target", "Punctajul maxim planificat trebuie să fie pozitiv.");
    p.pointsTarget = value.pointsTarget;
  } else if (value.pointsTarget != null) {
    fail("invalid_points_target", "Punctajul maxim este disponibil doar în modul punctaj.");
  }
  if (value.passMark != null) {
    if (!number(value.passMark, 0, p.scaleMax)) fail("invalid_pass_mark", "Prag de promovare nevalid.");
    p.passMark = value.passMark;
  }
  const ids = new Set(list(categories).map(c => c.id));
  const minimums = value.minimums === undefined ? [] : value.minimums;
  if (!Array.isArray(minimums) || minimums.length > 100)
    fail("invalid_minimums", "Praguri pe categorii nevalide.");
  const seen = new Set();
  for (const m of minimums) {
    fields(m, ["categoryId","minPercent"]);
    if (typeof m.categoryId !== "string" || !ids.has(m.categoryId) ||
        seen.has(m.categoryId) || !number(m.minPercent,0,100))
      fail("invalid_minimums", "Prag de categorie nevalid sau categorie duplicată.");
    seen.add(m.categoryId);
    p.minimums.push({categoryId:m.categoryId, minPercent:m.minPercent});
  }
  if (value.bonus !== undefined) {
    fields(value.bonus, ["categoryIds","maxExtra"]);
    const b = value.bonus;
    if (!Array.isArray(b.categoryIds) || b.categoryIds.length > 100 ||
        new Set(b.categoryIds).size !== b.categoryIds.length ||
        b.categoryIds.some(id => typeof id !== "string" || !ids.has(id) || seen.has(id)) ||
        !number(b.maxExtra, 0, p.scaleMax) ||
        (b.categoryIds.length ? b.maxExtra <= 0 : b.maxExtra !== 0))
      fail("invalid_bonus", "Configurație bonus nevalidă.");
    p.bonus = {categoryIds:[...b.categoryIds],maxExtra:b.maxExtra};
  }
  return p;
}

function checkCategoryWeights(categories, rawPolicy) {
  const policy = rawPolicy || defaultPolicy();
  const bonusIds = new Set(policy.bonus.categoryIds);
  let total = 0;
  for (const cat of categories) {
    if (!number(cat.weight, 0, 100)) fail("invalid_weight", "Pondere nevalidă.");
    if (policy.mode === "weighted" && !bonusIds.has(cat.id)) {
      if (cat.weight <= 0) fail("invalid_weight", "Ponderea unei categorii normale trebuie să fie pozitivă.");
      total += cat.weight;
    }
  }
  if (policy.mode === "weighted" && total > 100 + EPS)
    fail("weight_exceeds_total", "Ponderile categoriilor normale nu pot depăși 100%.");
}

function parseNumber(value, name) {
  // Accept numbers and the decimal strings accepted by the older API; never null/boolean/arrays.
  if (typeof value !== "number" && !(typeof value === "string" && value.trim() !== "" &&
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())))
    fail(name, "Valoare numerică nevalidă.");
  const n = Number(value);
  if (!Number.isFinite(n)) fail(name, "Valoare numerică nevalidă.");
  return n;
}
function boundedText(value, required, max) {
  if (value == null && !required) return "";
  if (typeof value !== "string" || value.trim().length > max ||
      (required && !value.trim()) || /[\u0000-\u001f\u007f]/.test(value))
    fail("invalid_grading_text","Text de evaluare nevalid.");
  return value.trim();
}
function validateGrade(value, maxValue) {
  const v=parseNumber(value,"grade_out_of_range");
  const m=maxValue === undefined ? 10 : parseNumber(maxValue,"grade_out_of_range");
  if (!number(m,0.000001,MAX_INPUT) || !number(v,0,m))
    fail("grade_out_of_range","Nota trebuie să fie între 0 și maximul posibil.");
  return {value:v,maxValue:m};
}

function calculate(course, override) {
  const categories=list(course.gradingCategories), grades=list(course.grades);
  // A malformed saved policy must not silently change the grading mode.
  const stored = override !== undefined ? override : (course.gradingPolicy ?? null);
  const policy = normalizePolicy(stored,categories) || defaultPolicy();
  const bonusIds=new Set(policy.bonus.categoryIds);
  const byId=new Map(categories.map(c=>[c.id, {id:c.id,name:c.name,
    weight:Number(c.weight),count:0,ratioSum:0,earned:0,possible:0,bonus:bonusIds.has(c.id)}]));
  let invalidCount=0;
  for (const g of grades) {
    const row=byId.get(g.categoryId);
    const v=g.value, m=g.maxValue == null ? 10 : g.maxValue;
    if (!row || !finite(v) || !finite(m) || m<=0 || v<0 || v>m) {invalidCount++; continue;}
    row.count++;row.ratioSum+=v/m;row.earned+=v;row.possible+=m;
  }
  const rows=[...byId.values()].map(x=>({...x,ratio:x.count ? x.ratioSum/x.count : null}));
  const base=rows.filter(x=>!x.bonus);
  const recorded=base.filter(x=>x.count>0);
  const weightValid=base.every(x=>number(x.weight,0,100) && x.weight>0);
  const configuredWeight=weightValid ? sum(base,x=>x.weight) : null;
  const assessedWeight=weightValid ? sum(recorded,x=>x.weight) : null;
  const earned=sum(base,x=>x.earned), possible=sum(base,x=>x.possible);
  const count=sum(base,x=>x.count);
  let baseScore=null;
  const warnings=[];
  if (invalidCount) warnings.push("invalid_legacy_grades");
  if (policy.mode==="weighted") {
    if (!weightValid) warnings.push("invalid_weights");
    else if (Math.abs(configuredWeight-100)>EPS) warnings.push("weight_total_not_100");
    if (weightValid && assessedWeight>0)
      baseScore=sum(recorded,x=>x.ratio*x.weight)/assessedWeight*policy.scaleMax;
  } else if (policy.mode==="average") {
    if (count) baseScore=sum(base,x=>x.ratioSum)/count*policy.scaleMax;
  } else {
    if (possible>policy.pointsTarget+EPS) warnings.push("recorded_max_exceeds_target");
    if (count) baseScore=earned/policy.pointsTarget*policy.scaleMax;
  }
  // Bonus values are entered in final-scale units (e.g. 0.5 on a /10 scale).
  // They never affect the base average and cannot raise the score over scaleMax.
  const rawBonus=sum(rows.filter(x=>x.bonus),x=>x.earned);
  const bonusEarned=Math.min(rawBonus,policy.bonus.maxExtra);
  const score=baseScore===null ? null : Math.min(policy.scaleMax,baseScore+bonusEarned);
  const requirements=policy.minimums.map(m=>{
    const row=byId.get(m.categoryId);
    // Category threshold is an average of normalized individual results, independently of base mode.
    const percent=!row?.count ? null : row.ratioSum/row.count*100;
    return {categoryId:m.categoryId,minPercent:m.minPercent,actualPercent:percent===null?null:clean(percent),
      status:percent===null?"pending":percent+EPS>=m.minPercent?"met_so_far":"below_so_far"};
  });
  const globalThreshold=policy.passMark===null?null:{
    minimum:policy.passMark,status:score===null?"pending":score+EPS>=policy.passMark?"met_so_far":"below_so_far"
  };
  return {
    policy, legacy:stored===null, scaleMax:policy.scaleMax, score:score===null?null:clean(score),
    baseScore:baseScore===null?null:clean(baseScore), bonusEarned:clean(bonusEarned),
    bonusApplied:score===null?0:clean(score-Math.min(policy.scaleMax,baseScore)),
    gradeCount:count, invalidGradeCount:invalidCount,
    configuredWeight:configuredWeight===null?null:clean(configuredWeight),
    assessedWeight:assessedWeight===null?null:clean(assessedWeight),
    earnedPoints:clean(earned), recordedMaxPoints:clean(possible),
    categories:rows.map(x=>({id:x.id,name:x.name,weight:Number.isFinite(x.weight)?x.weight:null,
      bonus:x.bonus,gradeCount:x.count,percent:x.ratio===null?null:clean(x.ratio*100),
      earnedPoints:clean(x.earned),recordedMaxPoints:clean(x.possible)})),
    requirements,globalThreshold,warnings,
    // Grades may still be added. Never certify pass/fail without a completion model.
    provisional:true
  };
}
window.OrbivyxGrading=Object.freeze({GradingError,defaultPolicy,normalizePolicy,checkCategoryWeights,parseNumber,boundedText,validateGrade,calculate});

})();
