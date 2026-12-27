/* Shared canonical state and validation for durable campus edits. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.OrbivyxOfflineCampusModel=api;})(globalThis,function(){
"use strict";
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const newId=v=>typeof v==="string"&&/^[a-f0-9]{18}$/.test(v);
const txt=(v,n)=>typeof v==="string"&&v.length<=n;
const time=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const clock=v=>String(v||"").slice(0,5);
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith("0000")&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const activity=v=>typeof v==="string"&&v.length>0&&v.length<=64&&/^[\p{L}\p{M}\p{N} _-]+$/u.test(v);
const normalize=v=>String(v??"").normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function scheduleRow(r){return {id:r.id,course_id:r.course_id||null,title:r.title||"",day:Number(r.day),startTime:clock(r.startTime),endTime:clock(r.endTime),room:r.room||"",type:r.type||"ora",parity:r.parity||"all",color:r.color||"#5b5bf0"};}
function validSchedule(r){return r&&id(r.id)&&(r.course_id===null||id(r.course_id))&&txt(r.title,150)&&Number.isInteger(r.day)&&r.day>=0&&r.day<=6&&time(r.startTime)&&time(r.endTime)&&r.startTime<r.endTime&&txt(r.room,100)&&["curs","seminar","lab","ora"].includes(r.type)&&["all","odd","even"].includes(r.parity)&&typeof r.color==="string"&&/^#[0-9a-f]{6}$/i.test(r.color);}
function scheduleValue(rows){if(!Array.isArray(rows)||rows.length>5000)throw Error("Invalid schedule");const result=rows.map(scheduleRow).sort((a,b)=>a.id.localeCompare(b.id));if(!result.every(validSchedule)||new Set(result.map(r=>r.id)).size!==result.length)throw Error("Invalid schedule rows");return result;}
function attendanceRow(r){return {id:r.id,courseId:r.courseId,scheduleEntryId:r.scheduleEntryId||null,activityType:r.activityType,sessionDate:String(r.sessionDate||"").slice(0,10),startTime:clock(r.startTime),endTime:r.endTime?clock(r.endTime):null,title:r.title||"",status:r.status,notes:r.notes||"",recoveryDate:r.recoveryDate?String(r.recoveryDate).slice(0,10):null,recoveryNotes:r.recoveryNotes||""};}
function validAttendance(r){return r&&id(r.id)&&id(r.courseId)&&(r.scheduleEntryId===null||id(r.scheduleEntryId))&&activity(r.activityType)&&date(r.sessionDate)&&time(r.startTime)&&(r.endTime===null||time(r.endTime)&&r.endTime>r.startTime)&&txt(r.title,150)&&["present","absent"].includes(r.status)&&txt(r.notes,1000)&&txt(r.recoveryNotes,1000)&&(r.recoveryDate===null?r.recoveryNotes==="":r.status==="absent"&&date(r.recoveryDate)&&r.recoveryDate>=r.sessionDate);}
function attendanceValue(r){if(r===null)return null;const v=attendanceRow(r);if(!validAttendance(v))throw Error("Invalid attendance");return v;}
function duplicateKey(r){return JSON.stringify([r.course_id||normalize(r.title),r.day,r.startTime,r.endTime,r.type,r.parity,normalize(r.room)]);}
function applyEditor(rows,changes,courses,generate){
 const base=scheduleValue(rows),m=new Map(base.map(r=>[r.id,r]));
 const {additions,updates,deletions}=changes;
 if(![additions,updates,deletions].every(Array.isArray)||additions.length+updates.length+deletions.length>200)throw Error("Invalid schedule changes");
 const affected=[...updates,...deletions].map(r=>r.id);if(new Set(affected).size!==affected.length)throw Error("Duplicate operation");
 for(const op of [...updates,...deletions])if(!m.has(op.id)||!same(m.get(op.id),scheduleRow(op.expected)))throw Error("Schedule changed; reopen editor");
 const toRow=(e,old)=>{
  const matches=courses.filter(c=>normalize(c.name)===normalize(e.name));
  const existing=old&&courses.find(c=>c.id===old.course_id);
  const c=existing&&normalize(existing.name)===normalize(e.name)?existing:matches.length===1?matches[0]:null;
  if(!c)throw Error("Offline schedule requires an existing, unambiguous subject");
  const row=scheduleRow({id:old?.id||generate(),course_id:c.id,title:old?.course_id===c.id?old.title:c.name,color:old?.course_id===c.id?old.color:c.color,...{day:e.day,startTime:e.startTime,endTime:e.endTime,room:e.room,type:e.type,parity:e.parity}});
  if(!validSchedule(row))throw Error("Invalid schedule entry");return row;
 };
 for(const op of deletions)m.delete(op.id);
 for(const op of updates)m.set(op.id,toRow(op.entry,m.get(op.id)));
 for(const e of additions){const r=toRow(e,null);if(m.has(r.id))throw Error("ID collision");m.set(r.id,r);}
 const desired=scheduleValue([...m.values()]);
 if(base.length+desired.length>5000||JSON.stringify([base,desired]).length>700000)throw Error("Schedule too large for offline editing");
 const before=new Map(base.map(r=>[r.id,r]));
 // Existing duplicates are not silently rewritten; disallow new duplicates.
 for(const r of desired)if(!same(r,before.get(r.id))&&desired.some(other=>other.id!==r.id&&duplicateKey(other)===duplicateKey(r)))throw Error("Duplicate schedule activity");
 return {base,desired};
}
// Three-way merge by stable activity ID. Never guess which of two edits
// to the same activity is preferred; preserve both versions for review.
function mergeSchedule(base,local,remote){
 try{
  const b=new Map(scheduleValue(base).map(r=>[r.id,r]));
  const l=new Map(scheduleValue(local).map(r=>[r.id,r]));
  const r=new Map(scheduleValue(remote).map(r=>[r.id,r]));
  const merged=new Map(r);
  for(const key of new Set([...b.keys(),...l.keys(),...r.keys()])){
   const original=b.get(key)||null, mine=l.get(key)||null, theirs=r.get(key)||null;
   const mineChanged=!same(original,mine),theirsChanged=!same(original,theirs);
   if(mineChanged&&theirsChanged&&!same(mine,theirs))return null;
   if(mineChanged){if(mine)merged.set(key,mine);else merged.delete(key);}
  }
  const result=scheduleValue([...merged.values()]);
  if(result.length+remote.length>5000||JSON.stringify([remote,result]).length>700000)return null;
  for(const row of result)if(!same(row,r.get(row.id))&&result.some(other=>other.id!==row.id&&duplicateKey(other)===duplicateKey(row)))return null;
  return result;
 }catch{return null;}
}
function overview(courses,scheduleEntries,rules,sessions){
function calculateAttendanceStats(activity) {

  const {
    rule,
    present,
    absent,
    recovered
  } = activity;

  const totalSessions =
    rule?.totalSessions ?? null;

  const minPresent =
    rule?.minPresent ?? null;

  const recoveryAllowed =
    rule?.recoveryAllowed ?? false;

  const requiredForExam =
    rule?.requiredForExam ?? false;


  /* STATISTICI DE BAZĂ */

  const recorded = present + absent;

  const credited = present + recovered;

  const activeAbsences = absent - recovered;

  const configurationMismatch =
    totalSessions !== null &&
    recorded > totalSessions;


  /* CALCULAREA PRAGURILOR */

  const remainingSessions =
    totalSessions === null || configurationMismatch
      ? null
      : totalSessions - recorded;

  const remainingToMinimum =
    minPresent === null
      ? null
      : Math.max(0, minPresent - credited);

  const allowedAbsences =
    totalSessions === null || minPresent === null
      ? null
      : totalSessions - minPresent;

  const remainingAllowedAbsences =
    allowedAbsences === null || configurationMismatch
      ? null
      : Math.min(
          remainingSessions,
          Math.max(0, allowedAbsences - activeAbsences)
        );

  const excessAbsences =
    allowedAbsences === null || configurationMismatch
      ? null
      : Math.max(0, activeAbsences - allowedAbsences);


  /* PROCENTE */

  const attendancePercent =
    recorded > 0
      ? Math.round((present / recorded) * 100)
      : null;

  const creditedPercent =
    recorded > 0
      ? Math.round((credited / recorded) * 100)
      : null;

  const progressPercent =
    minPresent === null
      ? null
      : minPresent === 0
        ? 100
        : Math.min(
            100,
            Math.round((credited / minPresent) * 100)
          );


  /* SMART STATUS */

  let progressStatus = "in_progress";

  if (configurationMismatch) {

    progressStatus = "configuration_mismatch";

  } else if (minPresent === null) {

    progressStatus = "not_configured";

  } else if (remainingToMinimum === 0) {

    progressStatus = "target_met";

  } else if (
    remainingSessions !== null &&
    remainingToMinimum > remainingSessions
  ) {

    if (
      recoveryAllowed &&
      remainingToMinimum <= remainingSessions + activeAbsences
    ) {

      progressStatus = "recovery_needed";

    } else {

      progressStatus = "target_unreachable";

    }

  }


  /* EXAM ATTENDANCE STATUS */

  let examConditionStatus = "unknown";

  if (rule && !requiredForExam) {

    examConditionStatus = "not_required";

  } else if (
    requiredForExam &&
    minPresent !== null &&
    !configurationMismatch
  ) {

    examConditionStatus =
      credited >= minPresent
        ? "met"
        : "not_met";

  }


  return {
    activityType: activity.activityType,

    ruleId: rule?.id ?? null,
    ruleConfigured: Boolean(rule),

    totalSessions,
    minPresent,

    recoveryAllowed,
    requiredForExam,

    present,
    absent,
    recovered,
    credited,
    activeAbsences,
    recorded,

    remainingSessions,
    remainingToMinimum,
    allowedAbsences,
    remainingAllowedAbsences,
    excessAbsences,

    attendancePercent,
    creditedPercent,
    progressPercent,

    configurationMismatch,
    progressStatus,
    examConditionStatus
  };
}

      const courseMap = new Map();

      for (const course of courses) {

        courseMap.set(course.id, {
          id: course.id,
          name: course.name,
          color: course.color,
          period: course.period,

          legacyAttendance:
            course.attendance || {
              present: 0,
              absent: 0
            },

          activities: new Map()
        });

      }


      /* PREGĂTIM TIPURILE DE ACTIVITĂȚI */

      function getActivity(courseId, rawType) {

        const course = courseMap.get(courseId);

        if (!course) return null;

        const activityType =
          normalize(rawType)==="laborator"?"lab":normalize(rawType);

        if (!activityType) return null;

        if (!course.activities.has(activityType)) {

          course.activities.set(activityType, {
            activityType,
            rule: null,
            present: 0,
            absent: 0,
            recovered: 0
          });

        }

        return course.activities.get(activityType);
      }


      /* ACTIVITĂȚI EXISTENTE ÎN ORAR */

      for (const entry of scheduleEntries) {

        getActivity(
          entry.course_id,
          entry.type
        );

      }


      /* REGULI CONFIGURATE */

      for (const rule of rules) {

        const activity = getActivity(
          rule.courseId,
          rule.activityType
        );

        if (activity) {
          activity.rule = rule;
        }

      }


      /* PREZENȚE, ABSENȚE ȘI RECUPERĂRI */

      for (const session of sessions) {

        const activity = getActivity(
          session.courseId,
          session.activityType
        );

        if (!activity) continue;

        if (session.status === "present") {

          activity.present++;

        } else if (session.status === "absent") {

          activity.absent++;

          if (session.recoveryDate) {
            activity.recovered++;
          }

        }

      }


      /* CALCUL FINAL */

      const overview = Array.from(
        courseMap.values()
      ).map(course => {

        const activities = Array.from(
          course.activities.values()
        ).map(calculateAttendanceStats);


        const requiredActivities =
          activities.filter(
            activity => activity.requiredForExam
          );


        let examAttendanceStatus = "not_required";

        if (
          requiredActivities.some(
            activity =>
              activity.examConditionStatus === "not_met"
          )
        ) {

          examAttendanceStatus = "not_met";

        } else if (
          activities.length === 0 ||
          activities.some(
            activity =>
              !activity.ruleConfigured ||
              activity.examConditionStatus === "unknown"
          )
        ) {

          examAttendanceStatus = "incomplete";

        } else if (requiredActivities.length > 0) {

          examAttendanceStatus = "met";

        }


        return {
          id: course.id,
          name: course.name,
          color: course.color,
          period: course.period,

          legacyAttendance: course.legacyAttendance,

          examAttendanceStatus,

          activities
        };

      });


      
return {ok:true,courses:overview};
}
return {overview,mergeSchedule,id,newId,txt,time,date,today,activity,normalize,same,scheduleRow,scheduleValue,validSchedule,attendanceRow,attendanceValue,validAttendance,duplicateKey,applyEditor};
});
