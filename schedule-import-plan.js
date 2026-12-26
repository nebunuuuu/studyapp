"use strict";

const {createHash} = require("node:crypto");
const DEFAULT_OPTIONS = Object.freeze({
  courses:true, schedule:true, details:true, grading:true, attendance:true,
  allowOverlaps:false, keepUnknownParity:false
});
const PLAN_VERSION = 1;

class PlanError extends Error {
  constructor(code,message,status=400) { super(message); this.code=code; this.status=status; }
}
const fail = (code,message,status=400) => { throw new PlanError(code,message,status); };

function normalizeOptions(value) {
  if (value === undefined) return {...DEFAULT_OPTIONS};
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("invalid_import_options","Opțiuni de import nevalide.");
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(DEFAULT_OPTIONS,key) || typeof value[key] !== "boolean")
      fail("invalid_import_options","Opțiuni de import nevalide.");
  }
  const options = {...DEFAULT_OPTIONS,...value};
  if (options.allowOverlaps && !options.schedule || options.keepUnknownParity && !options.schedule)
    fail("invalid_import_options","Opțiunile avansate necesită importul orarului.");
  if (!options.courses && !options.schedule && !options.grading && !options.attendance)
    fail("invalid_import_options","Selectează cel puțin o categorie de import.");
  return options;
}

const normalizeName = value => String(value ?? "").normalize("NFKC").trim().replace(/\s+/gu," ").toLocaleLowerCase("ro");
const courseKey = (name,period) => JSON.stringify([normalizeName(name),normalizeName(period)]);
const normalizeType = value => {
  const t = normalizeName(value || "ora");
  return t === "laborator" ? "lab" : t;
};
function normalizeParity(value) {
  const p = normalizeName(value || "all");
  if (["odd","saptamana-impara","săptămâna-impară"].includes(p)) return "odd";
  if (["even","saptamana-pare","saptamana-para","săptămâna-pară"].includes(p)) return "even";
  return "all"; // Conservative for old or unknown values.
}
function monday(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const d = new Date(value+"T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==value) return null;
  d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
  return d.getTime();
}
function flip(p) { return p === "odd" ? "even" : "odd"; }
function convertParity(value,source,target,keepUnknown) {
  if (value === "all") return {value:"all",warning:null};
  const a = monday(source?.anchorDate), b = monday(target?.anchorDate);
  if (a === null || b === null || !["odd","even"].includes(source?.anchorParity) || !["odd","even"].includes(target?.anchorParity))
    return {value:keepUnknown ? value : null,warning:"parity_anchor_missing"};
  const weeks = Math.round((a-b)/604800000);
  const targetAtSource = Math.abs(weeks)%2 ? flip(target.anchorParity) : target.anchorParity;
  const converted = targetAtSource === source.anchorParity ? value : flip(value);
  return {value:converted,warning:converted===value ? null : "parity_converted"};
}

function validTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(value);
}
function getRecipientEntry(e) {
  if (!Number.isInteger(e.day) || e.day<0 || e.day>6 || !validTime(e.start_time) || !validTime(e.end_time) ||
      e.end_time.slice(0,5)<=e.start_time.slice(0,5)) return null;
  return { id:e.id,targetKey:e.course_id ? "existing:"+e.course_id : null,day:e.day,
    startTime:e.start_time.slice(0,5),endTime:e.end_time.slice(0,5),
    type:normalizeType(e.type),parity:normalizeParity(e.parity),room:e.room || "" };
}
const sameEntry = (a,b) => a.targetKey!==null && a.targetKey===b.targetKey &&
  a.day===b.day && a.startTime===b.startTime && a.endTime===b.endTime &&
  a.type===b.type && a.parity===b.parity;
const overlap = (a,b) => a.day===b.day && a.startTime<b.endTime && b.startTime<a.endTime &&
  (a.parity==="all" || b.parity==="all" || a.parity===b.parity);

function buildImportPlan(snapshot,recipient,rawOptions) {
  const options = normalizeOptions(rawOptions);
  const version = snapshot.schemaVersion===2?2:PLAN_VERSION;
  if (!recipient || !Array.isArray(recipient.courses) || !Array.isArray(recipient.entries) || !Array.isArray(recipient.rules))
    fail("invalid_recipient_data","Datele destinatarului nu sunt disponibile.",409);
  if (recipient.courses.length>1000 || recipient.entries.length>5000 || recipient.rules.length>5000)
    fail("recipient_limit","Configurația destinatarului este prea mare.",409);

  const groups = new Map(), sourceCounts = new Map(), ruleTypes = new Map(), byRef = new Map();
  for (const c of recipient.courses) {
    const key=courseKey(c.name,c.period);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(c);
  }
  for (const c of snapshot.courses) {
    const key=courseKey(c.name,c.period);
    sourceCounts.set(key,(sourceCounts.get(key)||0)+1);
  }
  for (const rule of recipient.rules) {
    if (!ruleTypes.has(rule.course_id)) ruleTypes.set(rule.course_id,new Set());
    ruleTypes.get(rule.course_id).add(normalizeType(rule.activity_type));
  }

  const courses = snapshot.courses.map(c => {
    const key=courseKey(c.name,c.period), matches=groups.get(key)||[];
    let action,target=null,reason=null;
    if (sourceCounts.get(key)>1 || matches.length>1) {
      action="skip"; reason="ambiguous_course";
    } else if (matches.length===1) {
      action="reuse"; target=matches[0];
    } else if (options.courses) {
      action="create";
    } else {
      action="skip"; reason="course_creation_disabled";
    }
    const targetKey=action==="create"?"new:"+c.ref:action==="reuse"?"existing:"+target.id:null;
    const canGrade=options.grading && action!=="skip" &&
      (action==="create" || (target.category_count===0 && target.grade_count===0 && target.has_grading_policy!==true));
    const gradingCategories=canGrade?c.gradingCategories.map(g=>({...(version===2?{ref:g.ref}:{}),name:g.name,weight:g.weight})):[];
    const gradingPolicy=version===2 && canGrade ? c.gradingPolicy ?? null : null;
    const gradingPreserved=options.grading && action==="reuse" && !canGrade && (c.gradingCategories.length>0 || c.gradingPolicy!=null);
    const existingTypes=ruleTypes.get(target?.id)||new Set();
    const attendanceRules=options.attendance && action!=="skip" ?
      c.attendanceRules.filter(r=>!existingTypes.has(normalizeType(r.activityType))).map(r=>({...r})):[];
    const rulesPreserved=options.attendance && action==="reuse" ?
      c.attendanceRules.filter(r=>existingTypes.has(normalizeType(r.activityType))).length:0;

    const plan={
      ref:c.ref,name:c.name,period:c.period,action,reason,targetCourseId:target?.id||null,
      createData:action==="create"?{name:c.name,period:c.period,color:c.color,professor:options.details?c.professor:""}:null,
      gradingCategories,...(version===2?{gradingPolicy}:{}),gradingPreserved,attendanceRules,rulesPreserved
    };
    byRef.set(c.ref,{plan,targetKey});
    return plan;
  });

  const existing = options.schedule ? recipient.entries.map(getRecipientEntry) : [];
  if (existing.some(e=>!e)) fail("invalid_recipient_schedule","Există activități cu interval nevalid în orarul destinatarului.",409);
  const occupied=[...existing], entries=[];
  for (let i=0;i<snapshot.entries.length;i++) {
    const e=snapshot.entries[i], mapping=byRef.get(e.courseRef);
    if (!mapping) fail("invalid_share_snapshot","Referință de materie nevalidă.",409);
    const item={ref:"e"+(i+1),courseRef:e.courseRef,name:mapping.plan.name,day:e.day,
      startTime:e.startTime,endTime:e.endTime,type:e.type,sourceParity:e.parity,
      parity:e.parity,room:options.details?e.room:"",title:options.details?(e.title||mapping.plan.name):mapping.plan.name,
      color:e.color,action:"create",reason:null,warnings:[],conflicts:[]};
    if (!options.schedule) { item.action="skip";item.reason="schedule_disabled"; }
    else if (!mapping.targetKey) { item.action="skip";item.reason="course_unavailable"; }
    else {
      const converted=convertParity(e.parity,snapshot.weekParity,recipient.weekParity,options.keepUnknownParity);
      item.parity=converted.value;
      if (converted.warning) item.warnings.push(converted.warning);
      if (converted.value===null) {item.action="skip";item.reason="parity_anchor_missing";}
      else {
        const candidate={...item,id:item.ref,targetKey:mapping.targetKey};
        const duplicate=occupied.find(x=>sameEntry(x,candidate));
        if (duplicate) {
          item.action="skip"; item.reason="duplicate_entry";
          if (options.details && normalizeName(duplicate.room)!==normalizeName(item.room)) item.warnings.push("different_room_preserved");
        } else {
          const conflicts=occupied.filter(x=>overlap(x,candidate));
          if (conflicts.length) {
            item.warnings.push("schedule_overlap");
            // Include count, not unrelated personal titles or IDs.
            item.conflicts=conflicts.slice(0,20).map(x=>({day:x.day,startTime:x.startTime,endTime:x.endTime,parity:x.parity}));
            item.conflictCount=conflicts.length;
            if (!options.allowOverlaps) {item.action="skip";item.reason="schedule_overlap";}
          }
          if (item.action==="create") occupied.push(candidate);
        }
      }
    }
    entries.push(item);
  }

  const summary={
    coursesToCreate:courses.filter(c=>c.action==="create").length,
    coursesToReuse:courses.filter(c=>c.action==="reuse").length,
    coursesSkipped:courses.filter(c=>c.action==="skip").length,
    entriesToCreate:entries.filter(e=>e.action==="create").length,
    entriesSkipped:entries.filter(e=>e.action==="skip").length,
    duplicateEntries:entries.filter(e=>e.reason==="duplicate_entry").length,
    overlapEntries:entries.filter(e=>e.warnings.includes("schedule_overlap")).length,
    parityWarnings:entries.filter(e=>e.warnings.includes("parity_anchor_missing")).length,
    parityConverted:entries.filter(e=>e.warnings.includes("parity_converted")).length,
    gradingCategoriesToCreate:courses.reduce((n,c)=>n+c.gradingCategories.length,0),
    ...(version===2?{gradingPoliciesToCreate:courses.filter(c=>c.gradingPolicy!=null).length}:{}),
    gradingConfigurationsPreserved:courses.filter(c=>c.gradingPreserved).length,
    attendanceRulesToCreate:courses.reduce((n,c)=>n+c.attendanceRules.length,0),
    attendanceRulesPreserved:courses.reduce((n,c)=>n+c.rulesPreserved,0)
  };
  return {version,options,courses,entries,summary,
    hasChanges:summary.coursesToCreate+summary.entriesToCreate+summary.gradingCategoriesToCreate+(summary.gradingPoliciesToCreate||0)+summary.attendanceRulesToCreate>0};
}

async function readRecipient(executor,userId) {
  const {rows}=await executor.query(`SELECT
    u.week_parity_anchor_date,u.week_parity_anchor,
    COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM (
      SELECT id,name,period,
        grading_policy IS NOT NULL AS has_grading_policy,
        CASE WHEN jsonb_typeof(grading_categories)='array' THEN jsonb_array_length(grading_categories) ELSE -1 END AS category_count,
        CASE WHEN jsonb_typeof(grades)='array' THEN jsonb_array_length(grades) ELSE -1 END AS grade_count
      FROM public.courses WHERE user_id=$1 ORDER BY id LIMIT 1001
    ) c),'[]'::jsonb) AS courses,
    COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.day,e.start_time,e.id) FROM (
      SELECT id,course_id,day,start_time,end_time,type,parity,room
      FROM public.schedule_entries WHERE user_id=$1 ORDER BY id LIMIT 5001
    ) e),'[]'::jsonb) AS entries,
    COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.course_id,r.activity_type) FROM (
      SELECT course_id,activity_type FROM public.attendance_rules WHERE user_id=$1
      ORDER BY course_id,activity_type LIMIT 5001
    ) r),'[]'::jsonb) AS rules
    FROM public.users u WHERE u.id=$1`,[userId]);
  if (!rows.length) fail("not_authenticated","Neautentificat.",401);
  const row=rows[0];
  return {courses:row.courses,entries:row.entries,rules:row.rules,
    weekParity:{anchorDate:row.week_parity_anchor_date,anchorParity:row.week_parity_anchor}};
}
function fingerprint(userId,shareId,plan) {
  return createHash("sha256").update(JSON.stringify({userId,shareId,plan})).digest("hex");
}
module.exports={PlanError,normalizeOptions,buildImportPlan,readRecipient,fingerprint,convertParity};
