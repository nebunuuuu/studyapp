"use strict";
const m=require("./public/offline-campus-model");
const crypto=require("node:crypto");
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
function validate(body){
 try{
  if(!body||!m.id(body.attemptId)||!["schedule","attendance"].includes(body.kind)||!m.id(body.id))return null;
  const {kind,id,attemptId}=body;
  if(kind==="schedule"){
   if(id!=="timetable"||body.operation!=="update"||!Array.isArray(body.base?.entries)||!Array.isArray(body.desired?.entries))return null;
   const base=m.scheduleValue(body.base.entries),desired=m.scheduleValue(body.desired.entries);
   if(base.length+desired.length>5000)return null;
   const ids=new Set(base.map(r=>r.id));
   if(desired.some(r=>!ids.has(r.id)&&!m.newId(r.id)))return null;
   if(base.length+desired.length&&JSON.stringify([base,desired]).length>700000)return null;
   return {kind,id,attemptId,base,desired};
  }
  const base=body.base===null?null:m.attendanceValue(body.base),desired=body.desired===null?null:m.attendanceValue(body.desired);
  if(!base&&!desired||base&&base.id!==id||desired&&desired.id!==id)return null;
  const op=!base?"create":!desired?"delete":"update";
  if(op!==body.operation||op==="create"&&!m.newId(id))return null;
  if(desired&&(desired.sessionDate>m.today()||desired.recoveryDate&&desired.recoveryDate>m.today()))return null;
  if(base&&desired&&["courseId","scheduleEntryId","activityType","sessionDate","startTime","endTime","title"].some(k=>base[k]!==desired[k]))return null;
  return {kind,id,attemptId,base,desired};
 }catch{return null;}
}
function create({mapScheduleRow,mapAttendanceSessionRow}){
 async function apply(client,userId,c){
  const receiptKey=[userId,c.kind,c.attemptId];
  const receipt=await client.query("SELECT payload_hash FROM offline_campus_receipts WHERE user_id=$1 AND kind=$2 AND attempt_id=$3",receiptKey);
  const digest=hash(c);
  const commit=async()=>client.query("INSERT INTO offline_campus_receipts(user_id,kind,attempt_id,payload_hash) VALUES($1,$2,$3,$4)",[...receiptKey,digest]);
  if(c.kind==="schedule"){
   // Schedule editor and this route both lock the owner first. Lock all rows.
   const rows=await client.query("SELECT * FROM schedule_entries WHERE user_id=$1 ORDER BY id FOR UPDATE",[userId]);
   const mapped=rows.rows.map(mapScheduleRow);
   const current=m.scheduleValue(mapped);
   const row={id:c.id,user_id:userId,entries:mapped};
   const conflict=(error="offline_conflict")=>({error,current:row});
   if(receipt.rows.length)return receipt.rows[0].payload_hash===digest&&m.same(current,c.desired)?{ok:true,row}:conflict();
   if(!m.same(current,c.base))return conflict();
   const existing=new Map(current.map(r=>[r.id,r]));
   const next=new Map(c.desired.map(r=>[r.id,r]));
   const changed=c.desired.filter(r=>!m.same(r,existing.get(r.id)));
   for(const r of changed){
    if(c.desired.some(other=>other.id!==r.id&&m.duplicateKey(r)===m.duplicateKey(other)))return conflict("offline_schedule_duplicate");
    if(!r.course_id||!(await client.query("SELECT id FROM courses WHERE id=$1 AND user_id=$2 FOR KEY SHARE",[r.course_id,userId])).rows.length)return conflict("offline_course_missing");
   }
   for(const r of current)if(!next.has(r.id)){
    // Historical attendance must survive. Existing DB FK policy may restrict deleting a referenced schedule entry.
    const ref=await client.query("SELECT id FROM attendance_sessions WHERE user_id=$1 AND schedule_entry_id=$2 LIMIT 1",[userId,r.id]);
    if(ref.rows.length)return conflict("offline_schedule_history");
    await client.query("DELETE FROM schedule_entries WHERE user_id=$1 AND id=$2",[userId,r.id]);
   }
   for(const r of changed){
    const args=[r.id,userId,r.course_id,r.title,r.day,r.startTime,r.endTime,r.room,r.type,r.parity,r.color];
    if(existing.has(r.id))await client.query("UPDATE schedule_entries SET course_id=$3,title=$4,day=$5,start_time=$6,end_time=$7,room=$8,type=$9,parity=$10,color=$11,updated_at=NOW() WHERE id=$1 AND user_id=$2",args);
    else{
     const insert=await client.query("INSERT INTO schedule_entries(id,user_id,course_id,title,day,start_time,end_time,room,type,parity,color) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id",args);
     if(!insert.rows.length)return conflict("offline_id_collision");
    }
   }
   const final=await client.query("SELECT * FROM schedule_entries WHERE user_id=$1 ORDER BY id FOR UPDATE",[userId]);
   const entries=final.rows.map(mapScheduleRow);
   if(!m.same(m.scheduleValue(entries),c.desired))return conflict();
   await commit();
   return {ok:true,row:{id:c.id,user_id:userId,entries}};
  }
  const session=await client.query("SELECT * FROM attendance_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE",[c.id,userId]);
  let current=null;
  if(session.rows.length){
   const rec=await client.query("SELECT recovery_date,notes AS recovery_notes FROM attendance_recoveries WHERE session_id=$1 AND user_id=$2 FOR UPDATE",[c.id,userId]);
   current=m.attendanceValue(mapAttendanceSessionRow({...session.rows[0],...rec.rows[0]}));
  }
  const row=()=>current?{...current,user_id:userId}:null;
  const conflict=(error="offline_conflict")=>({error,current:row()});
  const result=()=>c.desired?{ok:true,row:row()}:{ok:true,row:null,deleted:true,kind:"attendance",id:c.id};
  if(receipt.rows.length)return receipt.rows[0].payload_hash===digest&&m.same(current,c.desired)?result():conflict();
  if(!m.same(current,c.base))return conflict();
  const d=c.desired;
  if(d){
   if(!(await client.query("SELECT id FROM courses WHERE id=$1 AND user_id=$2 FOR KEY SHARE",[d.courseId,userId])).rows.length)return conflict("offline_course_missing");
   if(!current&&d.scheduleEntryId){
    const found=await client.query("SELECT * FROM schedule_entries WHERE id=$1 AND user_id=$2 FOR SHARE",[d.scheduleEntryId,userId]);
    const entry=found.rows[0]&&m.scheduleRow(mapScheduleRow(found.rows[0]));
    if(!entry||entry.course_id!==d.courseId||entry.day!==new Date(d.sessionDate+"T00:00:00Z").getUTCDay()||entry.type!==d.activityType||entry.startTime!==d.startTime||entry.endTime!==d.endTime)return conflict("offline_schedule_changed");
   }
   if(d.recoveryDate&&(d.recoveryDate!==current?.recoveryDate||d.recoveryNotes!==current?.recoveryNotes)){
    const rule=await client.query("SELECT recovery_allowed FROM attendance_rules WHERE user_id=$1 AND course_id=$2 AND activity_type=$3 FOR SHARE",[userId,d.courseId,d.activityType]);
    if(!rule.rows[0]?.recovery_allowed)return conflict("offline_recovery_rule");
   }
  }
  if(!current&&d){
   const duplicates=await client.query("SELECT id FROM attendance_sessions WHERE user_id=$1 AND course_id=$2 AND session_date=$3 AND ((schedule_entry_id IS NOT NULL AND schedule_entry_id=$4) OR (activity_type=$5 AND start_time=$6)) FOR UPDATE",[userId,d.courseId,d.sessionDate,d.scheduleEntryId,d.activityType,d.startTime]);
   if(duplicates.rows.length)return conflict("offline_attendance_duplicate");
  }
  if(current?.recoveryDate&&(!d||d.recoveryDate!==current.recoveryDate||d.recoveryNotes!==current.recoveryNotes)){
   await client.query("DELETE FROM attendance_recoveries WHERE session_id=$1 AND user_id=$2",[c.id,userId]);
  }
  if(!d){
   await client.query("DELETE FROM attendance_sessions WHERE id=$1 AND user_id=$2",[c.id,userId]);
  }else if(!current){
   const insert=await client.query("INSERT INTO attendance_sessions(id,user_id,course_id,schedule_entry_id,activity_type,session_date,start_time,end_time,title,status,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id",[c.id,userId,d.courseId,d.scheduleEntryId,d.activityType,d.sessionDate,d.startTime,d.endTime,d.title,d.status,d.notes]);
   if(!insert.rows.length)return conflict("offline_attendance_duplicate");
  }else{
   await client.query("UPDATE attendance_sessions SET status=$3,notes=$4,updated_at=NOW() WHERE id=$1 AND user_id=$2",[c.id,userId,d.status,d.notes]);
  }
  if(d?.recoveryDate&&(d.recoveryDate!==current?.recoveryDate||d.recoveryNotes!==current?.recoveryNotes)){
   const r=await client.query("INSERT INTO attendance_recoveries(session_id,user_id,original_status,original_date,recovery_date,notes) VALUES($1,$2,'absent',$3,$4,$5) ON CONFLICT DO NOTHING RETURNING session_id",[c.id,userId,d.sessionDate,d.recoveryDate,d.recoveryNotes]);
   if(!r.rows.length)return conflict("offline_recovery_rule");
  }
  current=d;await commit();return result();
 }
 return {apply};
}
module.exports={validate,create};
