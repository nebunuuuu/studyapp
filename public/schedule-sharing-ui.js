(() => {
  "use strict";
  if(document.getElementById("orbivyx-sharing-btn"))return;
  const edit=document.getElementById("smart-schedule-btn");
  const page=document.getElementById("tab-schedule");
  const heading=page?.querySelector(".schedule-timeline-heading") || edit?.parentElement;
  if(!edit || !heading)return;
  const tr=(ro,en)=>document.documentElement.lang==="en"?en:ro;
  const T=(key,vars)=>key==="new_policies"?tr("Sisteme de evaluare","Grading setups"):t("sharing_"+key,vars);
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const paths={share:"M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7",download:"M12 3v13m-5-5 5 5 5-5M5 19v2h14v-2",close:"m6 6 12 12M18 6 6 18",arrow:"m9 18 6-6-6-6",back:"m15 18-6-6 6-6",check:"m5 12 4 4L19 6",copy:"M8 8h12v12H8zM16 8V4H4v12h4",lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",calendar:"M4 6h16v15H4zM8 3v6m8-6v6M4 11h16",warning:"M12 3 2 21h20L12 3zm0 6v5m0 3v1"};
  const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
  const trigger=document.createElement("button");
  trigger.id="orbivyx-sharing-btn";trigger.type="button";trigger.className="osh-trigger";
  trigger.innerHTML=icon("share")+'<span data-i18n="sharing_send"></span>';
  heading.after(trigger);
  function translateTrigger() {
  const en = document.documentElement.lang === "en";

  const label = en
    ? "Share or import"
    : "Distribuie sau importă";

  trigger.querySelector("span").textContent = label;
  trigger.title = label;
  trigger.setAttribute("aria-label", label);
}
  translateTrigger();

  const dlg=document.createElement("dialog");dlg.id="orbivyx-sharing-dialog";dlg.className="osh-dialog";dlg.setAttribute("aria-labelledby","osh-title");
  document.body.append(dlg);
  const defaults=()=>({courses:true,schedule:true,details:true,grading:true,attendance:true,allowOverlaps:false,keepUnknownParity:false});
  let userId=null,ownerToken=null,tab="send",stage="code",busy=false,error="",notice="",courses=[],shares=[],selected=new Set(),label="",generated=null,code="",preview=null,options=defaults(),prepared=null,result=null,refreshFailed=false,pending=null,ownerLoaded=false,advanced=false;
  const pendingKey=()=> "orbivyx.scheduleImport.pending."+userId;
  const active=()=>dlg.open && !!userId && state.user?.id===userId && token===ownerToken;
  function getPending(){
    try{const p=JSON.parse(sessionStorage.getItem(pendingKey())||"null");return p?.owner===userId && p?.body?.requestId && p.body?.code ? p.body:null;}catch{return null;}
  }
  function savePending(body){const value=JSON.stringify({owner:userId,body});sessionStorage.setItem(pendingKey(),value);if(sessionStorage.getItem(pendingKey())!==value)throw new Error("Cannot persist import request");pending=body;}
  function clearPending(){pending=null;try{sessionStorage.removeItem(pendingKey());}catch{}}
  function requireOk(v){if(v?.ok!==true)throw new Error("Invalid response");return v;}
  function message(e){
    const c=e?.data?.code;
    if(["share_lookup_limit"].includes(c))return T("rate");
    if(["share_limit"].includes(c))return T("share_limit");
    if(["share_unavailable","share_not_found","share_course_not_found"].includes(c))return T("unavailable");
    if(c==="invalid_grading_share")return tr("Verifică sistemul de evaluare al materiilor selectate.","Check the selected subjects’ grading setups.");
    if(["invalid_share_config","invalid_import_request","invalid_import_options"].includes(c))return T("invalid");
    if(["import_plan_changed","import_concurrent_change","import_request_reused"].includes(c))return T("changed");
    if(c==="recipient_limit")return T("recipient_limit");
    if(c==="not_authenticated")return T("auth");
    if(["unsupported_share_version","invalid_share_snapshot"].includes(c))return T("unsupported");
    if(["import_busy","share_code_unavailable"].includes(c))return T("busy");
    if(!navigator.onLine)return T("offline");
    return T("error");
  }
  const date=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—";};
  const action=(key,text,cls="",i="")=>'<button type="button" class="osh-btn '+cls+'" data-action="'+key+'"'+(busy?' disabled':'')+'>'+(i?icon(i):"")+esc(text)+'</button>';
  const stat=(n,key)=>'<div class="osh-stat"><strong>'+esc(Number(n)||0)+'</strong><span>'+esc(T(key))+'</span></div>';
  const security=(key="private")=>'<div class="osh-security">'+icon("lock")+'<span>'+esc(T(key))+'</span></div>';
  const check=(name,key,hint="",disabled=false)=>'<label class="osh-check'+(disabled?' osh-check-disabled':'')+'"><input type="checkbox" data-option="'+name+'" '+(options[name]?'checked':'')+(busy||disabled?' disabled':'')+'><span><b>'+esc(T(key))+'</b>'+(hint?'<small>'+esc(T(hint))+'</small>':'')+'</span></label>';
  function ownerPanel(){
    if(!ownerLoaded)return '<div class="osh-empty">'+esc(busy?T("loading"):T("error"))+'</div>'+(!busy?action("load",T("retry"),"osh-secondary"):"");
    if(generated){
      return '<section class="osh-code-card"><div class="osh-feature-icon">'+icon("check")+'</div><h3>'+esc(T("generated"))+'</h3><input class="osh-code-value" readonly aria-label="'+esc(T("enter_code"))+'" value="'+esc(generated.code)+'"><div class="osh-inline-actions">'+action("copy",T("copy"),"osh-primary","copy")+'</div><small>'+esc(T("expiry",{date:date(generated.share.expiresAt)}))+'</small><p>'+esc(T("save_code"))+'</p>'+action("another",T("create_another"),"osh-secondary")+'</section>'+ownerList();
    }
    const items=courses.map((c,i)=>{
      const color=/^#[0-9a-f]{6}$/i.test(c.color)?c.color:["#9981fa","#52c5b7","#ffac72","#779dff"][i%4];
      return `<label class="osh-course"><span class="osh-dot" style="--course:${color}"></span><span class="osh-name"><b>${esc(c.name)}</b>${c.period?'<small>'+esc(c.period)+'</small>':""}</span><input type="checkbox" data-course="${esc(c.id)}" ${selected.has(c.id)?"checked":""} ${busy?"disabled":""}></label>`;
    }).join("");
    return `<section class="osh-panel osh-pick">
      <div class="osh-section-head"><h3>${esc(T("select_courses"))}</h3><span data-selected>${esc(countText())}</span>
      ${courses.length?'<button type="button" class="osh-btn osh-text-btn" data-action="toggle-all" '+(busy?'disabled':'')+'>'+esc(toggleText())+'</button>':""}</div>
      ${courses.length>6?'<input type="search" data-search autocomplete="off" placeholder="'+esc(T("search"))+'" aria-label="'+esc(T("search"))+'" value="'+esc(search)+'">':""}
      ${courses.length?'<div class="osh-course-list">'+items+'</div><p data-no-results hidden>'+esc(T("none"))+'</p>':'<div class="osh-empty">'+esc(T("no_courses"))+'</div>'}
      ${courses.length?`<details class="osh-fold" data-name-fold ${nameOpen||label?'open':''}><summary>${esc(T("label"))}<small>${esc(T("optional"))}</small></summary><input data-label maxlength="120" aria-label="${esc(T("label"))}" value="${esc(label)}" placeholder="${esc(T("label_example"))}" ${busy?'disabled':''}></details>`:""}
    </section>${ownerList()}`;
  }
  let search="",nameOpen=false,historyOpen=false,screen="";
  const countText=()=>T("selected",{n:selected.size,total:courses.length});
  const toggleText=()=>T(selected.size===Math.min(courses.length,100)?"clear":"select_all");
  function filterRows(){
    const clean=x=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
    const q=clean(search);
    let found=0;
    for(const row of dlg.querySelectorAll(".osh-course")){
      row.hidden=!clean(row.textContent).includes(q);
      if(!row.hidden)found++;
    }
    const empty=dlg.querySelector("[data-no-results]");
    if(empty)empty.hidden=found>0;
  }
  function ownerList(){
    if(!shares.length)return "";
    return '<details class="osh-fold osh-history" data-history '+(historyOpen?'open':'')+'><summary>'+icon("calendar")+esc(T("my_codes"))+'<small>'+shares.length+'</small></summary><div class="osh-share-list">'+shares.map(s=>{
      const status=["active","expired","revoked"].includes(s.status)?s.status:"expired";
      return '<article class="osh-share-row"><div class="osh-share-info"><b>'+esc(s.label||T("untitled"))+'</b><small>'+esc(T("count_courses"))+' '+esc(s.courseCount)+' · '+esc(T("count_entries"))+' '+esc(s.entryCount)+'</small><small>'+esc(T("expiry",{date:date(s.expiresAt)}))+'</small></div><div class="osh-share-actions"><span class="osh-status osh-'+status+'">'+esc(T(status))+'</span>'+(status==="active"?'<button type="button" class="osh-btn osh-text-btn osh-revoke" data-action="revoke" data-id="'+esc(s.id)+'" '+(busy?'disabled':'')+'>'+esc(T("revoke"))+'</button>':'')+'</div></article>';
    }).join("")+'</div></details>';
  }
  function dock(){
    if(tab==="send"&&ownerLoaded&&!generated&&courses.length)
      return `<div class="osh-dock">${security()}<button type="button" data-action="generate" class="osh-btn osh-primary osh-wide" ${busy||!selected.size?'disabled':''}>${icon("share")}${esc(T("generate"))}</button></div>`;
    return "";
  }
  function gradingLine(c){
    const p=c.gradingPolicy;
    if(!p)return "";
    const n=v=>Number(v).toLocaleString(document.documentElement.lang==="en"?"en-GB":"ro-RO",{maximumFractionDigits:8});
    const label={weighted:tr("Ponderi","Weighted"),average:tr("Medie","Average"),points:tr("Puncte","Points")}[p.mode];
    return [label,"/"+n(p.scaleMax),p.mode==="points"?n(p.pointsTarget)+" "+tr("pct. total","total pts"):"",
      p.passMark!=null?tr("Promovare","Pass")+" "+n(p.passMark):"",
      p.minimums?.length?tr("Praguri","Thresholds")+" "+p.minimums.length:"",
      p.bonus?.categoryIds?.length?tr("Bonus","Bonus")+" +"+n(p.bonus.maxExtra):""].filter(Boolean).join(" · ");
  }
  function courseMeta(c,reason=""){
    const details=[c.period,reason,c.gradingPreserved?tr("Evaluarea ta rămâne neschimbată","Your grading stays unchanged"):gradingLine(c)].filter(Boolean);
    const p=c.gradingPolicy;
    const bonus=new Set(p?.bonus?.categoryIds||[]);
    const minimums=new Map((p?.minimums||[]).map(m=>[m.categoryId,m.minPercent]));
    const categories=p?(c.gradingCategories||[]).map(g=>{
      const parts=[g.name];
      if(bonus.has(g.ref))parts.push(tr("bonus","bonus"));
      else if(p.mode==="weighted")parts.push(g.weight+"%");
      if(minimums.has(g.ref))parts.push(tr("min.","min.")+" "+minimums.get(g.ref)+"%");
      return parts.join(" ");
    }):[];
    return details.map(esc).join(" · ")+(categories.length?"<br>"+categories.map(esc).join(" · "):"");
  }
  function planStats(s,final=false){
    const policies=final?s.gradingPoliciesCreated:s.gradingPoliciesToCreate;
    return '<div class="osh-stats">'+(policies>0?stat(policies,"new_policies"):"")+stat(final?s.coursesCreated:s.coursesToCreate,"new_courses")+stat(final?s.entriesCreated:s.entriesToCreate,"new_entries")+stat(final?s.coursesReused:s.coursesToReuse,"reused_courses")+stat(final?s.gradingCategoriesCreated:s.gradingCategoriesToCreate,"new_grading")+stat(final?s.attendanceRulesCreated:s.attendanceRulesToCreate,"new_rules")+'</div>';
  }
  function activityLine(e){
    const type=["curs","lab","seminar","proiect","ora"].includes(e.type)?T("type_"+e.type):e.type;
    const parity=["odd","even"].includes(e.parity)?T(e.parity):T("weekly");
    const day=Number.isInteger(e.day)&&e.day>=0&&e.day<=6?T("day_"+e.day):"";
    return [day,e.startTime+"–"+e.endTime,type,parity,e.room].filter(Boolean).map(esc).join(" · ");
  }
  function planDetails(plan){
    const labels={create:"action_create",reuse:"action_reuse",skip:"action_skip"};
    const reason=k=>k&&["ambiguous_course","course_creation_disabled","course_unavailable","schedule_disabled","parity_anchor_missing","duplicate_entry","schedule_overlap"].includes(k)?T("reason_"+k):"";
    const warning=k=>["different_room_preserved","parity_anchor_missing","parity_converted"].includes(k)?T("warning_"+k):k==="schedule_overlap"?T("reason_schedule_overlap"):"";
    const line=(name,meta,a)=>'<div class="osh-detail-row"><div><b>'+esc(name)+'</b>'+(meta?'<small>'+meta+'</small>':'')+'</div><span class="osh-action-'+a+'">'+esc(T(labels[a]||"action_skip"))+'</span></div>';
    return '<details class="osh-details"><summary>'+esc(T("review_details"))+'</summary><div class="osh-detail-list">'+plan.courses.map(c=>line(c.name,courseMeta(c,reason(c.reason)),c.action)).join("")+plan.entries.map(e=>line(e.name,activityLine({...e,parity:e.parity||e.sourceParity})+(reason(e.reason)?'<br>'+esc(reason(e.reason)):'')+(e.warnings?.length?'<br>'+e.warnings.map(warning).filter(Boolean).map(esc).join(" · "):''),e.action)).join("")+'</div></details>';
  }
  function reviewWarnings(s){
    const nums=[["duplicateEntries","duplicates"],["overlapEntries","overlaps"],["parityWarnings","parity_warning"],["parityConverted","parity_converted"],["coursesSkipped","skipped_courses"],["entriesSkipped","skipped_entries"],["gradingConfigurationsPreserved","grading_preserved"],["attendanceRulesPreserved","rules_preserved"]];
    return nums.filter(([k])=>s[k]>0).map(([k,l])=>'<div class="osh-note '+(["overlapEntries","parityWarnings"].includes(k)?"osh-warn":"")+'">'+icon(["overlapEntries","parityWarnings"].includes(k)?"warning":"check")+'<span>'+esc(T(k==='parityWarnings'&&options.keepUnknownParity?'week_check':l,{n:s[k]}))+'</span></div>').join("");
  }
  function recipientPanel(){
    if(pending)return '<section class="osh-panel">'+icon("warning")+'<p>'+esc(T("pending"))+'</p>'+action("retry-import",T("retry_import"),"osh-primary osh-wide")+'</section>';
    if(stage==="success"&&result)return '<section class="osh-code-card"><div class="osh-feature-icon">'+icon("check")+'</div><h3>'+esc(T("success"))+'</h3><p>'+esc(T("success_hint"))+'</p>'+planStats(result.counts,true)+(refreshFailed?'<p>'+esc(tr("Orarul a fost importat. Actualizează lista dacă nu vezi modificările.","Schedule imported. Refresh the list if changes are missing."))+'</p>'+action("retry-refresh",tr("Actualizează lista","Refresh list"),"osh-secondary osh-wide"):'')+action("close",T("done"),"osh-primary osh-wide")+'</section>';
    if(stage==="review"&&prepared){
      const p=prepared.plan,s=p.summary;
      return '<section class="osh-panel"><h3>'+esc(T("review_title"))+'</h3>'+planStats(s)+reviewWarnings(s)+planDetails(p)+(!p.hasChanges?'<div class="osh-empty">'+esc(T("no_changes"))+'</div>':'')+'<div class="osh-inline-actions">'+action("back",T("back"),"osh-secondary","back")+(p.hasChanges?action("confirm",T("confirm"),"osh-primary","check"):"")+'</div></section>';
    }
    if(stage==="options"&&preview){
      const snap=preview.snapshot;
      return '<section class="osh-preview"><div class="osh-feature-icon">'+icon("calendar")+'</div><div><h3>'+esc(preview.share.label||T("untitled"))+'</h3><small>'+esc(T("expiry",{date:date(preview.share.expiresAt)}))+'</small></div>'+action("change-code",T("change_code"),"osh-text-btn")+'<div class="osh-stats">'+stat(snap.courses.length,"count_courses")+stat(snap.entries.length,"count_entries")+(snap.courses.some(c=>c.gradingPolicy)?stat(snap.courses.filter(c=>c.gradingPolicy).length,"new_policies"):"")+'</div><details class="osh-details"><summary>'+esc(T("review_details"))+'</summary><div class="osh-detail-list">'+snap.courses.map(c=>'<div class="osh-detail-row"><div><b>'+esc(c.name)+'</b><small>'+courseMeta(c)+'</small></div></div>').join("")+snap.entries.map(e=>'<div class="osh-detail-row"><div><b>'+esc(snap.courses.find(c=>c.ref===e.courseRef)?.name||e.title)+'</b><small>'+activityLine(e)+'</small></div></div>').join("")+'</div></details></section><section class="osh-panel"><h3>'+esc(T("options"))+'</h3><div class="osh-options">'+check("courses","opt_courses","opt_courses_hint")+check("schedule","opt_schedule")+check("grading","opt_grading")+check("attendance","opt_attendance")+check("details","opt_details")+'</div><details class="osh-details" data-advanced '+(advanced?'open':'')+'><summary>'+esc(T("advanced"))+'</summary><div class="osh-options">'+check("allowOverlaps","allow_overlaps","",!options.schedule)+check("keepUnknownParity","keep","",!options.schedule)+'</div></details>'+security("private_in")+'<button type="button" data-action="review" class="osh-btn osh-primary osh-wide" '+(busy||!["courses","schedule","grading","attendance"].some(k=>options[k])?'disabled':'')+'>'+esc(T("review"))+icon("arrow")+'</button></section>';
    }
    return '<section class="osh-panel osh-enter"><div class="osh-feature-icon">'+icon("download")+'</div><h3>'+esc(T("receive_code"))+'</h3><p>'+esc(T("paste_hint"))+'</p><div class="osh-paste"><input data-code class="osh-code-input" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="'+esc(T("enter_code"))+'" placeholder="ORB-XXXX-XXXX-XXXX" value="'+esc(code)+'" '+(busy?'disabled':'')+'>'+(navigator.clipboard?.readText?action("paste",T("paste"),"osh-text-btn"):"")+'</div><button type="button" data-action="preview" class="osh-btn osh-primary osh-wide" '+(busy||!code.trim()?'disabled':'')+'>'+esc(T("preview"))+icon("arrow")+'</button></section>';
  }
  function render(){
    const old=dlg.querySelector(".osh-body"),scroll=old?.scrollTop||0;
    const next=tab+":"+(tab==="send"?(generated?"generated":"pick"):(pending?"pending":stage));
    const reset=next!==screen||error||notice;
    screen=next;
    const focus=document.activeElement,focusAction=focus?.dataset?.action,focusOption=focus?.dataset?.option;
    dlg.innerHTML='<header class="osh-header"><div><h2 id="osh-title">'+esc(T(tab==='send'?'title':'title_in'))+'</h2></div><button type="button" class="osh-close" aria-label="'+esc(T("close"))+'" data-action="close" '+(busy?'disabled':'')+'>'+icon("close")+'</button></header><nav class="osh-tabs" aria-label="'+esc(T("title"))+'"><button type="button" data-action="send" aria-pressed="'+(tab==="send")+'" '+(busy?'disabled':'')+'>'+icon("share")+esc(T("send"))+'</button><button type="button" data-action="receive" aria-pressed="'+(tab==="receive")+'" '+(busy?'disabled':'')+'>'+icon("download")+esc(T("receive"))+'</button></nav><div class="osh-body" aria-busy="'+busy+'">'+(error?'<div class="osh-alert" role="alert">'+esc(error)+'</div>':'')+(notice?'<div class="osh-notice" role="status">'+esc(notice)+'</div>':'')+(busy?'<div class="osh-progress" role="status">'+esc(T("loading"))+'</div>':'')+(tab==="send"?ownerPanel():recipientPanel())+'</div>'+dock();
    dlg.querySelector(".osh-body").scrollTop=reset?0:scroll;
    if(tab==="send"&&ownerLoaded&&!generated)filterRows();
    if(focusOption)dlg.querySelector('[data-option="'+CSS.escape(focusOption)+'"]')?.focus({preventScroll:true});
    else if(focusAction)dlg.querySelector('[data-action="'+CSS.escape(focusAction)+'"]:not(:disabled)')?.focus({preventScroll:true});
  }
  async function run(fn){
    if(busy||!active())return;
    busy=true;error="";notice="";render();
    const captured=userId;
    try{await fn();}catch(e){if(active()&&userId===captured)error=message(e);}
    finally{busy=false;if(active()&&userId===captured)render();else close();}
  }
  async function loadOwner(){
    const [cs,ss]=await Promise.all([api("GET","/courses"),api("GET","/schedule/shares")]);
    if(!active())return;
    if(!Array.isArray(cs)||!ss?.ok||!Array.isArray(ss.shares))throw new Error("Invalid response");
    courses=cs;shares=ss.shares;selected=new Set(cs.slice(0,100).map(c=>c.id));ownerLoaded=true;
  }
  async function generate(){
    if(!selected.size||selected.size>100)return;
    const r=requireOk(await api("POST","/schedule/shares",{courseIds:[...selected],label:label.trim()}));
    if(!active())return;
    if(typeof r.code!=="string"||!r.share)throw new Error("Invalid response");
    generated=r;shares=[r.share,...shares.filter(s=>s.id!==r.share.id)];
  }
  async function lookup(){
    const r=requireOk(await api("POST","/schedule/shares/preview",{code:code.trim()}));
    if(!active())return;
    if(!r.share||!Array.isArray(r.snapshot?.courses)||!Array.isArray(r.snapshot?.entries))throw new Error("Invalid response");
    preview=r;options=defaults();advanced=false;stage="options";
  }
  async function review(){
    const r=requireOk(await api("POST","/schedule/shares/plan",{code:code.trim(),options}));
    if(!active())return;
    if(!r.plan?.summary||!r.planFingerprint||r.share?.id!==preview?.share?.id)throw new Error("Invalid response");
    prepared=r;stage="review";
  }
  async function execute(body){
    if(!body)return;
    savePending(body);
    let r;
    try{r=requireOk(await api("POST","/schedule/shares/import",body));}
    catch(e){
      if(active()&&["import_plan_changed","import_concurrent_change","invalid_import_request","invalid_import_options","import_request_reused","share_unavailable","unsupported_share_version","invalid_share_snapshot","recipient_limit"].includes(e?.data?.code)){
        clearPending();prepared=null;stage=preview?"options":"code";
      }
      throw e;
    }
    if(!active())return;
    if(!r.result?.counts)throw new Error("Invalid response");
    clearPending();result=r.result;stage="success";prepared=null;preview=null;code="";refreshFailed=false;
    await refreshImportedData();
  }
  // An import that committed must never be resubmitted just to refresh the UI.
  async function refreshImportedData(){
    try{
      const [cs,es]=await Promise.all([api("GET","/courses"),api("GET","/schedule")]);
      if(!active())return;
      if(!Array.isArray(cs)||!Array.isArray(es))throw new Error("Invalid response");
      state.courses=cs.map(c=>window.OrbivyxOfflineEdit?.overlayGrades?.(c)||c);state.scheduleEntries=es;renderAll();
      window.invalidateHomeAttendance?.();
      refreshFailed=false;
    }catch{if(active())refreshFailed=true;}
  }
  function close(){if(busy)return;dlg.close();generated=null;code="";preview=null;prepared=null;result=null;label="";courses=[];shares=[];selected.clear();userId=null;ownerToken=null;pending=null;dlg.innerHTML="";trigger.focus();}
  window.OrbivyxCloseScheduleSharing=()=>{if(dlg.open){if(busy){dlg.close();dlg.innerHTML="";}else close();}};
  dlg.addEventListener("cancel",e=>{e.preventDefault();close();});
  dlg.addEventListener("toggle",e=>{
    if(e.target.matches("[data-name-fold]"))nameOpen=e.target.open;
    if(e.target.matches("[data-history]"))historyOpen=e.target.open;
  },true);
  dlg.addEventListener("input",e=>{
    if(e.target.matches("[data-search]")){search=e.target.value;filterRows();return;}
    if(busy)return;
    if(e.target.matches("[data-label]"))label=e.target.value;
    if(e.target.matches("[data-code]")){code=e.target.value;dlg.querySelector('[data-action="preview"]').disabled=!code.trim();}
  });
  dlg.addEventListener("change",e=>{
    if(busy)return;
    const target=e.target;
    if(target.matches("[data-course]")){
      if(target.checked&&selected.size>=100){target.checked=false;notice=T("limit_courses");render();return;}
      if(target.checked)selected.add(target.dataset.course);else selected.delete(target.dataset.course);
      dlg.querySelector("[data-selected]").textContent=countText();
      dlg.querySelector('[data-action="toggle-all"]').textContent=toggleText();
      dlg.querySelector('[data-action="generate"]').disabled=!selected.size;
    }
    if(target.matches("[data-option]")){
      options[target.dataset.option]=target.checked;
      if(!options.schedule){options.allowOverlaps=false;options.keepUnknownParity=false;}
      prepared=null;advanced=!!dlg.querySelector("[data-advanced]")?.open;render();
    }
  });
  dlg.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.matches("[data-code]")&&!busy&&code.trim()){e.preventDefault();run(lookup);}});
  dlg.addEventListener("click",e=>{
    const b=e.target.closest("[data-action]");if(!b||busy||!active())return;
    switch(b.dataset.action){
      case "close":close();break;
      case "send":tab="send";error=notice="";ownerLoaded?render():run(loadOwner);break;
      case "receive":tab="receive";error=notice="";render();if(stage==="code"&&!pending)dlg.querySelector("[data-code]")?.focus();break;
      case "load":run(loadOwner);break;
      case "toggle-all":
        if(selected.size===Math.min(courses.length,100)){selected.clear();notice="";}
        else {selected=new Set(courses.slice(0,100).map(c=>c.id));notice=courses.length>100?T("limit_courses"):"";}
        render();break;
      case "paste":{
        const id=userId;
        navigator.clipboard.readText().then(value=>{
          if(!active()||id!==userId||tab!=="receive"||stage!=="code"||busy)return;
          if(!/^(?:ORB[- ]?)?[0-9A-HJKMNP-TV-Z]{4}[- ]?[0-9A-HJKMNP-TV-Z]{4}[- ]?[0-9A-HJKMNP-TV-Z]{4}$/i.test(value.trim())){error=T("invalid");render();return;}
          code=value.trim().toUpperCase();error="";render();
        }).catch(()=>{if(active()&&id===userId){error=T("manual");render();}});
        break;
      }
      case "all":selected=new Set(courses.slice(0,100).map(c=>c.id));notice=courses.length>100?T("limit_courses"):"";render();break;
      case "clear":selected.clear();render();break;
      case "generate":run(generate);break;
      case "another":generated=null;notice="";render();break;
      case "copy":{
        const value=generated?.code;if(!value)return;
        // Clipboard API needs a user gesture. Fallback selects the readonly input.
        const fallback=()=>{if(!active())return;const el=dlg.querySelector(".osh-code-value");el?.focus();el?.select();notice=T("copy_manual");dlg.querySelector(".osh-body")?.insertAdjacentHTML("afterbegin",'<div class="osh-notice" role="status">'+esc(notice)+'</div>');};
        if(navigator.clipboard?.writeText)navigator.clipboard.writeText(value).then(()=>{if(active()){notice=T("copied");render();}}).catch(fallback);else fallback();break;
      }
      case "revoke":
        if(confirm(T("confirm_revoke")))run(async()=>{const r=requireOk(await api("DELETE","/schedule/shares/"+encodeURIComponent(b.dataset.id)));if(active()){shares=shares.map(s=>s.id===r.share.id?r.share:s);if(generated?.share.id===r.share.id)generated=null;notice=T("revoked_ok");}});break;
      case "preview":run(lookup);break;
      case "change-code":stage="code";preview=null;prepared=null;code="";error=notice="";render();break;
      case "review":run(review);break;
      case "back":stage="options";prepared=null;error=notice="";render();break;
      case "confirm":
        if(prepared?.plan?.hasChanges)run(()=>execute({code:code.trim(),options:prepared.plan.options,planFingerprint:prepared.planFingerprint,requestId:crypto.randomUUID(),confirm:true}));break;
      case "retry-import":run(()=>execute(pending));break;
      case "retry-refresh":if(stage==="success"&&result)run(refreshImportedData);break;
    }
  });
  trigger.addEventListener("click",()=>{
    if(!state.user?.id||dlg.open||busy)return;
    search=screen="";historyOpen=nameOpen=false;userId=state.user.id;ownerToken=token;tab="send";stage="code";options=defaults();advanced=false;error=notice="";ownerLoaded=false;pending=getPending();
    if(pending)tab="receive";
    render();dlg.showModal();if(tab==="send")run(loadOwner);
  });
  new MutationObserver(()=>{translateTrigger();if(active()&&!busy)render();}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
})();
