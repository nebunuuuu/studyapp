"use strict";

const {randomBytes,createHash}=require("node:crypto");
const planner=require("./schedule-import-plan");
const {remapGradingPolicy}=require("./schedule-grading-config");
const uid=()=>randomBytes(9).toString("hex");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH=/^[0-9a-f]{64}$/i;
class ImportError extends Error {
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
const unavailable=()=>new ImportError(404,"share_unavailable","Codul nu este disponibil sau a expirat.");
const changed=()=>new ImportError(409,"import_plan_changed","Orarul sau configurarea s-a modificat. Generează din nou planul de import.");
const expectOne=r=>{if(r.rowCount!==1)throw changed();};
function normalizeRequest(body){
  if(!body || typeof body!=="object" || Array.isArray(body) || body.confirm!==true ||
    typeof body.requestId!=="string" || !UUID.test(body.requestId) ||
    typeof body.planFingerprint!=="string" || !HASH.test(body.planFingerprint))
    throw new ImportError(400,"invalid_import_request","Confirmarea, identificatorul și planul de import sunt obligatorii.");
  const options=planner.normalizeOptions(body.options);
  const requestId=body.requestId.toLowerCase(),planFingerprint=body.planFingerprint.toLowerCase();
  const requestFingerprint=createHash("sha256").update(JSON.stringify({version:1,options,planFingerprint})).digest("hex");
  return {requestId,planFingerprint,requestFingerprint,options};
}

async function applyPlan(client,userId,plan){
  const createdCourseIds=[],reusedCourseIds=[],createdEntryIds=[],createdRuleIds=[],createdGradingCategoryIds=[];
  const courseMap=new Map(),createdAt=new Date().toISOString();
  let gradingPoliciesCreated=0;
  for(const c of plan.courses){
    if(c.action==="skip")continue;
    const categories=c.gradingCategories.map(g=>({id:uid(),name:g.name,weight:g.weight,createdAt}));
    const policy=c.gradingPolicy==null?null:remapGradingPolicy(c.gradingPolicy,c.gradingCategories.map(g=>({id:g.ref,name:g.name,weight:g.weight})),categories);
    let courseId;
    if(c.action==="create"){
      courseId=uid();
      const {name,professor,color,period}=c.createData;
      if(policy!==null) {
        expectOne(await client.query(`INSERT INTO public.courses
          (id,user_id,name,professor,color,period,grading_categories,grading_policy)
          VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb) RETURNING id`,
          [courseId,userId,name,professor,color,period,JSON.stringify(categories),JSON.stringify(policy)]));
      }else {
        expectOne(await client.query(`INSERT INTO public.courses
          (id,user_id,name,professor,color,period,grading_categories)
          VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id`,
          [courseId,userId,name,professor,color,period,JSON.stringify(categories)]));
      }
      createdCourseIds.push(courseId);
    }else if(c.action==="reuse"){
      courseId=c.targetCourseId;
      expectOne(await client.query(`SELECT id FROM public.courses WHERE id=$1 AND user_id=$2 FOR UPDATE`,[courseId,userId]));
      reusedCourseIds.push(courseId);
      if(policy!==null){
        expectOne(await client.query(`UPDATE public.courses SET grading_categories=$3::jsonb, grading_policy=$4::jsonb
          WHERE id=$1 AND user_id=$2 AND grading_categories='[]'::jsonb AND grades='[]'::jsonb AND grading_policy IS NULL
          RETURNING id`,[courseId,userId,JSON.stringify(categories),JSON.stringify(policy)]));
      }else if(categories.length){
        expectOne(await client.query(`UPDATE public.courses SET grading_categories=$3::jsonb
          WHERE id=$1 AND user_id=$2 AND grading_categories='[]'::jsonb AND grades='[]'::jsonb AND grading_policy IS NULL
          RETURNING id`,[courseId,userId,JSON.stringify(categories)]));
      }
    }else throw new Error("Unrecognized plan action");
    if(policy!==null)gradingPoliciesCreated++;
    courseMap.set(c.ref,courseId);
    createdGradingCategoryIds.push(...categories.map(g=>g.id));
    for(const r of c.attendanceRules){
      const id=uid();
      expectOne(await client.query(`INSERT INTO public.attendance_rules
        (id,user_id,course_id,activity_type,total_sessions,min_present,recovery_allowed,required_for_exam)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (user_id,course_id,activity_type) DO NOTHING RETURNING id`,
        [id,userId,courseId,r.activityType,r.totalSessions,r.minPresent,r.recoveryAllowed,r.requiredForExam]));
      createdRuleIds.push(id);
    }
  }
  for(const e of plan.entries){
    if(e.action!=="create")continue;
    const courseId=courseMap.get(e.courseRef);
    if(!courseId)throw new Error("Missing recipient course mapping");
    const id=uid();
    expectOne(await client.query(`INSERT INTO public.schedule_entries
      (id,user_id,course_id,title,day,start_time,end_time,room,type,parity,color)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [id,userId,courseId,e.title,e.day,e.startTime,e.endTime,e.room,e.type,e.parity,e.color]));
    createdEntryIds.push(id);
  }
  const counts={
    coursesCreated:createdCourseIds.length,coursesReused:reusedCourseIds.length,
    entriesCreated:createdEntryIds.length,gradingCategoriesCreated:createdGradingCategoryIds.length,
    attendanceRulesCreated:createdRuleIds.length,
    ...(plan.version===2?{gradingPoliciesCreated}:{})
  };
  const expected=plan.summary;
  if(counts.coursesCreated!==expected.coursesToCreate || counts.coursesReused!==expected.coursesToReuse ||
     counts.entriesCreated!==expected.entriesToCreate || counts.gradingCategoriesCreated!==expected.gradingCategoriesToCreate ||
     counts.attendanceRulesCreated!==expected.attendanceRulesToCreate || gradingPoliciesCreated!==(expected.gradingPoliciesToCreate||0))throw new Error("Import counts mismatch");
  return {version:plan.version,importedAt:createdAt,counts,summary:expected,createdCourseIds,reusedCourseIds,
    createdEntryIds,createdRuleIds,createdGradingCategoryIds};
}

function createImportExecutor({pool,normalizeShareCode,hashShareCode,sanitizeStoredSnapshot,consumeLookupAttempt}){
  return async function importShare(userId,body){
    const req=normalizeRequest(body);
    await consumeLookupAttempt(userId);
    const code=normalizeShareCode(body.code);
    if(!code)throw unavailable();
    const codeHash=hashShareCode(code);
    for(let attempt=0;attempt<3;attempt++){
      const client=await pool.connect();
      let inTransaction=false,released=false;
      try{
        await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        inTransaction=true;
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '15s'");
        // Serialize imports for the recipient and protect the current parity settings.
        const user=await client.query("SELECT id FROM public.users WHERE id=$1 FOR UPDATE",[userId]);
        if(!user.rowCount)throw new ImportError(401,"not_authenticated","Neautentificat.");
        const share=(await client.query(`SELECT id,schema_version,snapshot,
          (revoked_at IS NULL AND expires_at>clock_timestamp()) AS available
          FROM public.schedule_shares WHERE code_hash=$1 FOR SHARE`,[codeHash])).rows[0];
        if(!share)throw unavailable();
        // An identical completed request returns its receipt even if the share has since expired.
        const receipt=(await client.query(`SELECT request_fingerprint,result FROM public.schedule_share_imports
          WHERE share_id=$1 AND importer_user_id=$2 AND request_id=$3`,
          [share.id,userId,req.requestId])).rows[0];
        if(receipt){
          if(receipt.request_fingerprint!==req.requestFingerprint)
            throw new ImportError(409,"import_request_reused","Identificatorul cererii a fost utilizat cu un alt plan.");
          await client.query("COMMIT");
          inTransaction=false;
          return {result:receipt.result,replayed:true};
        }
        if(!share.available)throw unavailable();
        if(![1,2].includes(share.schema_version))throw new ImportError(409,"unsupported_share_version","Această versiune a distribuirii nu este compatibilă.");
        let snapshot;
        try{snapshot=sanitizeStoredSnapshot(share.snapshot,share.schema_version);}
        catch{throw new ImportError(409,"invalid_share_snapshot","Configurația distribuită nu este validă.");}

        // Lock only the recipient's rows (bounded to the planner's supported sizes).
        for(const [table,limit] of [["courses",1000],["schedule_entries",5000],["attendance_rules",5000]]){
          const locked=await client.query(`SELECT id FROM public.${table} WHERE user_id=$1 ORDER BY id LIMIT ${limit+1} FOR UPDATE`,[userId]);
          if(locked.rowCount>limit)throw new ImportError(409,"recipient_limit","Configurația destinatarului este prea mare.");
        }
        const recipient=await planner.readRecipient(client,userId);
        const plan=planner.buildImportPlan(snapshot,recipient,req.options);
        if(planner.fingerprint(userId,share.id,plan)!==req.planFingerprint)throw changed();
        const result=await applyPlan(client,userId,plan);
        // Keep the transaction inside the same limits used by the preview.
        if(recipient.courses.length+result.counts.coursesCreated>1000 ||
           recipient.entries.length+result.counts.entriesCreated>5000 ||
           recipient.rules.length+result.counts.attendanceRulesCreated>5000)
          throw new ImportError(409,"recipient_limit","Importul depășește limita destinatarului.");
        const stillAvailable=await client.query(`SELECT id FROM public.schedule_shares
          WHERE id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()`,[share.id]);
        if(!stillAvailable.rowCount)throw unavailable();
        const inserted=await client.query(`INSERT INTO public.schedule_share_imports
          (share_id,importer_user_id,request_id,request_fingerprint,result)
          VALUES ($1,$2,$3,$4,$5::jsonb)
          ON CONFLICT (share_id,importer_user_id,request_id) DO NOTHING RETURNING request_id`,
          [share.id,userId,req.requestId,req.requestFingerprint,JSON.stringify(result)]);
        if(inserted.rowCount!==1){
          const retry=new Error("Concurrent receipt");retry.code="40001";throw retry;
        }
        await client.query("COMMIT");
        inTransaction=false;
        return {result,replayed:false};
      }catch(error){
        if(inTransaction){
          try{await client.query("ROLLBACK");}
          catch(rollbackError){released=true;client.release(rollbackError);throw error;}
        }
        if(["40001","40P01"].includes(error?.code)){
          if(attempt<2)continue;
          throw new ImportError(409,"import_concurrent_change","Datele au fost modificate simultan. Reîncearcă importul.");
        }
        if(["55P03","57014"].includes(error?.code))
          throw new ImportError(503,"import_busy","Importul este temporar ocupat. Reîncearcă aceeași cerere.");
        throw error;
      }finally{
        // If ROLLBACK itself failed the connection was discarded in catch.
        if(!released)client.release();
      }
    }
  };
}
module.exports={ImportError,normalizeRequest,applyPlan,createImportExecutor};
