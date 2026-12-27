/* Campus offline integration: only existing subjects, no network side effects until durable replay. */
(()=>{
"use strict";
const model=window.OrbivyxOfflineCampusModel;
const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(9)),n=>n.toString(16).padStart(2,"0")).join("");
const tr=(ro,en)=>window.currentLang==="en"?en:ro;
const err=(ro,en)=>Error(tr(ro,en));
let saving=false;
const edit=()=>window.OrbivyxOfflineEdit;
async function copy(ctx){
 const record=await window.OrbivyxOffline?.readCopy(ctx.token,ctx.user.id);
 if(!ctx.current()||!record?.data?.campusReady)throw err("Copia pentru prezențe și orar nu este încă pregătită. Conectează-te pentru actualizare.","Attendance and schedule copy is not ready. Connect to refresh it.");
 edit().overlaySnapshot(record.data);return record.data;
}
function paths(path){
 const match=path.match(/^\/attendance\/v2\/sessions\/([^/?]+)(\/recovery)?$/);
 const create=path.match(/^\/attendance\/v2\/courses\/([^/?]+)\/sessions$/);
 return {match,create};
}
async function handle(method,path,body,ctx){
 const e=edit();if(!ctx.user||!e)return;
 method=String(method).toUpperCase();
 const off=!navigator.onLine||e.offline();
 const pendingSchedule=e.campusRecords("schedule").length>0;
 const pendingAttendance=e.campusRecords("attendance").length>0;
 const {match,create}=paths(path);
 const sessionList=/^\/attendance\/v2\/sessions(?:\?.*)?$/.test(path);
 const overview=path==="/attendance/v2/overview",schedule=path==="/schedule";
 // While edits are pending, never overwrite the local view with a stale GET.
 if(method==="GET"&&(off||pendingSchedule||pendingAttendance)){
  if(path==="/courses"&&off&&e.canQueue())return {data:ctx.courses};
  if(schedule&&(off||pendingSchedule)&&e.canQueue())return {data:ctx.schedule};
  if((sessionList||overview)&&e.canQueue()){
   const data=await copy(ctx);
   if(overview)return {data:model.overview(ctx.courses,ctx.schedule,data.rules,data.attendance)};
   const query=new URLSearchParams(path.split("?")[1]||"");
   const courseId=query.get("courseId");return {data:{sessions:data.attendance.filter(r=>!courseId||r.courseId===courseId)}};
  }
 }
 if(method==="GET")return;
 // Another tab may have accepted/discarded a campus edit while this tab
 // was displaying an older optimistic value. Do not send unguarded online
 // writes against that view; the explicit reload preserves open drafts.
 if(e.needsRefresh?.()&&!off&&!pendingSchedule&&!pendingAttendance&&/^\/(?:schedule|attendance\/v2)(?:\/|$)/.test(path))
   throw err("Altă filă a actualizat datele. Reîncarcă înainte de a edita orarul sau prezențele.","Another tab updated data. Reload before editing schedule or attendance.");
 // Mixed online writes could invalidate a pending timetable or attendance recovery.
 if(pendingAttendance&&!off&&!pendingSchedule&&/^\/schedule(?:\/|$)/.test(path))throw err("Sincronizează mai întâi prezențele locale.","Sync local attendance first.");
 if(pendingSchedule&&/^\/schedule(?:\/|$)/.test(path)&&path!=="/schedule/changes")throw err("Sincronizează mai întâi orarul local.","Sync the local schedule first.");
 if((pendingSchedule||pendingAttendance)&&(/^\/courses\/[^/]+$/.test(path)&&method==="DELETE"||/\/attendance\/v2\/(?:rules|courses\/[^/]+\/rules)/.test(path)))throw err("Sincronizează mai întâi modificările campus.","Sync pending campus changes first.");
 const queueSchedule=method==="POST"&&path==="/schedule/changes"&&(off||pendingSchedule);
 const queueAttendance=(create&&method==="POST"||match&&["PATCH","DELETE","POST"].includes(method))&&(off||pendingAttendance||pendingSchedule);
 if(!queueSchedule&&!queueAttendance)return;
 if(!e.canQueue())throw err("Salvarea locală nu este disponibilă.","Local saving is unavailable.");
 if(saving)throw err("Se salvează deja o modificare. Încearcă din nou.","Another campus change is saving. Retry.");
 saving=true;
 try{
  const data=await copy(ctx);if(!ctx.current())throw Error("Session changed");
  if(queueSchedule){
    const c=model.applyEditor(ctx.schedule,body,ctx.courses,randomId);
    const row={id:"timetable",user_id:ctx.user.id,entries:c.base};
    if(e.campusRecords("schedule").some(r=>r.conflict))throw err("Rezolvă conflictul orarului mai întâi.","Resolve the schedule conflict first.");
    // Do not remove historical or currently pending attendance references.
    const desiredIds=new Set(c.desired.map(r=>r.id));
    const pendingRefs=e.campusRecords("attendance").map(r=>r.desired?.scheduleEntryId||r.base?.scheduleEntryId).filter(Boolean);
    if(pendingRefs.some(id=>!model.same(c.base.find(r=>r.id===id),c.desired.find(r=>r.id===id))))
      throw err("Sincronizează prezența în așteptare înainte de a muta activitatea.","Sync pending attendance before moving that activity.");
    if(data.attendance.some(r=>r.scheduleEntryId&&c.base.some(x=>x.id===r.scheduleEntryId)&&!desiredIds.has(r.scheduleEntryId)))
      throw err("O activitate cu prezențe înregistrate nu poate fi ștearsă offline.","An activity with recorded attendance cannot be deleted offline.");
    await e.campusChange("schedule","update",row,{entries:c.desired},ctx.token);
    return {data:{success:true,queued:true,createdEntries:body.additions.length,updatedEntries:body.updates.length,deletedEntries:body.deletions.length,createdCourses:0,skippedEntries:0}};
  }
  if(create&&method==="POST"){
    const course=ctx.courses.find(c=>c.id===decodeURIComponent(create[1]));
    if(!course)throw Error("Invalid course");
    const entry=body.scheduleEntryId&&ctx.schedule.find(r=>r.id===body.scheduleEntryId&&r.course_id===course.id);
    if(body.scheduleEntryId&&(!entry||Number(entry.day)!==new Date(body.sessionDate+"T00:00:00Z").getUTCDay()))throw Error("Invalid schedule activity");
    const row=model.attendanceValue({id:randomId(),courseId:course.id,scheduleEntryId:entry?.id||null,activityType:entry?.type||body.activityType,sessionDate:body.sessionDate,startTime:entry?.startTime||body.startTime,endTime:entry?.endTime||body.endTime||null,title:entry?.title||course.name,status:body.status,notes:body.notes||"",recoveryDate:null,recoveryNotes:""});
    if(row.sessionDate>model.today()||data.attendance.some(s=>s.courseId===row.courseId&&s.sessionDate===row.sessionDate&&(row.scheduleEntryId&&s.scheduleEntryId===row.scheduleEntryId||s.activityType===row.activityType&&s.startTime===row.startTime)))throw err("Ședința există deja sau data nu este validă.","Session already exists or date is invalid.");
    await e.campusChange("attendance","create",{...row,user_id:ctx.user.id},null,ctx.token);
    return {data:{ok:true,queued:true,session:row}};
  }
  const row=data.attendance.find(s=>s.id===decodeURIComponent(match[1]));
  if(!row||!ctx.courses.some(c=>c.id===row.courseId))throw Error("Attendance not found");
  let next={...row},op="update";
  if(match[2]){
   if(method==="POST"){
    if(row.status!=="absent"||row.recoveryDate||!data.rules.some(r=>r.courseId===row.courseId&&r.activityType===row.activityType&&r.recoveryAllowed))throw err("Recuperarea nu este permisă.","Recovery is not allowed.");
    if(!model.date(body.recoveryDate)||body.recoveryDate<row.sessionDate||body.recoveryDate>model.today())throw err("Data recuperării este invalidă.","Recovery date is invalid.");
    next.recoveryDate=body.recoveryDate;next.recoveryNotes=body.notes||"";
   }else if(method==="DELETE"){if(!row.recoveryDate)throw Error("No recovery");next.recoveryDate=null;next.recoveryNotes="";}
   else throw Error("Invalid recovery action");
  }else if(method==="PATCH"){
   if(row.recoveryDate)throw err("Anulează mai întâi recuperarea.","Cancel the recovery first.");
   next.status=body.status;if(body.notes!=null)next.notes=body.notes;
  }else if(method==="DELETE"){
   if(row.recoveryDate)throw err("Anulează mai întâi recuperarea.","Cancel the recovery first.");
   op="delete";next=null;
  }else throw Error("Invalid attendance action");
  if(next)next=model.attendanceValue(next);
  await e.campusChange("attendance",op,{...row,user_id:ctx.user.id},next,ctx.token);
  return {data:{ok:true,queued:true,session:next}};
 }finally{saving=false;}
}
window.OrbivyxOfflineCampus={handle};
})();
