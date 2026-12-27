"use strict";
/* Orbivyx 32.2 — compare-and-set sync for existing notes and task status.
   Client-provided user ids, timestamps for reward eligibility and arbitrary SQL are never accepted.
   An identical desired state acknowledges an ambiguous retry without a duplicate mutation. */
const gradeSync=require("./offline-grade-sync");
const campusSync=require("./offline-campus-sync");
const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validText = (value, limit) => typeof value === "string" && value.length <= limit;
const validCourse = value => value === null || validId(value);
function noteValue(row) {
  return { title: row.title || "", content: row.content || "", course_id: row.course_id || null };
}
function equalNote(a, b) {
  return a.title === b.title && a.content === b.content && a.course_id === b.course_id;
}
const validDate=value=>{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
  const n=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value;
};
function taskValue(row) {
  return {title:row.title,course_id:row.course_id||null,type:row.type,due:row.due,status:row.status};
}
function readNote(row) {
  if(!row||!validText(row.title,512)||!validText(row.content,128000)||!validCourse(row.course_id))return null;
  return {title:row.title,content:row.content,course_id:row.course_id};
}
function readTask(row) {
  if(!row||!validText(row.title,512)||!row.title.trim()||!validCourse(row.course_id)||
    !["tema","examen","proiect","checklist"].includes(row.type)||!validDate(row.due)||
    !["todo","done"].includes(row.status))return null;
  return taskValue(row);
}
function lifecycleChange(body) {
  if(!validId(body.id)||!validId(body.attemptId)||!["note","task"].includes(body.kind))return null;
  const read=body.kind==="note"?readNote:readTask;
  const common={kind:body.kind,id:body.id,operation:body.operation,attemptId:body.attemptId};
  if(body.operation==="create"){
    const desired=read(body.desired);
    if(body.base!==null||!desired||!(/^[a-f0-9]{18}$/.test(body.id)))return null;
    return {...common,base:null,desired};
  }
  if(body.operation!=="delete"||body.desired!==null)return null;
  const base=read(body.base);
  if(!base)return null;
  if(body.kind==="note"){
    if(typeof body.base.updated_at!=="string"||!Number.isFinite(Date.parse(body.base.updated_at)))return null;
    base.updated_at=new Date(body.base.updated_at).toISOString();
  }else{
    if(!validText(body.base.source,64)||typeof body.base.spAwarded!=="boolean")return null;
    base.source=body.base.source;base.spAwarded=body.base.spAwarded;
  }
  return {...common,base,desired:null};
}
function validate(body) {
  if(body?.operation&&body.operation!=="update")return lifecycleChange(body);
  if (!body || !validId(body.id) || !body.base || !body.desired) return null;
  if (body.kind === "note") {
    const read = value => {
      if (!validText(value.title, 512) || !validText(value.content, 128000) || !validCourse(value.course_id)) return null;
      return { title: value.title, content: value.content, course_id: value.course_id };
    };
    const base=read(body.base), desired=read(body.desired);
    if (!base || !desired || typeof body.base.updated_at !== "string" || !Number.isFinite(Date.parse(body.base.updated_at))) return null;
    return { kind:"note",id:body.id,base:{...base,updated_at:new Date(body.base.updated_at).toISOString()},desired };
  }
  if (body.kind === "task" && ["todo","done"].includes(body.base.status) && ["todo","done"].includes(body.desired.status)) {
    return {kind:"task",id:body.id,base:{status:body.base.status},desired:{status:body.desired.status}};
  }
  return null;
}
function createOfflineSync({withWalletTransaction,mapNoteRow,mapTaskRow,awardTaskOnTimeLocked,mapCourseRow,mapScheduleRow,mapAttendanceSessionRow}) {
  async function lifecycle(client,user,userId,c) {
    // All interpolated identifiers are selected from these two static alternatives.
    const table=c.kind==="note"?"notes":"tasks",map=c.kind==="note"?mapNoteRow:mapTaskRow;
    const {rows}=await client.query("SELECT * FROM "+table+" WHERE id = $1 AND user_id = $2 FOR UPDATE",[c.id,userId]);
    const current=rows.length?map(rows[0]):null;
    const key=[userId,c.kind,c.id,c.operation];
    const receipt=await client.query("SELECT attempt_id FROM offline_lifecycle_receipts WHERE user_id = $1 AND kind = $2 AND entity_id = $3 AND operation = $4",key);
    const record=()=>client.query("INSERT INTO offline_lifecycle_receipts (user_id,kind,entity_id,operation,attempt_id) VALUES ($1,$2,$3,$4,$5)",[...key,c.attemptId]);
    const conflict=()=>({error:"offline_conflict",current});
    const deleted=()=>({ok:true,row:null,deleted:true,kind:c.kind,id:c.id});
    const equalTask=(a,b)=>JSON.stringify(taskValue(a))===JSON.stringify(taskValue(b));
    if(c.operation==="create"){
      if(receipt.rows.length){
        // A previously applied creation must never resurrect a remotely deleted row.
        if(!current)return {error:"offline_missing",current:null};
        if(receipt.rows[0].attempt_id!==c.attemptId)return conflict();
        return (c.kind==="note"?equalNote(noteValue(current),c.desired):equalTask(current,c.desired))?{ok:true,row:current}:conflict();
      }
      if(current)return conflict();
      const d=c.desired;
      if(d.course_id){
        const owned=await client.query("SELECT id FROM courses WHERE id = $1 AND user_id = $2 FOR KEY SHARE",[d.course_id,userId]);
        if(!owned.rows.length)return {error:"offline_course_missing",current:null};
      }
      const inserted=c.kind==="note"
        ?await client.query("INSERT INTO notes (id,user_id,title,content,course_id,updated_at) VALUES ($1,$2,$3,$4,$5,NOW()) ON CONFLICT (id) DO NOTHING RETURNING *",[c.id,userId,d.title,d.content,d.course_id])
        :await client.query("INSERT INTO tasks (id,user_id,title,course_id,type,due,status,source,sp_awarded) VALUES ($1,$2,$3,$4,$5,$6,$7,'manual',FALSE) ON CONFLICT (id) DO NOTHING RETURNING *",[c.id,userId,d.title,d.course_id,d.type,d.due,d.status]);
      if(!inserted.rows.length)return {error:"offline_id_collision",current:null};
      let reward=null, row=map(inserted.rows[0]);
      if(c.kind==="task"&&d.status==="done"){
        reward=await awardTaskOnTimeLocked(client,user,c.id,userId);
        if(reward){const final=await client.query("SELECT * FROM tasks WHERE id = $1 AND user_id = $2",[c.id,userId]);row=map(final.rows[0]);}
      }
      await record();
      return {ok:true,row,reward};
    }
    if(!current)return deleted();
    if(receipt.rows.length)return conflict();
    if(c.kind==="note"){
      if(current.updated_at!==c.base.updated_at||!equalNote(noteValue(current),c.base))return conflict();
    }else if(!equalTask(current,c.base)||current.source!==c.base.source||current.spAwarded!==c.base.spAwarded)return conflict();
    await client.query("DELETE FROM "+table+" WHERE id = $1 AND user_id = $2",[c.id,userId]);
    await record();
    return deleted();
  }
  async function apply(userId, body) {
    const change=["schedule","attendance"].includes(body?.kind)?campusSync.validate(body):body?.kind==="grade"?gradeSync.validate(body):validate(body);
    if (!change) return {error:"offline_invalid"};
    // Existing wallet transaction takes the user lock first, consistently with reward writes.
    return withWalletTransaction(userId,async(client,user)=>{
      if(["schedule","attendance"].includes(change.kind))return campusSync.create({mapScheduleRow,mapAttendanceSessionRow}).apply(client,userId,change);
      if(change.kind==="grade")return gradeSync.applyGrade(client,userId,change,mapCourseRow);
      if(change.operation)return lifecycle(client,user,userId,change);
      if (change.kind==="note") {
        const {rows}=await client.query("SELECT * FROM notes WHERE id = $1 AND user_id = $2 FOR UPDATE",[change.id,userId]);
        if (!rows.length) return {error:"offline_missing",current:null};
        const current=mapNoteRow(rows[0]), value=noteValue(current);
        if (equalNote(value,change.desired)) return {ok:true,row:current};
        if (current.updated_at!==change.base.updated_at || !equalNote(value,change.base)) return {error:"offline_conflict",current};
        if (change.desired.course_id) {
          const owned=await client.query("SELECT id FROM courses WHERE id = $1 AND user_id = $2 FOR KEY SHARE",[change.desired.course_id,userId]);
          if (!owned.rows.length) return {error:"offline_course_missing",current};
        }
        const updated=await client.query(
          "UPDATE notes SET title = $3, content = $4, course_id = $5, updated_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING *",
          [change.id,userId,change.desired.title,change.desired.content,change.desired.course_id]);
        return {ok:true,row:mapNoteRow(updated.rows[0])};
      }
      const {rows}=await client.query("SELECT * FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE",[change.id,userId]);
      if (!rows.length) return {error:"offline_missing",current:null};
      const current=mapTaskRow(rows[0]);
      if (current.status===change.desired.status) return {ok:true,row:current};
      if (current.status!==change.base.status) return {error:"offline_conflict",current};
      const updated=await client.query("UPDATE tasks SET status = $3 WHERE id = $1 AND user_id = $2 RETURNING *",[change.id,userId,change.desired.status]);
      let reward=null;
      if (change.desired.status==="done") reward=await awardTaskOnTimeLocked(client,user,change.id,userId);
      // Reward and task status commit together; read the final canonical row.
      const final=reward ? await client.query("SELECT * FROM tasks WHERE id = $1 AND user_id = $2",[change.id,userId]) : updated;
      return {ok:true,row:mapTaskRow(final.rows[0]),reward};
    });
  }
  return {apply};
}
function attachOfflineSyncRoutes(router, service) {
  router.post("/offline/changes",async(req,res)=>{
    try {
      const result=await service.apply(req.userId,req.body);
      if (result?.ok) return res.json(result);
      if (result?.error==="offline_invalid") return res.status(400).json(result);
      if (["offline_conflict","offline_missing","offline_course_missing","offline_id_collision","offline_category_missing","offline_grade_rule","offline_grade_limit","offline_schedule_duplicate","offline_schedule_history","offline_schedule_changed","offline_attendance_duplicate","offline_recovery_rule"].includes(result?.error)) return res.status(409).json(result);
      return res.status(403).json({error:"offline_unavailable"});
    } catch (error) {
      // No personal payload, SQL details or credentials in logs or responses.
      if(error?.code==="42P01"||(error?.code==="23514"&&error?.constraint==="offline_lifecycle_receipts_kind_check"))return res.status(503).json({error:"offline_migration_required"});
      console.error("Offline change failed:",error?.code || "internal");
      return res.status(500).json({error:"offline_server_error"});
    }
  });
}
module.exports={validate,createOfflineSync,attachOfflineSyncRoutes};
