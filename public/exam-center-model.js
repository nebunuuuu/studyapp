/* Exam Command Center: deterministic calendar and bounded per-account study plans. */
(function(root,factory){const v=factory();if(typeof module==="object"&&module.exports)module.exports=v;else root.OrbivyxExamModel=v;})(globalThis,function(){
"use strict";
const ID=/^[a-zA-Z0-9_-]{1,128}$/;
const DAY=86400000;
const dayNumber=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s.startsWith("0000"))return NaN;const n=Date.parse(s+"T00:00:00Z");return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n/DAY:NaN;};
const date=n=>new Date(n*DAY).toISOString().slice(0,10);
const today=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const revision=n=>integer(n,0,2147483647);
const empty=()=>({dailyMinutes:90,spentDay:null,spent:0,plans:[]});
function plan(value){
 if(!value||!integer(value.dailyMinutes,30,360)||value.dailyMinutes%15||!integer(value.spent,0,10000)||!(value.spentDay===null||Number.isFinite(dayNumber(value.spentDay)))||value.spentDay===null&&value.spent!==0||!Array.isArray(value.plans)||value.plans.length>50)throw Error("invalid_plan");
 const ids=new Set();
 const plans=value.plans.map(p=>{
  if(!p||typeof p.id!=="string"||!ID.test(p.id)||ids.has(p.id)||!Array.isArray(p.topics)||p.topics.length>40)throw Error("invalid_plan");
  ids.add(p.id);const topics=new Set();
  return {id:p.id,topics:p.topics.map(t=>{
   if(!t||typeof t.id!=="string"||!ID.test(t.id)||topics.has(t.id)||typeof t.title!=="string"||!t.title.trim()||t.title.length>140||!integer(t.minutes,5,600)||t.minutes%5||!integer(t.done,0,t.minutes))throw Error("invalid_topic");
   topics.add(t.id);return {id:t.id,title:t.title.trim(),minutes:t.minutes,done:t.done};
  })};
 });
 const result={dailyMinutes:value.dailyMinutes,spentDay:value.spentDay,spent:value.spent,plans};
 if(new TextEncoder().encode(JSON.stringify(result)).length>220000)throw Error("plan_limit");return result;
}
const response=v=>{if(!v||!revision(v.revision))throw Error("invalid_revision");return {revision:v.revision,plan:plan(v.plan)};};
const same=(a,b)=>JSON.stringify(plan(a))===JSON.stringify(plan(b));
function exams(tasks,courses,iso){
 const now=dayNumber(iso),courseMap=new Map(courses.map(c=>[c.id,c.name]));
 const ids=new Set();return tasks.filter(t=>t&&t.type==="examen"&&typeof t.id==="string"&&ID.test(t.id)&&Number.isFinite(dayNumber(t.due))).map(t=>({id:t.id,title:String(t.title||""),course:String(courseMap.get(t.course_id)||""),due:t.due,days:dayNumber(t.due)-now,completed:t.status==="done"})).filter(t=>{if(ids.has(t.id))return false;ids.add(t.id);return true;}).sort((a,b)=>a.days-b.days||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
function progress(topics=[]){const total=topics.reduce((s,t)=>s+t.minutes,0),done=topics.reduce((s,t)=>s+t.done,0);return {total,done,left:total-done,percent:total?Math.round(done/total*100):0};}
function schedule(tasks,courses,raw,iso){
 const p=plan(raw),start=dayNumber(iso);if(!Number.isFinite(start))throw Error("invalid_date");
 const byId=new Map(p.plans.map(x=>[x.id,x.topics]));
 const all=exams(tasks,courses,iso).map(e=>({...e,topics:byId.get(e.id)||[],...progress(byId.get(e.id)||[])}));
 const live=all.filter(e=>!e.completed&&e.days>=0),past=all.filter(e=>e.completed||e.days<0);
 // Day of exam is excluded for future exams; a same-day exam has a clearly marked last-minute slot today.
 const jobs=live.flatMap(e=>e.topics.filter(t=>t.done<t.minutes).map(t=>({examId:e.id,exam:e.title,topicId:t.id,title:t.title,left:t.minutes-t.done,deadline:Math.max(0,e.days-1)})));
 const spent=p.spentDay===iso?p.spent:0,days=[],unallocated=[];let cursor=0,available=Math.max(0,p.dailyMinutes-spent);
 for(const job of jobs){
  // Horizon is intentionally bounded; distant work is scheduled within one year.
  const limit=Math.min(365,job.deadline);let left=job.left;
  while(left>0&&cursor<=limit){
   if(!available){cursor++;available=p.dailyMinutes;continue;}
   const mins=Math.min(left,available);
   let d=days[days.length-1];if(!d||d.offset!==cursor){d={offset:cursor,date:date(start+cursor),minutes:0,items:[]};days.push(d);}
   d.minutes+=mins;d.items.push({...job,minutes:mins});available-=mins;left-=mins;
  }
  if(left)unallocated.push({...job,minutes:left});
 }
 return {live,past,days,today:days.find(d=>d.offset===0)||{offset:0,date:iso,minutes:0,items:[]},spent,capacity:p.dailyMinutes,unallocated,unplanned:live.filter(e=>!e.topics.length),orphan:p.plans.filter(x=>!all.some(e=>e.id===x.id))};
}
function study(raw,examId,topicId,minutes,iso){
 const p=plan(raw),t=p.plans.find(e=>e.id===examId)?.topics.find(t=>t.id===topicId);
 if(!t||!integer(minutes,1,t.minutes-t.done)||!Number.isFinite(dayNumber(iso)))throw Error("invalid_session");
 const spent=p.spentDay===iso?p.spent:0;if(spent+minutes>10000)throw Error("session_limit");
 t.done+=minutes;p.spentDay=iso;p.spent=spent+minutes;return plan(p);
}
return Object.freeze({dayNumber,today,revision,empty,plan,response,same,exams,progress,schedule,study});
});
