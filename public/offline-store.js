/* Orbivyx 32.1 — private, explicitly enabled, read-only local snapshots.
   No authentication tokens in IndexedDB and no private Cache Storage entries. */
(function (root, factory) {
  "use strict";
  const store = factory();
  if (typeof module === "object" && module.exports) module.exports = store;
  else root.OrbivyxOfflineStore = store;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const SCHEMA = 1, DB = "orbivyx-offline", STORE = "snapshots", ID = "active";
  const MAX_AGE = 7 * 24 * 60 * 60 * 1000, MAX_BYTES = 8 * 1024 * 1024;
  const CONSENT = "orbivyx.offline.enabled.v1", DEVICE_PREF = "orbivyx.offline.device-mode.v1";
  // Called only after the server has authenticated this exact token and account.
  // A persistent device preference wins over the default, including new logins.
  function enableDefault(ident, storage) {
    if (!ident?.fingerprint || ident.expiry <= Date.now()) return false;
    try {
      if (storage.getItem(DEVICE_PREF) === "off") {
        storage.removeItem(CONSENT);
        return false;
      }
      if (storage.getItem(CONSENT) !== ident.fingerprint)
        storage.setItem(CONSENT, ident.fingerprint);
      return storage.getItem(CONSENT) === ident.fingerprint;
    } catch { return false; }
  }
  const text = value => typeof value === "string" ? value : "";
  const number = value => value !== null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  const fields = (row, keys) => Object.fromEntries(keys.map(k => [k, text(row[k])]));
  function identityClaims(token, now = Date.now()) {
    if (typeof token !== "string" || token.length > 8192) return null;
    try {
      const parts = token.split(".");
      if (parts.length !== 3 || !parts[2]) return null;
      const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))));
      if (typeof claims.userId !== "string" || !claims.userId ||
          !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now) return null;
      return { userId: claims.userId, expiry: claims.exp * 1000 };
    } catch { return null; }
  }
  async function fingerprint(token) {
    if (typeof token !== "string" || !token || !globalThis.crypto?.subtle) return null;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }
  async function identity(token, verifiedUserId, now = Date.now()) {
    const claims = identityClaims(token, now);
    if (!claims || (verifiedUserId != null && verifiedUserId !== claims.userId) || !globalThis.crypto?.subtle) return null;
    return { ...claims, fingerprint: await fingerprint(token) };
  }
  function rows(value, owner, mapper) {
    if (!Array.isArray(value) || value.length > 25000) throw new Error("Invalid snapshot list");
    return value.map(row => {
      if (!row || typeof row !== "object" || typeof row.id !== "string" || !row.id ||
          (row.user_id != null && row.user_id !== owner)) throw new Error("Invalid snapshot row");
      return mapper(row);
    });
  }
  function projectPolicy(p){
    if(p===null||p===undefined)return null;
    if(typeof p!=="object"||p.version!==1||!["weighted","average","points"].includes(p.mode)||
      !Array.isArray(p.minimums)||!Array.isArray(p.bonus?.categoryIds))return {version:0};
    return {version:1,mode:p.mode,scaleMax:number(p.scaleMax),pointsTarget:number(p.pointsTarget),passMark:number(p.passMark),
      minimums:p.minimums.slice(0,100).map(m=>({categoryId:text(m?.categoryId),minPercent:number(m?.minPercent)})),
      bonus:{categoryIds:p.bonus.categoryIds.slice(0,100).map(text),maxExtra:number(p.bonus.maxExtra)}};
  }
  function createSnapshot(ident, user, data, now = Date.now()) {
    if (!ident || ident.userId !== user?.id || ident.expiry <= now) throw new Error("Invalid snapshot owner");
    const courses = rows(data.courses, user.id, c => ({
      ...fields(c, ["id", "name", "professor", "period", "color"]),
      categories: rows(c.gradingCategories || [], user.id, cat => ({...fields(cat, ["id", "name"]),weight:number(cat.weight)})),
      gradingPolicy:projectPolicy(c.gradingPolicy),
      grades: rows(c.grades || [], user.id, g => ({
        ...fields(g, ["id", "categoryId", "label"]),addedAt:text(g.addedAt||g.added_at||g.addedat)||null,
        value: number(g.value), maxValue: number(g.maxValue) ?? 10
      }))
    }));
    const notes = rows(data.notes, user.id, n => fields(n, ["id", "course_id", "title", "content", "updated_at"]));
    const tasks = rows(data.tasks, user.id, t => fields(t, ["id", "course_id", "title", "type", "due", "status"]));
    const schedule = rows(data.scheduleEntries, user.id, e => ({
      ...fields(e, ["id", "course_id", "title", "startTime", "endTime", "room", "type", "parity"]),
      day: number(e.day)
    }));
    const attendance = rows(data.sessions, user.id, s => fields(s, [
      "id", "courseId", "activityType", "sessionDate", "startTime", "endTime", "title", "status", "recoveryDate"
    ]));
    const campus=typeof module==="object"&&module.exports?require("./offline-campus-model"):globalThis.OrbivyxOfflineCampusModel;
    let campusData={};
    if(campus&&Array.isArray(data.rules))try{campusData={
      schedule:campus.scheduleValue(data.scheduleEntries),
      attendance:data.sessions.map(campus.attendanceValue),
      rules:rows(data.rules,user.id,r=>({id:r.id,courseId:text(r.courseId),activityType:text(r.activityType),totalSessions:number(r.totalSessions),minPresent:number(r.minPresent),recoveryAllowed:!!r.recoveryAllowed,requiredForExam:!!r.requiredForExam})),
      campusReady:true
    };}catch{/* Preserve the original read-only copy if legacy rows cannot be edited safely. */}
    const record = {
      id: ID, schema: SCHEMA, fingerprint: ident.fingerprint, owner: ident.userId,
      savedAt: now, expiresAt: Math.min(ident.expiry, now + MAX_AGE),
      user: { name: text(user.name), language: user.language === "en" ? "en" : "ro" },
      data: { courses, notes, tasks, schedule, attendance, ...campusData }
    };
    if (new TextEncoder().encode(JSON.stringify(record)).length > MAX_BYTES) throw new Error("Snapshot too large");
    return record;
  }
  function valid(record, ident, now = Date.now()) {
    return !!(record && ident && record.id === ID && record.schema === SCHEMA &&
      record.fingerprint === ident.fingerprint && record.owner === ident.userId &&
      Number.isFinite(record.savedAt) && record.savedAt <= now &&
      Number.isFinite(record.expiresAt) && record.expiresAt > now &&
      record.expiresAt <= Math.min(ident.expiry, record.savedAt + MAX_AGE) &&
      record.user && record.data &&
      ["courses", "notes", "tasks", "schedule", "attendance"].every(k => Array.isArray(record.data[k])));
  }
  // Request transaction success is not a durable save until oncomplete fires.
  async function transaction(mode, action) {
    if (!globalThis.indexedDB) throw new Error("IndexedDB unavailable");
    const database = await new Promise((resolve, reject) => {
      let finished = false;
      const request = indexedDB.open(DB, 1);
      const fail = () => { if (!finished) { finished = true; reject(request.error || new Error("Offline storage unavailable")); } };
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
      };
      request.onerror = fail;
      request.onblocked = () => { if (!finished) { finished = true; reject(new Error("Offline storage blocked")); } };
      request.onsuccess = () => {
        if (finished) { request.result.close(); return; }
        finished = true;
        resolve(request.result);
      };
    });
    try {
      return await new Promise((resolve, reject) => {
        let tx;
        try { tx = mode === "readwrite" ? database.transaction(STORE, mode, { durability: "strict" }) : database.transaction(STORE, mode); }
        catch (error) {
          if (mode !== "readwrite" || !(error instanceof TypeError)) throw error;
          tx = database.transaction(STORE, mode);
        }
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error("Offline transaction failed"));
        try {
          action(tx.objectStore(STORE), value => { result = value; }, tx);
        } catch (error) {
          try { tx.abort(); } catch {}
          reject(error);
        }
      });
    } finally { database.close(); }
  }
  const read = () => transaction("readonly", (store, done) => {
    const req = store.get(ID);
    req.onsuccess = () => done(req.result || null);
  });
  // Do not replace a more recent confirmed mutation with a full refresh
  // that started earlier in a different tab.
  const write = (record, stillCurrent = () => true, startedAt = record.savedAt) => transaction("readwrite", (store, done, tx) => {
    const req=store.get(ID);
    req.onsuccess=()=>{
      try{
        const prior=req.result;
        if(!stillCurrent()||(prior?.fingerprint===record.fingerprint&&
          ((prior.savedAt||0)>startedAt||(prior.modifiedAt!=null&&prior.modifiedAt>=startedAt)))){done(false);return;}
        store.put(record);done(true);
      }catch{tx.abort();}
    };
  });
  // Keep the last complete snapshot up to date for confirmed note/task writes.
  // Never extend its overall age or add tokens; other lists may still be old.
  const patchRow=(ident,kind,id,row,stillCurrent=()=>true,courseId)=>transaction("readwrite",(store,done,tx)=>{
    const req=store.get(ID);
    req.onsuccess=()=>{
      try{
        const record=req.result;
        if(!stillCurrent()||!valid(record,ident)){done(false);return;}
        if(!["note","task","grade","schedule","attendance"].includes(kind)||typeof id!=="string"||
          (row&&(row.id!==id||(row.user_id!=null?row.user_id!==ident.userId:kind!=="attendance")||(kind==="grade"&&row.course_id!==courseId))))throw Error("Invalid confirmed row");
        if(["schedule","attendance"].includes(kind)){
          if(!record.data.campusReady){done(false);return;}
          const campus=typeof module==="object"&&module.exports?require("./offline-campus-model"):globalThis.OrbivyxOfflineCampusModel;
          if(kind==="schedule"){
            if(!row||!Array.isArray(row.entries))throw Error("Invalid schedule");
            record.data.schedule=campus.scheduleValue(row.entries);
          }else{
            const list=record.data.attendance,idx=list.findIndex(x=>x.id===id);
            if(idx>=0)list.splice(idx,1);
            if(row)list.push(campus.attendanceValue(row));
          }
          if(new TextEncoder().encode(JSON.stringify(record)).length>MAX_BYTES)throw Error("Snapshot too large");
          record.modifiedAt=Math.max(Date.now(),record.modifiedAt||0);
          store.put(record);done(true);return;
        }
        const list=kind==="grade"?record.data.courses.find(c=>c.id===courseId)?.grades:record.data[kind==="note"?"notes":"tasks"];
        if(!list){done(false);return;}
        const idx=list.findIndex(x=>x.id===id);
        if(row){
          const clean=kind==="grade"?{...fields(row,["id","categoryId","label"]),addedAt:text(row.addedAt)||null,value:number(row.value),maxValue:number(row.maxValue)??10}
            :fields(row,kind==="note"?["id","course_id","title","content","updated_at"]:["id","course_id","title","type","due","status"]);
          if(idx<0)list.push(clean);else list[idx]=clean;
        }else if(idx>=0)list.splice(idx,1);
        if(new TextEncoder().encode(JSON.stringify(record)).length>MAX_BYTES)throw Error("Snapshot too large");
        record.modifiedAt=Math.max(Date.now(),record.modifiedAt||0);
        store.put(record);done(true);
      }catch{tx.abort();}
    };
  });
  // Conditional deletion prevents a delayed logout from removing a newer account's copy.
  const remove = (predicate = () => true) => transaction("readwrite", (store, done) => {
    const req = store.get(ID);
    req.onsuccess = () => {
      if (req.result && predicate(req.result)) store.delete(ID);
      done(true);
    };
  });
  function unavailable(error) {
    // Do not recover from permission errors, invalid JSON or unexpected server data.
    return error?.offlineNetwork === true || [502, 503, 504].includes(error?.status);
  }
  return Object.freeze({ identity, identityClaims, fingerprint, createSnapshot, valid, read, write, patchRow, remove, unavailable, enableDefault, CONSENT, DEVICE_PREF, MAX_AGE });
});
