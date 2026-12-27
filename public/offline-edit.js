/* Orbivyx 32.2 — non-blocking connection indicator and existing-note/task outbox. */
(()=>{
  "use strict";
  const q=window.OrbivyxOutbox,store=window.OrbivyxOfflineStore;
  const $=id=>document.getElementById(id);
  const tr=(ro,en)=>document.documentElement.lang==="en"?en:ro;
  const read=k=>{try{return localStorage.getItem(k);}catch{return null;}};
  const gradeWriting=new Map();
  let session=null,seq=0,timer=null,syncTimer=null,expiryTimer=null,step=0,busy=null,writing=0,pending=[],storageError=false,queueError=false;
  const current=s=>!!s&&s===session&&read("studyapp_token")===s.token;
  const enabled=s=>current(s)&&s.ident&&s.ident.expiry>Date.now()&&
    read("orbivyx.offline.device-mode.v1")!=="off"&&read("orbivyx.offline.enabled.v1")===s.ident.fingerprint;
  const offline=()=>!!session&&(!session.online||!navigator.onLine);
  const bridge=()=>window.OrbivyxOfflineBridge;
  // Same-origin tabs receive only an invalidation, never account IDs or data.
  let channel=null,externalTimer=null;
  try {if(typeof BroadcastChannel==="function")channel=new BroadcastChannel("orbivyx-offline-change-v1");}catch{}
  const announce=()=>{try{channel?.postMessage({type:"queue-changed"});}catch{}};
  const knownConflicts=new Set(["offline_conflict","offline_missing","offline_course_missing","offline_id_collision",
    "offline_category_missing","offline_grade_rule","offline_grade_limit","offline_schedule_duplicate","offline_schedule_history",
    "offline_schedule_changed","offline_attendance_duplicate","offline_recovery_rule"]);
  function validServerRow(r,row,s){
    try{
      if(!gradeMatches(r,row,s))return false;
      if(r.kind==="schedule"||r.kind==="attendance"){q.value(r.kind,row);return true;}
      if(r.kind==="note")return typeof row.title==="string"&&typeof row.content==="string"&&Number.isFinite(Date.parse(row.updated_at));
      if(r.kind==="task")return ["todo","done"].includes(row.status)&&typeof row.title==="string"&&typeof row.due==="string";
      if(r.kind==="grade")return typeof row.categoryId==="string"&&Number.isFinite(Number(row.value))&&Number.isFinite(Number(row.maxValue));
      return false;
    }catch{return false;}
  }
  function responseMatches(r,a,row){
    try{
      if(!validServerRow(r,row,session)||!q.equal(r.kind,row,a.desired))return false;
      if(r.kind==="task"&&a.operation==="create"){
        const d=a.desired;
        if(row.title!==d.title||(row.course_id||null)!==(d.course_id||null)||row.type!==d.type||row.due!==d.due)return false;
      }
      return true;
    }catch{return false;}
  }
  function queueInvalidation(){
    if(externalTimer!==null||!current(session)||document.hidden)return;
    const s=session;
    externalTimer=setTimeout(async()=>{
      externalTimer=null;
      if(!current(s)||s.cold||!enabled(s)||document.hidden)return;
      // Do not race a write, sync or active conflict review in this tab.
      if(writing||busy||s.locking||$("offline-conflict-dialog")?.open){queueInvalidation();return;}
      try{
        const before=pending.slice(), records=await refreshList(s);
        if(!enabled(s))return;
        if(!s.ready){await recover(s);return;}
        const original=new Map(before.map(r=>[r.key,JSON.stringify(r)]));
        for(const r of records)if(original.get(r.key)!==JSON.stringify(r))bridge()?.overlay(r);
        if(before.some(r=>!records.some(x=>x.key===r.key))){
          // This tab may still show an old optimistic value. Never silently
          // overwrite a form or reload; allow an explicit refresh instead.
          s.externalRefresh=true;
        }
        if(records.length)s.hadOutage=true;
        paint();kick();
      }catch{paint();}
    },500);
  }
  if(channel)channel.onmessage=e=>{if(e.data?.type==="queue-changed")queueInvalidation();};
  async function withSyncLock(s,work){
    // Web Locks serializes network replay and conflict resolution across tabs.
    // On browsers without this API, stable attempt IDs and checked acknowledgements
    // remain the fallback; no local-storage spinlock can be made atomic.
    if(!navigator.locks?.request)return work();
    let entered=false;
    try{return await navigator.locks.request("orbivyx-sync:"+s.owner,{ifAvailable:true},async lock=>{
      if(!lock)return false;entered=true;return work();
    });}
    catch(error){if(!entered&&(error?.name==="NotSupportedError"||error instanceof TypeError))return work();throw error;}
  }
  function paint(){
    const s=session,bar=$("offline-sync-bar");
    if(!bar)return;
    const conflicts=pending.filter(r=>r.conflict).length;
    bar.hidden=!s||s.cold||(!offline()&&!conflicts&&!storageError&&!queueError&&!s.externalRefresh&&!pending.length);
    bar.dataset.state=storageError||queueError||conflicts?"attention":offline()?"waiting":"sync";
    const text=queueError?tr("Nu am putut citi modificările locale. Reîncearcă; nu au fost șterse.","Could not read local changes. Retry; nothing was deleted."):
      !enabled(s)&&pending.length?tr("Modificări păstrate local · activează salvarea automată pentru sincronizare","Changes kept locally · enable automatic saving to sync"):
      storageError?tr("Salvarea locală a eșuat. Păstrează pagina deschisă.","Local save failed. Keep this page open."):
      conflicts?tr("Modificări care necesită verificare","Changes need review"):
      s?.externalRefresh&&!pending.length?tr("Altă filă a actualizat datele. Reîncarcă atunci când ai terminat editarea.","Another tab updated data. Reload when you finish editing."):
      s?.migrationRequired?tr("Actualizare server necesară · modificări păstrate local","Server update required · changes kept locally"):
      offline()?(!enabled(s)||!s.ready
        ?tr("Se restabilește conexiunea · salvarea locală indisponibilă","Reconnecting · local saving unavailable")
        :tr("Se restabilește conexiunea la server…","Reconnecting to server…")):
      tr("Se sincronizează modificările…","Syncing changes…");
    $("offline-sync-message").textContent=text;
    $("offline-sync-count").textContent=pending.length?tr(pending.length+" în așteptare",pending.length+" pending"):"";
    $("offline-sync-retry").textContent=s?.externalRefresh&&!pending.length?tr("Reîncarcă","Reload"):tr("Reîncearcă","Retry");
    $("offline-sync-retry").disabled=!!busy||(!navigator.onLine&&!storageError&&!queueError);
    $("offline-sync-review").hidden=!conflicts;
    $("offline-sync-review").textContent=tr("Verifică","Review");
  }
  async function refreshList(s){
    try {
      const records=await q.list(s.owner);
      if(current(s)){pending=records;queueError=false;paint();}
      return records;
    } catch (error) {
      if(current(s)){queueError=true;s.ready=false;paint();}
      throw error;
    }
  }
  // A transient IndexedDB failure must not permanently disable local edits.
  async function recover(s) {
    if(!current(s)||!s.ident)return false;
    try {
      const records=await refreshList(s);
      if(!current(s))return false;
      const wasReady=s.ready;s.ready=true;
      if(records.length)s.hadOutage=true;
      if(!wasReady&&!s.cold&&enabled(s))for(const r of records)bridge()?.overlay(r);
      paint();return true;
    } catch {return false;}
  }
  function detach(){
    ++seq;clearTimeout(timer);clearTimeout(syncTimer);clearTimeout(expiryTimer);clearTimeout(externalTimer);timer=syncTimer=expiryTimer=externalTimer=null;
    session?.controller?.abort();session=null;pending=[];storageError=false;queueError=false;busy=null;step=0;
    const d=$("offline-conflict-dialog");if(d?.open)d.close();
    paint();
  }
  async function attach(token,owner,online=true,cold=false){
    detach();const sequence=seq;
    const s={token,owner,online,cold,ident:null,ready:false,hadOutage:!online,syncFailures:0,externalRefresh:false,locking:false};session=s;paint();
    try{
      const ident=await store.identity(token,owner);
      if(!current(s)||sequence!==seq)return false;
      s.ident=ident;
      if(!ident)return false;
      // Default-on only after online authentication. Never establish permission
      // from unverified JWT claims during a cold offline launch.
      if(online&&!cold)store.enableDefault(ident,localStorage);
      function checkExpiry(){
        if(!current(s))return;
        if(s.ident.expiry<=Date.now()){deny(s);return;}
        expiryTimer=setTimeout(checkExpiry,Math.min(2147480000,s.ident.expiry-Date.now()+10));
      }
      checkExpiry();
      await recover(s);
    }catch{if(current(s)&&enabled(s))queueError=true;}
    if(!current(s))return false;
    paint();if(online&&!cold)kick();else retryLater();
    return true;
  }
  function retryLater(){
    clearTimeout(timer);timer=null;
    if(!session||document.hidden||!navigator.onLine)return;
    const ms=[15000,30000,60000][Math.min(Math.max(step,(session.syncFailures||0)-1),2)];
    timer=setTimeout(()=>{timer=null;step++;void reconnect();},ms);
  }
  function disconnect(){
    const s=session;if(!current(s))return;
    s.hadOutage=true;
    if(s.online){s.online=false;step=0;clearTimeout(syncTimer);syncTimer=null;}
    paint();if(!timer&&!busy)retryLater();
  }
  function kick(delay=600){
    if(!enabled(session)||!session?.online||session.cold||document.hidden||!navigator.onLine||busy||(session.ready&&!pending.some(r=>!r.conflict))){
      clearTimeout(syncTimer);syncTimer=null;return;
    }
    // Throttle instead of perpetually debouncing while the user is typing.
    // Reconnect (delay=0) can still move a scheduled sync forward.
    if(syncTimer!==null&&delay>0)return;
    clearTimeout(syncTimer);
    syncTimer=setTimeout(()=>{syncTimer=null;void sync();},delay);
  }
  async function fetchJSON(s,url,options={}){
    const controller=new AbortController();s.controller=controller;
    const timeout=setTimeout(()=>controller.abort(),8000);
    try{
      const res=await fetch(url,{...options,headers:{Authorization:"Bearer "+s.token,"Content-Type":"application/json"},cache:"no-store",signal:controller.signal});
      let data;try{data=await res.json();}catch{data=null;}
      if(!data||typeof data!=="object")data={};
      return {status:res.status,ok:res.ok,data};
    }finally{clearTimeout(timeout);if(s.controller===controller)s.controller=null;}
  }
  function deny(s){
    if(!current(s))return;
    window.OrbivyxOffline?.revoke(s.token);
    if(typeof window.logout==="function")window.logout(true);
  }
  async function reconnect(){
    const s=session;if(!current(s)||busy||!navigator.onLine)return;
    clearTimeout(timer);timer=null;clearTimeout(syncTimer);syncTimer=null;
    const job={};busy=job;paint();
    try{
      const res=await fetchJSON(s,"/auth/me");
      if(!current(s))return;
      if(res.status===401||res.status===403){deny(s);return;}
      if(!res.ok)throw Error("Server unavailable");
      if(res.data.user?.id!==s.owner){deny(s);return;}
      if(s.cold){window.location.reload();return;}
      s.online=true;step=0;
      if(!s.ready)await recover(s);
      if(!current(s))return;
      window.OrbivyxOffline?.connected?.();
    }catch{if(current(s)){s.online=false;s.hadOutage=true;}}
    finally{if(busy===job)busy=null;if(current(s)){paint();if(s.online)kick(0);else retryLater();}}
  }
  async function save(kind,row,desired,token){
    const s=session;
    if(!current(s)||s.token!==token||!enabled(s)||!s.ready||s.cold)throw Error(tr("Accesul offline nu este pregătit.","Offline access is not ready."));
    if(kind==="note"&&(desired.title.length>512||desired.content.length>128000)){
      storageError=true;paint();
      throw Error(tr("Notița este prea lungă pentru salvarea locală.","The note is too long for offline saving."));
    }
    writing++;paint();
    try{
      const changed=await q.enqueue(s.owner,kind,row,desired);announce();
      if(!current(s))return;
      // Use the latest durable value after concurrent input events, not an earlier response.
      const records=await refreshList(s);
      if(!current(s))return;
      const latest=records.find(r=>r.kind===kind&&r.id===row.id);
      if(latest)bridge()?.overlay(latest);
      else bridge()?.apply(kind,{...row,...q.value(kind,desired)},null);
      storageError=false;kick();return changed;
    }catch(e){if(current(s))storageError=true;throw e;}
    finally{writing--;paint();}
  }
  function writable(token){
    const s=session;
    if(!current(s)||s.token!==token||!enabled(s)||!s.ready||s.cold)
      throw Error(tr("Salvarea locală nu este disponibilă.","Local saving is unavailable."));
    return s;
  }
  async function create(kind,data,token){
    const s=writable(token),id=Array.from(crypto.getRandomValues(new Uint8Array(9)),n=>n.toString(16).padStart(2,"0")).join("");
    const row=kind==="note"
      ?{id,user_id:s.owner,title:data?.title??"",content:data?.content??"",course_id:null,updated_at:new Date().toISOString()}
      :{id,user_id:s.owner,title:data.title,course_id:data.course_id||null,type:data.type,due:data.due,status:"todo",source:"manual",spAwarded:false};
    if(kind==="note"&&(typeof row.title!=="string"||row.title.length>512||typeof row.content!=="string"||row.content.length>128000))throw Error(tr("Notiță invalidă.","Invalid note."));
    if(kind!=="note"&&(kind!=="task"||typeof row.title!=="string"||!row.title.trim()||row.title.length>512||
      !["tema","examen","proiect","checklist"].includes(row.type)||!/^\d{4}-\d{2}-\d{2}$/.test(row.due)||
      row.due.startsWith("0000")||!Number.isFinite(Date.parse(row.due+"T00:00:00Z"))||
      new Date(row.due+"T00:00:00Z").toISOString().slice(0,10)!==row.due))
      throw Error(tr("Verifică titlul și data taskului.","Check the task title and date."));
    writing++;paint();
    try{
      const r=await q.create(s.owner,kind,row);announce();
      if(!current(s))return null;
      await refreshList(s);if(!current(s))return null;
      bridge()?.overlay(r);storageError=false;kick();return row;
    }catch(error){if(current(s))storageError=true;throw error;}
    finally{writing--;paint();}
  }
  async function remove(kind,row,token){
    const s=writable(token);
    if(pending.some(r=>r.kind===kind&&r.id===row.id&&r.conflict))
      throw Error(tr("Rezolvă mai întâi conflictul.","Resolve the conflict first."));
    writing++;paint();
    try{
      await q.remove(s.owner,kind,row);announce();
      if(!current(s))return;
      await refreshList(s);if(!current(s))return;
      bridge()?.apply(kind,null,null,null,row.id);
      storageError=false;kick();
    }catch(error){if(current(s))storageError=true;throw error;}
    finally{writing--;paint();}
  }
  function gradeRow(course,grade,owner){
    return {id:grade.id,user_id:owner,course_id:course.id,...q.baseline("grade",grade)};
  }
  async function changeGrade(course,operation,existing,desired,token){
    const s=writable(token),engine=window.OrbivyxGrading;
    if(!course||!["create","update","delete"].includes(operation)||!Array.isArray(course.grades)||!Array.isArray(course.gradingCategories))throw Error("Invalid course");
    const id=operation==="create"?Array.from(crypto.getRandomValues(new Uint8Array(9)),n=>n.toString(16).padStart(2,"0")).join(""):existing?.id;
    if(!id)throw Error(tr("Nota nu mai există.","Grade no longer exists."));
    const old=course.grades.find(g=>g.id===id);
    if(operation!=="create"&&(!old||JSON.stringify(q.baseline("grade",old))!==JSON.stringify(q.baseline("grade",existing))))
      throw Error(tr("Nota s-a modificat. Redeschide formularul.","The grade changed. Reopen the form."));
    const conflict=pending.find(r=>r.kind==="grade"&&r.courseId===course.id&&r.id===id&&r.conflict);
    if(conflict)throw Error(tr("Rezolvă mai întâi conflictul.","Resolve the conflict first."));
    let next=null;
    if(operation!=="delete"){
      if(!course.gradingCategories.some(cat=>cat.id===desired.categoryId))throw Error(tr("Categoria nu mai există.","Category no longer exists."));
      if(operation==="create"&&course.grades.length>=5000)throw Error(tr("Limita de note a fost atinsă.","Grade limit reached."));
      next={id,categoryId:desired.categoryId,label:engine.boundedText(desired.label,false,160),
        ...engine.validateGrade(desired.value,desired.maxValue),addedAt:old?(q.baseline("grade",old).addedAt):new Date().toISOString()};
      const grades=operation==="create"?[...course.grades,next]:course.grades.map(g=>g.id===id?next:g);
      if(engine.calculate({...course,grades}).warnings.includes("recorded_max_exceeds_target"))
        throw new engine.GradingError("points_target_exceeded",tr("Maximele depășesc punctajul planificat.","Recorded maxima exceed the planned points."));
    }
    const row=gradeRow(course,old||next,s.owner);
    const writeKey=JSON.stringify([s.owner,course.id]);gradeWriting.set(writeKey,(gradeWriting.get(writeKey)||0)+1);
    writing++;paint();
    try{
      if(operation==="create")await q.create(s.owner,"grade",row);
      else if(operation==="delete")await q.remove(s.owner,"grade",row);
      else await q.enqueue(s.owner,"grade",row,next);announce();
      if(!current(s))return false;
      const records=await refreshList(s);if(!current(s))return false;
      const latest=records.find(r=>r.kind==="grade"&&r.courseId===course.id&&r.id===id);
      if(latest)bridge()?.overlay(latest);
      else bridge()?.apply("grade",next?gradeRow(course,next,s.owner):null,null,null,id,false,course.id);
      storageError=false;kick();return true;
    }catch(error){if(current(s))storageError=true;throw error;}
    finally{writing--;const n=gradeWriting.get(writeKey)-1;if(n)gradeWriting.set(writeKey,n);else gradeWriting.delete(writeKey);paint();}
  }
  async function campusChange(kind,operation,row,desired,token){
    const s=writable(token);
    if(!["schedule","attendance"].includes(kind)||!["create","update","delete"].includes(operation)||!row?.id)throw Error("Invalid campus edit");
    if(pending.some(r=>r.kind===kind&&r.id===row.id&&r.conflict))throw Error(tr("Rezolvă conflictul înainte de editare.","Resolve the conflict before editing."));
    writing++;paint();
    try{
      if(operation==="create")await q.create(s.owner,kind,row);
      else if(operation==="delete")await q.remove(s.owner,kind,row);
      else await q.enqueue(s.owner,kind,row,desired);announce();
      if(!current(s))throw Error("Session changed");
      const records=await refreshList(s);if(!current(s))throw Error("Session changed");
      const latest=records.find(r=>r.kind===kind&&r.id===row.id);
      if(latest)bridge()?.overlay(latest);
      else bridge()?.apply(kind,operation==="delete"?null:{...row,...desired},null,null,row.id);
      storageError=false;s.hadOutage=true;kick();return true;
    }catch(error){if(current(s))storageError=true;throw error;}finally{writing--;paint();}
  }
  const gradeMatches=(r,row,s)=>row&&row.id===r.id&&row.user_id===s.owner&&(r.kind!=="grade"||row.course_id===r.courseId);
  function overlayGrades(course){
    const records=pending.filter(r=>r.kind==="grade"&&r.courseId===course.id);
    if(!records.length)return course;
    const grades=[...(course.grades||[])];
    for(const r of records){
      const idx=grades.findIndex(g=>g.id===r.id);
      const row=q.displayRow(r,idx<0?null:gradeRow(course,grades[idx],r.owner));
      if(idx>=0)grades.splice(idx,1);
      if(row)grades.splice(idx<0?grades.length:idx,0,{id:row.id,...q.baseline("grade",row)});
    }
    return {...course,grades};
  }
  async function sync(){
    const s=session;
    if(!enabled(s)||!s.online||s.cold||busy||s.locking||document.hidden||!navigator.onLine)return;
    s.locking=true;
    try{
      const ran=await withSyncLock(s,async()=>{if(enabled(s))await syncInner(s);return true;});
      if(ran===false&&enabled(s)){clearTimeout(syncTimer);syncTimer=null;kick(1500);}
    }catch{if(current(s)){s.syncFailures++;s.online=false;retryLater();paint();}}
    finally{s.locking=false;}
  }
  async function syncInner(s){
    if(!enabled(s)||!s.online||s.cold||busy||document.hidden||!navigator.onLine)return;
    const job={};busy=job;paint();
    let failed=false;
    try{
      if(!s.ready&&!await recover(s)){failed=true;return;}
      if(!enabled(s))return;
      const before=pending.slice(),records=await refreshList(s);
      if(!writing&&before.some(r=>!records.some(x=>x.key===r.key)))s.externalRefresh=true;
      // Grade operations on the same course follow local save order. Prioritize a
      // confirmed deletion that frees planned points if it is ready to send.
      const ordered=records.slice().sort((a,b)=>{
        if(a.kind==="schedule"||b.kind==="schedule")return (b.kind==="schedule")-(a.kind==="schedule");
        if(a.kind==="attendance"&&b.kind==="attendance"){
          const deleting=r=>r.attempt?r.attempt.operation==="delete":r.base!==null&&r.desired===null;
          return Number(deleting(b))-Number(deleting(a));
        }
        if(a.kind!=="grade"||b.kind!=="grade")return (a.kind==="grade")-(b.kind==="grade");
        const removal=r=>r.attempt?r.attempt.operation==="delete":r.base!==null&&r.desired===null;
        const reduces=r=>!r.attempt&&r.base&&r.desired&&r.base.categoryId===r.desired.categoryId&&r.desired.maxValue<r.base.maxValue;
        const priority=r=>removal(r)?2:reduces(r)?1:0;
        return priority(b)-priority(a)||(a.queuedAt||0)-(b.queuedAt||0);
      });
      for(const entry of ordered.filter(r=>!r.conflict).slice(0,100)){
        if(!enabled(s)||!s.online||document.hidden||!navigator.onLine)break;
        if(entry.conflict)continue;
        const id=globalThis.crypto.randomUUID();
        const r=await q.prepare(s.owner,entry.key,id);
        if(!enabled(s)||!r?.attempt||r.conflict)continue;
        const a=r.attempt;
        const result=await fetchJSON(s,"/api/offline/changes",{method:"POST",body:JSON.stringify({kind:r.kind,id:r.id,operation:a.operation||"update",attemptId:a.id,...(r.kind==="grade"?{courseId:r.courseId}:{}),base:a.base,desired:a.desired})});
        if(!enabled(s))break;
        if(result.status===401||(result.status===403&&result.data.error!=="offline_unavailable")){deny(s);break;}
        // The attempt can have been completed elsewhere while awaiting HTTP.
        if((await q.get(s.owner,r.key))?.attempt?.id!==a.id)continue;
        if(!enabled(s))break;
        if(result.ok)s.migrationRequired=false;
        const row=result.data.row;
        const removed=a.operation==="delete"&&result.data.deleted===true&&result.data.kind===r.kind&&result.data.id===r.id&&(r.kind!=="grade"||result.data.courseId===r.courseId);
        if(result.ok&&result.data.ok===true&&(removed||responseMatches(r,a,row))){
          const canonical=removed?null:row;
          const persisted=await window.OrbivyxOffline?.confirmedChange?.(r.kind,r.id,canonical,s.token,r.courseId);
          // Keep the durable attempt if updating the local copy failed. The
          // server response can be replayed using this same attempt ID.
          if(persisted===false)throw Error("Local snapshot update failed");
          if(!enabled(s))break;
          const accepted=await q.ackChecked(s.owner,r.key,a.id,canonical);
          if(!enabled(s))break;
          if(!accepted.applied)continue;
          const next=accepted.next;
          s.syncFailures=0;announce();
          if(["schedule","attendance"].includes(r.kind))await refreshList(s);
          if(!current(s))break;
          bridge()?.apply(r.kind,canonical,next,result.data.reward,r.id,false,r.courseId);
          if(!window.OrbivyxOffline?.confirmedChange)window.OrbivyxOffline?.changed(removed?"DELETE":a.operation==="create"?"POST":r.kind==="note"?"PUT":"PATCH",r.kind==="note"?"/notes/"+r.id:"/tasks/"+r.id,s.token);
        }else if(result.status===503&&result.data.error==="offline_migration_required"){
          s.migrationRequired=true;throw Error("Server update required");
        }else if(result.status===409&&knownConflicts.has(result.data.error)&&Object.hasOwn(result.data,"current")){
          const remote=result.data.current;
          if(remote&&!validServerRow(r,remote,s))throw Error("Invalid response");
          await q.conflict(s.owner,r.key,a.id,remote||null,result.data.error);announce();s.syncFailures=0;
        }else if(result.status===400&&result.data.error==="offline_invalid"){
          await q.conflict(s.owner,r.key,a.id,null,"offline_invalid");announce();s.syncFailures=0;
        }else throw Error("Sync unavailable");
        if(current(s))await refreshList(s);
      }
    }catch{if(current(s)){failed=true;s.online=false;s.hadOutage=true;s.syncFailures++;step=0;}}
    finally{
      if(busy===job)busy=null;
      if(current(s)){
        try{await refreshList(s);}catch{failed=true;}
        paint();if(failed||!s.online)retryLater();else kick();
      }
    }
  }
  function review(){
    const s=session,r=pending.find(r=>r.conflict),d=$("offline-conflict-dialog");
    if(!current(s)||!r||!d)return;
    const describe=x=>!x?tr("Indisponibilă sau ștearsă","Unavailable or deleted"):
      r.kind==="schedule"?x.entries.map(e=>[e.title,e.day,e.startTime,e.endTime,e.room].join(" · ")).join("\n"):r.kind==="attendance"?[x.title,x.sessionDate,x.startTime,x.status,x.recoveryDate,x.notes].filter(Boolean).join(" · "):r.kind==="note"?[x.title,x.content].join("\n\n"):r.kind==="grade"?[x.label||tr("Notă","Grade"),x.value+" / "+x.maxValue].join(" · "):[x.title,x.due,x.status==="done"?tr("Finalizat","Done"):tr("De făcut","To do")].filter(Boolean).join(" · ");
    $("offline-conflict-title").textContent=r.kind==="schedule"?tr("Orarul necesită reconciliere","Schedule needs reconciliation"):
      r.kind==="attendance"?tr("Prezența necesită reconciliere","Attendance needs reconciliation"):r.kind==="grade"&&r.conflict.error==="offline_grade_rule"?tr("Regulile de evaluare nu mai permit nota","Grading rules no longer allow this grade"):
      r.kind==="grade"&&r.conflict.error==="offline_category_missing"?tr("Categoria nu mai există","Grade category no longer exists"):
      r.kind==="grade"&&r.conflict.error==="offline_grade_limit"?tr("Limita de note a fost atinsă","Grade limit reached"):tr("Alege versiunea","Choose a version");
    $("offline-conflict-close").textContent=tr("Mai târziu","Later");
    $("offline-conflict-use-server").textContent=tr("Folosește serverul","Use server");
    const merge=r.kind==="schedule"&&q.mergeScheduleRecord(r)!==null;
    $("offline-conflict-keep").textContent=merge?tr("Combină modificările","Merge changes"):r.desired===null?tr("Șterge oricum","Delete anyway"):tr("Păstrează local","Keep local");
    $("offline-conflict-local").textContent=r.desired===null
      ?tr("De șters","Pending deletion")+"\n"+describe(r.seed||r.base)
      :describe({...r.seed,...r.desired});
    $("offline-conflict-server").textContent=describe(r.conflict.current);
    $("offline-conflict-keep").disabled=(r.kind==="schedule"&&!merge)||r.kind==="attendance"||!r.conflict.current||r.base===null||["offline_course_missing","offline_grade_rule","offline_category_missing","offline_grade_limit"].includes(r.conflict.error);
    $("offline-conflict-keep").onclick=()=>void resolve(s,r,merge?"merge":"local");
    $("offline-conflict-use-server").onclick=()=>void resolve(s,r,"server");
    if(!d.open)d.showModal();
  }
  async function resolve(s,r,choice){
    if(!enabled(s))return;
    if(busy||s.locking){window.alert(tr("Sincronizare în curs. Încearcă din nou.","Sync is running. Try again."));return;}
    s.locking=true;
    try{
      const ran=await withSyncLock(s,async()=>{if(enabled(s))await resolveInner(s,r,choice);return true;});
      if(ran===false)window.alert(tr("Sincronizare în altă filă. Încearcă din nou.","Another tab is syncing. Try again."));
    }catch{if(current(s)){storageError=true;paint();}}
    finally{s.locking=false;}
  }
  async function resolveInner(s,r,choice){
    if(!enabled(s)||!window.confirm(choice==="merge"?tr("Combină doar activitățile independente cu versiunea serverului?","Merge only independent activities with the server version?"):choice==="local"?(r.desired===null?tr("Ștergi definitiv acest element de pe server?","Permanently delete this item from the server?"):tr("Înlocuiești versiunea de pe server cu modificările tale?","Replace the server version with your changes?")):tr("Renunți la modificările locale pentru acest element?","Discard local changes for this item?")))return;
    try{
      const latest=await q.get(s.owner,r.key);
      if(!enabled(s))return;
      if(!latest?.conflict||JSON.stringify(latest)!==JSON.stringify(r)){
        await refreshList(s);$("offline-conflict-dialog").close();review();return;
      }
      let remote=r.conflict.current;
      if(r.conflict.error==="offline_invalid"&&choice==="server"&&["schedule","attendance"].includes(r.kind)){
        const res=await fetchJSON(s,r.kind==="schedule"?"/api/schedule":"/api/attendance/v2/sessions");
        if(!current(s)||!res.ok||(r.kind==="schedule"?!Array.isArray(res.data):!Array.isArray(res.data.sessions)))throw Error("Cannot retrieve server version");
        remote=r.kind==="schedule"?{id:r.id,user_id:s.owner,entries:res.data}:res.data.sessions?.find(x=>x.id===r.id)||null;
      }else if(r.conflict.error==="offline_invalid"&&choice==="server"){
        const res=await fetchJSON(s,r.kind==="grade"?"/api/courses":r.kind==="note"?"/api/notes":"/api/tasks");
        if(!current(s))return;
        if(!res.ok||!Array.isArray(res.data))throw Error("Cannot retrieve server version");
        if(r.kind==="grade"){
          const c=res.data.find(row=>row.id===r.courseId&&row.user_id===s.owner);
          const g=c?.grades?.find(g=>g.id===r.id);remote=g?gradeRow(c,g,s.owner):null;
        }else remote=res.data.find(row=>row.id===r.id&&row.user_id===s.owner)||null;
      }
      if(choice==="server"||choice==="merge"){
        const saved=await window.OrbivyxOffline?.confirmedChange?.(r.kind,r.id,remote,s.token,r.courseId);
        if(saved===false)throw Error("Local snapshot update failed");
      }
      if(!enabled(s))return;
      let next;
      try{next=await q.resolve(s.owner,r.key,choice,r);}
      catch(error){
        if(error?.message==="Conflict changed; review again"){await refreshList(s);$("offline-conflict-dialog").close();review();return;}
        throw error;
      }
      announce();
      if(!current(s))return;
      if(["schedule","attendance"].includes(r.kind))await refreshList(s);
      if(!current(s))return;
      bridge()?.apply(r.kind,remote,next,null,r.id,true,r.courseId);
      $("offline-conflict-dialog").close();await refreshList(s);kick(0);
    }catch{if(current(s)){storageError=true;paint();}}
  }
  function beforeLogout(force){
    if(force===true)return true;
    if(writing||pending.length||storageError||queueError||bridge()?.hasUnsaved?.()){
      window.alert(tr("Ai modificări locale care nu sunt încă sincronizate. Sincronizează-le înainte de delogare sau alege versiunea de pe server pentru conflicte.",
        "You have unsynced local changes. Sync them before signing out, or resolve conflicts."));
      return false;
    }
    return true;
  }
  $("offline-sync-retry")?.addEventListener("click",async()=>{
    const s=session;
    if(current(s)&&s.externalRefresh&&!pending.length){
      if(writing||storageError||queueError||bridge()?.hasUnsaved?.()){window.alert(tr("Salvează mai întâi modificările deschise.","Finish saving open edits first."));return;}
      window.location.reload();return;
    }
    if(current(s)&&!s.ready)await recover(s);
    if(!writing&&bridge()?.hasUnsaved?.())await bridge().retryDrafts();
    if(offline())await reconnect();else await sync();
  });
  $("offline-sync-review")?.addEventListener("click",review);
  $("offline-conflict-close")?.addEventListener("click",()=>$("offline-conflict-dialog").close());
  window.addEventListener("offline",disconnect);
  window.addEventListener("online",()=>{if(session)void reconnect();});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){clearTimeout(timer);timer=null;clearTimeout(syncTimer);syncTimer=null;}
    else if(session){queueInvalidation();if(offline())retryLater();else kick();}
  });
  window.addEventListener("storage",e=>{
    if(e.key==="studyapp_token"&&e.oldValue!==e.newValue)detach();
    if(["orbivyx.offline.enabled.v1","orbivyx.offline.device-mode.v1"].includes(e.key)&&current(session)){
      if(!enabled(session)){session.controller?.abort();clearTimeout(syncTimer);syncTimer=null;}
      else {queueInvalidation();kick(0);}
      paint();
    }
  });
  window.addEventListener("focus",queueInvalidation);
  window.addEventListener("beforeunload",e=>{if(writing||storageError||queueError||bridge()?.hasUnsaved?.()){e.preventDefault();e.returnValue="";}});
  new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  window.OrbivyxOfflineEdit={attach,detach,disconnect,reconnect,offline,save,create,remove,changeGrade,overlayGrades,beforeLogout,
    pendingGradesFor:courseId=>[...gradeWriting.keys()].some(k=>{const [owner,id]=JSON.parse(k);return owner===session?.owner&&(!courseId||courseId===id);})||pending.some(r=>r.kind==="grade"&&(!courseId||r.courseId===courseId)),
    canQueue:()=>enabled(session)&&session.ready&&!session.cold,
    consent:()=>enabled(session),pendingFor:(kind,id)=>pending.some(r=>r.kind===kind&&r.id===id),
    campusChange, campusRecords:kind=>enabled(session)&&session.ready?pending.filter(r=>r.kind===kind).map(r=>structuredClone(r)):[],
    needsRefresh:()=>enabled(session)&&!!session.externalRefresh,
    recoveryStatus:()=>({ready:!!session?.ready,error:queueError,count:enabled(session)?pending.length:0}),
    // Called after explicit consent is restored on this device.
    resume:async()=>{const s=session;if(!enabled(s)||s.cold)return false;s.ready=false;
      const ok=await recover(s);if(ok)kick(0);return ok;},
    overlaySnapshot:data=>{if(!enabled(session)||!session.ready)return;if(Array.isArray(data.courses))data.courses=data.courses.map(overlayGrades);for(const r of pending){
      if(r.kind==="grade")continue;
      if(r.kind==="schedule"){data.schedule=q.displayRow(r,{id:r.id,entries:data.schedule}).entries;continue;}
      if(r.kind==="attendance"){
        const rows=data.attendance,idx=rows.findIndex(x=>x.id===r.id),row=q.displayRow(r,idx<0?null:rows[idx]);
        if(idx>=0)rows.splice(idx,1);if(row)rows.push(row);continue;
      }
      const rows=r.kind==="note"?data.notes:data.tasks,idx=rows.findIndex(x=>x.id===r.id);
      const row=q.displayRow(r,idx<0?null:rows[idx]);
      if(row){if(idx<0)rows.push(row);else rows[idx]=row;}
      else if(idx>=0)rows.splice(idx,1);
    }},
    hasPending:()=>writing>0||pending.length>0||storageError||queueError||!!bridge()?.hasUnsaved?.()};
})();
