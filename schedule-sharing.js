"use strict";

const { randomBytes, randomUUID, createHash } = require("node:crypto");
const importPlanner = require("./schedule-import-plan");
const { normalizePolicy, checkCategoryWeights } = require("./grading-engine");
const { remapGradingPolicy } = require("./schedule-grading-config");
const {createImportExecutor,ImportError} = require("./schedule-import-execute");

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LIMITS = Object.freeze({ courses: 100, entries: 500, rules: 500, categories: 100, bytes: 400 * 1024, active: 10, daily: 20 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ShareError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const invalid = (message) => new ShareError(400, "invalid_share_config", message);

function generateShareCode() {
  const raw = Array.from(randomBytes(12), b => ALPHABET[b & 31]).join("");
  return "ORB-" + raw.match(/.{4}/g).join("-");
}
function normalizeShareCode(value) {
  if (typeof value !== "string" || value.length > 64) return null;
  let compact = value.trim().toUpperCase().replace(/[\s-]/g, "");
  if (compact.length === 15 && compact.startsWith("ORB")) compact = compact.slice(3);
  if (compact.length !== 12 || !Array.from(compact).every(c => ALPHABET.includes(c))) return null;
  return compact;
}
function hashShareCode(value) {
  const normalized = normalizeShareCode(value);
  if (!normalized) throw invalid("Cod de distribuire nevalid.");
  return createHash("sha256").update("orbivyx-schedule-share-v1:" + normalized).digest("hex");
}

function text(value, max, label, required = false) {
  if (value == null && !required) return "";
  if (typeof value !== "string") throw invalid(label + " este nevalid.");
  const clean = value.trim();
  if ((required && !clean) || clean.length > max || /[\u0000-\u001f\u007f]/.test(clean)) throw invalid(label + " este nevalid.");
  return clean;
}
function color(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#5b5bf0";
}
function type(value) {
  const normalized = text(value || "ora", 64, "Tipul activității", true).toLowerCase().replace(/\s+/g," ");
  if (!/^[\p{L}\p{M}\p{N} _-]+$/u.test(normalized)) throw invalid("Tip de activitate nevalid.");
  return normalized === "laborator" ? "lab" : normalized;
}
function parity(value) {
  const p = text(value || "all", 40, "Paritatea", true).toLowerCase();
  if (["all","saptamanal","săptămânal"].includes(p)) return "all";
  if (["odd","saptamana-impara","săptămâna-impară"].includes(p)) return "odd";
  if (["even","saptamana-pare","saptamana-para","săptămâna-pară"].includes(p)) return "even";
  throw invalid("Paritate nevalidă.");
}
function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value ? value : null;
}
function time(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(value)) throw invalid("Oră nevalidă.");
  return value.slice(0,5);
}
function count(value, max, label) {
  if (!Array.isArray(value) || value.length > max) throw invalid(label + " depășește limita permisă sau este nevalid.");
  return value;
}
function normalizeCreate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid("Configurație nevalidă.");
  const ids = count(body.courseIds, LIMITS.courses, "Selecția materiilor").map(id => text(id, 128, "Materia", true));
  if (!ids.length || new Set(ids).size !== ids.length) throw invalid("Selectează materiile fără duplicate.");
  return { courseIds: ids, label: text(body.label, 120, "Titlul distribuirii") };
}

// Strict allowlist. Source IDs are used only internally to link rows,
// then replaced by snapshot-local references; no original IDs are exported.
function buildSnapshot(data, schemaVersion) {
  const courses = count(data.courses, LIMITS.courses, "Materiile");
  const entries = count(data.entries, LIMITS.entries, "Activitățile");
  const rules = count(data.rules, LIMITS.rules, "Regulile de prezență");
  if (!courses.length) throw invalid("Nu există materii selectate.");
  const custom = courses.some(c => c.grading_policy != null);
  const version = schemaVersion ?? (custom ? 2 : 1);
  if (![1,2].includes(version) || (version===1 && custom)) throw invalid("Versiune de distribuire nevalidă.");
  const refs = new Map(courses.map((c,i) => [c.id, "c" + (i+1)]));
  if (refs.size !== courses.length) throw invalid("Materii duplicate.");
  const allowedRules = new Map(courses.map(c => [c.id, []]));
  for (const r of rules) {
    if (!refs.has(r.course_id)) throw invalid("Regulă fără materie.");
    const activityType = type(r.activity_type);
    const totalSessions = r.total_sessions, minPresent = r.min_present;
    if ((totalSessions !== null && (!Number.isInteger(totalSessions) || totalSessions < 1 || totalSessions > 2147483647)) ||
        (minPresent !== null && (!Number.isInteger(minPresent) || minPresent < 0 || minPresent > 2147483647)) ||
        (totalSessions !== null && minPresent !== null && minPresent > totalSessions) ||
        (r.required_for_exam === true && minPresent === null) ||
        typeof r.recovery_allowed !== "boolean" || typeof r.required_for_exam !== "boolean") {
      throw invalid("Condiție de prezență nevalidă.");
    }
    const items = allowedRules.get(r.course_id);
    if (items.some(item => item.activityType === activityType)) throw invalid("Reguli de prezență duplicate.");
    items.push({ activityType, totalSessions, minPresent, recoveryAllowed:r.recovery_allowed, requiredForExam:r.required_for_exam });
  }
  const cleanCourses = courses.map(c => {
    const raw = count(c.grading_categories, LIMITS.categories, "Categoriile de notare");
    const hasPolicy = c.grading_policy != null;
    const ids = new Set();
    const categories = raw.map((g,i) => {
      if (!g || typeof g !== "object" || Array.isArray(g)) throw invalid("Categorie de notare nevalidă.");
      if (hasPolicy && (typeof g.id !== "string" || !g.id || ids.has(g.id))) throw invalid("Referință de categorie nevalidă.");
      ids.add(g.id);
      const weight = g.weight;
      if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0 || (!hasPolicy && weight===0) || weight > 100) throw invalid("Pondere de notare nevalidă.");
      return { ...(version===2?{ref:"g"+(i+1)}:{}), name:text(g.name,160,"Categoria",true),weight };
    });
    let gradingPolicy = null;
    if (hasPolicy) {
      try {
        const source = raw.map((g,i)=>({id:g.id,name:categories[i].name,weight:categories[i].weight}));
        const policy = normalizePolicy(c.grading_policy,source);
        checkCategoryWeights(source,policy);
        gradingPolicy = remapGradingPolicy(policy,source,categories.map(g=>({id:g.ref,name:g.name,weight:g.weight})));
      } catch {
        throw new ShareError(400,"invalid_grading_share","Verifică sistemul de evaluare înainte de a distribui materia.");
      }
    } else if (categories.reduce((sum,g) => sum + g.weight,0) > 100.00000001) throw invalid("Ponderile depășesc 100%.");
    return { ref:refs.get(c.id), name:text(c.name,200,"Materia",true), professor:text(c.professor,200,"Profesorul"),
      color:color(c.color), period:text(c.period,120,"Perioada") || null,
      gradingCategories:categories, ...(version===2?{gradingPolicy}:{}), attendanceRules:allowedRules.get(c.id) };
  });
  const cleanEntries = entries.map(e => {
    const courseRef = refs.get(e.course_id);
    if (!courseRef || !Number.isInteger(e.day) || e.day < 0 || e.day > 6) throw invalid("Activitate fără materie sau zi nevalidă.");
    const startTime = time(e.start_time), endTime = time(e.end_time);
    if (endTime <= startTime) throw invalid("Interval orar nevalid.");
    return { courseRef, title:text(e.title,200,"Activitatea"), day:e.day, startTime,endTime,
      room:text(e.room,160,"Sala"), type:type(e.type), parity:parity(e.parity), color:color(e.color) };
  });
  const anchor = date(data.anchorDate);
  const weekParity = anchor && ["odd","even"].includes(data.anchorParity)
    ? { anchorDate:anchor, anchorParity:data.anchorParity } : null;
  const snapshot = { ...(version===2?{schemaVersion:2}:{}), courses:cleanCourses, entries:cleanEntries, weekParity };
  if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > LIMITS.bytes) throw invalid("Configurația este prea mare.");
  return snapshot;
}

// Rebuild the public representation at read time, even if stored JSON contains
// unexpected fields. Never return the raw snapshot from PostgreSQL.
function sanitizeStoredSnapshot(snapshot, version=1) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw invalid("Configurație nevalidă.");
  if (![1,2].includes(version) || (version===2?snapshot.schemaVersion!==2:snapshot.schemaVersion!=null && snapshot.schemaVersion!==1))
    throw invalid("Versiune de distribuire nevalidă.");
  const courses = count(snapshot.courses,LIMITS.courses,"Materiile");
  const entries = count(snapshot.entries,LIMITS.entries,"Activitățile");
  const rawCourses = courses.map(c => {
    if (!c || typeof c !== "object" || !/^c[1-9][0-9]*$/.test(c.ref || "")) throw invalid("Referință de materie nevalidă.");
    const rawCategories=count(c.gradingCategories,LIMITS.categories,"Categoriile de notare");
    if (version===1 && c.gradingPolicy!=null) throw invalid("Versiune de distribuire nevalidă.");
    const seen=new Set();
    const categories=rawCategories.map(g=>{
      if(!g || typeof g!=="object" || Array.isArray(g)) throw invalid("Categorie nevalidă.");
      if(version===2 && (typeof g.ref!=="string" || !/^g[1-9][0-9]*$/.test(g.ref) || seen.has(g.ref))) throw invalid("Referință de categorie nevalidă.");
      seen.add(g.ref);
      return {id:g.ref,name:g.name,weight:g.weight};
    });
    if(version===2 && !Object.hasOwn(c,"gradingPolicy")) throw invalid("Configurație de evaluare absentă.");
    return { id:c.ref,name:c.name,professor:c.professor,color:c.color,period:c.period,
      grading_categories:categories,grading_policy:version===2?c.gradingPolicy:null };
  });
  const rawRules = [];
  for (const c of courses) {
    for (const r of count(c.attendanceRules,LIMITS.rules,"Regulile de prezență")) {
      if (rawRules.length >= LIMITS.rules) throw invalid("Prea multe reguli.");
      rawRules.push({ course_id:c.ref,activity_type:r.activityType,total_sessions:r.totalSessions,
        min_present:r.minPresent,recovery_allowed:r.recoveryAllowed,required_for_exam:r.requiredForExam });
    }
  }
  const rawEntries = entries.map(e => ({ course_id:e.courseRef,title:e.title,day:e.day,
    start_time:e.startTime,end_time:e.endTime,room:e.room,type:e.type,parity:e.parity,color:e.color }));
  return buildSnapshot({courses:rawCourses,entries:rawEntries,rules:rawRules,
    anchorDate:snapshot.weekParity?.anchorDate,anchorParity:snapshot.weekParity?.anchorParity},version);
}

function publicShare(row) {
  return { id:row.id, label:row.label, schemaVersion:row.schema_version, createdAt:row.created_at,
    expiresAt:row.expires_at, revokedAt:row.revoked_at, status:row.revoked_at ? "revoked" : row.expired ? "expired" : "active",
    courseCount:Number(row.course_count), entryCount:Number(row.entry_count) };
}

function createScheduleSharing(pool) {
  const metadata = `id, label, schema_version, created_at, expires_at, revoked_at,
    (expires_at <= NOW()) AS expired,
    jsonb_array_length(snapshot->'courses') AS course_count,
    jsonb_array_length(snapshot->'entries') AS entry_count`;

  async function createShare(userId, body) {
    const { courseIds, label } = normalizeCreate(body);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Lock the owner row to serialize create requests for this account.
      const owner = (await client.query(
        `SELECT week_parity_anchor_date, week_parity_anchor FROM public.users WHERE id=$1 FOR UPDATE`, [userId]
      )).rows[0];
      if (!owner) throw new ShareError(401,"not_authenticated","Neautentificat.");
      const totals = (await client.query(
        `SELECT COUNT(*) FILTER (WHERE revoked_at IS NULL AND expires_at > NOW())::int AS active,
                COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS daily
           FROM public.schedule_shares WHERE owner_user_id=$1`, [userId]
      )).rows[0];
      if (totals.active >= LIMITS.active || totals.daily >= LIMITS.daily)
        throw new ShareError(429,"share_limit","Ai atins limita distribuirilor. Revocă un cod activ sau încearcă mai târziu.");

      // One SQL statement for a consistent snapshot; select only configuration columns.
      const source = (await client.query(
        `SELECT
          COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM
            (SELECT id,name,professor,color,period,grading_categories,grading_policy
             FROM public.courses WHERE user_id=$1 AND id=ANY($2::text[]) LIMIT 101) c),'[]'::jsonb) AS courses,
          COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.day,e.start_time,e.id) FROM
            (SELECT id,course_id,title,day,start_time,end_time,room,type,parity,color
             FROM public.schedule_entries WHERE user_id=$1 AND course_id=ANY($2::text[]) LIMIT 501) e),'[]'::jsonb) AS entries,
          COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.course_id,r.activity_type) FROM
            (SELECT course_id,activity_type,total_sessions,min_present,recovery_allowed,required_for_exam
             FROM public.attendance_rules WHERE user_id=$1 AND course_id=ANY($2::text[]) LIMIT 501) r),'[]'::jsonb) AS rules`,
        [userId,courseIds]
      )).rows[0];
      if (source.courses.length !== courseIds.length)
        throw new ShareError(404,"share_course_not_found","Una dintre materiile selectate nu este disponibilă.");
      const snapshot = buildSnapshot({ ...source, anchorDate:owner.week_parity_anchor_date, anchorParity:owner.week_parity_anchor });
      // Unique constraint plus ON CONFLICT allows retry without aborting the transaction.
      for (let attempt=0; attempt<4; attempt++) {
        const code = generateShareCode();
        const result = await client.query(
          `INSERT INTO public.schedule_shares (id,owner_user_id,code_hash,label,snapshot,schema_version)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT (code_hash) DO NOTHING RETURNING ${metadata}`,
          [randomUUID(),userId,hashShareCode(code),label,JSON.stringify(snapshot),snapshot.schemaVersion||1]
        );
        if (result.rows.length) {
          await client.query("COMMIT");
          return { share:publicShare(result.rows[0]), code };
        }
      }
      throw new ShareError(503,"share_code_unavailable","Nu s-a putut genera codul. Încearcă din nou.");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      throw error;
    } finally { client.release(); }
  }

  async function listShares(userId) {
    const { rows } = await pool.query(
      `SELECT ${metadata} FROM public.schedule_shares WHERE owner_user_id=$1 ORDER BY created_at DESC LIMIT 100`, [userId]
    );
    return rows.map(publicShare);
  }

  async function revokeShare(userId, shareId) {
    if (typeof shareId !== "string" || !UUID.test(shareId))
      throw new ShareError(404,"share_not_found","Distribuire inexistentă.");
    const { rows } = await pool.query(
      `UPDATE public.schedule_shares SET revoked_at=COALESCE(revoked_at,NOW())
        WHERE id=$1 AND owner_user_id=$2 RETURNING ${metadata}`, [shareId,userId]
    );
    if (!rows.length) throw new ShareError(404,"share_not_found","Distribuire inexistentă.");
    return publicShare(rows[0]);
  }
  // Atomic per-account fixed window, persisted across process restarts.
  // This is also reusable by the future import endpoint.
  async function consumeLookupAttempt(userId) {
    const { rows } = await pool.query(
      `INSERT INTO public.schedule_share_lookup_limits (user_id,window_started_at,attempts)
       VALUES ($1,NOW(),1)
       ON CONFLICT (user_id) DO UPDATE SET
         window_started_at=CASE WHEN schedule_share_lookup_limits.window_started_at <= NOW() - INTERVAL '15 minutes'
           THEN NOW() ELSE schedule_share_lookup_limits.window_started_at END,
         attempts=CASE WHEN schedule_share_lookup_limits.window_started_at <= NOW() - INTERVAL '15 minutes'
           THEN 1 ELSE LEAST(schedule_share_lookup_limits.attempts+1,21) END
       RETURNING attempts,
         GREATEST(1,CEIL(EXTRACT(EPOCH FROM (window_started_at+INTERVAL '15 minutes'-NOW()))))::int AS retry_after`, [userId]
    );
    if (!rows.length) throw new Error("Missing lookup limit");
    if (Number(rows[0].attempts)>20) {
      const error = new ShareError(429,"share_lookup_limit","Prea multe încercări. Încearcă mai târziu.");
      error.retryAfter = Number(rows[0].retry_after);
      throw error;
    }
  }

  async function previewShare(userId, body) {
    await consumeLookupAttempt(userId);
    const unavailable = () => new ShareError(404,"share_unavailable","Codul nu este disponibil sau a expirat.");
    const code = normalizeShareCode(body?.code);
    if (!code) throw unavailable();
    const { rows } = await pool.query(
      `SELECT ${metadata}, snapshot FROM public.schedule_shares
       WHERE code_hash=$1 AND revoked_at IS NULL AND expires_at>NOW() LIMIT 1`, [hashShareCode(code)]
    );
    if (!rows.length) throw unavailable();
    const row = rows[0];
    if (![1,2].includes(row.schema_version)) throw new ShareError(409,"unsupported_share_version","Această versiune a distribuirii nu este compatibilă.");
    let snapshot;
    try { snapshot = sanitizeStoredSnapshot(row.snapshot,row.schema_version); }
    catch { throw new ShareError(409,"invalid_share_snapshot","Configurația distribuită nu este validă."); }
    // No target courses, schedule or settings are written by preview.
    return { share:publicShare(row), snapshot };
  }

  async function planShare(userId, body) {
    try {
      const options = importPlanner.normalizeOptions(body?.options);
      const { share, snapshot } = await previewShare(userId, body);
      const recipient = await importPlanner.readRecipient(pool,userId);
      const plan = importPlanner.buildImportPlan(snapshot,recipient,options);
      return { share, plan, planFingerprint:importPlanner.fingerprint(userId,share.id,plan) };
    } catch (error) {
      if (error instanceof importPlanner.PlanError)
        throw new ShareError(error.status,error.code,error.message);
      throw error;
    }
  }

  const executeImport = createImportExecutor({pool,normalizeShareCode,hashShareCode,sanitizeStoredSnapshot,consumeLookupAttempt});
  async function importShare(userId, body) {
    try { return await executeImport(userId, body); }
    catch (error) {
      if (error instanceof ImportError || error instanceof importPlanner.PlanError)
        throw new ShareError(error.status,error.code,error.message);
      throw error;
    }
  }

  return { createShare, listShares, revokeShare, previewShare, consumeLookupAttempt, planShare, importShare };
}

function attachScheduleSharingRoutes(router, service) {
  function handler(fn) {
    return async (req,res) => {
      res.set("Cache-Control","no-store");
      if (!req.userId) return res.status(401).json({error:"Neautentificat.",code:"not_authenticated"});
      try { await fn(req,res); }
      catch (error) {
        if (error instanceof ShareError) {
          if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
          return res.status(error.status).json({error:error.message,code:error.code});
        }
        // Do not log request content, codes, snapshot or DB error details.
        console.error("Schedule sharing operation failed:", error?.code || error?.name || "unknown");
        res.status(500).json({error:"Operațiunea nu a putut fi finalizată.",code:"share_internal_error"});
      }
    };
  }
  router.post("/schedule/shares", handler(async (req,res) => {
    const result = await service.createShare(req.userId,req.body);
    res.status(201).json({ok:true,...result});
  }));
  router.get("/schedule/shares", handler(async (req,res) => {
    res.json({ok:true,shares:await service.listShares(req.userId)});
  }));
  router.post("/schedule/shares/preview", handler(async (req,res) => {
    const result = await service.previewShare(req.userId,req.body);
    res.json({ok:true,...result});
  }));
  router.post("/schedule/shares/plan", handler(async (req,res) => {
    res.json({ok:true,...await service.planShare(req.userId,req.body)});
  }));
  router.post("/schedule/shares/import", handler(async (req,res) => {
    res.json({ok:true,...await service.importShare(req.userId,req.body)});
  }));
  router.delete("/schedule/shares/:shareId", handler(async (req,res) => {
    res.json({ok:true,share:await service.revokeShare(req.userId,req.params.shareId)});
  }));
}

module.exports = { createScheduleSharing, attachScheduleSharingRoutes, generateShareCode, normalizeShareCode, hashShareCode, buildSnapshot, sanitizeStoredSnapshot, normalizeCreate, ShareError };
