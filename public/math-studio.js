/* Orbivyx Math Studio 33.12 — local calculator + live engineering notebook.
   Semester Pass entitlement is separate; existing active Pro remains a compatibility preview.
   No payments, external data, or model/API calls. */
(()=>{
"use strict";
const M=window.OrbivyxMath,C=window.OrbivyxMathCloud;if(!M||!C)return;
const $=id=>document.getElementById(id);
const tr=(ro,en)=>window.currentLang==="en"?en:ro;
const demoLines=["K = 2","a = 3","b = 2","G(x) = K/(x^2+a*x+b)","G(1)","roots(x^2+a*x+b,x)","bode(K,a,b,0.1,100)","diff(x^3+2*x,x)","integrate(x^2+3*x,x)"];
const presets={
 "control":demoLines,
 "calculus":["a = 2","f(x) = a*x^3-3*x+1","f(2)","diff(f(x),x)","integrate(f(x),x)","plot(f(x),x,-3,3)"],
 "quadratic":["a = 1","b = -3","c = 2","f(x) = a*x^2+b*x+c","roots(f(x),x)","plot(f(x),x,-5,5)"]
};
const dialog=document.createElement("dialog");dialog.id="math-studio-dialog";dialog.className="ms-dialog";dialog.setAttribute("aria-label","Math Studio");document.body.append(dialog);
let account=null,ownerToken=null,cold=false,embedded=false,mode="guided",selection="demo",books=[],demo=demoLines.join("\n"),loadedRaw=null,editTimer=null,renderTimer=null,storageConflict=false,dirty=false,calcInput="1/3 + 1/6",lastOutput=[],lastSource="",expiryTimer=null;
const storageKey=id=>"orbivyx.math-studio.v1:"+encodeURIComponent(id);
const localAllowed=()=>{try{return localStorage.getItem("orbivyx.offline.device-mode.v1")!=="off";}catch{return false;}};
const user=()=>typeof state==="undefined"?null:state?.user;
const liveToken=()=>typeof token==="undefined"?null:token;
const current=()=>cold||!!account&&user()?.id===account&&liveToken()===ownerToken;
function realPass(wallet,now=Date.now()){return !!(wallet?.semesterPassActive===true&&typeof wallet.semesterPassExpiresAt==="string"&&Number.isFinite(Date.parse(wallet.semesterPassExpiresAt))&&Date.parse(wallet.semesterPassExpiresAt)>now);}
function legacyPass(wallet,now=Date.now()){return !!(wallet?.isPro===true&&typeof wallet.proExpiresAt==="string"&&Number.isFinite(Date.parse(wallet.proExpiresAt))&&Date.parse(wallet.proExpiresAt)>now);}
function activePass(wallet,now=Date.now()){return realPass(wallet,now)||legacyPass(wallet,now);}
const passStatus=()=>realPass(typeof state==="undefined"?null:state.wallet)?"PASS ACTIVE":premium()?"PRO PREVIEW":"PASS DEMO";
function scheduleExpiry(){clearTimeout(expiryTimer);if(!dialog.open||!premium())return;const w=state.wallet,now=Date.now();const expires=Math.max(realPass(w,now)?Date.parse(w.semesterPassExpiresAt):0,legacyPass(w,now)?Date.parse(w.proExpiresAt):0);expiryTimer=setTimeout(()=>{if(dialog.open&&current()){render();scheduleExpiry();}},Math.min(2147480000,Math.max(1,expires-now+10)));}
const premium=()=>!cold&&current()&&activePass(typeof state==="undefined"?null:state.wallet);
const el=(tag,cls="",text=null)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;};
const random=()=>globalThis.crypto?.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,"0")).join("");
function validBook(b){return b&&typeof b.id==="string"&&/^[a-zA-Z0-9-]{1,80}$/.test(b.id)&&typeof b.title==="string"&&b.title.length<=100&&typeof b.courseId==="string"&&b.courseId.length<=128&&typeof b.source==="string"&&b.source.length<=M.MAX_LINES*(M.MAX_TEXT+1)&&b.source.split("\n").length<=M.MAX_LINES&&b.source.split("\n").every(s=>s.length<=M.MAX_TEXT);}
function readBooks(){
 books=[];loadedRaw=null;cloudMeta=C.empty();storageConflict=false;dirty=false;if(!account||!localAllowed())return;
 try{const raw=localStorage.getItem(storageKey(account));loadedRaw=raw;const data=storageRecord(raw);books=data.books;selection=data.active;cloudMeta=data.cloud;}
 catch{storageConflict=true;}
}
function status(text){const n=dialog.querySelector("[data-ms-storage]");if(n)n.textContent=text;}
function saveBooks(){
 if(!account||!current())return false;
 if(!localAllowed()){status(tr("Fără copie locală · salvează în cloud înainte de închidere.","No local copy · sync to cloud before closing."));queueCloud(0);return !dirty;}
 if(storageConflict){status(tr("Caiet modificat în altă filă sau date indisponibile. Descarcă această versiune.","Notebook changed in another tab or data unavailable. Download this version."));return false;}
 try{
  const k=storageKey(account);if(localStorage.getItem(k)!==loadedRaw){storageConflict=true;throw Error("Storage changed");}
  const raw=JSON.stringify(localRecord());localStorage.setItem(k,raw);loadedRaw=raw;dirty=false;
  status(tr("Salvat pe dispozitiv","Saved on device"));queueCloud();return true;
 }catch{status(tr("Caietul nu a fost salvat. Descarcă o copie înainte de a închide.","Notebook was not saved. Download a copy before closing."));return false;}
}
let cloudMeta=C.empty(),cloudState="idle",cloudConflict=null,syncOwner=null,syncTimer=null,syncBusy=false,syncAgain=false,syncPreserve=false,syncFailures=0;
function cloudCurrent(owner){return !!owner&&user()?.id===owner.account&&liveToken()===owner.token;}
function editingHere(owner){return dialog.open&&!cold&&account===owner.account&&ownerToken===owner.token;}
function localRecord(){return C.record({version:1,books,active:selection,cloud:cloudMeta});}
function storageRecord(raw){return raw?C.record(JSON.parse(raw)):C.record({version:1,books:[],active:"demo",cloud:C.empty()});}
function cloudText(){
 const ro={idle:"",syncing:"Sincronizare cloud…",synced:"✓ Sincronizat în cloud",offline:"Offline · modificările rămân pe dispozitiv",unavailable:"Cloud indisponibil · copia locală rămâne",conflict:"Conflict între dispozitive · alege păstrarea variantelor",limit:"Limita de caiete sau spațiu a fost depășită",locked:"Pass inactiv · copia editată rămâne locală",retry:"Așteaptă sincronizarea",migration:"Cloud neconfigurat · aplică migrarea",blocked:"Modificări nesalvate · sincronizarea așteaptă"};
 const en={idle:"",syncing:"Cloud sync…",synced:"✓ Synced to cloud",offline:"Offline · changes stay on device",unavailable:"Cloud unavailable · local copy retained",conflict:"Device conflict · preserve versions",limit:"Notebook or storage limit exceeded",locked:"Pass inactive · edited copy stays local",retry:"Awaiting sync",migration:"Cloud not configured · apply migration",blocked:"Unsaved changes · sync waiting"};
 let txt=tr(ro[cloudState]||"",en[cloudState]||"");
 if(!localAllowed()&&cloudState!=="synced"&&cloudState!=="idle")txt=tr("Fără copie locală · ","No local copy · ")+(cloudState==="offline"?tr("conexiune indisponibilă","connection unavailable"):txt);
 return txt;
}
function cloudUI(){
 const badge=dialog.querySelector("[data-ms-cloud-state]");if(badge)badge.textContent=cloudText();
 const panel=dialog.querySelector("[data-ms-cloud-conflict]");if(!panel)return;panel.replaceChildren();panel.hidden=cloudState!=="conflict"||!cloudConflict;
 if(!panel.hidden){
  panel.append(el("strong","",tr("Același caiet a fost schimbat pe două dispozitive.","The same notebook changed on two devices.")),el("p","ms-note",tr("Nu am suprascris nimic. Dacă păstrezi ambele, varianta cloud și cea locală vor rămâne în caiete separate. O ștergere în conflict păstrează copia editată.","Nothing was overwritten. Keep both to retain cloud and local versions as separate notebooks. A conflicting deletion preserves the edited copy.")));
  const names=cloudConflict.map(c=>c.local?.title||c.remote?.title).filter(Boolean).join(" · ");panel.append(el("small","ms-note",names));
  const b=el("button","ms-btn",tr("Păstrează ambele variante","Keep both versions"));b.type="button";b.disabled=!premium();b.onclick=()=>queueCloud(0,true);panel.append(b);
 }
}
function setCloud(owner,stateName,conflicts=null){
 if(syncOwner!==owner||!cloudCurrent(owner))return;
 cloudState=stateName;cloudConflict=conflicts;cloudUI();
}
function ownerSnapshot(owner){
 if(!cloudCurrent(owner))return null;
 if(localAllowed()){
  if(editingHere(owner)&&(dirty||storageConflict))return null;
  try{const raw=localStorage.getItem(storageKey(owner.account));return {raw,record:storageRecord(raw),local:true};}catch{return null;}
 }
 if(!editingHere(owner))return null;
 try{const record=localRecord();return {raw:JSON.stringify(record),record,local:false};}catch{return null;}
}
function applyCloudRecord(owner,snap,next){
 if(!cloudCurrent(owner)||snap.local!==localAllowed())return false;
 const here=editingHere(owner),changed=!C.same(snap.record.books,next.books);
 // Do not replace the inputs of a notebook editor or an in-flight guided block.
 if(here&&changed&&(notebookEditing||magicContext||dirty&&snap.local))return false;
 if(snap.local){
  if(here&&(dirty||storageConflict||loadedRaw!==snap.raw))return false;
  try{const key=storageKey(owner.account);if(localStorage.getItem(key)!==snap.raw)return false;const raw=JSON.stringify(next);if(raw!==snap.raw)localStorage.setItem(key,raw);
   if(here)loadedRaw=raw;
  }catch{return false;}
 }else{
  if(!here||JSON.stringify(localRecord())!==snap.raw)return false;
  dirty=!C.same(next.books,next.cloud.base)||!!next.cloud.pending;
 }
 if(here){
  cloudMeta=next.cloud;if(changed){books=next.books;selection=next.active;}
  if(changed&&mode==="notebook")renderNotebook();
  else if(changed&&mode==="guided"&&!magicContext&&guideKey===null)renderGuide();
 }
 return true;
}
async function cloudRequest(owner,method,body){
 if(!cloudCurrent(owner))throw Error("stale");
 const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),9000);
 try{
  const opts={method,headers:{Authorization:"Bearer "+owner.token,"Content-Type":"application/json"},cache:"no-store",credentials:"same-origin",signal:ctl.signal};
  if(body)opts.body=JSON.stringify(body);
  const r=await fetch("/api/math-notebooks",opts),data=await r.json().catch(()=>({}));
  if(r.status===409)return {conflict:true};
  if(!r.ok)throw Object.assign(Error(data.error||"unavailable"),{status:r.status});
  return data;
 }finally{clearTimeout(timeout);}
}
function queueCloud(delay=450,preserve=false){
 if(!syncOwner||!cloudCurrent(syncOwner))return;
 if(preserve)syncPreserve=true;
 clearTimeout(syncTimer);const owner=syncOwner;
 syncTimer=setTimeout(()=>runCloud(owner),delay);
}
async function runCloud(owner){
 if(syncOwner!==owner||!cloudCurrent(owner))return;
 if(typeof navigator!=="undefined"&&navigator.onLine===false){setCloud(owner,"offline");return;}
 if(syncBusy){syncAgain=true;return;}
 if(!ownerSnapshot(owner)){setCloud(owner,"blocked");return;}
 syncBusy=true;syncAgain=false;const preserve=syncPreserve;syncPreserve=false;
 setCloud(owner,"syncing");let retry=0;
 try{
  const result=await C.syncOnce({read:()=>ownerSnapshot(owner),commit:(s,n)=>applyCloudRecord(owner,s,n),get:()=>cloudRequest(owner,"GET"),put:b=>cloudRequest(owner,"PUT",b),
   canWrite:()=>cloudCurrent(owner)&&activePass(state.wallet),keepBoth:preserve,idFactory:random,suffix:tr(" (copie locală)"," (local copy)"),current:()=>syncOwner===owner&&cloudCurrent(owner)});
  syncFailures=0;
  if(result.status!=="stale")setCloud(owner,result.status,result.conflicts);
  if(result.status==="retry")retry=5000;
  else if(result.status==="synced"&&editingHere(owner))retry=30000;
 }catch(e){if(cloudCurrent(owner)){
  setCloud(owner,e.message==="notebook_migration_required"?"migration":e.status===403?"locked":e.status===401?"unavailable":"unavailable");
  if(e.status!==403&&e.status!==401&&e.message!=="notebook_migration_required")retry=Math.min(60000,10000*2**Math.min(3,syncFailures++));
 }}finally{
  syncBusy=false;
  if(syncOwner===owner&&cloudCurrent(owner)&&(syncAgain||retry)){const delay=syncAgain?500:retry;syncAgain=false;queueCloud(delay);}
  else if(syncOwner&&syncOwner!==owner&&cloudCurrent(syncOwner)){syncAgain=false;queueCloud(0);}
 }
}
function bindCloud(){
 if(cold||!account)return;syncOwner={account,token:ownerToken};cloudState="idle";cloudConflict=null;syncFailures=0;syncPreserve=false;cloudUI();queueCloud(0);
}

const book=()=>books.find(b=>b.id===selection);
const source=()=>selection==="demo"?demo:book()?.source||"";
const mayEdit=()=>selection!=="demo"&&premium()&&!!book();
function changeSource(value,{slider=false}={}){
 if(!current())return false;
 if(value.length>M.MAX_LINES*(M.MAX_TEXT+1)||value.split("\n").length>M.MAX_LINES||value.split("\n").some(s=>s.length>M.MAX_TEXT)){
  status(tr("Maximum 40 de linii și 512 caractere pe linie.","Maximum 40 lines and 512 characters per line."));return false;
 }
 if(selection==="demo"){if(!slider)return false;demo=value;}
 else if(mayEdit()){
  book().source=value;dirty=true;clearTimeout(editTimer);editTimer=setTimeout(saveBooks,250);
 }else return false;
 return true;
}
function flush(){clearTimeout(editTimer);editTimer=null;return !dirty||saveBooks();}
function close(force=false){
 if(!dialog.open)return true;
 if(passUI?.isOpen()&&!passUI.close(force===true))return false;
 const saved=flush();
 if(!saved&&force!==true&&!confirm(tr("Caietul nu a fost salvat. Închizi fără a descărca o copie?","Notebook was not saved. Close without downloading a copy?")))return false;
 clearTimeout(renderTimer);clearTimeout(expiryTimer);clearTimeout(guideTimer);guideKey=guideDraft=magicContext=null;resetNotebookUI();dialog.close();dialog.replaceChildren();if(embedded){document.body.append(dialog);dialog.className="ms-dialog";dialog.removeAttribute("role");}embedded=false;account=ownerToken=null;books=[];loadedRaw=null;storageConflict=false;dirty=false;selection="demo";lastSource="";lastOutput=[];calcInput="1/3 + 1/6";return true;
}
function download(name,text){
 const blob=new Blob([text],{type:"text/plain;charset=utf-8"}),url=URL.createObjectURL(blob);
 const a=el("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function downloadNotebook(){
 if(!current())return;
 const lines=source().split("\n"),results=M.notebook(lines),title=book()?.title||"Orbivyx Math Studio";
 const output=lines.map((l,i)=>{const r=results[i];return l+"\n  "+(r.text||r.code||r.kind||"")+"\n";}).join("\n");
 download("orbivyx-math-"+Date.now()+".txt",title+"\n"+output);
}
const ERROR={
 syntax:["Verifică sintaxa expresiei.","Check expression syntax."],domain:["Rezultat nedefinit în domeniul real.","Undefined in the real domain."],
 unknown_variable:["Variabilă nedefinită.","Undefined variable."],unknown_function:["Funcție necunoscută sau recursivă.","Unknown or recursive function."],
 unsupported_symbolic:["Operație simbolică în afara domeniului suportat.","Outside the supported symbolic subset."],
 arity:["Număr incorect de argumente.","Wrong number of arguments."],range:["Interval sau parametri invalizi.","Invalid range or parameters."],
 too_long:["Expresia este prea lungă.","Expression is too long."],complex:["Expresia este prea complexă.","Expression is too complex."],
 number_range:["Număr în afara domeniului.","Number outside supported range."],invalid_name:["Nume invalid.","Invalid name."],
 calculator_scalar:["Folosește Live Notebook pentru definiții și grafice.","Use Live Notebook for definitions and plots."],
 exact_limit:["Calculul exact este prea mare.","Exact calculation exceeded limits."],matrix_rational:["Folosește numere raționale: întregi, zecimale sau fracții exacte.","Use rational numbers: integers, decimals or exact fractions."],matrix_singular:["Matrice singulară (det = 0). Inversa nu există.","Singular matrix (det = 0). No inverse exists."],too_many_lines:["Caietul a atins limita de 40 de blocuri.","The notebook has reached the 40-block limit."],stale_block:["Caietul s-a modificat. Revino la caiet și deschide din nou blocul.","The notebook changed. Return to it and reopen the block."],unit_mismatch:["Alege două unități din aceeași categorie.","Choose two units from the same category."],numerical_unstable:["Aproximarea numerică nu a convergent în limita de calcul. Verifică intervalul și domeniul funcției.","The numerical estimate did not converge within the calculation limit. Check the interval and function domain."],integer_required:["Introdu numere întregi în limita permisă.","Enter integers within the supported range."]
};
const message=code=>tr(...(ERROR[code]||ERROR.complex));
const NS="http://www.w3.org/1998/Math/MathML", SVG="http://www.w3.org/2000/svg";
function mathNode(tag,text){const n=document.createElementNS(NS,tag);if(text!=null)n.textContent=String(text);return n;}
function mathAST(ast){
 let count=0;
 function build(n){
  if(++count>650)throw Error("large formula");
  if(n.t==="n")return mathNode("mn",n.v.replace(/^-/,"−"));
  if(n.t==="s")return mathNode("mi",n.v==="pi"?"π":n.v);
  const row=mathNode("mrow"),parens=node=>{const r=mathNode("mrow");r.append(mathNode("mo","("),build(node),mathNode("mo",")"));return r;};
  if(n.t==="f"){
   if(n.v==="sqrt"){const r=mathNode("msqrt");r.append(build(n.a[0]));return r;}
   row.append(mathNode("mi",n.v),mathNode("mo","("));n.a.forEach((v,i)=>{if(i)row.append(mathNode("mo",","));row.append(build(v));});row.append(mathNode("mo",")"));return row;
  }
  if(n.v==="/"){const f=mathNode("mfrac");f.append(build(n.a),build(n.b));return f;}
  if(n.v==="^"){const p=mathNode("msup");p.append(n.a.t==="o"||n.a.t==="n"&&n.a.v.startsWith("-")?parens(n.a):build(n.a),build(n.b));return p;}
  if(n.v==="neg"){row.append(mathNode("mo","−"),n.a.t==="o"&&["+","-"].includes(n.a.v)?parens(n.a):build(n.a));return row;}
  const child=(v,right)=>v.t==="o"&&((n.v==="*"&&["+","-"].includes(v.v))||(right&&n.v==="-"&&["+","-"].includes(v.v)))?parens(v):build(v);
  row.append(child(n.a,false),mathNode("mo",n.v==="*"?"·":n.v==="-"?"−":n.v),child(n.b,true));return row;
 }
 const r=mathNode("math");r.setAttribute("aria-label",M.stringify(ast));r.append(build(ast));return r;
}
function formula(ast,container){if(!ast)return;try{container.append(mathAST(ast));}catch{container.append(el("code","ms-fallback",M.stringify(ast)));}}
function integralNotation(ast,variable,lower=null,upper=null){
 const row=mathNode("mrow"),op=mathNode("mo","∫");op.setAttribute("largeop","true");
 let integral=op;if(lower!==null&&upper!==null){integral=mathNode("msubsup");integral.append(op,mathAST(lower).children[0],mathAST(upper).children[0]);}
 const part=mathAST(ast).children[0];row.append(integral);
 if(ast.t==="o"&&["+","-"].includes(ast.v)){
  const group=mathNode("mrow"),left=mathNode("mo","("),right=mathNode("mo",")");left.setAttribute("fence","true");right.setAttribute("fence","true");group.append(left,part,right);row.append(group);
 }else row.append(part);
 const space=mathNode("mspace");space.setAttribute("width","0.28em");
 const d=mathNode("mi","d");d.setAttribute("mathvariant","normal");row.append(space,d,mathNode("mi",variable));return row;
}
function symbolicFormula(r,container){
 try{const m=mathAST(r.ast);if(r.operation==="integrate"){const row=mathNode("mrow");row.append(m.children[0],mathNode("mo","+"),mathNode("mi","C"));m.append(row);m.setAttribute("aria-label",r.text);}container.append(m);}
 catch{formula(r.ast,container);if(r.operation==="integrate")container.append(el("span",""," + C"));}
}
function numericValue(text,cls){
 const out=el("strong",cls);
 if(typeof text==="string"&&/^-?\d+\/\d+$/.test(text)){try{out.append(mathAST(M.parse(text)));out.setAttribute("aria-label",text);return out;}catch{}}
 out.textContent=text;return out;
}

function svg(tag,attrs={},text){const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;}
function studioIcon(){
 const g=svg("svg",{viewBox:"0 0 24 24","aria-hidden":"true",focusable:"false",fill:"none",class:"ms-nav-graphic"});
 g.append(svg("path",{d:"M16.5 5H7l5.2 7L7 19h9.5",class:"ms-orbit-stroke",stroke:"currentColor","stroke-width":1.8,"stroke-linecap":"round","stroke-linejoin":"round"}),svg("path",{d:"M4.6 14.8C2.3 13 3.2 9.9 6.2 8.2M17.9 10.1c3 2 3.4 4.7.8 6.7",class:"ms-orbit-accent","stroke-width":1.35,"stroke-linecap":"round",fill:"none"}),svg("circle",{class:"ms-orbit-dot",cx:18,cy:8,r:1.4}));
 return g;
}
function tickLabel(value){
 if(value===0)return "0";
 const a=Math.abs(value);
 return a>=1e4||a<.001?value.toExponential(1).replace(/\.0e/,"e").replace("e+","e"):Number(value.toPrecision(4)).toString();
}
function ticks(min,max,target=4){
 const span=max-min;if(!Number.isFinite(span)||span<=0)return [];
 const step0=span/target,power=10**Math.floor(Math.log10(step0));
 if(!Number.isFinite(power)||power===0)return [];
 const m=step0/power,step=(m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10)*power;
 const start=Math.ceil(min/step-1e-9)*step,out=[];
 for(let i=0;i<10;i++){let v=start+i*step;if(v>max+step*1e-8)break;if(Math.abs(v)<step*1e-8)v=0;out.push(v);}
 return out;
}
function chart(points,key,xlabel,ylabel,log=false){
 const vals=points.map(p=>p[key]).filter(Number.isFinite).sort((a,b)=>a-b);
 if(vals.length<2)return el("p","ms-note",tr("Graficul nu conține suficiente valori finite.","Not enough finite values to plot."));
 const low=vals[Math.floor((vals.length-1)*.025)],high=vals[Math.ceil((vals.length-1)*.975)],spread=Math.max(high-low,1e-12);
 let ymin=(high-vals[0])<spread*20?vals[0]:low,ymax=(vals.at(-1)-low)<spread*20?vals.at(-1):high;
 const trimmed=ymin!==vals[0]||ymax!==vals.at(-1);
 if(ymin===ymax){const pad=Math.max(1,Math.abs(ymin)*.1);ymin-=pad;ymax+=pad;}else{const pad=(ymax-ymin)*.08;ymin-=pad;ymax+=pad;}
 if(!Number.isFinite(ymax-ymin)||ymax<=ymin)return el("p","ms-note",tr("Intervalul graficului este prea mare.","Graph range is too large."));
 const xmin=points[0].x,xmax=points.at(-1).x,W=400,H=242,L=60,R=26,T=24,B=38;
 const X=x=>L+(x-xmin)/(xmax-xmin)*(W-L-R),Y=y=>T+(ymax-y)/(ymax-ymin)*(H-T-B);
 const g=svg("svg",{viewBox:"0 0 "+W+" "+H,role:"img","aria-label":xlabel+" / "+ylabel,class:"ms-plot"});
 g.append(svg("rect",{x:L,y:T,width:W-L-R,height:H-T-B,rx:9,class:"ms-plot-bg"}));
 for(const y of ticks(ymin,ymax,4)){const py=Y(y);g.append(svg("line",{x1:L,x2:W-R,y1:py,y2:py,class:"ms-grid"}));g.append(svg("text",{x:L-6,y:py+4,"text-anchor":"end",class:"ms-tick"},tickLabel(y)));}
 const xs=log?(()=>{const first=Math.ceil(xmin),last=Math.floor(xmax),step=Math.max(1,Math.ceil((last-first)/4)),a=[];for(let x=first;x<=last;x+=step)a.push(x);return a.length>=2?a:ticks(xmin,xmax,4);})():ticks(xmin,xmax,4);
 for(const x of xs){const px=X(x);g.append(svg("line",{x1:px,x2:px,y1:T,y2:H-B,class:"ms-grid"}));g.append(svg("text",{x:px,y:H-B+17,"text-anchor":"middle",class:"ms-tick"},tickLabel(log?10**x:x)));}
 if(ymin<0&&ymax>0)g.append(svg("line",{x1:L,x2:W-R,y1:Y(0),y2:Y(0),class:"ms-axis"}));
 if(!log&&xmin<0&&xmax>0)g.append(svg("line",{x1:X(0),x2:X(0),y1:T,y2:H-B,class:"ms-axis"}));
 let d="",previous=null;
 for(const p of points){const y=p[key];if(!Number.isFinite(y)||y<ymin||y>ymax){previous=null;continue;}const jump=previous!==null&&Math.abs(y-previous)>(ymax-ymin)*.65;d+=(previous===null||jump?"M":"L")+X(p.x).toFixed(2)+" "+Y(y).toFixed(2)+" ";previous=y;}
 g.append(svg("path",{d,fill:"none",class:"ms-curve"}));
 g.append(svg("text",{x:W-R,y:H-3,"text-anchor":"end",class:"ms-axis-label"},xlabel));g.append(svg("text",{x:L,y:14,class:"ms-axis-label"},ylabel));
 const wrap=el("div","ms-chart-wrap");wrap.append(g);
 if(trimmed)wrap.append(el("small","ms-note",tr("Valorile extreme sunt omise din scara verticală.","Extreme values are omitted from the vertical scale.")));
 return wrap;
}

function renderResults(){
 if(!dialog.open||!current())return;
 const area=dialog.querySelector("[data-ms-results]");if(!area)return;
 const code=source(),lines=code.split("\n").slice(0,M.MAX_LINES);
 let result;try{result=M.notebook(lines);}catch{result=[];}
 lastOutput=result;lastSource=code;const fragment=document.createDocumentFragment();let charts=0;
 const spotlight=dialog.querySelector("[data-ms-spotlight]"),paramPanel=dialog.querySelector("[data-ms-parameter-panel]");
 let featured=-1;
 if(spotlight){spotlight.replaceChildren();spotlight.hidden=true;
  if(!notebookEditing&&paramPanel&&!paramPanel.hidden){
   featured=result.findIndex(r=>r.kind==="plot");if(featured===-1)featured=result.findIndex(r=>r.kind==="system");
   const bode=result.findIndex(r=>r.kind==="bode");
   if(featured!==-1||bode!==-1){
    const focus=featured!==-1?result[featured]:result[bode];spotlight.hidden=false;
    const label=el("div","ms-spotlight-title");label.append(el("strong","",tr("Laborator live","Live lab")),el("span","ms-local","● "+tr("Live","Live")));spotlight.append(label);
    const roots=result.find(r=>r.kind==="roots"&&!["all_real","no_roots"].includes(r.text));if(roots)spotlight.append(el("div","ms-spotlight-kpi",roots.text));
    if(focus.kind==="plot"){spotlight.append(chart(M.sample(focus,240),"y",focus.variable,"f("+focus.variable+")"));charts++;}
    else if(focus.kind==="system")detailResult(focus,spotlight);
    else{spotlight.append(chart(M.sampleBode(focus,240),"magnitude","ω [rad/s]","dB",true));charts++;}
    spotlight.append(el("small","ms-note",tr("Mișcă parametrii de mai sus și urmărește rezultatul.","Move the parameters above to watch the result change.")));
   }
  }
 }
 result.forEach((r,i)=>{
  if(r.kind==="empty")return;
  const card=el("article","ms-result"+(r.kind==="error"?" ms-result-error":""));
  const head=el("div","ms-result-head");head.append(el("span","ms-step",String(i+1).padStart(2,"0")),el("span","ms-kind",({variable:tr("VARIABILĂ","VARIABLE"),function:tr("FUNCȚIE","FUNCTION"),scalar:tr("REZULTAT","RESULT"),symbolic:r.operation==="integrate"?tr("INTEGRALĂ","INTEGRAL"):r.operation==="expand"?tr("POLINOM","POLYNOMIAL"):tr("DERIVATĂ","DERIVATIVE"),plot:tr("GRAFIC","PLOT"),bode:"BODE · 2nd order",roots:tr("RĂDĂCINI","ROOTS"),matrix:tr("MATRICE","MATRIX"),note:tr("NOTIȚĂ","NOTE"),definite:tr("INTEGRALĂ DEFINITĂ","DEFINITE INTEGRAL"),system:tr("SISTEM 2×2","2×2 SYSTEM"),phasor:tr("NUMĂR COMPLEX","COMPLEX NUMBER"),table:tr("TABEL DE VALORI","TABLE OF VALUES"),conversion:tr("CONVERSIE","CONVERSION"),vector:tr("VECTORI","VECTORS"),stats:tr("STATISTICĂ","STATISTICS"),numerical:tr("INTEGRALĂ NUMERICĂ","NUMERICAL INTEGRAL"),evaluation:tr("EVALUARE","EVALUATION"),interpolation:tr("INTERPOLARE","INTERPOLATION"),tool:tr("CALCUL","CALCULATION"),matrix_operation:tr("MATRICE","MATRIX"),system3:tr("SISTEM 3×3","3×3 SYSTEM"),error:tr("VERIFICĂ","CHECK")})[r.kind]));if(mayEdit()&&!notebookEditing){const b=el("button","ms-cell-edit",tr("Editează","Edit"));b.type="button";b.dataset.msCellEdit=String(i);b.setAttribute("aria-label",tr("Editează blocul ","Edit block ")+(i+1));b.onclick=()=>startMagic(i);head.append(b);}
  card.append(head);
  if(!notebookEditing&&r.kind!=="note"){
   const expr=lines[i].replace(/^\s*[A-Za-z][A-Za-z0-9_]*(?:\([A-Za-z][A-Za-z0-9_]*\))?\s*=/,"");
   const tokens=new Set(expr.match(/[A-Za-z][A-Za-z0-9_]*/g)||[]),linked=contextNames(lines.slice(0,i)).filter(n=>tokens.has(n.name));
   if(linked.length){const link=el("div","ms-cell-links");link.append(el("span","ms-cell-link-label",tr("Legat de","Linked to")));for(const n of linked)link.append(el("span","ms-cell-link",n.name));card.append(link);}
  }
  if(notebookEditing||r.kind==="error")card.append(el("code","ms-expression",lines[i]));
  else if(["conversion","vector","stats","numerical","evaluation","interpolation","tool","matrix_operation","system3"].includes(r.kind)){try{const block=decodeBlock(lines[i]);const v=mathViewCard();mathView(v,block.key,block.draft.values,block.draft);card.append(v.children[1]);}catch{}}

  else if(["scalar","symbolic","roots","plot"].includes(r.kind)){
   const f=el("div","ms-formula ms-notebook-input-formula");
   try{const a=M.parse(lines[i]);if(r.kind==="scalar")formula(a,f);else if(a.t==="f"&&a.a[0]){
    if(r.kind==="symbolic"&&r.operation==="integrate"){const m=mathNode("math");m.append(integralNotation(a.a[0],r.variable));f.append(m);}else{if(r.kind==="symbolic"&&r.operation==="diff")f.append(el("span","ms-note","d/d"+r.variable));formula(a.a[0],f);}if(r.kind==="roots")f.append(el("span",""," = 0"));
   }}catch{f.append(el("code","ms-expression",lines[i]));}
   card.append(f);
  }
  if(r.kind==="error")card.append(el("p","ms-error",message(r.code)));
  else if(["note","definite","system","phasor","table","conversion","vector","stats","numerical","evaluation","interpolation","tool","matrix_operation","system3"].includes(r.kind)){if(r.kind==="note")card.className+=" ms-note-card";detailResult(r,card);}
  else if(r.kind==="plot"){if(i===featured){card.append(el("small","ms-note",tr("Graficul este afișat în Laboratorul live.","Graph is shown in the Live lab.")));}else if(charts>=6)card.append(el("small","ms-note",tr("Limita de grafice afișate a fost atinsă (6).","Graph display limit reached (6).")));else{charts++;card.append(chart(M.sample(r,240),"y",r.variable,"f("+r.variable+")"));}}
  else if(r.kind==="bode"){
   if(charts+2>6){card.append(el("small","ms-note",tr("Limita de grafice afișate a fost atinsă (6).","Graph display limit reached (6).")));fragment.append(card);return;}
   charts+=2;const points=M.sampleBode(r,240);card.append(el("small","ms-note","G(s) = "+M.format(r.K)+" / (s² + "+M.format(r.a)+"s + "+M.format(r.b)+")"));
   card.append(chart(points,"magnitude","ω [rad/s]","dB",true),chart(points,"phase","ω [rad/s]","°",true));
  }else if(r.kind==="function"){const f=el("div","ms-formula");f.append(el("span","ms-note",r.name+"("+r.param+") = "));formula(r.ast,f);card.append(f);}
  else if(r.kind==="symbolic"){const f=el("div","ms-formula");symbolicFormula(r,f);card.append(f);card.append(el("small","ms-note",r.operation==="integrate"?tr("Integrală polinomială exactă.","Exact polynomial integral."):r.operation==="expand"?tr("Polinom dezvoltat și termeni grupați.","Expanded polynomial with collected terms."):tr("Derivată în domeniul expresiei originale.","Derivative on the original expression domain.")));}
  else if(r.kind==="matrix"){if(!notebookEditing)card.append(matrixView(r.entries));matrixResultView(r,card);}
  else if(r.kind==="roots"){
   card.append(el("strong","ms-result-value",r.text==="all_real"?tr("Orice x real","Every real x"):r.text==="no_roots"?tr("Nicio soluție","No solution"):r.text));
  }else{
   if(notebookEditing){const f=el("div","ms-formula");formula(r.ast,f);card.append(f);}
   card.append(el("strong","ms-result-value",r.kind==="variable"?r.name+" = "+r.text:r.text));
   if(r.exact&&r.exact.includes("/"))card.append(el("small","ms-note","≈ "+M.format(r.value)));
   if(!r.exact)card.append(el("small","ms-note",tr("Rezultat numeric aproximativ","Approximate numeric result")));
  }
  fragment.append(card);
 });
 if(!result.some(r=>r.kind!=="empty")){
  if(mayEdit()){
   const empty=el("div","ms-magic-empty");empty.append(el("small","ms-eyebrow","MAGIC NOTEBOOK"),el("strong","",tr("Formule care prind viață","Formulas come to life")),el("p","",tr("Pornește de la un laborator interactiv. Schimbă parametrii și urmărește cum se transformă rezultatele.","Start with an interactive lab. Change parameters and watch results transform.")));fragment.append(empty,labGrid());
  }else{const empty=el("div","ms-notebook-empty");empty.append(el("span","ms-notebook-empty-mark","∑"),el("strong","",tr("Caietul tău este gol","Your notebook is empty")),el("p","ms-note",tr("Nu există formule în acest caiet.","There are no formulas in this notebook.")));fragment.append(empty);}
 }
 area.replaceChildren(fragment);
}
function scheduleRender(){clearTimeout(renderTimer);renderTimer=setTimeout(renderResults,90);}
function sliders(){
 const root=dialog.querySelector("[data-ms-sliders]");if(!root)return;root.replaceChildren();const panel=dialog.querySelector("[data-ms-parameter-panel]");if(panel)panel.hidden=true;
 const enabled=selection==="demo"||mayEdit();
 if(!enabled)return;
 const lines=source().split("\n");
 lines.forEach((line,i)=>{
  const m=line.match(/^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/);
  if(!m||Math.abs(Number(m[2]))>100000||root.children.length>=6)return;
  const value=Number(m[2]),span=Math.max(10,Math.abs(value)*2);
  const wrap=el("label","ms-slider"),top=el("span","ms-slider-top"),label=el("strong","",m[1]),out=el("output","",M.format(value));top.append(label,out);
  const input=el("input");input.type="range";input.min=String(selection==="demo"?.1:-span);input.max=String(selection==="demo"?12:span);input.step=selection==="demo"?"0.1":String(Math.max(.01,span/100));input.value=String(value);input.setAttribute("aria-label",m[1]);
  input.addEventListener("input",()=>{
   const ls=source().split("\n");if(!ls[i]?.match(/^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/))return;
   const val=Number(input.value);ls[i]=m[1]+" = "+M.format(val);const text=ls.join("\n");
   if(!changeSource(text,{slider:true}))return;
   const editor=dialog.querySelector("[data-ms-editor]");if(editor)editor.value=text;
   out.textContent=M.format(val);scheduleRender();
  });
  wrap.append(top,input);root.append(wrap);
 });
 if(panel)panel.hidden=root.children.length===0;
}
function insert(input,text){
 if(input.readOnly)return;
 const start=input.selectionStart??input.value.length,end=input.selectionEnd??start;
 if(input.value.length-(end-start)+text.length>(input.tagName==="TEXTAREA"?M.MAX_LINES*(M.MAX_TEXT+1):M.MAX_TEXT))return;
 input.setRangeText(text,start,end,"end");input.dispatchEvent(new Event("input",{bubbles:true}));input.focus();
}
/* A typeset, accessible preview of the mathematical input, independent of validation/results. */
function mathViewCard(){
 const card=el("section","ms-mathview");card.dataset.msMathview="";card.append(el("small","ms-eyebrow","MATHVIEW"),el("div","ms-mathview-body"));return card;
}
function mathView(card,key,values,draft={}){
 const area=card.children[1];area.replaceChildren();if(key==="note"){card.hidden=true;return;}card.hidden=false;
 const node=(t,v)=>mathNode(t,v),row=(...items)=>{const r=node("mrow");r.append(...items);return r;},e=v=>mathAST(M.parse(v)).children[0],mo=v=>node("mo",v),mi=v=>node("mi",v);
 const eq=(...items)=>row(...items),matrix=(vals,n)=>{const t=node("mtable");for(let i=0;i<n;i++){const trr=node("mtr");for(let j=0;j<n;j++){const c=node("mtd");c.append(e(vals[i*n+j]));trr.append(c);}t.append(trr);}return t;};
 try{
  let view;
  if(key==="diff"){const f=node("mfrac");f.append(mi("d"),row(mi("d"),mi("x")));view=row(f,mo("("),e(values[0]),mo(")"));}
  else if(["integrate","area","numint"].includes(key)){const bounded=key!=="integrate";view=integralNotation(M.parse(values[0]),"x",bounded?M.parse(values[1]):null,bounded?M.parse(values[2]):null);}
  else if(key==="percent")view=e("("+values[0]+")*("+values[1]+")/100");
  else if(key==="pctchange")view=row(e("(("+values[1]+")-("+values[0]+"))/("+values[0]+")*100"),mo("%"));
  else if(key==="proportion")view=row(mi("x"),mo("="),e("("+values[1]+")*("+values[2]+")/("+values[0]+")"));
  else if(key==="reducefrac")view=e("("+values[0]+")/("+values[1]+")");
  else if(key==="nthroot"){const root=node("mroot");root.append(e(values[0]),e(values[1]));view=root;}
  else if(key==="logarithm"){const log=node("msub");log.append(mi("log"),e(values[1]));view=row(log,mo("("),e(values[0]),mo(")"));}
  else if(key==="trig")view=row(mi("θ"),mo("="),e(values[0]),node("mtext",draft.operation==="rad"?" rad":"°"));
  else if(key==="sci"){const power=node("msup");power.append(node("mn","10"),mi("n"));view=row(e(values[0]),mo("→"),mi("a"),mo("·"),power);}
  else if(key==="gcdlcm")view=row(mi(tr("CMMDC","GCD")),mo("("),e(values[0]),mo(","),e(values[1]),mo(")"));
  else if(key==="factorial")view=row(e(values[0]),mo("!"));
  else if(key==="combinatorics"){const f=node("mfrac");f.setAttribute("linethickness","0");f.append(e(values[0]),e(values[1]));view=row(mo("("),f,mo(")"));}
  else if(key==="linear")view=row(e("("+values[0]+")*x+("+values[1]+")"),mo("="),e(values[2]));
  else if(key==="determinant"){view=row(mo("|"),matrix(values,draft.size),mo("|"));}
  else if(key==="matmul")view=row(mo("["),matrix(values.slice(0,4),2),mo("]"),mo("·"),mo("["),matrix(values.slice(4),2),mo("]"));
  else if(key==="transpose"){
   const t=node("mtable");for(let i=0;i<2;i++){const rr=node("mtr");for(let j=0;j<3;j++){const c=node("mtd");c.append(e(values[i*3+j]));rr.append(c);}t.append(rr);}const power=node("msup");power.append(row(mo("["),t,mo("]")),mi("T"));view=power;
  }else if(key==="solve3"){
   const t=node("mtable");for(let i=0;i<3;i++){const rr=node("mtr"),c=node("mtd"),j=i*4;c.append(row(e("("+values[j]+")*x+("+values[j+1]+")*y+("+values[j+2]+")*z"),mo("="),e(values[j+3])));rr.append(c);t.append(rr);}view=row(mo("{"),t);
  }else if(key==="complexarith"){const symbol=({add:"+",sub:"−",mul:"·",div:"÷"})[draft.operation]||"·";view=row(mo("("),e("("+values[0]+")+("+values[1]+")*i"),mo(")"),mo(symbol),mo("("),e("("+values[2]+")+("+values[3]+")*i"),mo(")"));}
  else if(key==="expandpoly")view=row(e(values[0]),mo("→"),mi("P"),mo("("),mi("x"),mo(")"));
  else if(key==="regression"){
   const t=node("mtable");for(const [i,name] of [[0,"x"],[1,"y"]]){const a=splitArgs(values[i]);if(!a)throw Error("list");const rr=node("mtr"),c=node("mtd"),items=[mi(name),mo("="),mo("(")];a.slice(0,6).forEach((v,j)=>{if(j)items.push(mo(","));items.push(e(v));});if(a.length>6)items.push(mo(","),mo("…"));items.push(mo(")"));c.append(row(...items));rr.append(c);t.append(rr);}view=t;
  }else if(key==="triangle")view=row(mi("c"),mo("="),e("sqrt(("+values[0]+")^2+("+values[1]+")^2)"));
  else if(key==="ohm")view=row(mi("I"),mo("="),e("("+values[0]+")/("+values[1]+")"));
  else if(key==="reynolds")view=row(mi("Re"),mo("="),e("("+values[0]+")*("+values[1]+")*("+values[2]+")/("+values[3]+")"));
  else if(key==="convert"){const label=id=>M.UNIT_GROUPS.flatMap(g=>g.units).find(u=>u[0]===id)?.[1]||id;view=row(e(values[0]),node("mtext",label(values[1])),mo("→"),node("mtext",label(values[2])));}
  else if(key==="vector"){const t=node("mtable");for(let j=0;j<2;j++){const r=node("mtr"),c=node("mtd");c.append(row(mi(j?"v":"u"),mo("="),mo("("),e(values[j*3]),mo(","),e(values[j*3+1]),mo(","),e(values[j*3+2]),mo(")")));r.append(c);t.append(r);}view=t;}
  else if(key==="stats"){const a=splitArgs(values[0]);if(!a||!a.length||a.length>50)throw Error("list");const items=[mo("(")];a.slice(0,10).forEach((v,i)=>{if(i)items.push(mo(","));items.push(e(v));});if(a.length>10)items.push(mo(","),mo("…"));items.push(mo(")"));view=row(...items);}
  else if(key==="evalat"){const t=node("mtable");for(const items of [[mi("f"),mo("("),mi("x"),mo(")"),mo("="),e(values[0])],[mi("x"),mo("="),e(values[1])]]){const r=node("mtr"),c=node("mtd");c.append(row(...items));r.append(c);t.append(r);}view=t;}
  else if(key==="interp"){const [x1,y1,x2,y2,x]=values;view=row(mi("y"),mo("="),e("("+y1+")+("+y2+"-("+y1+"))*("+x+"-("+x1+"))/("+x2+"-("+x1+"))"));}
  else if(key==="roots")view=eq(e(values[0]),mo("="),e(values[1]));
  else if(key==="plot"||key==="table")view=eq(mi("f"),mo("("),mi("x"),mo(")"),mo("="),e(values[0]));
  else if(key==="function")view=eq(mi(values[0]),mo("("),mi("x"),mo(")"),mo("="),e(values[1]));
  else if(key==="parameter")view=eq(mi(values[0]),mo("="),e(values[1]));
  else if(key==="matrix"){const t=matrix(values,draft.size),sup=node("msup");sup.append(row(mo("["),t,mo("]")),node("mn","−1"));view=sup;}
  else if(key==="solve2"){const t=node("mtable");for(let i=0;i<2;i++){const rr=node("mtr"),c=node("mtd"),j=i*3;c.append(row(mo("("),e(values[j]),mo(")"),mi("x"),mo("+"),mo("("),e(values[j+1]),mo(")"),mi("y"),mo("="),e(values[j+2])));rr.append(c);t.append(rr);}view=row(mo("{"),t);}
  else if(key==="phasor")view=eq(mi("z"),mo("="),e("("+values[0]+")+("+values[1]+")*i"));
  else if(key==="bode")view=eq(mi("G"),mo("("),mi("s"),mo(")"),mo("="),e("("+values[0]+")/(s^2+("+values[1]+")*s+("+values[2]+"))"));
  else view=e(values[0]);
  const m=node("math");m.setAttribute("display","block");m.setAttribute("aria-label",tr("Previzualizare matematică","Mathematical preview"));m.append(view);area.append(m);
 }catch{area.append(el("span","ms-note",tr("Completează expresia pentru a o vedea aici.","Complete the expression to see it here.")));}
}

const superDigits={"0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","-":"⁻","−":"⁻"};
function naturalText(text){return String(text??"").replace(/\^\((-?\d+)\)|\^(-?\d+)/g,(_,a,b)=>[...(a??b)].map(c=>superDigits[c]).join("")).replace(/\*/g,"·").replace(/sqrt\(/g,"√(");}
function resultNote(key,values,r,command){
 const title=key==="calculator"?tr("Calculator","Calculator"):guideName(key);
 let input;
 if(["integrate","area","numint"].includes(key)){const limits=key==="integrate"?"":" ["+values[1]+", "+values[2]+"]";input="∫"+limits+" ("+naturalText(values[0])+") dx";}
 else if(key==="diff")input="d/dx ("+naturalText(values[0])+")";
 else if(key==="roots")input=naturalText(values[0])+" = "+naturalText(values[1]);
 else if(key==="convert"){const label=id=>M.UNIT_GROUPS.flatMap(g=>g.units).find(u=>u[0]===id)?.[1]||id;input=naturalText(values[0])+" "+label(values[1])+" → "+label(values[2]);}
 else if(key==="calculator"||key==="scalar")input=naturalText(values[0]);
 else if(key==="stats")input=tr("Valori: ","Values: ")+naturalText(values[0]);
 else if(key==="vector")input="u = ("+values.slice(0,3).map(naturalText).join(", ")+")\nv = ("+values.slice(3).map(naturalText).join(", ")+")";
 else if(key==="evalat"||key==="plot"||key==="table")input="f(x) = "+naturalText(values[0])+(key==="evalat"?"\nx = "+naturalText(values[1]):"\nx ∈ ["+naturalText(values[1])+", "+naturalText(values[2])+"]");
 else if(key==="interp")input="P₁ = ("+values.slice(0,2).map(naturalText).join(", ")+"), P₂ = ("+values.slice(2,4).map(naturalText).join(", ")+"); x = "+naturalText(values[4]);
 else if(key==="phasor")input="z = "+naturalText(values[0])+" + ("+naturalText(values[1])+")i";
 else input=naturalText(command);
 let result=r.text||"";
 if(r.kind==="roots"&&r.text==="all_real")result=tr("Orice x real","Every real x");else if(r.kind==="roots"&&r.text==="no_roots")result=tr("Nicio soluție","No solution");
 else if(r.kind==="system"&&r.solution!=="unique")result=r.solution==="none"?tr("Nicio soluție","No solution"):tr("Infinit de multe soluții","Infinitely many solutions");
 else if(r.kind==="vector")result="u · v = "+M.format(r.dot)+"\nu × v = ("+r.cross.map(M.format).join(", ")+")\n‖u‖ = "+M.format(r.normA)+"; ‖v‖ = "+M.format(r.normB)+"\n"+tr("Unghi: ","Angle: ")+(r.angle===null?tr("nedefinit","undefined"):M.format(r.angle)+"°");
 else if(r.kind==="stats")result="n = "+r.count+"\n"+tr("Medie","Mean")+" = "+M.format(r.mean)+"\n"+tr("Mediană","Median")+" = "+M.format(r.median)+"\nσ = "+M.format(r.popstd)+"; s = "+(r.sampleStd===null?"—":M.format(r.sampleStd));
 else if(r.kind==="plot"||r.kind==="bode")result=tr("Graficul interactiv poate fi calculat în Math Studio / Magic Notebook.","Reopen in Math Studio / Magic Notebook for the interactive graph.");
 if(r.kind==="tool")result=r.metrics.map(m=>tr(...m.label)+" = "+naturalText(m.value)).join("\n");
 if(r.kind==="system3"&&r.solution!=="unique")result=r.solution==="infinite"?tr("Infinit de multe soluții","Infinitely many solutions"):tr("Nicio soluție","No solution");
 if(r.kind==="numerical"||r.kind==="interpolation"||r.approx)result="≈ "+result;
 return {title:"Math Studio · "+title,content:title+"\n\n"+input+"\n\n"+tr("Rezultat: ","Result: ")+naturalText(result)+"\n\nOrbivyx Math Studio"};
}
async function saveNoteButton(button,data,feedback){
 if(!current()||cold||typeof window.OrbivyxMathSaveNote!=="function"||button.disabled)return false;
 const identity=account,session=ownerToken;button.disabled=true;feedback.textContent=tr("Salvare…","Saving…");
 try{const r=await window.OrbivyxMathSaveNote(data,session,identity);feedback.textContent=r.queued?tr("Notiță salvată local · sincronizare automată","Note saved locally · automatic sync"):tr("Salvat în Notițe","Saved in Notes");return true;}
 catch{feedback.textContent=tr("Salvarea nu a fost confirmată. Verifică Notițe înainte de a reîncerca.","Save was not confirmed. Check Notes before retrying.");return false;}
}

function renderCalc(){
 const pane=dialog.querySelector("[data-ms-pane]");pane.replaceChildren();
 const box=el("section","ms-calculator"),label=el("label","ms-label",tr("Expresie matematică","Math expression")),input=el("input","ms-calc-input");input.type="text";input.inputMode="none";input.maxLength=M.MAX_TEXT;input.value=calcInput;input.autocomplete="off";input.spellcheck=false;input.setAttribute("aria-label",tr("Expresie","Expression"));
 const liveView=mathViewCard();const output=el("div","ms-calc-output"),keys=el("div","ms-keypad");output.setAttribute("aria-live","polite");
 const calcActions=el("div","ms-save-actions"),calcNote=el("button","ms-btn",tr("Salvează în Notițe","Save to Notes")),calcBook=el("button","ms-btn ms-notebook-primary",tr("Adaugă în caiet","Add to notebook")),calcFeedback=el("p","ms-note");calcNote.type=calcBook.type="button";let calcLast=null,calcSaved=null,calcBusy=false;
 calcNote.disabled=calcBook.disabled=true;calcNote.hidden=cold||typeof window.OrbivyxMathSaveNote!=="function";calcBook.hidden=!premium();
 calcActions.append(calcBook,calcNote);
 function calc(){calcLast=null;calcNote.disabled=calcBook.disabled=true;calcInput=input.value;mathView(liveView,"scalar",[input.value]);output.replaceChildren();if(!input.value.trim()){output.append(el("p","ms-note",tr("Introdu o expresie.","Enter an expression.")));return;}try{const r=M.calculate(input.value);calcLast=r;calcNote.disabled=calcBusy||calcSaved===input.value;calcBook.disabled=!premium();output.append(numericValue(r.text,"ms-calc-value"));if(r.exact&&r.exact.includes("/"))output.append(el("small","ms-note","≈ "+M.format(r.value)));else if(!r.exact)output.append(el("small","ms-note",tr("Aproximativ","Approximate")));}catch(e){output.append(el("p","ms-error",message(e.code)));}}
 for(const [label,v] of [["7","7"],["8","8"],["9","9"],["÷","/"],["√","sqrt()"],["4","4"],["5","5"],["6","6"],["×","*"],["x²","^2"],["1","1"],["2","2"],["3","3"],["−","-"],["^","^"],["0","0"],[".","."],["π","pi"],["+","+"],["⌫","back"],["( )","()"],["sin","sin()"],["cos","cos()"],["ln","ln()"],["AC","C"],["tan","tan()"],["exp","exp()"],["log","log()"],["|x|","abs()"],["e","e"]]){
  const b=el("button","ms-key",label);b.type="button";b.onpointerdown=e=>e.preventDefault();b.onclick=()=>{
   const a=input.selectionStart??input.value.length,z=input.selectionEnd??a;
   if(v==="C")input.value="";
   else if(v==="back")input.setRangeText("",a===z?Math.max(0,a-1):a,z,"end");
   else if(v.endsWith("()")){const selected=input.value.slice(a,z),part=v.slice(0,-1)+selected+")";if(input.value.length-(z-a)+part.length>M.MAX_TEXT)return;input.setRangeText(part,a,z,"end");if(!selected)input.setSelectionRange(a+part.length-1,a+part.length-1);}
   else{insert(input,v);return;}
   calc();input.focus({preventScroll:true});
  };keys.append(b);
 }
 input.addEventListener("input",calc);label.append(input);
 const nativeKeys=el("button","ms-btn",tr("Tastatura dispozitivului","Device keyboard"));nativeKeys.type="button";nativeKeys.onclick=()=>{input.inputMode=input.inputMode==="none"?"text":"none";nativeKeys.textContent=input.inputMode==="none"?tr("Tastatura dispozitivului","Device keyboard"):tr("Tastatură matematică","Math keyboard");input.focus({preventScroll:true});};
 const tools=el("div","ms-guide-examples");tools.append(nativeKeys);
 calcNote.onclick=async()=>{if(!calcLast||calcBusy||!current())return;const value=input.value,data=resultNote("calculator",[value],calcLast,value);calcBusy=true;const ok=await saveNoteButton(calcNote,data,calcFeedback);calcBusy=false;if(ok)calcSaved=value;calcNote.disabled=!calcLast||calcSaved===input.value;};
 calcBook.onclick=()=>{if(!premium()||!calcLast||!current())return;if(selection==="demo"||!book()){if(books.length>=20){calcFeedback.textContent=message("too_many_lines");return;}const b={id:random(),title:tr("Calculator","Calculator"),courseId:"",source:""};books.push(b);selection=b.id;}const old=source();if(changeSource(old.trim()?old+"\n"+input.value:input.value)){flush();setMode("notebook");}else calcFeedback.textContent=message("too_many_lines");};
 box.append(label,liveView,output,calcActions,calcFeedback,keys,tools,el("p","ms-note",tr("Trigonometria folosește radiani. Folosește pi sau π pentru constanta π.","Trigonometry uses radians. Use pi or π for π.")));pane.append(box);calc();
}
// Guided workspace: only formulas and labelled values are required, not commands.
const extraDefs={
 percent:{mark:"%",ro:"Procent din valoare",en:"Percentage of value",detail:["Cât reprezintă p% dintr-o valoare","Find p% of a value"],fields:[["Valoare","Value"],["Procent (%)","Percentage (%)"]],examples:[["200","15"],["80","25"]]},
 pctchange:{mark:"Δ%",ro:"Variație procentuală",en:"Percentage change",detail:["Creștere sau scădere procentuală","Percentage increase or decrease"],fields:[["Inițial","Original"],["Final","New"]],examples:[["80","100"],["120","90"]]},
 proportion:{mark:"a:b",ro:"Regula de trei simplă",en:"Direct proportion",detail:["a corespunde lui b; c corespunde lui x","a maps to b; c maps to x"],fields:[["a","a"],["b","b"],["c","c"]],examples:[["2","5","8"],["4","10","6"]]},
 reducefrac:{mark:"a/b",ro:"Simplificare fracții",en:"Reduce fractions",detail:["Numărător și numitor întregi","Integer numerator and denominator"],fields:[["Numărător","Numerator"],["Numitor","Denominator"]],examples:[["24","36"],["75","100"]]},
 nthroot:{mark:"ⁿ√",ro:"Radical de ordin n",en:"Nth root",detail:["Rădăcină reală de ordin întreg","Real root of integer degree"],fields:[["Radicand","Radicand"],["Ordin n","Degree n"]],examples:[["27","3"],["-32","5"]]},
 logarithm:{mark:"log",ro:"Logaritm",en:"Logarithm",detail:["Calculează logaritmul în orice bază validă","Logarithm with any valid base"],fields:[["Argument","Argument"],["Bază","Base"]],examples:[["100","10"],["8","2"]]},
 trig:{mark:"sin",ro:"Trigonometrie",en:"Trigonometry",detail:["Sinus, cosinus, tangentă în grade/radiani","Sine, cosine, tangent in degrees/radians"],fields:[["Unghi","Angle"]],examples:[["30"],["90"]]},
 sci:{mark:"10ⁿ",ro:"Notație științifică",en:"Scientific notation",detail:["Formă științifică și inginerească","Scientific and engineering forms"],fields:[["Număr","Number"]],examples:[["12345"],["0.0000025"]]},
 gcdlcm:{mark:"÷",ro:"CMMDC și CMMMC",en:"GCD and LCM",detail:["Divizor și multiplu comun","Greatest common divisor and least common multiple"],fields:[["a","a"],["b","b"]],examples:[["12","18"],["24","36"]]},
 factorial:{mark:"n!",ro:"Factorial",en:"Factorial",detail:["Factorial exact pentru n întreg, 0–100","Exact factorial for integer n, 0–100"],fields:[["n","n"]],examples:[["5"],["10"]]},
 combinatorics:{mark:"Cₙᵏ",ro:"Combinări și aranjamente",en:"Combinations and permutations",detail:["Fără repetiție · rezultate exacte","Without repetition · exact results"],fields:[["n","n"],["k","k"]],examples:[["5","2"],["10","3"]]},
 linear:{mark:"ax",ro:"Ecuație de gradul I",en:"Linear equation",detail:["ax + b = c · coeficienți raționali","ax + b = c · rational coefficients"],fields:[["a","a"],["b","b"],["c","c"]],examples:[["2","1","7"],["3","-2","10"]]},
 determinant:{mark:"det",ro:"Determinant",en:"Determinant",detail:["Determinant exact 2×2 sau 3×3","Exact 2×2 or 3×3 determinant"],examples:[["4","7","2","6"],["1","2","2","4"],["1","2","3","0","1","4","5","6","0"]]},
 matmul:{mark:"AB",ro:"Înmulțire matrici",en:"Matrix multiplication",detail:["Produs exact de două matrici 2×2","Exact product of two 2×2 matrices"],fields:[["A11","A11"],["A12","A12"],["A21","A21"],["A22","A22"],["B11","B11"],["B12","B12"],["B21","B21"],["B22","B22"]],examples:[["1","2","3","4","2","0","0","2"],["1","0","0","1","4","3","2","1"]]},
 transpose:{mark:"Aᵀ",ro:"Transpunere matrice",en:"Matrix transpose",detail:["Transformă o matrice 2×3 în 3×2","Transpose a 2×3 matrix to 3×2"],fields:[["A11","A11"],["A12","A12"],["A13","A13"],["A21","A21"],["A22","A22"],["A23","A23"]],examples:[["1","2","3","4","5","6"],["1","0","2","3","-1","4"]]},
 solve3:{mark:"x,y,z",ro:"Sistem 3×3",en:"3×3 system",detail:["Trei ecuații liniare · eliminare exactă","Three linear equations · exact elimination"],fields:[["x₁","x₁"],["y₁","y₁"],["z₁","z₁"],["b₁","b₁"],["x₂","x₂"],["y₂","y₂"],["z₂","z₂"],["b₂","b₂"],["x₃","x₃"],["y₃","y₃"],["z₃","z₃"],["b₃","b₃"]],examples:[["1","0","0","2","0","1","0","3","0","0","1","4"],["1","1","1","6","1","-1","1","2","2","1","-1","1"]]},
 complexarith:{mark:"a+bi",ro:"Operații complexe",en:"Complex arithmetic",detail:["Adunare, scădere, produs și cât","Add, subtract, multiply and divide"],fields:[["Re z₁","Re z₁"],["Im z₁","Im z₁"],["Re z₂","Re z₂"],["Im z₂","Im z₂"]],examples:[["1","2","3","4"],["2","1","1","-1"]]},
 expandpoly:{mark:"(x+a)ⁿ",ro:"Dezvoltare polinomială",en:"Polynomial expansion",detail:["Desface paranteze și grupează termenii","Expand brackets and collect terms"],fields:[["Polinom în x","Polynomial in x"]],examples:[["(x+1)^3"],["(2*x-3)*(x+4)"]]},
 regression:{mark:"ŷ",ro:"Regresie liniară",en:"Linear regression",detail:["Dreaptă prin măsurători și R²","Fit a line to measurements and R²"],fields:[["Valori x","x values"],["Valori y","y values"]],examples:[["1,2,3,4","2,4,6,8"],["1,2,3,4","1.9,4.2,5.8,8.1"]]},
 triangle:{mark:"△",ro:"Triunghi dreptunghic",en:"Right triangle",detail:["Ipotenuză, arie, perimetru și unghiuri","Hypotenuse, area, perimeter and angles"],fields:[["Cateta a","Leg a"],["Cateta b","Leg b"]],examples:[["3","4"],["5","12"]]},
 ohm:{mark:"Ω",ro:"Legea lui Ohm",en:"Ohm’s law",detail:["Curent și putere din U și R","Current and power from U and R"],fields:[["U (V)","U (V)"],["R (Ω)","R (Ω)"]],examples:[["12","6"],["24","8"]]},
 reynolds:{mark:"Re",ro:"Număr Reynolds",en:"Reynolds number",detail:["Număr adimensional de curgere · date SI","Dimensionless flow parameter · SI inputs"],fields:[["ρ (kg/m³)","ρ (kg/m³)"],["v (m/s)","v (m/s)"],["D (m)","D (m)"],["μ (Pa·s)","μ (Pa·s)"]],examples:[["1000","1","0.05","0.001"],["1.2","3","0.1","0.000018"]]}
};
const FREE_TOOLS=new Set(["calculator","evalat","convert","percent","pctchange","proportion","reducefrac","nthroot","logarithm","trig","sci","gcdlcm","factorial","combinatorics","linear","stats","interp","triangle","ohm"]);
const isFreeTool=key=>FREE_TOOLS.has(key);
const canEditGuide=key=>premium()||(!magicContext&&isFreeTool(key));

const guideDefs={
 ...extraDefs,
 convert:{mark:"↔",ro:"Conversii de unități",en:"Unit conversion",detail:[M.UNIT_GROUPS.reduce((n,g)=>n+g.units.length,0)+" unități în 7 domenii",M.UNIT_GROUPS.reduce((n,g)=>n+g.units.length,0)+" units in 7 fields"],examples:[["1","bar","kPa"],["25","C","F"]]},
 vector:{mark:"u × v",ro:"Vectori 3D",en:"3D vectors",detail:["Produs scalar, vectorial, normă și unghi","Dot, cross, magnitude and angle"],examples:[["1","0","0","0","1","0"],["2","3","4","1","2","3"]]},
 stats:{mark:"σ",ro:"Statistică",en:"Statistics",detail:["Medie, mediană, varianță și abatere","Mean, median, variance and deviation"],examples:[["1,2,3,4,5"],["10,12,12,15,20"]]},
 numint:{mark:"∫≈",ro:"Integrală numerică",en:"Numerical integral",detail:["Aproximare Simpson pentru funcții continue","Simpson estimate for continuous functions"],examples:[["sin(x)","0","pi"],["exp(x)","0","1"]]},
 evalat:{mark:"f(x₀)",ro:"Valoare funcție",en:"Function value",detail:["Calculează f(x) într-un punct","Evaluate f(x) at a point"],examples:[["x^2+1","2"],["x^2","1/3"]]},
 interp:{mark:"↗",ro:"Interpolare liniară",en:"Linear interpolation",detail:["Estimează între două valori cunoscute","Estimate between two known points"],examples:[["0","10","2","20","1"],["10","100","20","180","15"]]},
 parameter:{mark:"a",ro:"Parametru",en:"Parameter",detail:["Valoare reutilizabilă cu slider","Reusable value with slider"],examples:[["a","2"]]},
 function:{mark:"ƒ",ro:"Funcție",en:"Function",detail:["Definește f(x) o singură dată","Define f(x) once"],examples:[["f","x^2-4"]]},
 scalar:{mark:"=",ro:"Calcul",en:"Calculation",detail:["Expresii și valori din caiet","Expressions and notebook values"],examples:[["2^3+1"]]},
 note:{mark:"Aa",ro:"Notiță",en:"Note",detail:["Explică ce calculezi","Explain what you calculate"],examples:[[""]]},
 raw:{mark:"ƒ",ro:"Formulă avansată",en:"Advanced formula",detail:["Expresie de caiet","Notebook expression"],examples:[["1+1"]]},
 area:{mark:"∫ₐᵇ",ro:"Integrală definită",en:"Definite integral",detail:["Integrală exactă de polinoame","Exact polynomial integral"],examples:[["x^2","0","3"],["2*x+1","-1","1"]]},
 table:{mark:"▦",ro:"Tabel de valori",en:"Table of values",detail:["Evaluează f(x) pe un interval","Evaluate f(x) over an interval"],examples:[["x^2","-2","2","5"],["sin(x)","0","3.14159","7"]]},
 solve2:{mark:"x,y",ro:"Sistem 2×2",en:"2×2 system",detail:["Două ecuații liniare","Two linear equations"],examples:[["2","1","5","1","-1","1"],["1","2","3","2","4","6"]]},
 phasor:{mark:"∠",ro:"Număr complex",en:"Complex number",detail:["Modul, fază și diagramă","Magnitude, phase and diagram"],examples:[["3","4"],["-1","1"]]},
 diff:{mark:"d/dx",ro:"Derivată",en:"Derivative",detail:["Află derivata unei funcții","Find the derivative of a function"],examples:[["x^3-3*x+1"],["sin(2*x)"],["x^4/2+3*x"]]},
 integrate:{mark:"∫",ro:"Integrală",en:"Integral",detail:["Găsește primitiva unui polinom","Find a polynomial antiderivative"],examples:[["x^2+3*x"],["2*x^3-4*x+1"],["(x+1)^2"]]},
 roots:{mark:"x = ?",ro:"Ecuație",en:"Equation",detail:["Află valorile lui x · gradul I/II","Find x · linear/quadratic"],examples:[["x^2-3*x+2","0"],["2*x+1","7"],["x^2+1","0"]]},
 plot:{mark:"ƒ(x)",ro:"Grafic",en:"Graph",detail:["Vezi cum variază f(x)","See how f(x) changes"],examples:[["x^2-4","-5","5"],["sin(x)","-6.28","6.28"],["1/x","-5","5"]]},
 matrix:{mark:"A⁻¹",ro:"Matrice inversă",en:"Matrix inverse",detail:["Inversă exactă 2×2 și 3×3","Exact 2×2 and 3×3 inverse"],examples:[["4","7","2","6"],["1","2","2","4"],["1","2","3","0","1","4","5","6","0"]]},
 bode:{mark:"G(s)",ro:"Automatică",en:"Control",detail:["Bode · ordinul II","Bode · second order"],examples:[["2","3","2","0.1","100"],["1","0.5","1","0.01","100"]]}
};
const guideExamples={
 convert:[["Presiune","Pressure"],["Temperatură","Temperature"]],vector:[["Perpendiculari","Perpendicular"],["Vectori generali","General vectors"]],stats:[["Set simplu","Simple data"],["Măsurători","Measurements"]],numint:[["Sinus","Sine"],["Exponențială","Exponential"]],evalat:[["Polinom","Polynomial"],["Fracție","Fraction"]],interp:[["Exemplu 1","Example 1"],["Exemplu 2","Example 2"]],
 parameter:[["Parametru","Parameter"]],function:[["Funcție","Function"]],scalar:[["Expresie","Expression"]],note:[["Notiță","Note"]],raw:[["Expresie","Expression"]],
 area:[["Gradul II","Quadratic"],["Gradul I","Linear"]],table:[["Polinom","Polynomial"],["Trigonometrie","Trigonometry"]],solve2:[["Soluție unică","Unique solution"],["Sistem dependent","Dependent system"]],phasor:[["Cadran I","Quadrant I"],["Cadran II","Quadrant II"]],
 diff:[["Polinom","Polynomial"],["Trigonometrie","Trigonometry"],["Fracție","Fraction"]],
 integrate:[["Polinom simplu","Simple polynomial"],["Gradul III","Cubic polynomial"],["Paranteze","Parentheses"]],
 roots:[["Gradul II","Quadratic"],["Gradul I","Linear"],["Soluții complexe","Complex roots"]],
 plot:[["Parabolă","Parabola"],["Sinus","Sine"],["Hiperbolă","Hyperbola"]]
};
let guideKey=null,guideDraft=null,guideTimer=null;
const magicLabs=[
 {id:"parabola",mark:"ƒ(x)",name:["Parabolă interactivă","Interactive parabola"],description:["Mișcă a, b, c și vezi rădăcinile și graficul.","Move a, b, c to see roots and graph."],lines:()=>[tr("# Explorează parabola. Încearcă să schimbi a, b sau c.","# Explore the parabola. Try changing a, b or c."),"a=1","b=-3","c=2","f(x)=a*x^2+b*x+c","roots(f(x),x)","diff(f(x),x)","plot(f(x),x,-5,5)"]},
 {id:"electrical",mark:"⚡",name:["Circuit electric","Electrical circuit"],description:["Tensiune, rezistență, curent și putere în timp real.","Voltage, resistance, current and power live."],lines:()=>[tr("# Circuit rezistiv: U [V], R > 0 [Ω], I [A], P [W].","# Resistive circuit: U [V], R > 0 [Ω], I [A], P [W]."),"U=12","R=6","I=U/R","P=U*I","f(x)=U/x","plot(f(x),x,1,20)","table(f(x),x,1,10,5)"]},
 {id:"system",mark:"[ A ]",name:["Sistem de ecuații","Equation system"],description:["Rezolvă simultan două ecuații și schimbă coeficienții.","Solve two equations and change the coefficients."],lines:()=>[tr("# Sistem liniar: a*x+b*y=c; x-y=1.","# Linear system: a*x+b*y=c; x-y=1."),"a=2","b=1","c=5","solve2(a,b,c,1,-1,1)","det(a,b,1,-1)"]},
 {id:"control",mark:"G(s)",name:["Sistem dinamic","Dynamic system"],description:["Modifică amplificarea și vezi diagramele Bode.","Change gain and see the Bode plots."],lines:()=>[tr("# Funcție de transfer de ordinul II.","# Second-order transfer function."),...demoLines]}
];
let magicContext=null;
function magicPrefix(){
 if(!magicContext||!book()||magicContext.bookId!==selection||magicContext.source!==source())return null;
 const lines=magicContext.source.trim()?magicContext.source.split("\n"):[];
 if(magicContext.index!==null)return lines.slice(0,magicContext.index);
 while(lines.length&&!lines.at(-1).trim())lines.pop();
 return lines;
}
function contextNames(lines){
 const names=[];for(const line of lines||[]){const m=line.match(/^\s*([A-Za-z][A-Za-z0-9_]*)(\([A-Za-z][A-Za-z0-9_]*\))?\s*=/);if(m){const i=names.findIndex(v=>v.name===m[1]);if(i>=0)names.splice(i,1);names.push({name:m[1],insert:m[2]?m[1]+"(x)":m[1]});}}
 return names.slice(-12);
}
function stripOuter(v){v=v.trim();while(v.startsWith("(")&&v.endsWith(")")){let depth=0,whole=true;for(let i=0;i<v.length;i++){if(v[i]==="(")depth++;else if(v[i]===")")depth--;if(depth===0&&i!==v.length-1){whole=false;break;}}if(!whole)break;v=v.slice(1,-1).trim();}return v;}
function splitArgs(s){let depth=0,start=0;const a=[];for(let i=0;i<s.length;i++){if(s[i]==="(")depth++;else if(s[i]===")")depth--;else if(s[i]===","&&depth===0){a.push(stripOuter(s.slice(start,i)));start=i+1;}if(depth<0)return null;}if(depth!==0)return null;a.push(stripOuter(s.slice(start)));return a;}
function decodeBlock(line){
 const raw=()=>({key:"raw",draft:{values:[line],index:-1,size:2,operation:"det"}});
 const draft=(key,values,extra={})=>({key,draft:{values,index:-1,size:2,operation:"det",...extra}});
 if(line.trim().startsWith("#"))return draft("note",[line.trim().slice(1).trim()]);
 const assign=line.match(/^\s*([A-Za-z][A-Za-z0-9_]*)(?:\(([A-Za-z][A-Za-z0-9_]*)\))?\s*=\s*(.+)$/);
 if(assign)return assign[2]&&assign[2]!=="x"?raw():assign[2]?draft("function",[assign[1],assign[3]]):draft("parameter",[assign[1],assign[3]]);
 const m=line.match(/^\s*([a-z0-9]+)\((.*)\)\s*$/),a=m&&splitArgs(m[2]);if(!a)return draft("scalar",[line]);
 if(["diff","integrate","roots"].includes(m[1])&&a.length===2&&a[1]==="x")return draft(m[1],m[1]==="roots"?[a[0],"0"]:[a[0]]);
 if(["plot","area","table","numint","evalat"].includes(m[1])&&a[1]==="x"&&a.length===(m[1]==="table"?5:m[1]==="evalat"?3:4))return draft(m[1],[a[0],...a.slice(2)]);
 if(m[1]==="bode"&&a.length===5||m[1]==="solve2"&&a.length===6||m[1]==="phasor"&&a.length===2||m[1]==="convert"&&a.length===3||m[1]==="vector"&&a.length===6||m[1]==="interp"&&a.length===5)return draft(m[1],a);
 if(m[1]==="stats")return draft("stats",[a.join(",")]);
 if(["det","inv"].includes(m[1])&&[4,9].includes(a.length))return draft(m[1]==="det"?"determinant":"matrix",a,{operation:m[1],size:a.length===4?2:3});
 if(m[1]==="trig"&&a.length===2)return draft("trig",[a[0]],{operation:a[1]});
 if(m[1]==="complexop"&&a.length===5)return draft("complexarith",a.slice(0,4),{operation:a[4]});
 if(m[1]==="expandpoly"&&a.length===2&&a[1]==="x")return draft("expandpoly",[a[0]]);
 if(m[1]==="regression"&&a.length>=4&&a.length%2===0)return draft("regression",[a.filter((_,i)=>i%2===0).join(","),a.filter((_,i)=>i%2===1).join(",")]);
 if(Object.hasOwn(extraDefs,m[1])&&extraDefs[m[1]].fields?.length===a.length)return draft(m[1],a);
 return ["diff","integrate","roots","plot","area","table","bode","det","inv","solve2","phasor","numint","evalat","convert","stats","vector","interp"].includes(m[1])?raw():draft("scalar",[line]);
}
function startMagic(index=null){
 if(!mayEdit())return;
 magicContext={bookId:selection,source:source(),index};guideSearch="";
 if(index===null){guideKey=guideDraft=null;}
 else{const block=decodeBlock(source().split("\n")[index]);guideKey=block.key;guideDraft=block.draft;}
 setMode("guided");
}
function addLab(lab){
 if(!mayEdit()||source().trim())return;
 if(changeSource(lab.lines().join("\n"))){if(book().title===tr("Caiet nou","New notebook"))book().title=tr(...lab.name);flush();resetNotebookUI();renderNotebook();}
}
function labGrid(){
 const wrap=el("div","ms-lab-list");
 for(const lab of magicLabs){const b=el("button","ms-lab-card");b.type="button";b.append(el("span","ms-lab-icon",lab.mark),el("span","ms-lab-text"));const text=b.children[1];text.append(el("strong","",tr(...lab.name)),el("small","",tr(...lab.description)));b.append(el("span","ms-lab-arrow","›"));b.onclick=()=>addLab(lab);wrap.append(b);}
 return wrap;
}
function detailResult(r,area){
 if(r.kind==="tool"){
  const grid=el("div","ms-metric-grid");for(const item of r.metrics){const b=el("div","ms-metric");b.append(el("small","ms-note",tr(...item.label)));if(item.math){const f=el("div","ms-formula");try{formula(M.parse(item.value),f);}catch{f.append(el("strong","",item.value));}b.append(f);}else b.append(el("strong","",item.value));grid.append(b);}area.append(grid);if(r.operation==="trig"&&r.metrics.some(m=>m.label[1]==="tan"&&m.value==="—"))area.append(el("small","ms-note",tr("Tangenta este nedefinită când cosinusul este zero.","Tangent is undefined when cosine is zero.")));if(r.operation==="regression")area.append(el("small","ms-note",tr("Ajustare liniară ŷ = a·x + b prin metoda celor mai mici pătrate.","Linear fit ŷ = a·x + b using least squares.")));return;
 }
 if(r.kind==="matrix_operation"){area.append(matrixView(r.rows));return;}
 if(r.kind==="system3"){if(r.solution==="unique"){const grid=el("div","ms-metric-grid");for(const [i,name] of ["x","y","z"].entries()){const b=el("div","ms-metric");b.append(el("small","ms-note",name),numericValue(r.values[i],"ms-summary-value"));grid.append(b);}area.append(grid);}else area.append(el("strong","ms-result-value",r.solution==="infinite"?tr("Infinit de multe soluții","Infinitely many solutions"):tr("Nicio soluție","No solution")));return;}
 const metrics=values=>{const grid=el("div","ms-metric-grid");for(const [label,value] of values){const b=el("div","ms-metric");b.append(el("small","ms-note",label),el("strong","",value));grid.append(b);}area.append(grid);};
 if(r.kind==="conversion"){area.append(el("strong","ms-result-value",r.text),el("small","ms-note",M.format(r.input)+" "+r.from+" → "+r.to));return;}
 if(r.kind==="vector"){
  metrics([["u · v",M.format(r.dot)],["u × v","("+r.cross.map(M.format).join(", ")+")"],["‖u‖",M.format(r.normA)],["‖v‖",M.format(r.normB)],[tr("Unghi","Angle"),r.angle===null?tr("Nedefinit","Undefined"):M.format(r.angle)+"°"]]);area.append(el("small","ms-note",tr("Rezultate numerice · unghi în grade.","Numeric results · angle in degrees.")));return;
 }
 if(r.kind==="stats"){
  metrics([[tr("Valori","Count"),String(r.count)],[tr("Medie","Mean"),M.format(r.mean)],[tr("Mediană","Median"),M.format(r.median)],["Min / Max",M.format(r.min)+" / "+M.format(r.max)],[tr("Varianță populație","Population variance"),M.format(r.variance)],["σ · "+tr("populație","population"),M.format(r.popstd)],["s · "+tr("eșantion","sample"),r.sampleStd===null?"—":M.format(r.sampleStd)]]);return;
 }
 if(r.kind==="numerical"){area.append(el("strong","ms-result-value","≈ "+r.text),el("small","ms-note",tr("Simpson · estimare numerică, nu rezultat simbolic. Diferență estimată între rafinări: ","Simpson · numerical estimate, not symbolic. Estimated refinement difference: ")+M.format(r.estimate)),el("p","ms-note",tr("Valabil pentru funcții continue și suficient de netede. Estimarea nu garantează eroarea și nu validează integrale improprii.","For continuous, sufficiently smooth functions. The estimate does not guarantee error or validate improper integrals.")));return;}
 if(r.kind==="evaluation"){area.append(numericValue(r.text,"ms-result-value"),el("small","ms-note","x = "+M.format(r.at)+(r.exact?"":" · ≈")));return;}
 if(r.kind==="interpolation"){area.append(el("strong","ms-result-value","y ≈ "+r.text),el("small","ms-note",r.extrapolated?tr("Atenție: extrapolare în afara intervalului.","Caution: extrapolation outside the interval."):tr("Interpolare liniară în intervalul celor două puncte.","Linear interpolation within the two points.")));return;}

 if(r.kind==="scalar"||r.kind==="variable"){const f=el("div","ms-formula");formula(r.ast,f);area.append(f,el("strong","ms-result-value",r.kind==="variable"?r.name+" = "+r.text:r.text));if(!r.exact)area.append(el("small","ms-note",tr("Aproximativ","Approximate")));return;}
 if(r.kind==="function"){const f=el("div","ms-formula");f.append(el("span","",r.name+"("+r.param+") = "));formula(r.ast,f);area.append(f);return;}
 if(r.kind==="note"){area.append(el("p","ms-magic-note",r.text));return;}
 if(r.kind==="definite"){area.append(el("strong","ms-result-value",(r.exact?"":"≈ ")+r.text));const f=el("div","ms-formula");f.append(el("span","", "F("+r.variable+") = "));formula(r.ast,f);area.append(f,el("small","ms-note",tr("Integrală cu semn: F(b) − F(a).","Signed definite integral: F(b) − F(a).")));return;}
 if(r.kind==="system"){area.append(el("strong","ms-result-value",r.solution==="infinite"?tr("Infinit de multe soluții","Infinitely many solutions"):r.solution==="none"?tr("Nicio soluție","No solution"):r.text),el("small","ms-note","det(A) = "+r.determinant));if(r.solution==="unique")area.append(el("small","ms-note","Δx = "+r.dx+" · Δy = "+r.dy));return;}
 if(r.kind==="phasor"){
  area.append(el("strong","ms-result-value",M.format(r.magnitude)+(r.phase===null?"":" ∠ "+M.format(r.phase)+"°")),el("small","ms-note",r.phase===null?tr("Argument nedefinit pentru z = 0.","Angle undefined for z = 0."):"|z| = "+M.format(r.magnitude)+" · φ = "+M.format(r.phase)+"°"));
  if(r.magnitude>0){const g=svg("svg",{viewBox:"0 0 240 160",class:"ms-phasor-plot",role:"img","aria-label":tr("Diagramă fazorială","Phasor diagram")}),px=120+62*(r.re/r.magnitude),py=80-62*(r.im/r.magnitude);g.append(svg("line",{x1:20,x2:220,y1:80,y2:80,class:"ms-axis"}),svg("line",{x1:120,x2:120,y1:8,y2:152,class:"ms-axis"}),svg("text",{x:222,y:76,class:"ms-tick"},"Re"),svg("text",{x:125,y:15,class:"ms-tick"},"Im"),svg("line",{x1:120,y1:80,x2:px,y2:py,class:"ms-curve"}),svg("circle",{cx:px,cy:py,r:4,class:"ms-orbit-dot"}));area.append(g);}
  return;
 }
 if(r.kind==="table"){
  const t=el("table","ms-value-table"),head=el("thead"),trh=el("tr");trh.append(el("th","",r.variable),el("th","","f("+r.variable+")"));head.append(trh);t.append(head);
  const body=el("tbody");for(const row of r.rows){const line=el("tr");line.append(el("td","",M.format(row.x)),el("td","",row.y===null?"—":M.format(row.y)));body.append(line);}t.append(body);area.append(t,el("small","ms-note",tr("Valori numerice, pot fi aproximative.","Numeric values may be approximate.")));return;
 }
}

function guideName(key){const d=guideDefs[key];return tr(d.ro,d.en);}
function guidedDraft(key,index=0){
 const values=guideDefs[key].examples[index].slice();
 return {values,index,operation:key==="matrix"?"inv":key==="complexarith"?"mul":key==="trig"?"deg":"det",size:values.length===9?3:2};
}
function guidedCommand(key,draft){
 const wrap=s=>{if(typeof s!=="string"||!s.trim()||s.length>M.MAX_TEXT||/[\r\n]/.test(s))throw new M.MathError("syntax");M.parse(s);return "("+s+")";};
 const name=n=>{if(!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(n))throw new M.MathError("invalid_name");return n;};
 if(key==="note"){const text=draft.values[0];if(!text.trim()||/[\r\n]/.test(text))throw new M.MathError("syntax");return "# "+text;}
 if(key==="raw"){if(/[\r\n]/.test(draft.values[0]))throw new M.MathError("syntax");return draft.values[0];}
 if(key==="parameter"){wrap(draft.values[1]);return name(draft.values[0])+"="+draft.values[1].trim();}
 if(key==="function")return name(draft.values[0])+"(x)="+wrap(draft.values[1]);
 if(key==="regression"){const x=splitArgs(draft.values[0]),y=splitArgs(draft.values[1]);if(!x||!y||x.length!==y.length||x.length<2||x.length>50)throw new M.MathError("range");return "regression("+x.flatMap((v,i)=>[wrap(v),wrap(y[i])]).join(",")+")";}
 if(key==="stats"){const args=splitArgs(draft.values[0]);if(!args||args.length>50)throw new M.MathError("range");return "stats("+args.map(wrap).join(",")+")";}
 if(key==="convert"){const [value,from,to]=draft.values;const group=M.UNIT_GROUPS.find(g=>g.units.some(u=>u[0]===from)&&g.units.some(u=>u[0]===to));if(!group)throw new M.MathError("unit_mismatch");return "convert("+wrap(value)+","+from+","+to+")";}
 const v=draft.values.map(wrap);
 if(key==="scalar")return v[0];
 if(["area","table","numint","evalat"].includes(key))return key+"("+v[0]+",x,"+v.slice(1).join(",")+")";
 if(["solve2","phasor","vector","interp"].includes(key))return key+"("+v.join(",")+")";
 if(key==="roots")return "roots("+v[0]+"-"+v[1]+",x)";
 if(key==="plot")return "plot("+v[0]+",x,"+v[1]+","+v[2]+")";
 if(key==="bode")return "bode("+v.join(",")+")";
 if(key==="matrix"||key==="determinant")return (key==="determinant"?"det":"inv")+"("+v.join(",")+")";
 if(key==="trig"){if(!["deg","rad"].includes(draft.operation))throw new M.MathError("syntax");return "trig("+v[0]+","+draft.operation+")";}
 if(key==="complexarith"){if(!["add","sub","mul","div"].includes(draft.operation))throw new M.MathError("syntax");return "complexop("+v.join(",")+","+draft.operation+")";}
 if(key==="expandpoly")return "expandpoly("+v[0]+",x)";
 if(Object.hasOwn(extraDefs,key))return key+"("+v.join(",")+")";
 return key+"("+v[0]+",x)";
}
function matrixView(rows){
 const table=el("div","ms-matrix-display");table.className+=" ms-matrix-"+(rows[0]?.length||2);
 for(const row of rows)for(const value of row){const cell=el("div","ms-matrix-cell");try{formula(M.parse(value),cell);}catch{cell.textContent=value;}table.append(cell);}
 return table;
}
function matrixResultView(r,area){
 area.append(el("small","ms-note","det(A) = "+r.determinant));
 if(r.operation==="inv"){area.append(el("div","ms-result-subtitle","A⁻¹"),matrixView(r.inverse));}
 else area.append(el("strong","ms-result-value",r.text));
}
function guidedResult(r,area){
 if(["variable","function","scalar","note","definite","system","phasor","table","conversion","vector","stats","numerical","evaluation","interpolation","tool","matrix_operation","system3"].includes(r.kind)){detailResult(r,area);return;}
 if(r.kind==="error"){area.append(el("p","ms-error",message(r.code)));return;}
 if(r.kind==="symbolic"){
  const row=el("div","ms-formula ms-hero-formula");symbolicFormula(r,row);area.append(row);
  const steps=el("div","ms-explain");steps.append(el("strong","",tr("Metoda","Method")));
  if(r.operation==="integrate")steps.append(el("p","","∫ xⁿ dx = xⁿ⁺¹/(n+1) + C"),el("small","ms-note",tr("Se integrează fiecare termen al polinomului. C este constanta de integrare.","Integrate each polynomial term. C is the integration constant.")));
  else if(r.operation==="expand")steps.append(el("p","ms-note",tr("Se desfac parantezele și se grupează termenii de același grad.","Expand brackets and collect terms of the same degree.")));
  else if(r.method==="polynomial")steps.append(el("p","","(xⁿ)' = n·xⁿ⁻¹"),el("small","ms-note",tr("Se derivă termen cu termen. Derivata unei constante este zero.","Differentiate term by term. The derivative of a constant is zero.")));
  else steps.append(el("small","ms-note",tr("Rezultat simbolic: regulile produsului, câtului și funcției compuse sunt aplicate unde este necesar. Domeniul expresiei inițiale rămâne valabil.","Symbolic result: product, quotient and chain rules are applied where needed. The original domain still applies.")));
  area.append(steps);
 }else if(r.kind==="roots"){
  area.append(el("strong","ms-result-value",r.text==="all_real"?tr("Orice x real","Every real x"):r.text==="no_roots"?tr("Nicio soluție","No solution"):r.text));
  const p=r.coefficients||[],steps=el("div","ms-explain");steps.append(el("strong","",tr("Metoda","Method")));
  if(p.length===3){steps.append(el("p","","ax² + bx + c = 0"),el("p","","a = "+p[2]+" · b = "+p[1]+" · c = "+p[0]));if(r.discriminant!==undefined)steps.append(el("p","","Δ = b² − 4ac = "+r.discriminant));steps.append(el("p","","x = (−b ± √Δ) / (2a)"));}
  else if(p.length===2)steps.append(el("p","","ax + b = 0"),el("p","","a = "+p[1]+" · b = "+p[0]),el("p","","x = −b/a"));
  else steps.append(el("p","",p[0]+" = 0"));
  if(r.approx)steps.append(el("small","ms-note",tr("Rădăcinile afișate sunt aproximative.","Displayed roots are approximate.")));area.append(steps);
 }else if(r.kind==="plot")area.append(chart(M.sample(r,240),"y","x","f(x)"));
 else if(r.kind==="bode"){
  const points=M.sampleBode(r,240);area.append(el("p","ms-note","G(s) = "+M.format(r.K)+" / (s² + "+M.format(r.a)+"s + "+M.format(r.b)+")"),chart(points,"magnitude","ω [rad/s]","dB",true),chart(points,"phase","ω [rad/s]","°",true));
 }else if(r.kind==="matrix"){
  matrixResultView(r,area);const steps=el("div","ms-explain");steps.append(el("strong","",tr("Metoda","Method")));if(r.size===2)steps.append(el("p","","det(A) = ad − bc"),el("p","", "("+r.entries[0][0]+")·("+r.entries[1][1]+") − ("+r.entries[0][1]+")·("+r.entries[1][0]+") = "+r.determinant));else steps.append(el("p","",tr("Dezvoltare Laplace pe prima linie: suma elementelor înmulțite cu cofactorii lor.","Laplace expansion along the first row: sum of entries multiplied by their cofactors.")));if(r.operation==="inv")steps.append(el("p","","A⁻¹ = adj(A) / det(A)"));area.append(steps);
 }
}
function guideTile(label,detail,mark,onclick,extra=""){
 const b=el("button","ms-guide-tile "+extra);b.type="button";b.append(el("span","ms-guide-mark",mark),el("strong","",label),el("small","",detail));b.onclick=onclick;return b;
}
let guideSearch="";
const catalogGroups=[
 {title:["Calcule de zi cu zi","Everyday math"],items:["calculator","percent","pctchange","proportion","reducefrac","gcdlcm","sci"]},
 {title:["Funcții și grafice","Functions and graphs"],items:["evalat","nthroot","logarithm","trig","plot","table"]},
 {title:["Analiză matematică","Calculus"],items:["diff","integrate","area","numint","expandpoly"]},
 {title:["Algebră și matrici","Algebra and matrices"],items:["linear","roots","determinant","matrix","matmul","transpose","solve2","solve3"]},
 {title:["Geometrie și date","Geometry and data"],items:["triangle","vector","stats","factorial","combinatorics","regression"]},
 {title:["Inginerie","Engineering"],items:["convert","phasor","complexarith","interp","ohm","reynolds","bode"]},
 {title:["Spațiul tău de calcul","Your workspace"],items:["notebook"]}
];
let catalogAccess="all";
const aliases={
 percent:"procent procente procentaj percentage % discount reducere",
 pctchange:"creștere scădere variație procent schimbare percentage change",
 proportion:"regula de trei proporție raport rule of three",
 reducefrac:"fracție simplificare reducere numerator denominator",
 nthroot:"radical rădăcină ordin root sqrt",
 logarithm:"logaritm ln log logarithm",
 trig:"sin cos tan trigonometrie grade radiani sine cosine tangent",
 sci:"notație științifică puteri de 10 engineering scientific notation",
 gcdlcm:"cmmdc cmmmc gcd lcm greatest common divisor",
 factorial:"factorial n!",
 combinatorics:"combinari aranjamente combinatorics permutations combinations",
 linear:"ecuație gradul unu gradul 1 liniară linear",
 determinant:"determinant det matrix matrice minor",
 matmul:"înmulțire matrice produs matrici matrix multiplication",
 transpose:"transpunere transpozitie transpose matrix",
 solve3:"sistem 3x3 trei ecuații linear equations eliminare gauss",
 complexarith:"complex numere complexe produs cât adunare",
 expandpoly:"dezvoltare polinom paranteze expand polynomial",
 regression:"regresie least squares regresie liniară r2 măsurători fit",
 triangle:"triunghi catetă ipotenuză pitagora pythagoras geometrie",
 ohm:"ohm curent tensiune rezistență circuit putere",
 reynolds:"reynolds curgere fluid vâscozitate densitate re",

 calculator:"scientific calculator calc exact fracții fractii fractions trig sin cos log",
 evalat:"evaluate substitution evaluate function x0 valoare function evaluare",
 plot:"plot grafic chart function parabolă sinus desen",
 diff:"derivata differentiation derivative d/dx",
 integrate:"integrală nedefinită primitive antiderivative integral ∫",
 area:"integrala definita limite definite signed integral ∫",
 numint:"numeric integral simpson integrală numerică sin cos exp ∫",
 table:"tabel table values valori function sampling",
 roots:"ecuație ecuatie quadratic roots soluții rădăcini discriminant delta",
 matrix:"matrice matrix determinant inverse det inversă",
 solve2:"sistem ecuații linear equations cramer 2x2 determinant",
 vector:"vector vectori produs scalar vectorial dot cross norm unghi angle geometrie",
 stats:"statistică statistica mediană media medie standard deviation variance abatere sigma σ",
 convert:"conversie unități convert unit m km bar pa kpa mpa temperatură celsius fahrenheit kelvin viteză energie",
 phasor:"complex phasor polar fază modul număr complex",
 interp:"interpolare extrapolare interpolation linear tabel valori",
 bode:"automatică control bode magnitudine function transfer diagramă frecvență",
 notebook:"magic notebook caiet caiete laborator blocuri",
 parameter:"parametru slider variabilă variable",
 function:"funcție function definition",
 scalar:"calcul expresie expression",
 note:"notiță note text"
};
const searchNorm=v=>String(v||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const unitDomainHas=(group,domain)=>domain==="all"||group.domain===domain||!!group.related?.includes(domain);
function unitGroupHay(g){return searchNorm([g.id,g.ro,g.en,...g.units.flatMap(u=>[u[0],u[1]])].join(" "));}
function unitSearchDraft(query){
 const words=searchNorm(query).split(/\s+/).filter(Boolean);if(!words.length)return null;
 const matches=M.UNIT_GROUPS.filter(g=>words.every(w=>unitGroupHay(g).includes(w)));
 if(matches.length!==1)return null;const g=matches[0];
 if(g.id==="pressure")return null; // retain the familiar bar → kPa default
 return {values:["1",g.units[0][0],g.units[1][0]],index:-1,size:2,operation:"det",domain:g.domain,readOnlySearch:true};
}
function catalogItem(key){
 if(key==="calculator")return {key,label:tr("Calculator","Calculator"),detail:tr("Fracții, puteri, trigonometrie","Fractions, powers, trigonometry"),mark:"123"};
 if(key==="notebook")return {key,label:"Magic Notebook",detail:tr("Variabile, funcții și slidere","Variables, functions and sliders"),mark:"▤"};
 const d=guideDefs[key];return {key,label:guideName(key),detail:tr(...d.detail),mark:d.mark};
}
function catalogTile(key){
 const item=catalogItem(key);
 const tile=guideTile(item.label,item.detail,item.mark,()=>{if(key==="calculator")setMode("calc");else if(key==="notebook")setMode("notebook");else{guideKey=key;guideDraft=key==="convert"?(unitSearchDraft(guideSearch)||guidedDraft(key)):guidedDraft(key);renderGuide();}},isFreeTool(key)?"ms-free-tile":"ms-pass-tile");
 const tag=el("span","ms-access-badge"+(isFreeTool(key)?" ms-access-free":""),isFreeTool(key)?tr("GRATUIT","FREE"):"PASS");tile.append(tag);tile.dataset.msAccess=isFreeTool(key)?"free":"pass";return tile;
}
const studioPremiumGroups=[
 {id:"analysis",mark:"∫",title:["Analiză & grafice","Calculus & graphs"],description:["Derivate, integrale, grafice și tabele","Derivatives, integrals, graphs and tables"],items:["diff","integrate","area","numint","expandpoly","plot","table"]},
 {id:"algebra",mark:"[ A ]",title:["Algebră & matrici","Algebra & matrices"],description:["Ecuații, determinanți, inverse și sisteme","Equations, determinants, inverses and systems"],items:["roots","determinant","matrix","matmul","transpose","solve2","solve3"]},
 {id:"engineering",mark:"G(s)",title:["Inginerie","Engineering"],description:["Bode, fazori, Reynolds și calcule complexe","Bode, phasors, Reynolds and complex calculations"],items:["bode","phasor","complexarith","reynolds"]},
 {id:"data",mark:"u × v",title:["Vectori & regresie","Vectors & regression"],description:["Vectori 3D și analiza măsurătorilor","3D vectors and measurement analysis"],items:["vector","regression"]}
];
let catalogOpen=null;
function catalogMatches(key,query){
 if(!query)return true;
 const i=catalogItem(key),d=guideDefs[key],hay=searchNorm([i.label,i.detail,i.mark,aliases[key],d?.ro,d?.en,...(d?.detail||[]),key==="convert"?M.UNIT_GROUPS.map(unitGroupHay).join(" "):""].join(" "));
 return query.split(/\s+/).every(word=>hay.includes(word));
}
function catalogScore(key,query){
 const i=catalogItem(key),label=searchNorm(i.label);
 if(label===query)return 4;if(label.startsWith(query))return 3;if(label.includes(query))return 2;
 return isFreeTool(key)?0:1; // prefer an exact user match before Pass status
}
function catalogGrid(keys){
 const grid=el("div","ms-guide-grid ms-catalog-rows");
 for(const key of keys)grid.append(catalogTile(key));
 return grid;
}
function notebookHero(){
 const b=el("button","ms-pass-hero");b.type="button";b.dataset.msHubNotebook="";
 b.setAttribute("aria-label",tr("Vezi oferta Semester Pass","View Semester Pass offer"));
 const copy=el("span","ms-pass-hero-copy"),badge=el("span","ms-pass-hero-badge","✦ SEMESTER PASS");
 copy.append(badge,el("strong","ms-pass-hero-title","Semester Pass"),el("small","ms-pass-hero-description",tr("20 de instrumente avansate + Magic Notebook și cloud.","20 advanced tools + Magic Notebook and cloud.")),el("span","ms-pass-hero-cta",realPass(state?.wallet)?tr("Gestionează Pass-ul ›","Manage Pass ›"):tr("19,99 lei · vezi oferta ›","19.99 RON · view offer ›")));
 const art=svg("svg",{viewBox:"0 0 124 126",class:"ms-pass-hero-art","aria-hidden":"true",focusable:"false"});
 art.append(svg("rect",{x:5,y:5,width:114,height:116,rx:15,class:"ms-hero-art-bg"}),svg("text",{x:16,y:24,class:"ms-hero-art-text"},"f(x) = ax²"),svg("line",{x1:17,x2:107,y1:69,y2:69,class:"ms-hero-art-grid"}),svg("line",{x1:62,x2:62,y1:34,y2:91,class:"ms-hero-art-grid"}),svg("path",{d:"M20 40 Q62 127 104 40",fill:"none",class:"ms-hero-art-curve"}),svg("text",{x:16,y:105,class:"ms-hero-art-text"},"a"),svg("line",{x1:30,x2:105,y1:102,y2:102,class:"ms-hero-art-slider"}),svg("circle",{cx:75,cy:102,r:4.5,class:"ms-hero-art-dot"}));
 b.append(copy,art);b.onclick=()=>{if(passUI)passUI.open();else setMode("notebook");};return b;
}
function renderStudioHub(list){
 const freeKeys=catalogGroups.flatMap(g=>g.items).filter(isFreeTool);
 const feature=el("section","ms-hub-feature"),sectionHead=el("div","ms-hub-section-head");
 sectionHead.append(el("strong","","Semester Pass"),el("span","ms-hub-count",realPass(state?.wallet)?tr("Activ","Active"):premium()?tr("Pro preview","Pro preview"):tr("Explorează demo","Explore demos")));feature.append(sectionHead,notebookHero());
 list.append(feature);
 const intro=el("div","ms-hub-section-head");intro.append(el("strong","",tr("Laboratoare avansate","Advanced labs")),el("span","ms-hub-count",tr("20 de instrumente","20 tools")));list.append(intro);
 const toggles=[];
 const makeGroup=(group,free=false)=>{
  const holder=el("section","ms-hub-group"),button=el("button","ms-hub-toggle"+(free?" ms-hub-free":" ms-hub-pass")),panel=el("div","ms-hub-panel");
  button.type="button";button.dataset.msHubGroup=group.id;panel.id="ms-hub-panel-"+group.id;button.setAttribute("aria-controls",panel.id);
  const mark=el("span","ms-hub-mark",group.mark),copy=el("span","ms-hub-group-copy"),meta=el("span","ms-hub-group-meta");
  copy.append(el("strong","",tr(...group.title)),el("small","",tr(...group.description)));meta.append(el("span","ms-hub-group-count",String(group.items.length)),el("span","ms-hub-chevron","›"));
  button.append(mark,copy,meta);holder.append(button,panel);
  const open=()=>{button.setAttribute("aria-expanded","true");panel.hidden=false;panel.replaceChildren(catalogGrid(group.items));};
  const close=()=>{button.setAttribute("aria-expanded","false");panel.hidden=true;panel.replaceChildren();};
  toggles.push({id:group.id,open,close});
  if(catalogOpen===group.id)open();else close();
  button.onclick=()=>{const was=catalogOpen===group.id;for(const t of toggles)t.close();catalogOpen=was?null:group.id;if(!was)open();};
  return holder;
 };
 const labs=el("div","ms-hub-labs");for(const group of studioPremiumGroups)labs.append(makeGroup(group));list.append(labs);
 const freeHead=el("div","ms-hub-section-head ms-hub-free-head");freeHead.append(el("strong","",tr("Gratuit pentru toți","Free for everyone")),el("span","ms-hub-count",tr("Fără Pass","No Pass needed")));list.append(freeHead);
 list.append(makeGroup({id:"free",mark:"123",title:["Calcule rapide","Quick calculations"],description:["Procente, calculator, conversii, trigonometrie și altele","Percentages, calculator, conversions, trigonometry and more"],items:freeKeys},true));
}

function renderCatalog(pane,magic=false){
 const groups=magic?[{title:["Blocuri de caiet","Notebook blocks"],items:["parameter","function","scalar","note"]},...catalogGroups.map(g=>({...g,items:g.items.filter(k=>k!=="calculator"&&k!=="notebook")})).filter(g=>g.items.length)]:catalogGroups;
 const count=groups.reduce((n,g)=>n+g.items.length,0);
 const search=el("div","ms-catalog-search"),glass=svg("svg",{viewBox:"0 0 24 24",class:"ms-search-icon","aria-hidden":"true",fill:"none"});
 glass.append(svg("circle",{cx:10.5,cy:10.5,r:6.5,stroke:"currentColor","stroke-width":1.8}),svg("path",{d:"m15.4 15.4 5 5",stroke:"currentColor","stroke-width":1.8,"stroke-linecap":"round"}));
 const field=el("input","ms-search-field");field.type="search";field.value=guideSearch;field.placeholder=tr("Caută, de ex. vector, integrală…","Search e.g. vector, integral…");field.maxLength=80;field.setAttribute("aria-label",tr("Caută instrumente","Search tools"));field.dataset.msCatalogSearch="";
 const clear=el("button","ms-search-clear","×");clear.type="button";clear.setAttribute("aria-label",tr("Șterge căutarea","Clear search"));search.append(glass,field,clear);pane.append(search);
 const list=el("div","ms-catalog-list"),stat=el("p","ms-catalog-count");list.dataset.msCatalogList="";
 const filters=el("div","ms-catalog-filters");if(!magic)for(const [id,label] of [["all",tr("Toate","All")],["free",tr("Gratuite","Free")],["pass","Semester Pass"]]){const b=el("button","ms-btn",label);b.type="button";b.dataset.msAccessFilter=id;b.setAttribute("aria-pressed",String(catalogAccess===id));b.onclick=()=>{catalogAccess=id;for(const x of filters.children)x.setAttribute("aria-pressed",String(x.dataset.msAccessFilter===id));draw();};filters.append(b);}if(!magic)pane.append(filters);
 pane.append(stat,list);
 function draw(){
  list.replaceChildren();const q=searchNorm(field.value);guideSearch=field.value;clear.hidden=!q;
  if(!magic&&!q&&catalogAccess==="all"){
   stat.textContent=tr("40 de instrumente · 21 Pass · 19 gratuite","40 tools · 21 Pass · 19 free");renderStudioHub(list);return;
  }
  const eligible=key=>magic||catalogAccess==="all"||(isFreeTool(key)?"free":"pass")===catalogAccess;
  const keys=groups.flatMap(g=>g.items).filter(key=>eligible(key)&&catalogMatches(key,q));
  stat.textContent=q||(!magic&&catalogAccess!=="all")?keys.length+" "+tr("rezultate","results"):count+" "+tr("instrumente","tools");
  if(!keys.length){list.append(el("div","ms-catalog-empty",tr("Nu am găsit instrumente. Încearcă un alt termen.","No tools found. Try another term.")));return;}
  if(q){const ordered=keys.slice().sort((a,b)=>catalogScore(b,q)-catalogScore(a,q));list.append(catalogGrid(ordered));return;}
  const order=!magic&&catalogAccess==="pass"?[groups.at(-1),...groups.slice(0,-1)]:groups;
  for(const g of order){const sectionKeys=g.items.filter(key=>eligible(key));if(!sectionKeys.length)continue;
   const section=el("section","ms-catalog-group");section.append(el("h4","ms-catalog-heading",tr(...g.title)),catalogGrid(sectionKeys));list.append(section);
  }
 }
 field.addEventListener("input",draw);clear.onclick=()=>{field.value="";draw();field.focus({preventScroll:true});};draw();
}

function setMode(next){flush();clearTimeout(guideTimer);if(next!==mode)resetNotebookUI();if(next!=="guided"){if(magicContext)guideKey=guideDraft=null;magicContext=null;}mode=next;render();if(next==="notebook")queueCloud(0);}
function renderGuide(){
 const pane=dialog.querySelector("[data-ms-pane]");pane.replaceChildren();
 clearTimeout(guideTimer);
 const editable=guideKey?canEditGuide(guideKey):premium();
 if(guideKey&&!editable&&guideDraft?.index===-1&&!guideDraft.readOnlySearch)guideDraft=guidedDraft(guideKey);
 if(!guideKey){
  if(magicContext){
   const top=el("div","ms-guide-top"),back=el("button","ms-btn",tr("‹ Înapoi la caiet","‹ Back to notebook"));back.type="button";back.onclick=()=>setMode("notebook");top.append(back,el("span","ms-guide-badge","MAGIC NOTEBOOK"));pane.append(top);
   const intro=el("section","ms-welcome");intro.append(el("h3","",tr("Adaugă un bloc","Add a block")),el("p","",book()?.title||"Magic Notebook"));pane.append(intro);
   renderCatalog(pane,true);return;
  }
  const hero=el("section","ms-welcome ms-studio-compact");hero.append(el("h3","",tr("Ce vrei să calculezi?","What would you like to calculate?")));pane.append(hero);
  renderCatalog(pane);
  pane.append(el("p","ms-note",editable?tr("Pass activ · toate instrumentele sunt deblocate. Calculele rămân pe dispozitiv.","Active Pass · all tools unlocked. Calculations stay on device."):tr("Instrumentele marcate Gratuit pot fi folosite complet. Cele Pass au exemple de explorat; editarea se deblochează momentan prin Pro activ.","Free tools are fully usable. Pass tools have examples to explore; editing unlocks with active Pro for now.")));return;
 }
 const key=guideKey,d=guideDefs[key],draft=guideDraft;
 const editingBlock=magicContext?.index!==null&&magicContext?.index!==undefined;
 const bar=el("div","ms-guide-top"),back=el("button","ms-btn",editingBlock?tr("‹ Înapoi la caiet","‹ Back to notebook"):tr("‹ Toate operațiile","‹ All operations"));back.type="button";back.onclick=()=>{clearTimeout(guideTimer);if(editingBlock){setMode("notebook");return;}guideKey=null;guideDraft=null;renderGuide();};bar.append(back,el("span","ms-guide-badge",isFreeTool(key)?tr("GRATUIT","FREE"):editable?tr("PASS ACTIV","PASS ACTIVE"):tr("DEMO PASS","PASS DEMO")));pane.append(bar);
 const title=el("h3","ms-guide-title",guideName(key));pane.append(title);if(magicContext)pane.append(el("div","ms-magic-context",tr("Caiet: ","Notebook: ")+(book()?.title||"Magic Notebook")));if(editable)pane.append(el("p","ms-guide-instruction",tr("Poți modifica exemplul sau introduce propria formulă. Rezultatul se actualizează automat.","Change the example or enter your own formula. The result updates automatically.")));
 if(!editable){const lock=el("div","ms-pass-note");lock.append(el("p","",tr("Explorează exemplul. Deblochează valorile proprii cu Semester Pass.","Explore the example. Unlock your own values with Semester Pass.")));const c=el("button","ms-btn ms-pass-inline",tr("Vezi Semester Pass ›","View Semester Pass ›"));c.type="button";c.onclick=()=>passUI?.open();lock.append(c);pane.append(lock);}
 const grid=el("div","ms-grid-layout"),left=el("section","ms-editor-side"),right=el("section","ms-result-side");
 left.append(el("div","ms-section-head",tr("1 · Formula sau valorile","1 · Formula or values")));
 const examples=el("div","ms-guide-examples");
 if(!editingBlock&&!["parameter","function","scalar","note","raw"].includes(key))d.examples.forEach((v,i)=>{const label=key==="matrix"||key==="determinant"?["2×2","2×2 · "+tr("singulară","singular"),"3×3"][i]:key==="bode"?[tr("Amortizat","Damped"),tr("Oscilant","Oscillatory")][i]:(guideExamples[key]?.[i]?tr(...guideExamples[key][i]):tr("Exemplu ","Example ")+(i+1));const b=el("button","ms-btn"+(draft.index===i?" ms-example-active":""),label);b.type="button";b.setAttribute("aria-pressed",String(draft.index===i));b.onclick=()=>{clearTimeout(guideTimer);const next=guidedDraft(key,i);if(["matrix","determinant","trig","complexarith"].includes(key))next.operation=draft.operation;guideDraft=next;renderGuide();};examples.append(b);});left.append(examples);
 const fields=el("div","ms-guide-fields"),inputs=[];let active=null,deviceKeyboard=false;
 const liveView=mathViewCard();const summary=el("div","ms-mobile-summary");summary.setAttribute("aria-hidden","true");
 const out=el("div","ms-guided-output");out.dataset.msGuideOutput="";out.setAttribute("aria-live","polite");let lastCommand=null,lastResult=null,savedNote=null,noteBusy=false;
 const add=el("button","ms-btn ms-guide-add",editingBlock?tr("Salvează blocul","Save block"):tr("＋ Adaugă în caiet","＋ Add to notebook"));add.type="button";add.disabled=true;
 const noteBtn=el("button","ms-btn ms-guide-add ms-save-note",tr("Salvează în Notițe","Save to Notes")),noteFeedback=el("p","ms-note");noteBtn.type="button";noteBtn.disabled=true;noteFeedback.setAttribute("aria-live","polite");
 const update=()=>{
  if(!dialog.open||!current()||mode!=="guided"||guideDraft!==draft)return;
  out.replaceChildren();mathView(liveView,key,draft.values,draft);summary.textContent="";lastCommand=lastResult=null;add.disabled=noteBtn.disabled=true;
  if(editable&&!canEditGuide(key)){renderGuide();return;}
  if(draft.values.some(v=>!v.trim())){out.append(el("p","ms-note",tr("Completează toate câmpurile pentru rezultat.","Fill in all fields to see the result.")));return;}
  try{
   const cmd=guidedCommand(key,draft),prefix=magicContext?magicPrefix():[];
   if(prefix===null)throw new M.MathError("stale_block");
   if(prefix.length>=M.MAX_LINES)throw new M.MathError("too_many_lines");
   const r=M.notebook([...prefix,cmd]).at(-1);
   guidedResult(r,out);
   if(r.kind==="error")summary.textContent=message(r.code);
   else if(r.kind==="vector")summary.textContent="u · v = "+M.format(r.dot)+(r.angle===null?"":" · "+M.format(r.angle)+"°");
   else if(r.kind==="stats")summary.textContent=tr("Medie","Mean")+" = "+M.format(r.mean)+" · σ = "+M.format(r.popstd);
   else if(r.kind==="numerical"||r.kind==="interpolation")summary.textContent="≈ "+r.text;
   else if(r.kind==="table")summary.textContent=tr("Tabel actualizat ↓","Table updated ↓");
   else if(r.kind==="plot"||r.kind==="bode")summary.textContent=tr("Grafic actualizat ↓","Graph updated ↓");
   else if(r.kind==="matrix"&&r.operation==="inv")summary.textContent=tr("Inversă calculată ↓","Inverse calculated ↓");
   else if(r.text==="all_real")summary.textContent=tr("Orice x real","Every real x");
   else if(r.text==="no_roots")summary.textContent=tr("Nicio soluție","No solution");
   else if(r.kind==="symbolic")symbolicFormula(r,summary);
   else if(r.kind==="tool"){const m=r.metrics[0];if(m?.math){try{formula(M.parse(m.value),summary);}catch{summary.textContent=m.value;}}else summary.textContent=m?tr(...m.label)+" = "+m.value:"";}
   else if(r.kind==="matrix_operation")summary.textContent=tr("Matrice calculată ↓","Matrix calculated ↓");
   else if(r.kind==="system3")summary.textContent=r.solution==="unique"?r.text:r.solution==="infinite"?tr("Infinit de multe soluții","Infinitely many solutions"):tr("Nicio soluție","No solution");
   else if(["scalar","definite","evaluation"].includes(r.kind)&&r.exact&&r.exact.includes("/"))summary.append(numericValue(r.exact,"ms-summary-value"));
   else summary.textContent=r.text||"";
   if(r.kind!=="error"){lastCommand=cmd;lastResult=r;add.disabled=!premium();noteBtn.disabled=noteBusy||!canEditGuide(key)||savedNote===cmd;}
  }catch(e){summary.textContent=message(e.code);out.append(el("p","ms-error",message(e.code)));}
 };
 const inputField=(parent,i,label,cls="")=>{
  const wrap=el("label","ms-label "+cls,label),input=el("input","ms-calc-input ms-guide-input");input.type="text";input.maxLength=M.MAX_TEXT;input.value=draft.values[i];input.readOnly=!editable;input.spellcheck=false;input.autocomplete="off";input.inputMode="none";input.setAttribute("aria-label",label);input.dataset.msGuideField=String(i);if((["parameter","function"].includes(key)&&i===0)||["note","raw"].includes(key))input.inputMode="text";
  input.addEventListener("focus",()=>{active=input;});input.addEventListener("input",()=>{if(!canEditGuide(key)||!current())return;draft.values[i]=input.value;draft.index=-1;draft.readOnlySearch=false;clearTimeout(guideTimer);guideTimer=setTimeout(update,100);});inputs.push(input);wrap.append(input);parent.append(wrap);return input;
 };
 if(key==="parameter"||key==="function"){
  inputField(fields,0,tr("Nume","Name")).maxLength=24;
  inputField(fields,1,key==="parameter"?tr("Valoare sau expresie","Value or expression"):"f(x)");
  if(key==="parameter")fields.append(el("small","ms-note",tr("Scrie o valoare numerică simplă pentru a primi un slider (ex. 2).","Enter a simple numeric value for a slider (e.g. 2).")));
 }else if(key==="note"||key==="raw"||key==="scalar"){
  inputField(fields,0,key==="note"?tr("Textul notiței","Note text"):tr("Expresie","Expression"));
 }else if(key==="convert"){
  inputField(fields,0,tr("Valoare","Value"));
  const group=M.UNIT_GROUPS.find(g=>g.units.some(u=>u[0]===draft.values[1]))||M.UNIT_GROUPS[0];
  const domain=unitDomainHas(group,draft.domain)?draft.domain:group.domain;
  const option=(value,label)=>{const n=el("option","",label);n.value=value;return n;};
  const domainLabel=el("label","ms-label",tr("Domeniu","Field")),dselect=el("select","ms-select ms-guide-select");dselect.disabled=!editable;dselect.dataset.msUnitDomain="";
  dselect.append(option("all",tr("Toate domeniile","All fields")));for(const d of M.UNIT_DOMAINS)dselect.append(option(d.id,tr(d.ro,d.en)));dselect.value=domain;dselect.setAttribute("aria-label",tr("Domeniu unități","Unit field"));
  const chooseGroup=g=>{draft.values[1]=g.units[0][0];draft.values[2]=g.units[1][0];draft.index=-1;draft.readOnlySearch=false;};
  dselect.onchange=()=>{if(!canEditGuide(key)||!current())return;const requested=dselect.value;if(requested!=="all"&&!M.UNIT_DOMAINS.some(d=>d.id===requested))return;draft.domain=requested;if(!unitDomainHas(group,requested)){const g=M.UNIT_GROUPS.find(x=>unitDomainHas(x,requested));if(g)chooseGroup(g);}renderGuide();};
  domainLabel.append(dselect);
  const groupLabel=el("label","ms-label",tr("Mărime fizică","Physical quantity")),gselect=el("select","ms-select ms-guide-select");gselect.disabled=!editable;gselect.dataset.msUnitQuantity="";
  for(const g of M.UNIT_GROUPS.filter(g=>unitDomainHas(g,domain)))gselect.append(option(g.id,tr(g.ro,g.en)));gselect.value=group.id;gselect.setAttribute("aria-label",tr("Categorie unități","Unit category"));gselect.onchange=()=>{if(!canEditGuide(key)||!current())return;const g=M.UNIT_GROUPS.find(x=>x.id===gselect.value&&unitDomainHas(x,domain));if(!g)return;draft.domain=domain;chooseGroup(g);renderGuide();};groupLabel.append(gselect);
  const finder=el("div","ms-unit-finder"),search=el("input","ms-search-field ms-unit-search");search.type="search";search.placeholder=tr("Caută în unități, ex. cSt, entalpie…","Find units, e.g. cSt, enthalpy…");search.setAttribute("aria-label",tr("Caută unitate sau mărime","Find unit or quantity"));search.dataset.msUnitSearch="";search.maxLength=80;search.disabled=!editable;
  const matches=el("div","ms-unit-match-list");matches.dataset.msUnitMatches="";matches.hidden=true;
  const drawUnits=()=>{matches.replaceChildren();const q=searchNorm(search.value);matches.hidden=!q;if(!q)return;
   const groups=M.UNIT_GROUPS.filter(g=>q.split(/\s+/).every(w=>unitGroupHay(g).includes(w)));
   for(const g of groups.slice(0,8)){const b=el("button","ms-unit-match");b.type="button";const exact=g.units.find(u=>u[0]===search.value.trim()||u[1]===search.value.trim())||g.units.find(u=>searchNorm(u[0])===q||searchNorm(u[1])===q);const labels=g.units.filter(u=>searchNorm(u[0]+" "+u[1]).includes(q)).slice(0,4).map(u=>u[1]);
    b.append(el("strong","",tr(g.ro,g.en)),el("small","ms-note",labels.length?labels.join(" · "):tr(M.UNIT_DOMAINS.find(d=>d.id===g.domain)?.ro||g.ro,M.UNIT_DOMAINS.find(d=>d.id===g.domain)?.en||g.en)));
    b.onclick=()=>{if(!canEditGuide(key)||!current())return;draft.domain=g.domain;chooseGroup(g);if(exact){draft.values[1]=exact[0];draft.values[2]=g.units.find(u=>u[0]!==exact[0])[0];}renderGuide();};matches.append(b);}
   if(!groups.length)matches.append(el("small","ms-note",tr("Nu am găsit unități.","No units found.")));else if(groups.length>8)matches.append(el("small","ms-note",tr("Rafinează căutarea pentru mai multe rezultate.","Refine your search for more results.")));
  };search.addEventListener("input",drawUnits);finder.append(search,matches);fields.append(finder);
  const category=el("div","ms-unit-categories");category.append(domainLabel,groupLabel);fields.append(category);
  const pair=el("div","ms-bounds");
  for(const [i,label] of [[1,tr("Din","From")],[2,tr("În","To")]]){const wrap=el("label","ms-label",label),sel=el("select","ms-select ms-guide-select");for(const u of group.units)sel.append(option(u[0],u[1]));sel.value=draft.values[i];sel.disabled=!editable;sel.dataset.msGuideUnit=String(i);sel.setAttribute("aria-label",label);sel.onchange=()=>{if(!canEditGuide(key)||!current())return;draft.values[i]=sel.value;draft.index=-1;draft.readOnlySearch=false;update();};wrap.append(sel);pair.append(wrap);}fields.append(pair);
  const swap=el("button","ms-btn ms-unit-swap",tr("⇄ Inversează unitățile","⇄ Swap units"));swap.type="button";swap.onclick=()=>{if(!canEditGuide(key)||!current())return;const from=draft.values[1];draft.values[1]=draft.values[2];draft.values[2]=from;draft.index=-1;draft.readOnlySearch=false;renderGuide();};swap.disabled=!editable;fields.append(swap);
  if(group.note)fields.append(el("small","ms-note",tr(...group.note)));
 }else if(key==="vector"){
  const row=el("div","ms-matrix-input ms-matrix-3");["uₓ","uᵧ","u_z","vₓ","vᵧ","v_z"].forEach((label,i)=>inputField(row,i,label));fields.append(row);
 }else if(key==="stats"){
  const f=inputField(fields,0,tr("Valori separate prin virgulă","Comma-separated values"));f.inputMode="text";fields.append(el("small","ms-note",tr("Ex. 10, 12, 15, 20. Folosește punctul pentru zecimale. Maximum 50 valori.","E.g. 10, 12, 15, 20. Use a period for decimals. Up to 50 values.")));
 }else if(key==="interp"){
  const row=el("div","ms-bounds");["x₁","y₁","x₂","y₂"].forEach((label,i)=>inputField(row,i,label));fields.append(row);inputField(fields,4,tr("x căutat","Target x"));
 }else if(key==="solve2"){
  fields.append(el("p","ms-model","ax + by = c"),el("p","ms-model","dx + ey = f"));
  const grid2=el("div","ms-matrix-input ms-matrix-3");["a","b","c","d","e","f"].forEach((label,i)=>inputField(grid2,i,label));fields.append(grid2);
 }else if(key==="phasor"){
  const row=el("div","ms-bounds");inputField(row,0,"Re (a)");inputField(row,1,"Im (b)");fields.append(el("p","ms-model","z = a + bi"),row);
 }else if(key==="matrix"||key==="determinant"){
  const controls=el("div","ms-guide-examples");
  for(const n of [2,3]){const b=el("button","ms-btn"+(draft.size===n?" ms-example-active":""),n+"×"+n);b.type="button";b.setAttribute("aria-pressed",String(draft.size===n));b.disabled=!editable;b.onclick=()=>{if(!canEditGuide(key)||!current())return;const old=draft;guideDraft={index:-1,size:n,operation:old.operation,values:Array.from({length:n*n},(_,i)=>old.values[Math.floor(i/n)*old.size+i%n]??"0").map((v,i)=>Math.floor(i/n)>=old.size||i%n>=old.size?"0":v)};renderGuide();};controls.append(b);}
  left.append(controls);
  const cells=el("div","ms-matrix-input ms-matrix-"+draft.size);for(let i=0;i<draft.size*draft.size;i++)inputField(cells,i,"a"+(Math.floor(i/draft.size)+1)+(i%draft.size+1));fields.append(cells);
  fields.append(el("small","ms-note",tr("Valori întregi, zecimale și fracții exacte (ex. 1/3).","Integers, decimals and exact fractions (e.g. 1/3).")));
 }else if(key==="bode"){
  fields.append(el("p","ms-model","G(s) = K / (s² + as + b)"));["K","a","b","ω min (rad/s)","ω max (rad/s)"].forEach((label,i)=>inputField(fields,i,label));
 }else if(Object.hasOwn(extraDefs,key)){
  const def=extraDefs[key],modeButtons=el("div","ms-guide-examples");
  if(key==="trig"||key==="complexarith"){
   const choices=key==="trig"?[["deg",tr("Grade","Degrees")],["rad",tr("Radiani","Radians")]]:[["add","+"],["sub","−"],["mul","×"],["div","÷"]];
   for(const [op,label] of choices){const b=el("button","ms-btn"+(draft.operation===op?" ms-example-active":""),label);b.type="button";b.disabled=!editable;b.setAttribute("aria-pressed",String(draft.operation===op));b.onclick=()=>{if(!canEditGuide(key)||!current())return;draft.operation=op;renderGuide();};modeButtons.append(b);}left.append(modeButtons);
  }
  if(key==="matmul"){
   for(let block=0;block<2;block++){fields.append(el("strong","ms-note",block?"B":"A"));const cells=el("div","ms-matrix-input ms-matrix-2");for(let i=block*4;i<block*4+4;i++)inputField(cells,i,tr(...def.fields[i]));fields.append(cells);}
  }else if(key==="transpose"||key==="solve3"){
   const cells=el("div","ms-matrix-input "+(key==="transpose"?"ms-matrix-3":"ms-system-4"));if(key==="solve3")fields.append(el("p","ms-model",tr("Coeficienți x, y, z și termen liber, pe fiecare ecuație.","x, y, z coefficients and constant per equation.")));
   def.fields.forEach((f,i)=>inputField(cells,i,tr(...f)));fields.append(cells);
  }else{
   const group=el("div",def.fields.length===1?"ms-guide-fields":"ms-bounds");
   def.fields.forEach((f,i)=>{const input=inputField(group,i,tr(...f));if(key==="regression")input.inputMode="text";});fields.append(group);
   if(key==="regression")fields.append(el("small","ms-note",tr("Liste cu același număr de valori, separate prin virgulă. Maximum 50 perechi.","Lists of equal length, comma-separated. Up to 50 pairs.")));
   if(key==="reynolds")fields.append(el("small","ms-note",tr("Date în SI. Numărul Reynolds nu stabilește singur regimul pentru orice geometrie.","Use SI units. Reynolds number alone does not determine the flow regime for every geometry.")));
  }
 }else{
  inputField(fields,0,key==="roots"?tr("Membrul stâng","Left-hand side"):key==="integrate"?"f(x) · ∫": "f(x)");
  if(key==="roots"){fields.append(el("div","ms-equals","="));inputField(fields,1,tr("Membrul drept","Right-hand side"));}
  if(["plot","area","table","numint"].includes(key)){const bounds=el("div","ms-bounds");inputField(bounds,1,"x min");inputField(bounds,2,"x max");fields.append(bounds);if(key==="table")inputField(fields,3,tr("Număr de valori (2–21)","Number of values (2–21)"));}
  if(key==="evalat")inputField(fields,1,"x₀");
 }
 left.append(fields,liveView,summary);active=["parameter","function"].includes(key)?inputs[1]:inputs[0];
 if(editable&&magicContext&&!["note","raw"].includes(key)){
  const names=contextNames(magicPrefix());if(names.length){const linked=el("div","ms-linked-inputs");linked.append(el("small","ms-note",tr("Din caiet · apasă pentru a insera","From notebook · tap to insert")));const chips=el("div","ms-linked-chips");for(const n of names){const b=el("button","ms-btn ms-linked-chip",n.insert);b.type="button";b.onpointerdown=e=>e.preventDefault();b.onclick=()=>{if(!canEditGuide(key)||!current())return;const target=active===inputs[0]&&["parameter","function"].includes(key)?inputs[1]:active;if(target)insert(target,n.insert);};chips.append(b);}linked.append(chips);left.append(linked);}
 }
 if(editable&&!["note","raw"].includes(key)){
  const keypad=el("div","ms-keypad ms-guide-keypad");
  for(const [label,value] of [["7","7"],["8","8"],["9","9"],["÷","/"],["√","sqrt()"],["4","4"],["5","5"],["6","6"],["×","*"],["x²","^2"],["1","1"],["2","2"],["3","3"],["−","-"],["x","x"],["0","0"],[".","."],["π","pi"],["+","+"],["^","^"],["( )","()"],["sin","sin()"],["cos","cos()"],["ln","ln()"],["⌫","back"],...(["stats","regression"].includes(key)?[[",",","]]:[])]){
   const b=el("button","ms-key",label);b.type="button";b.onpointerdown=e=>e.preventDefault();b.onclick=()=>{if(!canEditGuide(key)||!current()||!active||active.readOnly)return;
    const a=active.selectionStart??active.value.length,z=active.selectionEnd??a;
    if(value==="back"){active.setRangeText("",a===z?Math.max(0,a-1):a,z,"end");}
    else if(value.endsWith("()")){const selected=active.value.slice(a,z),v=value.slice(0,-1)+selected+")";if(active.value.length-(z-a)+v.length>M.MAX_TEXT)return;active.setRangeText(v,a,z,"end");if(!selected)active.setSelectionRange(a+v.length-1,a+v.length-1);}
    else{if(active.value.length-(z-a)+value.length>M.MAX_TEXT)return;active.setRangeText(value,a,z,"end");}
    active.dispatchEvent(new Event("input",{bubbles:true}));active.focus({preventScroll:true});
   };keypad.append(b);
  }left.append(keypad);
  const keyboard=el("div","ms-guide-examples"),clear=el("button","ms-btn",tr("Șterge câmpul","Clear field")),toggle=el("button","ms-btn",tr("Tastatura dispozitivului","Device keyboard"));clear.type=toggle.type="button";clear.onclick=()=>{if(!canEditGuide(key)||!current()||!active)return;active.value="";active.dispatchEvent(new Event("input",{bubbles:true}));active.focus({preventScroll:true});};toggle.onclick=()=>{deviceKeyboard=!deviceKeyboard;for(const [idx,i] of inputs.entries())i.inputMode=deviceKeyboard||(["parameter","function"].includes(key)&&idx===0)?"text":"none";toggle.textContent=deviceKeyboard?tr("Tastatură matematică","Math keyboard"):tr("Tastatura dispozitivului","Device keyboard");active?.focus();};keyboard.append(clear,toggle);left.append(keyboard);
 }
 left.append(el("small","ms-note",key==="integrate"?tr("Integrale nedefinite de polinoame, nu un CAS general.","Indefinite polynomial integrals, not a general CAS."):key==="numint"?tr("Aproximare numerică pentru funcții continue, fără garanție de eroare.","Numerical estimate for continuous functions, without guaranteed error."):key==="roots"?tr("Ecuații polinomiale de gradul I și II în x.","Linear and quadratic polynomial equations in x."):tr("Calcul local · trigonometrie în radiani.","Local calculation · trigonometry in radians.")));
 right.append(el("div","ms-section-head",tr("2 · Rezultatul în timp real","2 · Live result")),out);
 if(premium()){add.onclick=()=>{
  if(!premium()||!current())return;clearTimeout(guideTimer);update();if(!lastCommand||add.disabled)return;
  if(magicContext){
   const prefix=magicPrefix();if(prefix===null||!mayEdit()){out.append(el("p","ms-error",message("stale_block")));return;}
   const lines=magicContext.index===null?[...prefix,lastCommand]:source().split("\n");
   if(magicContext.index!==null)lines[magicContext.index]=lastCommand;
   if(!changeSource(lines.join("\n"))){out.append(el("p","ms-error",message("too_many_lines")));return;}
   flush();setMode("notebook");return;
  }
  if(selection==="demo"||!book()){if(books.length>=20){out.append(el("p","ms-error",tr("Ai atins limita de 20 de caiete.","You have reached the 20-notebook limit.")));return;}const b={id:random(),title:guideName(key),courseId:"",source:""};books.push(b);selection=b.id;}
  const existing=source();if(!changeSource(existing.trim()?existing+"\n"+lastCommand:lastCommand)){out.append(el("p","ms-error",tr("Caietul este plin. Creează un caiet nou.","Notebook is full. Create a new notebook.")));return;}
  flush();setMode("notebook");
 };right.append(add);

 if(editingBlock){const del=el("button","ms-btn ms-danger ms-block-delete",tr("Șterge blocul","Delete block"));del.type="button";del.onclick=()=>{if(!mayEdit()||magicPrefix()===null||!confirm(tr("Ștergi acest bloc? Rezultatele care depind de el pot deveni invalide.","Delete this block? Dependent results may become invalid.")))return;const lines=source().split("\n");lines.splice(magicContext.index,1);if(changeSource(lines.join("\n"))){flush();setMode("notebook");}};right.append(del);}
 }
 if(editable&&!cold&&typeof window.OrbivyxMathSaveNote==="function"){noteBtn.onclick=async()=>{if(!canEditGuide(key)||!current()||noteBusy)return;clearTimeout(guideTimer);update();if(!lastCommand||!lastResult||noteBtn.disabled)return;const cmd=lastCommand,data=resultNote(key,draft.values,lastResult,cmd);noteBusy=true;const ok=await saveNoteButton(noteBtn,data,noteFeedback);noteBusy=false;if(ok)savedNote=cmd;noteBtn.disabled=!lastResult||savedNote===lastCommand;};right.append(noteBtn,noteFeedback);}
 grid.append(left,right);pane.append(grid);update();
}

let notebookEditing=false,notebookMenu=false,notebookDetails=false,notebookTemplates=false,notebookSymbols=false,notebookHelp=false;
function resetNotebookUI(){notebookEditing=notebookMenu=notebookDetails=notebookTemplates=notebookSymbols=notebookHelp=false;}
function renderNotebook(){
 clearTimeout(renderTimer);
 const pane=dialog.querySelector("[data-ms-pane]");pane.replaceChildren();
 const editable=mayEdit(),selectedBook=book();
 const mkButton=(label,cls="ms-btn",handler=null)=>{const b=el("button",cls,label);b.type="button";if(handler)b.onclick=handler;return b;};
 const refresh=()=>renderNotebook();
 const top=el("div","ms-notebook-toolbar"),select=el("select","ms-select ms-notebook-select");select.setAttribute("aria-label",tr("Caiet","Notebook"));select.dataset.msNotebookSelect="";
 const option=(value,text)=>{const n=el("option","",text);n.value=value;return n;};
 select.append(option("demo",tr("Demo · Automatică","Demo · Control")));
 for(const b of books)select.append(option(b.id,b.title));
 select.value=selection;select.onchange=()=>{flush();selection=select.value;resetNotebookUI();refresh();};
 const add=mkButton("+","ms-btn ms-notebook-icon",()=>{
  if(!premium()||books.length>=20)return;
  flush();const b={id:random(),title:tr("Caiet nou","New notebook"),courseId:"",source:""};books.push(b);selection=b.id;dirty=true;saveBooks();resetNotebookUI();refresh();
 });add.replaceChildren(svg("svg",{viewBox:"0 0 24 24",class:"ms-notebook-action-icon","aria-hidden":"true"},null));add.children[0].append(svg("path",{d:"M12 5v14M5 12h14",fill:"none",stroke:"currentColor","stroke-width":2.1,"stroke-linecap":"round"}));add.setAttribute("aria-label",tr("Caiet nou","New notebook"));add.title=tr("Caiet nou","New notebook");add.disabled=!premium()||books.length>=20;add.dataset.msNewNotebook="";
 const more=mkButton("⋯","ms-btn ms-notebook-icon",()=>{notebookMenu=!notebookMenu;notebookDetails=notebookTemplates=false;refresh();dialog.querySelector("[data-ms-notebook-menu-toggle]")?.focus({preventScroll:true});});
 more.replaceChildren(svg("svg",{viewBox:"0 0 24 24",class:"ms-notebook-action-icon","aria-hidden":"true"}));for(const cx of [5,12,19])more.children[0].append(svg("circle",{cx,cy:12,r:1.75,fill:"currentColor"}));more.dataset.msNotebookMenuToggle="";more.setAttribute("aria-label",tr("Opțiuni caiet","Notebook options"));more.setAttribute("aria-expanded",String(notebookMenu));more.setAttribute("aria-controls","ms-notebook-menu");
 top.append(select,add,more);pane.append(top);
 const info=el("div","ms-notebook-info"),stateLabel=el("span","ms-note");stateLabel.dataset.msStorage="";stateLabel.setAttribute("aria-live","polite");info.append(stateLabel);const cloudBadge=el("span","ms-cloud-status");cloudBadge.dataset.msCloudState="";cloudBadge.setAttribute("aria-live","polite");info.append(cloudBadge);
 if(selectedBook?.courseId){const c=typeof state!=="undefined"&&state.courses?.find(c=>c.id===selectedBook.courseId);if(c)info.append(el("span","ms-notebook-course",c.name));}pane.append(info);const conflictPanel=el("section","ms-cloud-conflict");conflictPanel.dataset.msCloudConflict="";conflictPanel.hidden=true;pane.append(conflictPanel);
 if(notebookMenu){
  const menu=el("section","ms-notebook-menu");menu.id="ms-notebook-menu";menu.dataset.msNotebookMenu="";
  menu.append(mkButton(tr("Descarcă .txt","Download .txt"),"ms-notebook-menu-action",downloadNotebook));if(!cold)menu.append(mkButton(tr("Sincronizează acum","Sync now"),"ms-notebook-menu-action",()=>queueCloud(0)));
  if(selectedBook){
   const details=mkButton(tr("Detalii caiet","Notebook details"),"ms-notebook-menu-action",()=>{notebookDetails=!notebookDetails;notebookTemplates=false;refresh();});details.setAttribute("aria-expanded",String(notebookDetails));menu.append(details);
   if(notebookDetails){
    const meta=el("div","ms-notebook-meta"),titleLabel=el("label","ms-label",tr("Titlu","Title")),title=el("input","ms-select");title.value=selectedBook.title;title.maxLength=100;title.readOnly=!editable;title.setAttribute("aria-label",tr("Titlu caiet","Notebook title"));title.onchange=()=>{if(mayEdit()){selectedBook.title=title.value.trim()||tr("Caiet nou","New notebook");dirty=true;saveBooks();refresh();}};titleLabel.append(title);
    const courseLabel=el("label","ms-label",tr("Materie","Course")),courses=el("select","ms-select");courses.setAttribute("aria-label",tr("Materie","Course"));courses.append(option("",tr("Fără materie","No course")));
    if(typeof state!=="undefined"&&Array.isArray(state.courses))for(const c of state.courses)courses.append(option(c.id,c.name));
    if(selectedBook.courseId&&!Array.from(courses.options).some(o=>o.value===selectedBook.courseId))courses.append(option(selectedBook.courseId,tr("Materie indisponibilă","Unavailable course")));
    courses.value=selectedBook.courseId;courses.disabled=!editable;courses.onchange=()=>{if(mayEdit()){selectedBook.courseId=courses.value;dirty=true;saveBooks();refresh();}};courseLabel.append(courses);meta.append(titleLabel,courseLabel);menu.append(meta);
   }
   if(editable){
    const templates=mkButton(tr("Șabloane de calcul","Calculation templates"),"ms-notebook-menu-action",()=>{notebookTemplates=!notebookTemplates;notebookDetails=false;refresh();});templates.setAttribute("aria-expanded",String(notebookTemplates));menu.append(templates);
    if(notebookTemplates){
     const choices=el("div","ms-notebook-template-list");for(const [key,name] of [["control",tr("Automatică","Control")],["calculus",tr("Analiză","Calculus")],["quadratic",tr("Ecuații","Equations")]]){
      choices.append(mkButton(name,"ms-btn",()=>{if(!mayEdit()||source().trim()&&!confirm(tr("Înlocuiești conținutul acestui caiet cu șablonul?","Replace this notebook with the template?")))return;if(changeSource(presets[key].join("\n"))){flush();resetNotebookUI();refresh();}}));
     }menu.append(choices);
    }
    menu.append(mkButton(tr("Șterge caietul","Delete notebook"),"ms-notebook-menu-action ms-danger",()=>{if(mayEdit()&&confirm(tr("Ștergi definitiv acest caiet de pe dispozitiv?","Permanently delete this notebook from the device?"))){books=books.filter(b=>b.id!==selection);selection="demo";dirty=true;saveBooks();resetNotebookUI();refresh();}}));
   }
  }
  menu.append(el("small","ms-note",tr("Caietele se sincronizează cu contul tău. Dacă alegi modul fără stocare locală, ai nevoie de conexiune pentru salvare.","Notebooks sync to your account. If local storage is off, you need a connection to save.")));pane.append(menu);
 }
 if(!premium()&&selection==="demo"){const lock=el("div","ms-pass-note ms-compact-pass",tr("Demo gratuit. Caietele proprii se deblochează cu Pass.","Free demo. Custom notebooks unlock with Pass."));const c=el("button","ms-btn ms-pass-inline",tr("Vezi Semester Pass ›","View Semester Pass ›"));c.type="button";c.onclick=()=>passUI?.open();lock.append(c);pane.append(lock);}
 const magicHead=el("div","ms-magic-heading");magicHead.append(el("span","ms-magic-star","✦"),el("div","ms-magic-heading-copy"));magicHead.children[1].append(el("strong","","Magic Notebook"),el("small","",tr("Blocuri conectate · actualizare live","Linked blocks · live updates")));pane.append(magicHead);
 const actions=el("div","ms-notebook-actions");
 if(editable&&!notebookEditing){
  const guided=mkButton(tr("+ Adaugă bloc","＋ Add block"),"ms-btn ms-notebook-primary",()=>{if(!mayEdit())return;startMagic();});actions.append(guided);
 }
 const edit=mkButton(notebookEditing?tr("Gata","Done"):editable?tr("Formule","Formulas"):tr("Vezi formulele","View formulas"),"ms-btn"+(notebookEditing?" ms-notebook-primary":""),()=>{if(!current())return;notebookEditing=!notebookEditing;notebookSymbols=notebookHelp=false;notebookMenu=false;flush();refresh();if(!notebookEditing)queueCloud(0);if(notebookEditing&&mayEdit())dialog.querySelector("[data-ms-editor]")?.focus({preventScroll:true});});
 edit.dataset.msNotebookEdit="";edit.setAttribute("aria-expanded",String(notebookEditing));actions.append(edit);pane.append(actions);
 const layout=el("div","ms-notebook-layout"+(notebookEditing?" ms-notebook-editing":""));
 const editor=el("section","ms-editor-side ms-notebook-editor");editor.hidden=!notebookEditing;
 const header=el("div","ms-section-head");header.append(el("strong","",tr("Formule","Formulas")),el("small","ms-note",tr("O expresie pe linie","One expression per line")));editor.append(header);
 const ta=el("textarea","ms-editor");ta.dataset.msEditor="";ta.value=source();ta.readOnly=!editable||!notebookEditing;ta.spellcheck=false;ta.setAttribute("aria-label",tr("Caiet matematic","Math notebook"));ta.addEventListener("input",()=>{if(changeSource(ta.value)){sliders();scheduleRender();}});editor.append(ta);
 if(editable&&notebookEditing){
  const tools=el("div","ms-notebook-edit-actions");
  const symbol=mkButton(tr("Simboluri","Symbols"),"ms-btn",()=>{notebookSymbols=!notebookSymbols;const pad=dialog.querySelector("[data-ms-notebook-symbols]");if(pad){pad.hidden=!notebookSymbols;symbol.setAttribute("aria-expanded",String(notebookSymbols));}});symbol.setAttribute("aria-expanded",String(notebookSymbols));
  const help=mkButton(tr("Ajutor","Help"),"ms-btn",()=>{notebookHelp=!notebookHelp;const panel=dialog.querySelector("[data-ms-notebook-help]");if(panel){panel.hidden=!notebookHelp;help.setAttribute("aria-expanded",String(notebookHelp));}});help.setAttribute("aria-expanded",String(notebookHelp));tools.append(symbol,help);editor.append(tools);
  const pad=el("div","ms-tools");pad.dataset.msNotebookSymbols="";pad.hidden=!notebookSymbols;
  for(const [name,value] of [["π","pi"],["√","sqrt("],["x²","^2"],["d/dx","diff(x^2,x)"],["∫","integrate(x^2,x)"],["Plot","plot(x^2,x,-5,5)"],["Bode","bode(K,a,b,0.1,100)"]]){
   const b=mkButton(name,"ms-key",()=>{if(mayEdit())insert(ta,value);});b.onpointerdown=e=>e.preventDefault();pad.append(b);
  }editor.append(pad);
  const helpText=el("div","ms-notebook-help");helpText.dataset.msNotebookHelp="";helpText.hidden=!notebookHelp;helpText.append(el("p","ms-note",tr("a=2 · f(x)=a*x² · diff(f(x),x) · integrate(x²,x) · roots(x²-1,x) · plot(f(x),x,-5,5). Integrarea este polinomială; rădăcinile sunt liniare/pătratice. Bode: ordinul II.","a=2 · f(x)=a*x² · diff(f(x),x) · integrate(x²,x) · roots(x²-1,x) · plot(f(x),x,-5,5). Polynomial integrals, linear/quadratic roots, second-order Bode.")));editor.append(helpText);
 }
 const results=el("section","ms-notebook-results");
 const params=el("div","ms-notebook-parameters");params.dataset.msParameterPanel="";const paramHead=el("strong","ms-notebook-parameter-title",tr("Parametri interactivi","Interactive parameters"));const sliderBox=el("div","ms-sliders ms-notebook-sliders");sliderBox.dataset.msSliders="";params.append(paramHead,sliderBox);results.append(params);const spotlight=el("section","ms-spotlight");spotlight.dataset.msSpotlight="";spotlight.hidden=true;spotlight.setAttribute("aria-live","polite");results.append(spotlight);
 const rh=el("div","ms-section-head ms-notebook-result-head");rh.append(el("strong","",tr("Blocuri live","Live blocks")),el("span","ms-local","● "+tr("Live","Live")));results.append(rh);
 const out=el("div","ms-results ms-notebook-cards");out.dataset.msResults="";out.setAttribute("aria-live","polite");results.append(out);
 layout.append(editor,results);pane.append(layout);
 if(selection==="demo")status(tr("Demo temporar · calcule locale","Temporary demo · local calculations"));
 else if(dirty)status(tr("Modificări nesalvate · descarcă o copie","Unsaved changes · download a copy"));
 else if(storageConflict)status(tr("Stocare conflictuală · exportă înainte de închidere","Storage conflict · export before closing"));
 else status(localAllowed()?tr("Copie pe dispozitiv","Copy on device"):tr("Doar cloud","Cloud only"));
 sliders();renderResults();cloudUI();
}

function render(){
 dialog.dataset.msMode=mode;dialog.replaceChildren();const frame=el("div","ms-frame"),header=el("header","ms-header"),identity=el("div","ms-identity"),mark=el("span","ms-mark"),title=el("div");
 mark.append(studioIcon());
 title.append(el("small","ms-eyebrow","ORBIVYX · MATH STUDIO"),el("h2","",mode==="notebook"?"Magic Notebook":tr("Laboratorul tău matematic","Your math laboratory")));identity.append(mark,title);
 const closeBtn=el("button","ms-close","×");closeBtn.type="button";closeBtn.setAttribute("aria-label",tr("Închide","Close"));closeBtn.onclick=close;header.append(identity,closeBtn);
 const nav=el("nav","ms-nav");for(const [key,text] of [["guided",tr("Studio","Studio")],["calc",tr("Calculator","Calculator")],["notebook","Magic Notebook"]]){
  const b=el("button","ms-tab"+(mode===key?" ms-active":""),text);b.type="button";b.dataset.msTab=key;b.setAttribute("aria-pressed",String(mode===key));b.onclick=()=>{if(key==="guided"){magicContext=null;guideKey=guideDraft=null;guideSearch="";catalogAccess="all";catalogOpen=null;}setMode(key);};nav.append(b);
 }nav.append(el("span","ms-pill",passStatus()));
 const pane=el("div","ms-pane");pane.dataset.msPane="";if(!embedded)frame.append(header);frame.append(nav,pane);dialog.append(frame);if(mode==="calc")renderCalc();else if(mode==="guided")renderGuide();else renderNotebook();
}
function open({offline=false,embedded:requestedEmbed=false}={}){
 const host=!offline&&requestedEmbed?$("math-studio-host"):null;
 if(dialog.open){if(embedded===!!host&&cold===offline&&current())return;if(!close(!current()||cold))return;}
 mode="guided";guideKey=guideDraft=magicContext=null;guideSearch="";catalogAccess="all";catalogOpen=null;selection="demo";demo=demoLines.join("\n");cold=offline;
 account=offline?null:user()?.id||null;ownerToken=offline?null:liveToken();
 if(!offline&&!account)return;
 readBooks();if(!premium())selection="demo";
 embedded=!!host;
 if(embedded){host.append(dialog);dialog.className="ms-dialog ms-embedded";dialog.setAttribute("role","region");dialog.show();}
 else{document.body.append(dialog);dialog.className="ms-dialog";dialog.removeAttribute("role");dialog.showModal();}
 render();bindCloud();
 scheduleExpiry();
}
const passUI=window.OrbivyxSemesterPassUI?.create({
 lang:()=>window.currentLang,session:()=>!cold&&current()?{account,token:ownerToken}:null,
 current:s=>!!s&&current()&&account===s.account&&ownerToken===s.token,
 request:(m,p,b,signal)=>api(m,p,b,false,signal),
 idFactory:random,
 onWallet:(result,session)=>{if(!current()||account!==session.account||ownerToken!==session.token||!state.wallet)return;
  state.wallet.semesterPassExpiresAt=result.expiresAt??null;state.wallet.semesterPassActive=result.active===true;
  if(Number.isSafeInteger(result.balance)&&result.balance>=0)state.wallet.balance=result.balance;
  if(typeof updateWalletPill==="function")updateWalletPill();if(typeof applyColorTheme==="function")applyColorTheme(state.wallet.activeTheme);window.OrbivyxPolish?.refresh?.();render();scheduleExpiry();queueCloud(0);
 },
 openNotebook:()=>{if(current())setMode("notebook");}
});
$("offline-math-studio")?.addEventListener("click",()=>open({offline:true}));
dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
window.addEventListener("storage",e=>{if(!dialog.open)return;if(e.key==="studyapp_token"&&e.oldValue!==e.newValue&&!cold){clearTimeout(editTimer);close(true);}
 else if(account&&e.key===storageKey(account)&&e.newValue!==loadedRaw){
  try{const data=storageRecord(e.newValue);if(dirty||notebookEditing&&!C.same(data.books,books)||magicContext&&!C.same(data.books,books))throw Error("editing");loadedRaw=e.newValue;books=data.books;selection=data.active;cloudMeta=data.cloud;if(mode==="notebook"&&!notebookEditing)renderNotebook();}
  catch{storageConflict=true;status(tr("Altă filă a modificat caietele. Descarcă această versiune înainte de închidere.","Another tab changed notebooks. Download this version before closing."));}
 }});
window.addEventListener("online",()=>queueCloud(0));
window.addEventListener("focus",()=>{if(syncOwner&&cloudCurrent(syncOwner))queueCloud(0);});
window.OrbivyxMathStudio={open,close,activePass,realPass,openPass:()=>passUI?.open(),isEmbeddedOpen:()=>embedded&&dialog.open,refresh:()=>{if(dialog.open&&current())render();}};
})();
