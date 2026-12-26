/* Orbivyx 30.5.1 — dedicated, local-only Grade Planner workspace. */
(()=>{
  "use strict";
  const nav=document.getElementById("grades-workspace-nav");
  const root=document.getElementById("orbivyx-grade-planner");
  const selector=document.getElementById("grades-course-select");
  const tab=document.getElementById("tab-grades");
  const body=document.getElementById("grades-body");
  const empty=document.getElementById("grades-empty-state");
  if(!nav||!root||!selector||!tab||!body||!empty)return;

  const tr=(ro,en)=>window.currentLang==="en"?en:ro;
  const esc=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const number=(v,d=6)=>Number(v).toLocaleString(tr("ro-RO","en-GB"),{maximumFractionDigits:d});
  const score=v=>v==null?"—":Number(v).toLocaleString(tr("ro-RO","en-GB"),{minimumFractionDigits:2,maximumFractionDigits:2});
  const n=s=>typeof s==="string"&&s.trim()!==""?Number(s):NaN;
  const engine=()=>window.OrbivyxGradePlanner;
  const current=()=>state.courses.find(c=>c.id===activeGradesCourseId);
  let owner=null,view="catalog";
  const drafts=new Map();
  const identity=()=>state.user?.id!=null&&token?JSON.stringify([state.user.id,token]):null;
  function syncOwner(){
    const next=identity();
    if(next!==owner){drafts.clear();view="catalog";owner=next;root.replaceChildren();}
    return !!next;
  }
  function clear(){
    owner=null;view="catalog";drafts.clear();root.replaceChildren();root.hidden=true;nav.hidden=true;
  }
  const signature=c=>JSON.stringify([c.gradingPolicy??null,(c.gradingCategories||[]).map(g=>[g.id,g.name,g.weight])]);
  const method=p=>p.mode==="weighted"?tr("Ponderi","Weighted"):p.mode==="points"?tr("Punctaj","Points"):tr("Medie","Average");
  const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+({catalog:"M4 4h16v16H4z M8 8h8M8 12h8M8 16h5",planner:"M3 19h18M5 15l5-5 4 3 6-7M15 6h5v5",plus:"M12 5v14M5 12h14",close:"M6 6l12 12M18 6 6 18",arrow:"M5 12h14m-6-6 6 6-6 6",lock:"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",target:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 12h.01"}[k])+'"/></svg>';
  function labels(){
    nav.setAttribute("aria-label",tr("Secțiuni note","Grade workspaces"));
    selector.setAttribute("aria-label",tr("Alege materia","Choose subject"));
    for(const [key,label] of [["catalog",tr("Catalog","Gradebook")],["planner",tr("Planificator","Planner")]]){
      const b=nav.querySelector('[data-gwp-view="'+key+'"]');
      b.innerHTML=icon(key)+esc(label);b.setAttribute("aria-pressed",String(view===key));
    }
  }
  function maxDefault(c,p,id){
    if(p.bonus.categoryIds.includes(id))return String(p.bonus.maxExtra);
    if(p.mode==="points")return "";
    // Reuse a consistent, previously recorded scale for the same category.
    const maxima=new Set((c.grades||[]).filter(g=>g.categoryId===id).map(g=>g.maxValue??10).filter(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0.000001&&v<=1000000));
    return String(maxima.size===1?[...maxima][0]:p.scaleMax);
  }
  function makeRow(c,p,rows=[]){
    const categories=c.gradingCategories||[];
    const regular=categories.filter(g=>!p.bonus.categoryIds.includes(g.id));
    const used=new Set(rows.map(r=>r.categoryId)),recorded=new Set((c.grades||[]).map(g=>g.categoryId));
    const cat=regular.find(g=>!used.has(g.id)&&!recorded.has(g.id))||regular.find(g=>!used.has(g.id))||regular[0]||categories[0];
    const categoryId=cat?.id||"";
    return {categoryId,value:"",maxValue:maxDefault(c,p,categoryId)};
  }
  function makeDraft(c,p,mode="simulate",notice=false){
    return {signature:signature(c),mode,rows:[makeRow(c,p)],unknown:0,target:p.passMark==null?"":String(p.passMark),notice};
  }
  function draftFor(c,p){
    let d=drafts.get(c.id);
    if(!d||d.signature!==signature(c)){
      d=makeDraft(c,p,"simulate",!!d);
      drafts.set(c.id,d);
    }
    return d;
  }
  function gradeText(v,max){
    return esc(score(v))+' <small>/ '+esc(number(max))+'</small>';
  }
  function exactText(v,max){
    return esc(number(v,20))+' <small>/ '+esc(number(max,20))+'</small>';
  }
  function message(e){
    const pairs={
      planner_target:["Ținta trebuie să fie între 0 și nota maximă.","Your target must be between zero and the maximum grade."],
      planner_category:["Alege o categorie de evaluare.","Choose an assessment category."],
      planner_limit:["Poți planifica maximum 30 de evaluări.","You can plan up to 30 assessments."],
      points_target_exceeded:["Maximele evaluărilor depășesc totalul de puncte al materiei.","The planned assessment maxima exceed the subject's points total."],
      grade_out_of_range:["Verifică nota și maximul posibil.","Check the grade and its possible maximum."],
      invalid_weight:["Verifică ponderile din configurări.","Check the weights in settings."],
      weight_exceeds_total:["Ponderile depășesc 100%.","Weights exceed 100%."]
    };
    return tr(...(pairs[e?.code]||["Verifică sistemul de evaluare salvat.","Check the saved grading setup."]));
  }
  const button=(action,label,cls="",i="")=>`<button type="button" class="gwp-button ${cls}" data-gwp-action="${action}">${i?icon(i):""}${esc(label)}</button>`;
  function field(key,value,label,max=1000000,min=0){
    return `<label class="gwp-field"><span>${esc(label)}</span><input type="number" step="any" inputmode="decimal" min="${min}" max="${max}" value="${esc(value)}" placeholder="—" data-gwp-field="${key}"></label>`;
  }
  function row(c,p,d,r,i){
    const unknown=d.mode==="target"&&d.unknown===i;
    return `<div class="gwp-evaluation ${unknown?"gwp-unknown-row":""}" data-gwp-row="${i}">
      <div class="gwp-evaluation-head">
        <label class="gwp-field"><span>${tr("Categorie","Category")}</span><select data-gwp-field="categoryId">${(c.gradingCategories||[]).map(g=>{
          const suffix=p.bonus.categoryIds.includes(g.id)?tr(" · bonus"," · bonus"):p.mode==="weighted"?" · "+number(g.weight)+"%":"";
          return `<option value="${esc(g.id)}" ${g.id===r.categoryId?"selected":""}>${esc(g.name+suffix)}</option>`;
        }).join("")}</select></label>
        ${d.rows.length>1?`<button type="button" class="gwp-icon-button" data-gwp-action="remove" aria-label="${tr("Elimină evaluarea","Remove assessment")}" title="${tr("Elimină evaluarea","Remove assessment")}">${icon("close")}</button>`:""}
      </div>
      <div class="gwp-fields">
        ${unknown?`<div class="gwp-field"><span>${p.mode==="points"?tr("Puncte de aflat","Points to find"):tr("Notă de aflat","Grade to find")}</span><output class="gwp-unknown-value" data-gwp-required>—</output></div>`:field("value",r.value,p.mode==="points"?tr("Puncte estimate","Expected points"):tr("Notă estimată","Expected grade"))}
        ${field("maxValue",r.maxValue,tr("Maxim posibil","Possible maximum"),1000000,0.000001)}
      </div>
      ${d.mode==="target"?(unknown?`<small class="gwp-unknown-label">${icon("target")}${tr("Calculăm această evaluare","Calculating this assessment")}</small>`:button("unknown",tr("Calculează nota aici","Find grade here"),"gwp-link")):""}
    </div>`;
  }
  function thresholds(r){
    const rows=[];
    if(r.globalThreshold)rows.push({name:tr("Prag general","Overall threshold"),detail:number(r.globalThreshold.minimum)+" / "+number(r.scaleMax),status:r.globalThreshold.status});
    for(const m of r.requirements||[]) rows.push({name:r.categories.find(g=>g.id===m.categoryId)?.name||"",detail:number(m.minPercent)+"%"+(m.actualPercent==null?"":" · "+number(m.actualPercent)+"%"),status:m.status});
    if(!rows.length)return "";
    const met=rows.filter(x=>x.status==="met_so_far").length;
    return `<details class="gwp-requirements"><summary><span>${tr("Condiții de promovare","Passing requirements")}</span><span class="${met===rows.length?"gwp-good":"gwp-muted"}">${met}/${rows.length}</span></summary>
    <div>${rows.map(m=>`<div class="gwp-requirement"><span>${esc(m.name)}<small>${esc(m.detail)}</small></span><strong class="${m.status==="met_so_far"?"gwp-good":m.status==="below_so_far"?"gwp-bad":"gwp-muted"}">${m.status==="met_so_far"?tr("Atins","Met"):m.status==="below_so_far"?tr("Sub prag","Below threshold"):tr("Neevaluat","Not assessed")}</strong></div>`).join("")}</div></details>`;
  }
  function warnings(r){
    const messages={
      weight_total_not_100:tr("Ponderile nu totalizează 100%.","Weights do not total 100%."),
      invalid_legacy_grades:tr("Unele note vechi nevalide au fost excluse.","Some invalid legacy grades were excluded."),
      invalid_weights:tr("Verifică ponderile din configurări.","Check the weights in settings."),
      recorded_max_exceeds_target:tr("Maximele înregistrate depășesc totalul planificat.","Recorded maxima exceed the planned total.")
    };
    return (r?.warnings||[]).map(k=>messages[k]?`<p class="gwp-warning">${esc(messages[k])}</p>`:"").join("");
  }
  function renderRange(range,max){
    if(range?.minimum==null||range.maximum==null)return "";
    const start=Math.max(0,Math.min(100,range.minimum/max*100));
    const end=Math.max(start,Math.min(100,range.maximum/max*100));
    return `<div class="gwp-range"><span>${tr("Interval posibil în plan","Possible range in plan")}</span><strong>${esc(score(range.minimum))} – ${esc(score(range.maximum))} <small>/ ${esc(number(max))}</small></strong>
    <div class="gwp-track" aria-hidden="true"><span style="left:${start}%;width:${end-start}%"></span></div></div>`;
  }
  function update(c,p,d){
    const output=root.querySelector("[data-gwp-result]");
    if(!output)return;
    const wasOpen=output.querySelector(".gwp-requirements")?.open;
    const baseline=computeGradingResult(c);
    const targetMode=d.mode==="target";
    const planned=d.rows.map(r=>({categoryId:r.categoryId,value:n(r.value),maxValue:n(r.maxValue)}));
    const completeMax=d.rows.every(r=>r.maxValue.trim()!=="");
    const completeGrades=d.rows.every((r,i)=>(targetMode&&i===d.unknown)||r.value.trim()!=="");
    let estimate=null,answer=null,range=null,hint="",error="";
    try{
      if(!completeMax)hint=tr("Introdu maximul fiecărei evaluări.","Enter the maximum for each assessment.");
      else if(targetMode){
        if(!d.target.trim())hint=tr("Alege nota finală dorită.","Enter the final grade you want.");
        else if(!completeGrades)hint=tr("Completează notele estimate pentru celelalte evaluări.","Enter expected grades for the other assessments.");
        else{
          answer=engine().solveScenario(c,planned,d.unknown,n(d.target));estimate=answer.result;
          if(answer.status==="unreachable")hint=tr("Ținta nu poate fi atinsă cu evaluarea aleasă și celelalte estimări.","The target is not reachable with this assessment and the other estimates.");
          if(answer.status==="no_base")hint=tr("Bonusurile singure nu pot produce o medie.","Bonuses alone cannot produce a grade.");
        }
      } else {
        range=engine().range(c,planned);
        if(!completeGrades)hint=tr("Introdu notele estimate pentru a vedea rezultatul.","Enter expected grades to see your result.");
        else{
          estimate=engine().simulate(c,planned);
          if(estimate.score===null)hint=tr("Adaugă și o evaluare obișnuită.","Add a regular assessment as well.");
        }
      }
    }catch(e){error=message(e);}
    const delta=estimate?.score!=null&&baseline?.score!=null?estimate.score-baseline.score:null;
    const required=answer?.required==null?"—":exactText(answer.required,answer.maxValue);
    const unknown=root.querySelector("[data-gwp-required]");
    if(unknown)unknown.innerHTML=required;
    const caption=targetMode?(p.mode==="points"?tr("Puncte necesare","Required points"):tr("Notă necesară","Required grade")):tr("Rezultat estimat","Estimated result");
    const footer=targetMode&&estimate?.score!=null?`<div class="gwp-subresult"><span>${answer.status==="unreachable"?tr("Cel mai bun rezultat posibil","Best possible result"):tr("Rezultat cu această notă","Result with this grade")}</span><strong>${gradeText(estimate.score,p.scaleMax)}</strong></div>`:"";
    let progress="";
    if(p.mode==="points"&&completeMax&&planned.every(r=>Number.isFinite(r.maxValue)&&r.maxValue>0)){
      const future=planned.filter(r=>!p.bonus.categoryIds.includes(r.categoryId)).reduce((sum,r)=>sum+r.maxValue,0);
      const left=p.pointsTarget-(baseline?.recordedMaxPoints??0)-future;
      progress=`<div class="gwp-subresult"><span>${left>=0?tr("Puncte maxime neplanificate","Unplanned possible points"):tr("Puncte peste total","Points over total")}</span><strong class="${left<0?"gwp-bad":""}">${esc(number(Math.abs(left)))}</strong></div>`;
    }
    output.innerHTML=`<div class="gwp-result-head"><span>${tr("Rezultatul planului","Plan result")}</span><span class="gwp-method">${esc(method(p))}</span></div>
      <div class="gwp-score-grid"><div class="gwp-score-item"><span>${tr("Acum","Current")}</span><strong>${gradeText(baseline?.score,p.scaleMax)}</strong></div>
      <div class="gwp-score-item gwp-main-score"><span>${caption}</span><strong>${targetMode?required:gradeText(estimate?.score,p.scaleMax)}</strong></div></div>
      ${!targetMode&&delta!==null?`<div class="gwp-delta ${delta>0?"gwp-good":delta<0?"gwp-bad":""}">${delta>0?"+":delta<0?"−":""}${esc(score(Math.abs(delta)))} ${tr("față de rezultatul curent","vs. current result")}</div>`:""}
      ${footer}${renderRange(range,p.scaleMax)}${progress}
      ${error?`<p class="gwp-error" role="alert">${esc(error)}</p>`:hint?`<p class="gwp-hint">${esc(hint)}</p>`:""}
      ${warnings(estimate||baseline)}${estimate?thresholds(estimate):""}
      <p class="gwp-disclaimer">${tr("Estimare pentru evaluările din plan; nu garantează nota finală.","Estimate for the planned assessments; not a guaranteed final grade.")}</p>`;
    if(wasOpen&&output.querySelector(".gwp-requirements"))output.querySelector(".gwp-requirements").open=true;
  }
  function render(c){
    let p;
    try{p=engine().policyFor(c);}catch(e){
      root.innerHTML=`<div class="gwp-card gwp-empty"><h3>${tr("Planificator de note","Grade planner")}</h3><p class="gwp-error">${esc(message(e))}</p>${button("configure",tr("Verifică evaluarea","Check grading setup"),"gwp-primary","arrow")}</div>`;return;
    }
    if(!c.gradingCategories?.length){
      root.innerHTML=`<div class="gwp-card gwp-empty"><h3>${tr("Planificator de note","Grade planner")}</h3><p>${tr("Adaugă prima categorie de note ca să poți planifica evaluările.","Add a grade category to start planning assessments.")}</p>${button("configure",tr("Configurează evaluarea","Set up grading"),"gwp-primary","arrow")}</div>`;return;
    }
    const d=draftFor(c,p),targetMode=d.mode==="target";
    const presets=[...new Set([p.passMark,Math.round(p.scaleMax*0.8*1000000)/1000000,p.scaleMax].filter(x=>x!=null&&x>0&&x<=p.scaleMax))];
    root.innerHTML=`<div class="gwp-heading"><div><h3>${tr("Planificator de note","Grade planner")}</h3></div>${button("reset",tr("Resetează","Reset"),"gwp-link")}</div>
    ${d.notice?`<p class="gwp-notice">${tr("Regulile evaluării s-au schimbat. Planul a fost resetat.","Grading rules changed. The plan was reset.")}</p>`:""}
    <div class="gwp-modes" role="group" aria-label="${tr("Modul planului","Planning mode")}">
      <button type="button" data-gwp-action="simulate" aria-pressed="${!targetMode}">${icon("planner")}${tr("Simulează","Simulate")}</button>
      <button type="button" data-gwp-action="target" aria-pressed="${targetMode}">${icon("target")}${tr("Atinge o țintă","Reach a target")}</button>
    </div>
    <div class="gwp-layout">
      <aside class="gwp-card gwp-result" aria-live="polite" data-gwp-result></aside>
      <div class="gwp-editor">
        ${targetMode?`<section class="gwp-card gwp-target" data-gwp-row="target"><div><h4>${tr("Ce notă finală îți dorești?","What final grade are you aiming for?")}</h4><p class="gwp-hint">${tr("Alege evaluarea de calculat și estimează restul.","Choose the assessment to solve and estimate the rest.")}</p></div><div class="gwp-target-line">${field("target",d.target,tr("Ținta mea","My target"),p.scaleMax)}<div class="gwp-presets">${presets.map(v=>`<button type="button" data-gwp-action="preset" data-gwp-value="${v}">${esc(number(v))}${v===p.passMark?' <small>'+tr("prag","pass")+'</small>':""}</button>`).join("")}</div></div></section>`:""}
        <section class="gwp-card gwp-evaluations"><div class="gwp-section-heading"><h4>${tr("Evaluări viitoare","Upcoming assessments")}</h4><span>${d.rows.length}</span></div>
          <div class="gwp-list">${d.rows.map((r,i)=>row(c,p,d,r,i)).join("")}</div>
          ${button("add",tr("Adaugă evaluare","Add assessment"),"gwp-add","plus")}
          ${d.rows.length>=engine().MAX_ASSESSMENTS?`<p class="gwp-hint">${tr("Ai atins limita planului.","Plan limit reached.")}</p>`:""}
        </section>
        <p class="gwp-private">${icon("lock")}${tr("Plan temporar, privat. Catalogul rămâne neschimbat.","Private, temporary plan. Your gradebook stays unchanged.")}</p>
      </div>
    </div>`;
    if(d.rows.length>=engine().MAX_ASSESSMENTS)root.querySelector('[data-gwp-action="add"]').disabled=true;
    update(c,p,d);
  }
  // Returns true only when the planner owns the Notes content.
  function refresh(){
    const loggedIn=syncOwner();
    const c=loggedIn?current():null;
    nav.hidden=!loggedIn||!state.courses.length;
    labels();
    const active=!!c&&view==="planner";
    root.hidden=!active;
    tab.classList.toggle("gwp-active",active);
    if(!active)return false;
    body.classList.add("hidden");empty.classList.add("hidden");
    render(c);return true;
  }
  function open(courseId){
    if(!syncOwner()||!state.courses.some(c=>c.id===courseId))return;
    activeGradesCourseId=courseId;view="planner";
    closeModal();switchTab("grades");
    tab.scrollIntoView({block:"start",behavior:"auto"});
  }
  nav.addEventListener("click",e=>{
    const b=e.target.closest("[data-gwp-view]");
    if(!b||!syncOwner()||!current())return;
    if(!["catalog","planner"].includes(b.dataset.gwpView))return;
    view=b.dataset.gwpView;renderGradesTab();
  });
  function context(){
    if(!syncOwner()||view!=="planner"||root.hidden||!tab.classList.contains("active"))return null;
    const c=current();if(!c)return null;
    return {c};
  }
  root.addEventListener("click",e=>{
    const b=e.target.closest("[data-gwp-action]");if(!b)return;
    const ctx=context();if(!ctx){refresh();return;}
    const {c}=ctx,action=b.dataset.gwpAction;
    if(action==="configure"){
      const startOwner=owner,id=c.id;
      Promise.resolve(openCourseDetail(id)).then(()=>{if(identity()===startOwner&&activeCourseDetailId===id)window.OrbivyxCourseHub?.showSettings();}).catch(()=>{});
      return;
    }
    let p;try{p=engine().policyFor(c);}catch{return;}
    let d=draftFor(c,p);d.notice=false;
    const i=Number(b.closest("[data-gwp-row]")?.dataset.gwpRow);
    if(action==="simulate"||action==="target"){d.mode=action;}
    else if(action==="add"&&d.rows.length<engine().MAX_ASSESSMENTS)d.rows.push(makeRow(c,p,d.rows));
    else if(action==="remove"&&d.rows.length>1&&Number.isInteger(i)&&i>=0&&i<d.rows.length){
      d.rows.splice(i,1);
      if(i<d.unknown)d.unknown--;
      else if(d.unknown>=d.rows.length)d.unknown=d.rows.length-1;
    }else if(action==="unknown"&&Number.isInteger(i)&&i>=0&&i<d.rows.length)d.unknown=i;
    else if(action==="reset"){d=makeDraft(c,p,d.mode);drafts.set(c.id,d);}
    else if(action==="preset"){const v=Number(b.dataset.gwpValue);if(!Number.isFinite(v)||v<0||v>p.scaleMax)return;d.target=String(v);}
    else return;
    render(c);
    if(action==="add")root.querySelector(`[data-gwp-row="${d.rows.length-1}"] select`)?.focus({preventScroll:true});
    else if(action==="remove")root.querySelector('[data-gwp-action="add"]')?.focus({preventScroll:true});
    else if(action==="unknown")root.querySelector(`[data-gwp-row="${d.unknown}"] select`)?.focus({preventScroll:true});
    else if(action==="preset")root.querySelector('[data-gwp-field="target"]')?.focus({preventScroll:true});
    else root.querySelector(`[data-gwp-action="${action}"]`)?.focus({preventScroll:true});
  });
  function input(e){
    const el=e.target.closest("[data-gwp-field]");if(!el)return;
    const ctx=context();if(!ctx){refresh();return;}
    const {c}=ctx;let p;
    try{p=engine().policyFor(c);}catch{refresh();return;}
    const d=drafts.get(c.id);
    if(!d||d.signature!==signature(c)){refresh();return;}
    d.notice=false;
    const field=el.dataset.gwpField,group=el.closest("[data-gwp-row]")?.dataset.gwpRow;
    if(group==="target"&&field==="target")d.target=el.value;
    else{
      const i=Number(group),r=d.rows[i];
      if(!r||!["categoryId","value","maxValue"].includes(field))return;
      r[field]=el.value;
      if(field==="categoryId"){
        r.value="";r.maxValue=maxDefault(c,p,r.categoryId);
        render(c);root.querySelector(`[data-gwp-row="${i}"] select`)?.focus({preventScroll:true});return;
      }
    }
    update(c,p,d);
  }
  root.addEventListener("input",e=>{if(e.target.tagName!=="SELECT")input(e);});
  root.addEventListener("change",e=>{if(e.target.tagName==="SELECT")input(e);});
  new MutationObserver(()=>{labels();if(tab.classList.contains("active"))refresh();})
    .observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  window.OrbivyxGradePlannerUI=Object.freeze({open,refresh,clear});
  labels();
  if(tab.classList.contains("active"))refresh();
})();
