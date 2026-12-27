/* Theme-aware creation sheets and account-scoped customization. */
(function(){
"use strict";
const C=window.OrbivyxCourseCustomization;if(!C)return;
const $=id=>document.getElementById(id);
const tr=(ro,en)=>window.currentLang==="en"?en:ro;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const color=x=>typeof x==="string"&&/^#[a-f0-9]{6}$/i.test(x)?x:"#5b5bf0";
const pass=()=>C.active(state.wallet);
const palettes=["#5b5bf0","#b46ee9","#ee83b8","#ef9c55","#cfb447","#46b796","#41a6d9","#8796b7"];
const typeMarks={tema:"M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h4",examen:"M7 3h7l4 4v14H5V3z M14 3v5h5 M8 12h7 M8 16h5",proiect:"M3 7h8l2 2h8v11H3z M3 7V4h7l2 3",checklist:"M9 5h11 M9 12h11 M9 19h11 M3 5l1 1 2-3 M3 12l1 1 2-3 M3 19l1 1 2-3"};
const svg=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="'+path+'"/></svg>';
let selected="book",expanded=false,detailId=null,detailSelected="book",detailExpanded=false,detailSaving=false;
const localDate=(offset=0)=>{const d=new Date();d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
function mark(c,mini=false){return '<span class="ov-course-mark'+(mini?' ov-mini-mark':'')+'" style="--course-icon-color:'+color(c?.color)+'">'+C.svg(c?.iconKey,pass())+'</span>';}
function button(id,label,cls,pressed,extra=""){return '<button type="button" class="'+cls+'" data-ov="'+id+'" '+(pressed===null?"":'aria-pressed="'+pressed+'" ')+extra+'>'+label+'</button>';}
function avatarNode(node,icon,clr){if(!node)return;node.style.setProperty("--course-icon-color",color(clr));node.innerHTML=C.svg(icon,pass());}
function preview(){
 const name=$("course-name")?.value.trim(),prof=$("course-professor")?.value.trim(),clr=color($("course-color")?.value);
 $("ov-course-preview-name").textContent=name||tr("Materia ta","Your subject");
 $("ov-course-preview-professor").textContent=prof||tr("Previzualizare","Preview");
 avatarNode($("ov-course-preview-mark"),selected,clr);
 const p=$("ov-course-preview");if(p)p.style.setProperty("--course-icon-color",clr);
 const palette=$("ov-course-colors");if(palette)palette.innerHTML=palettes.map(h=>button("color","",'ov-color-dot',color(clr).toLowerCase()===h.toLowerCase(),'data-color="'+h+'" style="--swatch:'+h+'" aria-label="'+h+'"')).join("");
}
function iconPicker(container,chosen,show,which,clr){
 if(!container)return;
 const item=C.get(chosen)||C.get("book"),available=pass();
 const tile=x=>button("icon",C.svg(x.id,true)+'<span>'+esc(window.currentLang==="en"?x.en:x.ro)+'</span>'+(x.pass?'<i aria-hidden="true">✦</i>':""),"ov-icon-tile"+(x.pass&&!available?" ov-icon-locked":""),chosen===x.id,'data-icon="'+x.id+'" aria-label="'+esc((window.currentLang==="en"?x.en:x.ro)+(x.pass&&!available?tr(" · necesită Pass"," · requires Pass"):""))+'"');
 const list=C.entries.filter(x=>!x.pass).map(tile).join("");
 const paid=C.entries.filter(x=>x.pass).map(tile).join("");
 container.innerHTML='<div class="ov-icon-section" style="--course-icon-color:'+color(clr)+'"><div class="ov-icon-heading"><div><strong>'+tr("Iconul materiei","Subject icon")+'</strong><small>'+esc(window.currentLang==="en"?item.en:item.ro)+'</small></div>'+button("expand",show?tr("Mai puține","Show less"):tr("Toate cele 24","All 24"),"ov-small-btn",null,'aria-expanded="'+show+'"')+'</div><div class="ov-icon-grid">'+(show?list:C.entries.filter(x=>!x.pass).slice(0,5).map(tile).join("")+(item&&!item.pass&&!C.entries.filter(x=>!x.pass).slice(0,5).some(x=>x.id===item.id)?tile(item):"")+(item?.pass?tile(item):""))+'</div>'+
 (show?'<div class="ov-icon-heading ov-premium-heading"><strong>✦ Semester Pass / Pro</strong><small>'+tr("14 iconuri","14 icons")+'</small></div><div class="ov-icon-grid">'+paid+'</div><p class="ov-sheet-hint">'+(available?tr("Incluse în accesul activ, fără cost OP.","Included with active access, no OP cost."):tr("Disponibile cât timp Pass sau Pro este activ.","Available while Pass or Pro is active."))+'</p>':'<button type="button" class="ov-pass-hint" data-ov="expand"><span>✦</span>'+tr("Colecția Pass · 14 iconuri premium","Pass collection · 14 premium icons")+' <span>›</span></button>')+
 (which==="detail"?button("save-icon",tr("Salvează iconul","Save icon"),"btn btn-primary ov-save-icon",null,detailSaving||!C.allowed(chosen,available)?"disabled":""):"")+'</div>';
}
function resetCourse(){selected="book";expanded=false;preview();iconPicker($("ov-course-icon-chooser"),selected,expanded,"create",$("course-color").value);}
function refreshCourse(){preview();iconPicker($("ov-course-icon-chooser"),selected,expanded,"create",$("course-color").value);}
function detail(c){
 if(!c)return;detailId=c.id;detailSelected=C.valid(c.iconKey)?c.iconKey:"book";detailExpanded=false;detailSaving=false;
 avatarNode($("ov-course-detail-mark"),c.iconKey,c.color);
 iconPicker($("ov-course-detail-customization"),detailSelected,detailExpanded,"detail",c.color);
}
function refreshDetail(){
 const c=state.courses.find(x=>x.id===detailId);if(!c)return;
 iconPicker($("ov-course-detail-customization"),detailSelected,detailExpanded,"detail",c.color);
}
function choosePass(){
 showToast(tr("Acest icon este inclus în Semester Pass sau Pro.","This icon is included with Semester Pass or Pro."));
}
async function saveIcon(){
 if(detailSaving||!detailId)return;
 const course=state.courses.find(c=>c.id===detailId),owner=token,courseId=detailId,key=detailSelected;
 if(!course||!C.allowed(key,pass()))return choosePass();
 if((course.iconKey||"book")===key){showToast(tr("Iconul este deja selectat.","Icon already selected."));return;}
 detailSaving=true;refreshDetail();
 try{
  const c=await api("PATCH","/courses/"+encodeURIComponent(courseId),{iconKey:key});
  if(owner!==token||state.user?.id!==course.user_id&&course.user_id!=null)return;
  // Only update the icon; do not overwrite grades or other data from a stale response.
  const row=state.courses.find(x=>x.id===courseId);if(row)row.iconKey=c.iconKey;
  if(detailId===courseId&&activeCourseDetailId===courseId){detailSelected=C.valid(c.iconKey)?c.iconKey:"book";avatarNode($("ov-course-detail-mark"),c.iconKey,c.color);}
  renderCourses();renderHome();showToast(tr("Icon salvat în cloud","Icon saved in cloud"));
 }catch(e){if(token===owner)showToast(e.message);}
 finally{if(token===owner&&detailId===courseId){detailSaving=false;refreshDetail();}}
}
function handleIcon(e,which){
 const b=e.target.closest("[data-ov]");if(!b||b.disabled)return;
 const mode=b.dataset.ov;
 if(which==="detail"&&detailSaving)return;
 if(mode==="expand"){if(which==="detail"){detailExpanded=!detailExpanded;refreshDetail();}else{expanded=!expanded;refreshCourse();}return;}
 if(mode==="save-icon"){saveIcon();return;}
 if(mode!=="icon")return;
 const key=b.dataset.icon;if(!C.allowed(key,pass())){choosePass();return;}
 if(which==="detail"){detailSelected=key;refreshDetail();}else{selected=key;refreshCourse();}
}
function refreshTask(){
 const select=$("task-type"),host=$("ov-task-types"),current=select.value||"tema";
 const names={tema:tr("Temă","Homework"),examen:tr("Examen","Exam"),proiect:tr("Proiect","Project"),checklist:"Checklist"};
 host.innerHTML=Object.entries(names).map(([k,name])=>button("type",svg(typeMarks[k])+'<span>'+esc(name)+'</span>',"ov-task-type",current===k,'data-type="'+k+'"')).join("");
 select.hidden=true;select.setAttribute("aria-hidden","true");select.tabIndex=-1;
 $("ov-task-mark").innerHTML=svg(typeMarks[current]||typeMarks.tema);
 const title=$("ov-task-title");title.textContent=current==="examen"?tr("Examen nou","New exam"):tr("Task nou","New task");
 $("save-task-btn").textContent=current==="examen"?tr("Adaugă examenul","Add exam"):tr("Adaugă taskul","Add task");
 $("task-title").placeholder=current==="examen"?tr("Ex. Termodinamică","E.g. Thermodynamics"):tr("Ex. Proiect de laborator","E.g. Lab project");
 $("ov-task-hint").textContent=current==="examen"?tr("Examenul apare automat și în Exam Command Center.","The exam also appears in Exam Command Center."):tr("Îl vei vedea în Task-uri și în rezumatul zilei.","It will appear in Tasks and your daily overview.");
 const d=$("task-due-date"),dates=$("ov-task-dates");
 dates.innerHTML=button("date",tr("Azi","Today"),"ov-small-btn",d.value===localDate(0),'data-offset="0"')+button("date",tr("Mâine","Tomorrow"),"ov-small-btn",d.value===localDate(1),'data-offset="1"');
}
function opened(id){if(id==="modal-course")refreshCourse();if(id==="modal-task")refreshTask();}
function refresh(){const c=state.courses.find(x=>x.id===detailId);if(c)avatarNode($("ov-course-detail-mark"),c.iconKey,c.color);if($("modal-course")&&!$("modal-course").classList.contains("hidden"))refreshCourse();if($("modal-task")&&!$("modal-task").classList.contains("hidden"))refreshTask();if(detailId)refreshDetail();}
$("course-name")?.addEventListener("input",preview);
$("course-professor")?.addEventListener("input",preview);
$("course-color")?.addEventListener("input",()=>{refreshCourse();});
$("ov-course-colors")?.addEventListener("click",e=>{const b=e.target.closest("[data-color]");if(b){$("course-color").value=color(b.dataset.color);refreshCourse();}});
$("ov-course-icon-chooser")?.addEventListener("click",e=>handleIcon(e,"create"));
$("ov-course-detail-customization")?.addEventListener("click",e=>handleIcon(e,"detail"));
$("ov-task-types")?.addEventListener("click",e=>{const b=e.target.closest("[data-type]");if(b&&Object.hasOwn(typeMarks,b.dataset.type)){$("task-type").value=b.dataset.type;refreshTask();}});
$("task-type")?.addEventListener("change",refreshTask);
$("task-due-date")?.addEventListener("change",refreshTask);
$("ov-task-dates")?.addEventListener("click",e=>{const b=e.target.closest("[data-offset]");if(b){$("task-due-date").value=localDate(Number(b.dataset.offset));refreshTask();}});
window.OrbivyxPolish={clear:()=>{selected="book";expanded=false;detailId=null;detailSelected="book";detailExpanded=false;detailSaving=false;$("ov-course-detail-customization")?.replaceChildren();},resetCourse,selectedIcon:()=>selected,mark,detail,opened,refresh,refreshTask,localDate};
})();
