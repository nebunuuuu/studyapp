/* Native Exam Command Center. Cloud CAS saves; no separate local exam copy. */
(function(){
"use strict";
const M=window.OrbivyxExamModel,host=document.getElementById("exam-center-host");if(!M||!host)return;
const tr=(ro,en)=>window.currentLang==="en"?en:ro;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const mins=n=>n<60?n+" min":Math.floor(n/60)+" h"+(n%60?" "+n%60+" min":"");
const pretty=d=>new Date(d+"T12:00:00").toLocaleDateString(window.currentLang==="en"?"en-GB":"ro-RO",{day:"numeric",month:"short"});
const dateLabel=e=>e.days===0?tr("Astăzi","Today"):e.days===1?tr("Mâine","Tomorrow"):e.days<0?tr("Trecut","Past"):tr("în ","in ")+e.days+tr(" zile"," days");
const btn=(a,txt,cls="",attrs="")=>'<button type="button" class="ec-btn '+cls+'" data-ec="'+a+'" '+attrs+'>'+esc(txt)+'</button>';
const el=(tag,cls,content)=>'<'+tag+' class="'+cls+'">'+content+'</'+tag+'>';
let owner=null,snapshot=null,pending=null,busy=false,loading=false,error="",view="today",selected=null,editTopic=null,weekOpen=false,seq=0,controller=null,focus=null,focusInterval=null,renderedDay=null,expiryTimer=null;
const identity=()=>state.user?.id&&token?{id:state.user.id,token}:null;
const current=()=>!!owner&&state.user?.id===owner.id&&token===owner.token;
const visible=()=>document.getElementById("tab-exam-center")?.classList.contains("active");
const premium=()=>current()&&!!window.OrbivyxMathStudio?.activePass?.(state.wallet);
const online=()=>navigator.onLine!==false&&!window.OrbivyxOfflineEdit?.offline?.();
const writable=()=>premium()&&online()&&snapshot&&!busy&&!loading&&!pending;
const id=()=>crypto.randomUUID();
const model=()=>snapshot?.plan||M.empty();
const computed=()=>M.schedule(state.tasks||[],state.courses||[],model(),M.today());
const disabled=()=>writable()?"":"disabled";
const keyAttrs=(examId,topicId)=>'data-exam="'+esc(examId)+'"'+(topicId?' data-topic="'+esc(topicId)+'"':'');
function reset(){
 ++seq;controller?.abort();controller=null;clearInterval(focusInterval);clearTimeout(expiryTimer);focusInterval=expiryTimer=null;owner=snapshot=pending=focus=null;busy=loading=false;error="";view="today";selected=null;editTopic=null;weekOpen=false;host.replaceChildren();
}
function guardLogout(force=false){
 if(!force&&(busy||pending||focus)&&!confirm(tr("Ai o salvare neconfirmată sau o sesiune de studiu activă. Ieși oricum?","A save is unconfirmed or a study session is active. Sign out anyway?")))return false;
 reset();return true;
}
async function request(method,body){
 const ctl=new AbortController();controller=ctl;const timer=setTimeout(()=>ctl.abort(),12000),session=owner;
 try{
  const r=await fetch("/api/exam-center",{method,headers:{Authorization:"Bearer "+session.token,"Content-Type":"application/json"},cache:"no-store",credentials:"same-origin",signal:ctl.signal,...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(data.error||"unavailable"),{status:r.status,data});return M.response(data);
 }finally{clearTimeout(timer);if(controller===ctl)controller=null;}
}
function message(e){
 if(e?.message==="exam_migration_required")return tr("Planificatorul necesită migrarea 34.1.","The planner needs the 34.1 migration.");
 if(e?.status===403)return tr("Semester Pass este necesar pentru modificări.","Semester Pass is required for edits.");
 if(e?.status===401)return tr("Sesiune expirată. Reconectează-te.","Session expired. Sign in again.");
 return tr("Conexiune indisponibilă sau salvare neconfirmată.","Connection unavailable or save unconfirmed.");
}
async function load(){
 if(!current()||busy||loading||pending||!online())return;
 const s=++seq;loading=true;error="";render();
 try{const r=await request("GET");if(s===seq&&current())snapshot=r;}
 catch(e){if(s===seq&&current())error=message(e);}
 finally{if(s===seq&&current()){loading=false;render();}}
}
async function submit(){
 if(!current()||!pending||busy||!online())return;
 const s=++seq,attempt=pending;busy=true;error="";render();
 try{
  const r=await request("PUT",attempt);if(s!==seq||!current())return;
  snapshot=r;pending=null;editTopic=null;
  if(focus?.saving){focus=null;clearInterval(focusInterval);focusInterval=null;}
 }catch(e){
  if(s!==seq||!current())return;
  if(e?.status===409){try{snapshot=M.response(e.data);error=tr("Planul s-a schimbat pe alt dispozitiv. Modificarea ta nu a fost aplicată. Verifică ultima versiune și repetă acțiunea.","The plan changed on another device. Your edit was not applied. Review the latest version and repeat.");pending=null;}catch{error=message(e);}}
  else if([400,401,403].includes(e?.status)){error=message(e);pending=null;}
  else error=message(e);
  if(!pending&&focus)focus.saving=false;
 }finally{if(s===seq&&current()){busy=false;render();}}
}
function change(fn){
 if(!writable())return;
 try{const p=M.plan(model()),next=M.plan(fn(p)||p);if(M.same(p,next)&&M.same(model(),next))return;pending={revision:snapshot.revision,plan:next};submit();}
 catch(e){error=tr("Verifică datele și limitele planului (50 examene, 40 capitole/examen).","Check the plan limits (50 exams, 40 topics/exam).");render();}
}
function open(){
 const who=identity();if(!who){reset();return;}
 if(!owner||owner.id!==who.id||owner.token!==who.token){reset();owner=who;}
 render();if(!pending)load();
}
function refresh(){if(visible()){if(!current()){open();return;}render();}}
function focusText(){
 if(!focus)return "";
 const left=focus.end?Math.max(0,Math.ceil((focus.end-Date.now())/1000)):focus.left;
 return String(Math.floor(left/60)).padStart(2,"0")+":"+String(left%60).padStart(2,"0");
}
function tick(){
 if(!current()||!focus){clearInterval(focusInterval);focusInterval=null;return;}
 const node=host.querySelector("[data-ec-clock]");if(node)node.textContent=focusText();
 if(focus.end&&Date.now()>=focus.end){focus.end=null;focus.left=0;render();}
}
function start(examId,topicId,minutes){
 if(!writable()||focus)return;
 const d=computed(),item=d.today.items.find(x=>x.examId===examId&&x.topicId===topicId);
 if(!item||minutes!==Math.min(25,item.minutes))return;
 focus={examId,topicId,minutes,title:item.title,exam:item.exam,left:minutes*60,end:Date.now()+minutes*60000,saving:false};focusInterval=setInterval(tick,1000);render();
}
function focusCard(){
 if(!focus)return "";
 return '<article class="ec-focus ec-card"><div class="ec-kicker">'+tr("SESIUNE DE STUDIU","FOCUS SESSION")+'</div><div class="ec-focus-row"><div><h3>'+esc(focus.title)+'</h3><div class="ec-muted">'+esc(focus.exam)+'</div></div><strong class="ec-clock" data-ec-clock>'+focusText()+'</strong></div><div class="ec-actions">'+
 btn("pause",focus.end?tr("Pauză","Pause"):tr("Continuă","Resume"),"",focus.left===0||busy?"disabled":"")+
 btn("finish",tr("Am terminat","Finished"),"ec-primary",writable()?"":"disabled")+btn("cancel-focus",tr("Anulează","Cancel"),"ec-quiet",busy||focus.saving?"disabled":"")+'</div><small class="ec-muted">'+tr("Timpul se înregistrează doar când confirmi finalizarea.","Time is logged only when you confirm completion.")+'</small></article>';
}
function nextCard(e){
 if(!e)return '<article class="ec-hero ec-empty"><span class="ec-kicker">'+tr("SESIUNEA TA","YOUR EXAMS")+'</span><h2>'+tr("Un loc pentru toate examenele","One place for every exam")+'</h2><p>'+tr("Adaugă primul examen. Îl vei regăsi și în Task-uri.","Add your first exam. It will also appear in Tasks.")+'</p>'+btn("new",tr("+ Adaugă examen","+ Add exam"),"ec-primary")+'</article>';
 const urgency=e.days<=2?"ec-urgent":"";
 return '<article class="ec-hero '+urgency+'"><div class="ec-hero-copy"><span class="ec-kicker">'+tr("URMĂTORUL EXAMEN","NEXT EXAM")+'</span><h2>'+esc(e.title)+'</h2><p>'+esc(e.course||tr("Fără materie","No course"))+' · '+esc(pretty(e.due))+'</p>'+btn("exam",e.topics.length?tr("Vezi pregătirea","View preparation"):premium()?tr("Construiește planul","Build my plan"):tr("Vezi examenul","View exam"),"ec-primary",keyAttrs(e.id))+'</div><div class="ec-orbit" aria-label="'+esc(dateLabel(e))+'"><div class="ec-orbit-inner"><strong>'+e.days+'</strong><span>'+tr(e.days===1?"zi":"zile",e.days===1?"day":"days")+'</span></div></div></article>';
}
function countdown(e){
 if(e.completed)return '<span class="ec-countdown ec-countdown-done">✓</span>';
 if(e.days<0)return '<span class="ec-countdown ec-countdown-past">'+tr("Trecut","Past")+'</span>';
 return '<span class="ec-countdown '+(e.days<=2?"ec-countdown-urgent":"")+'" aria-label="'+esc(dateLabel(e))+'"><strong>'+e.days+'</strong><small>'+tr(e.days===1?"zi":"zile",e.days===1?"day":"days")+'</small></span>';
}
function examRow(e){
 return '<button class="ec-exam-row" data-ec="exam" '+keyAttrs(e.id)+'><span class="ec-exam-main"><strong>'+esc(e.title)+'</strong><small>'+esc(pretty(e.due))+(e.course?' · '+esc(e.course):'')+'</small>'+(e.topics.length?'<span class="ec-row-progress"><span class="ec-progress"><i style="width:'+e.percent+'%"></i></span><small>'+e.percent+'%</small></span>':'')+'</span>'+countdown(e)+'</button>';
}
function horizons(d){
 if(!d.live.length)return "";
 return '<section class="ec-horizon"><div class="ec-section-head"><h3>'+tr("Orizontul sesiunii","Exam horizon")+'</h3>'+btn("exams",tr("Toate","All"),"ec-quiet")+'</div><div class="ec-horizon-track" role="list">'+d.live.map(e=>'<button type="button" class="ec-horizon-card" data-ec="exam" '+keyAttrs(e.id)+'>'+countdown(e)+'<strong>'+esc(e.title)+'</strong><small>'+esc(pretty(e.due))+'</small></button>').join("")+'</div></section>';
}
function list(d){
 return '<section class="ec-card ec-list"><div class="ec-section-head"><h3>'+tr("Examene","Exams")+'</h3>'+btn("new",tr("+ Adaugă","+ Add"),"ec-quiet")+'</div>'+
 (d.live.length?d.live.map(examRow).join(""):'<p class="ec-muted">'+tr("Nu ai examene viitoare.","No upcoming exams.")+'</p>')+
 (d.past.length?'<details><summary>'+tr("Încheiate și trecute","Completed and past")+' ('+d.past.length+')</summary>'+d.past.map(examRow).join("")+'</details>':'')+
 (d.orphan.length?'<details><summary>'+tr("Planuri fără examen asociat","Plans without an associated exam")+' ('+d.orphan.length+')</summary>'+d.orphan.map(x=>'<div class="ec-orphan"><span>'+esc(x.topics[0]?.title||tr("Plan vechi","Old plan"))+' · '+x.topics.length+' '+tr("capitole","topics")+'</span>'+btn("remove-plan",tr("Șterge","Delete"),"ec-quiet",keyAttrs(x.id)+" "+disabled())+'</div>').join("")+'</details>':'')+'</section>';
}
function passPreview(){
 return '<article class="ec-card ec-pass"><span class="ec-kicker">✦ SEMESTER PASS</span><h3>'+tr("Transformă sesiunea într-un plan","Turn exam season into a plan")+'</h3><p>'+tr("Împarte materia pe capitole, stabilește timpul disponibil și primește automat prioritățile de azi. Fără AI, fără pași complicați.","Split subjects into topics, set your available time and get automatic daily priorities. No AI, no complicated steps.")+'</p><div class="ec-demo"><span>01</span><div><strong>'+tr("Capitolul prioritar","Priority topic")+'</strong><small>25 min · '+tr("exemplu","example")+'</small></div><span class="ec-demo-pill">'+tr("AZI","TODAY")+'</span></div>'+btn("pass",tr("Explorează Semester Pass","Explore Semester Pass"),"ec-primary")+'</article>';
}
function daily(d){
 const budget='<label class="ec-budget">'+tr("Timp zilnic","Daily time")+'<select data-ec-budget '+disabled()+'>'+Array.from({length:23},(_,i)=>30+i*15).map(n=>'<option value="'+n+'" '+(n===d.capacity?"selected":"")+'>'+esc(mins(n))+'</option>').join("")+'</select></label>';
 const overload=d.unallocated.reduce((s,j)=>s+j.minutes,0);
 const warnings=(overload?'<div class="ec-alert">'+tr("Planul depășește timpul disponibil înainte de examene cu ","The plan exceeds available time before exams by ")+esc(mins(overload))+'. '+tr("Ajustează timpul sau estimările.","Adjust your time or estimates.")+'</div>':'')+
 (d.unplanned.length?'<div class="ec-alert ec-neutral">'+d.unplanned.length+' '+tr("examene nu au încă materie planificată.","exams have no topics planned yet.")+'</div>':'');
 const items=d.today.items.map((j,i)=>'<div class="ec-mission"><span class="ec-step">'+String(i+1).padStart(2,"0")+'</span><div class="ec-mission-copy"><strong>'+esc(j.title)+'</strong><small>'+esc(j.exam)+' · '+esc(mins(j.minutes))+'</small></div>'+btn("start",tr("Start","Start"),"ec-start",keyAttrs(j.examId,j.topicId)+' data-minutes="'+Math.min(25,j.minutes)+'" '+(focus?"disabled":disabled()))+btn("log","✓","ec-check",keyAttrs(j.examId,j.topicId)+' data-minutes="'+Math.min(25,j.minutes)+'" aria-label="'+esc(tr("Am studiat ","Studied ")+mins(Math.min(25,j.minutes)))+'" '+(focus?"disabled":disabled()))+'</div>').join("");
 const pct=Math.min(100,Math.round(d.spent/d.capacity*100));
 return '<article class="ec-card ec-today"><div class="ec-section-head"><div><span class="ec-kicker">'+tr("PLAN ADAPTIV","ADAPTIVE PLAN")+'</span><h3>'+tr("Misiunea de azi","Today’s mission")+'</h3></div>'+budget+'</div><div class="ec-today-stats"><strong>'+esc(mins(d.spent))+' <small>/ '+esc(mins(d.capacity))+'</small></strong><span>'+esc(mins(d.today.minutes))+' '+tr("planificate","planned")+'</span></div><div class="ec-progress ec-big"><i style="width:'+pct+'%"></i></div>'+warnings+
 (items||'<p class="ec-muted ec-clear">'+(d.unplanned.length?tr("Adaugă capitole la un examen ca să primești un plan.","Add topics to an exam to get a plan."):tr("Nu ai alte sesiuni planificate pentru azi.","No more sessions planned for today."))+'</p>')+
 '<small class="ec-muted">'+tr("Start: sesiune de max. 25 min. ✓: înregistrează direct timpul studiat.","Start: up to 25 minutes. ✓: log studied time directly.")+'</small></article>';
}
function week(d){
 const rows=Array.from({length:7},(_,i)=>{const a=d.days.find(x=>x.offset===i);return '<div class="ec-week-row"><span>'+esc(i===0?tr("Azi","Today"):pretty(new Date((M.dayNumber(M.today())+i)*86400000).toISOString().slice(0,10)))+'</span><div class="ec-progress"><i style="width:'+Math.min(100,((a?.minutes||0)+(i===0?d.spent:0))/d.capacity*100)+'%"></i></div><strong>'+esc(mins(a?.minutes||0))+'</strong></div>';}).join("");
 return '<section class="ec-card"><div class="ec-section-head"><h3>'+tr("Următoarele 7 zile","Next 7 days")+'</h3>'+btn("week",weekOpen?tr("Ascunde","Hide"):tr("Detalii","Details"),"ec-quiet",'aria-expanded="'+weekOpen+'"')+'</div>'+rows+(weekOpen?'<div class="ec-week-details">'+d.days.filter(x=>x.offset<7).map(a=>'<h4>'+esc(pretty(a.date))+'</h4>'+a.items.map(j=>'<p>'+esc(j.exam)+' · '+esc(j.title)+' <strong>'+esc(mins(j.minutes))+'</strong></p>').join("")).join("")+'</div>':'')+'<small class="ec-muted">'+tr("Planul se recalculează după timpul studiat, în ordinea termenelor; ziua examenului nu este rezervată, exceptând examenele de azi.","The plan recalculates as you study, by deadline; exam day is excluded except for exams today.")+'</small></section>';
}
function details(e){
 if(!e)return '<div class="ec-card">'+tr("Selectează un examen.","Select an exam.")+'</div>';
 const allowed=writable()&&!e.completed&&e.days>=0;
 const editing=e.topics.find(t=>t.id===editTopic);
 const topics=e.topics.map(t=>'<div class="ec-topic"><div class="ec-topic-copy"><strong>'+esc(t.title)+'</strong><small>'+esc(mins(t.done))+' / '+esc(mins(t.minutes))+'</small><div class="ec-progress"><i style="width:'+Math.round(t.done/t.minutes*100)+'%"></i></div></div>'+btn("topic-done",t.done===t.minutes?tr("↺","↺"):tr("✓","✓"),"ec-check",keyAttrs(e.id,t.id)+' aria-label="'+esc(t.done===t.minutes?tr("Resetează capitolul","Reset topic"):tr("Marchează capitolul complet","Mark topic complete"))+'" '+(allowed?"":"disabled"))+btn("edit-topic","✎","ec-quiet",keyAttrs(e.id,t.id)+' aria-label="'+esc(tr("Modifică capitol","Edit topic"))+'" '+(allowed?"":"disabled"))+btn("topic-delete","×","ec-quiet",keyAttrs(e.id,t.id)+' aria-label="'+esc(tr("Șterge capitol","Delete topic"))+'" '+(allowed?"":"disabled"))+'</div>').join("");
 const progress=e.topics.length?'<div class="ec-detail-progress"><strong>'+e.percent+'%</strong><span>'+esc(mins(e.left))+' '+tr("rămase","remaining")+'</span></div><div class="ec-progress ec-big"><i style="width:'+e.percent+'%"></i></div>':'<p class="ec-muted">'+tr("Începe cu 2–3 capitole. Poți adăuga mai multe oricând.","Start with 2–3 topics. Add more anytime.")+'</p>';
 const form=allowed?'<form class="ec-add-topic" data-ec-form><label>'+tr("Ce ai de învățat?","What do you need to study?")+'<input name="title" maxlength="140" required value="'+esc(editing?.title||"")+'" placeholder="'+esc(tr("Ex. Bilanțuri energetice","E.g. Energy balances"))+'"></label><label>'+tr("Timp estimat","Estimated time")+'<select name="minutes">'+[15,25,30,45,60,90,120,180,240,360,600].map(n=>'<option '+(n===(editing?.minutes||60)?"selected":"")+' value="'+n+'">'+esc(mins(n))+'</option>').join("")+'</select></label><button class="ec-btn ec-primary" type="submit">'+(editing?tr("Salvează","Save"):tr("+ Capitol","+ Topic"))+'</button>'+(editing?btn("cancel-edit",tr("Anulează","Cancel"),"ec-quiet"):"")+'</form>':'';
 return '<article class="ec-card ec-detail"><div class="ec-section-head">'+btn("back",tr("‹ Toate examenele","‹ All exams"),"ec-quiet")+''+countdown(e)+'</div><h2>'+esc(e.title)+'</h2><p class="ec-muted">'+esc(e.course)+' · '+esc(pretty(e.due))+'</p>'+progress+
 (!premium()?passPreview():'')+form+(topics||"")+'<small class="ec-muted">'+tr("Progresul reprezintă timpul estimat al capitolelor finalizate, nu o predicție a notei. Marcarea manuală nu înregistrează timp de studiu.","Progress represents estimated completed topic time, not a grade prediction. Manual completion does not log study time.")+'</small></article>';
}
function render(){
 if(!current()||!visible())return;const d=computed();renderedDay=M.today();
 const currentExam=[...d.live,...d.past].find(x=>x.id===selected);
 const status=busy?tr("Se salvează…","Saving…"):loading?tr("Se sincronizează…","Syncing…"):pending?tr("Salvare neconfirmată","Unconfirmed save"):!online()?tr("Offline · doar vizualizare","Offline · read-only"):snapshot?tr("Cloud · sincronizat","Cloud · synced"):tr("Plan cloud indisponibil","Cloud plan unavailable");
 const banner=error||pending||!online()||premium()&&!snapshot&&!loading?'<div role="status" class="ec-status-error"><span>'+esc(error||status)+'</span>'+(pending?btn("retry",tr("Reîncearcă","Retry"),"ec-quiet",busy||!online()?"disabled":"")+btn("discard",tr("Renunță","Discard"),"ec-quiet",busy?"disabled":""):online()?btn("reload",tr("Reîncarcă","Reload"),"ec-quiet",loading?"disabled":""):"")+'</div>':'';
 const tabs='<div class="ec-tabs"><button type="button" data-ec="today" aria-pressed="'+(view==="today")+'">'+tr("Astăzi","Today")+'</button><button type="button" data-ec="exams" aria-pressed="'+(view!=="today")+'">'+tr("Examene","Exams")+' <span>'+d.live.length+'</span></button></div>';
 const top='<div class="ec-top"><span class="ec-kicker">'+tr("CENTRUL SESIUNII","EXAM COMMAND CENTER")+'</span><span class="ec-sync" role="status">'+esc(status)+'</span></div>';
 host.innerHTML=top+tabs+banner+(view==="today"?nextCard(d.live[0])+horizons(d)+focusCard()+'<div class="ec-layout"><div class="ec-col">'+(premium()?daily(d)+(d.live.length?week(d):""):passPreview())+'</div><div class="ec-col">'+list(d)+'</div></div>':view==="detail"?details(currentExam):list(d));
 clearTimeout(expiryTimer);if(premium()){const times=[state.wallet?.semesterPassExpiresAt,state.wallet?.proExpiresAt].map(Date.parse).filter(n=>Number.isFinite(n)&&n>Date.now());if(times.length)expiryTimer=setTimeout(refresh,Math.min(2147483647,Math.max(10,Math.max(...times)-Date.now()+20)));}
}
host.addEventListener("click",event=>{
 const b=event.target.closest("[data-ec]");if(!b||b.disabled||!current())return;
 const a=b.dataset.ec,e=b.dataset.exam,t=b.dataset.topic,n=Number(b.dataset.minutes);
 if(a==="today"||a==="exams"||a==="back"){view=a==="today"?"today":"exams";selected=null;editTopic=null;render();return;}
 if(a==="exam"){view="detail";selected=e;editTopic=null;render();return;}
 if(a==="new"){document.getElementById("new-task-btn")?.click();document.getElementById("task-type").value="examen";window.OrbivyxPolish?.refreshTask?.();return;}
 if(a==="pass"){switchTab("math-studio");window.OrbivyxMathStudio?.openPass?.();return;}
 if(a==="week"){weekOpen=!weekOpen;render();return;}
 if(a==="reload"){load();return;}
 if(a==="retry"){submit();return;}
 if(a==="discard"){if(confirm(tr("Renunți la modificarea neconfirmată? Dacă serverul a salvat-o deja, va apărea după reîncărcare.","Discard the unconfirmed edit? If the server saved it, it will appear after reload."))){pending=null;editTopic=null;if(focus)focus.saving=false;render();load();}return;}
 if(a==="start"){start(e,t,n);return;}
 if(a==="pause"&&focus){if(focus.end){focus.left=Math.max(0,Math.ceil((focus.end-Date.now())/1000));focus.end=null;}else if(focus.left>0)focus.end=Date.now()+focus.left*1000;render();return;}
 if(a==="cancel-focus"&&focus){focus=null;clearInterval(focusInterval);focusInterval=null;render();return;}
 if(a==="finish"&&focus&&writable()){
  if(focusText()!=="00:00"&&!confirm(tr("Confirmi că ai studiat integral sesiunea de "+focus.minutes+" minute?","Confirm that you studied the full "+focus.minutes+" minutes?")))return;
  const item=computed().live.find(x=>x.id===focus.examId)?.topics.find(x=>x.id===focus.topicId);
  if(!item||item.minutes-item.done<focus.minutes){error=tr("Capitolul a fost modificat. Anulează sesiunea și verifică planul.","The topic changed. Cancel the session and check the plan.");render();return;}
  focus.saving=true;change(p=>M.study(p,focus.examId,focus.topicId,focus.minutes,M.today()));return;
 }
 if(a==="log"&&writable()&&!focus){const item=computed().today.items.find(x=>x.examId===e&&x.topicId===t);if(item&&n===Math.min(25,item.minutes)&&confirm(tr("Înregistrezi "+n+" minute studiate?","Log "+n+" minutes studied?")))change(p=>M.study(p,e,t,n,M.today()));return;}
 if(a==="edit-topic"&&writable()){if(focus?.examId===e&&focus?.topicId===t)return;editTopic=t;render();host.querySelector("[data-ec-form] input")?.focus();return;}
 if(a==="cancel-edit"){editTopic=null;render();return;}
 if(a==="remove-plan"&&writable()&&confirm(tr("Ștergi definitiv acest plan?","Permanently delete this plan?"))){change(p=>{p.plans=p.plans.filter(x=>x.id!==e);return p;});return;}
 if((a==="topic-done"||a==="topic-delete")&&writable()){
  if(focus?.examId===e&&focus?.topicId===t){error=tr("Încheie mai întâi sesiunea activă.","Finish the active session first.");render();return;}
  const exam=computed().live.find(x=>x.id===e),topic=exam?.topics.find(x=>x.id===t);if(!topic)return;
  if(a==="topic-delete"&&!confirm(tr("Ștergi acest capitol?","Delete this topic?")))return;
  change(p=>{const x=p.plans.find(x=>x.id===e);if(a==="topic-delete")x.topics=x.topics.filter(x=>x.id!==t);else{const y=x.topics.find(x=>x.id===t);y.done=y.done===y.minutes?0:y.minutes;}return p;});
 }
});
host.addEventListener("change",e=>{if(e.target.matches("[data-ec-budget]"))change(p=>({...p,dailyMinutes:Number(e.target.value)}));});
host.addEventListener("submit",e=>{
 if(!e.target.matches("[data-ec-form]"))return;e.preventDefault();if(!writable()||!computed().live.some(x=>x.id===selected))return;
 const f=new FormData(e.target),title=String(f.get("title")||"").trim(),minutes=Number(f.get("minutes")),editing=editTopic;if(!title)return;
 change(p=>{let ex=p.plans.find(x=>x.id===selected);if(!ex){ex={id:selected,topics:[]};p.plans.push(ex);}if(editing){const t=ex.topics.find(x=>x.id===editing);if(!t)throw Error("topic");t.title=title;t.minutes=minutes;t.done=Math.min(t.done,minutes);}else ex.topics.push({id:id(),title,minutes,done:0});return p;});
});
window.addEventListener("online",()=>{if(current()){if(pending)submit();else if(visible())load();}});
window.addEventListener("offline",refresh);
window.addEventListener("focus",()=>{if(visible()&&current()&&!host.contains(document.activeElement)&&!focus){if(pending)render();else load();}else if(renderedDay!==M.today())refresh();});
window.addEventListener("storage",e=>{if(e.key==="studyapp_token"&&current()&&e.newValue!==owner.token)reset();});
setInterval(()=>{if(visible()&&current()&&renderedDay!==M.today())refresh();},60000);
window.OrbivyxExamCenter={open,refresh,guardLogout};
})();
