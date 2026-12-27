/* Orbivyx Semester Pass 33.12. Development simulation only; no payment provider. */
(function(root){
"use strict";
const DEFAULT_PLAN={id:"semester-180-demo",durationDays:180,priceBani:1999,orbitPoints:9000,currency:"RON"};
function create(options){
 const tr=(ro,en)=>options.lang()==="en"?en:ro;
 const el=(tag,cls="",value=null)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==null)n.textContent=String(value);return n;};
 const svg=(tag,attrs={})=>{const n=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
 const art=()=>{const g=svg("svg",{viewBox:"0 0 300 180",class:"sp-pass-orbit-art","aria-hidden":"true",focusable:"false"});
  g.append(svg("ellipse",{cx:210,cy:87,rx:81,ry:30,transform:"rotate(-31 210 87)",class:"sp-pass-orbit-path"}),svg("ellipse",{cx:210,cy:87,rx:81,ry:30,transform:"rotate(33 210 87)",class:"sp-pass-orbit-path sp-pass-alt"}),svg("circle",{cx:210,cy:87,r:31,class:"sp-pass-orbit-core"}),svg("circle",{cx:142,cy:122,r:4,class:"sp-pass-orbit-dot"}),svg("circle",{cx:278,cy:119,r:3,class:"sp-pass-orbit-dot"}),svg("path",{d:"M210 59v56M182 87h56",class:"sp-pass-orbit-cross"}));return g;};
 const dialog=el("dialog","sp-pass-dialog");dialog.id="semester-pass-dialog";dialog.setAttribute("aria-label","Semester Pass");document.body.append(dialog);
 let session=null,data=null,loading=false,busy=false,confirming=false,pending=null,pendingOwner=null,receipt=null,method="demo_ron",error="",sequence=0;
 const plan=()=>data?.plan||DEFAULT_PLAN;
 const number=n=>new Intl.NumberFormat(options.lang()==="en"?"en-US":"ro-RO").format(n);
 const price=()=>new Intl.NumberFormat(options.lang()==="en"?"en-US":"ro-RO",{minimumFractionDigits:2,maximumFractionDigits:2}).format(plan().priceBani/100)+" "+tr("lei","RON");
 const op=()=>number(plan().orbitPoints)+" OP";
 const date=v=>v?new Date(v).toLocaleDateString(options.lang()==="en"?"en-GB":"ro-RO",{year:"numeric",month:"short",day:"numeric"}):"—";
 const valid=()=>dialog.open&&(!session||options.current(session));
 const sameOwner=(a,b)=>a&&b&&a.account===b.account&&a.token===b.token;
 const button=(label,cls,fn)=>{const b=el("button",cls,label);b.type="button";b.onclick=fn;return b;};
 const setErr=e=>{
  const code=e?.data?.error||e?.message;
  error=({simulation_disabled:tr("Simularea este dezactivată pe acest server.","Simulation is disabled on this server."),semester_pass_migration_required:tr("Migrarea Semester Pass trebuie aplicată în development.","Apply the Semester Pass migration in development."),insufficient_funds:tr("Nu ai suficiente Orbit Points.","Not enough Orbit Points."),extension_limit:tr("Ai deja o perioadă extinsă. Revino mai târziu.","You already have an extended period. Try later."),request_conflict:tr("Cerere deja utilizată cu altă metodă.","Request already used with another method.")})[code]||tr("Nu am putut confirma cererea. Verifică starea sau reîncearcă aceeași simulare.","Request was not confirmed. Check status or retry the same simulation.");
 };
 const request=async(m,path,body)=>{
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
  try{return await options.request(m,path,body,ctl.signal);}finally{clearTimeout(timer);}
 };
 function close(force=false){
  if(!dialog.open)return true;if(busy&&!force)return false;
  sequence++;dialog.close();dialog.replaceChildren();loading=busy=confirming=false;receipt=null;data=null;error="";return true;
 }
 function statusLine(){
  if(loading)return tr("Verificăm accesul…","Checking access…");
  if(data?.active)return tr("Activ până la ","Active until ")+date(data.expiresAt);
  if(data?.legacyProActive)return tr("Pro preview activ · Pass separat","Pro preview active · separate Pass");
  return tr("Deblochează un semestru de studiu","Unlock a semester of study");
 }
 function open(){
  if(dialog.open)return;
  session=options.session();if(!sameOwner(session,pendingOwner)){pending=null;pendingOwner=null;}
  method=pending?.method||"demo_ron";data=null;receipt=null;error="";confirming=!!pending;loading=!!session;busy=false;dialog.showModal();render();
  if(session)load();
 }
 async function load(){
  const seq=++sequence,owner=session;loading=true;error="";render();
  try{const response=await request("GET","/semester-pass");if(seq!==sequence||!valid()||!sameOwner(owner,session))return;data=response;options.onWallet(response,owner);}
  catch(e){if(seq===sequence&&valid())setErr(e);}
  finally{if(seq===sequence&&valid()){loading=false;render();}}
 }
 function methodCard(key,title,amount,description,enabled){
  const b=el("button","sp-pass-method"+(method===key?" sp-pass-selected":""));
  b.type="button";b.disabled=!enabled||busy||!!pending&&pending.method!==key;b.dataset.spPayMethod=key;b.setAttribute("aria-pressed",String(method===key));
  const copy=el("span","sp-pass-method-copy");copy.append(el("strong","",title),el("small","",description));
  b.append(el("span","sp-pass-radio",method===key?"●":"○"),copy,el("strong","sp-pass-method-price",amount));b.onclick=()=>{method=key;confirming=false;error="";render();};return b;
 }
 function feature(mark,title,desc){const f=el("div","sp-pass-feature"),copy=el("div","");copy.append(el("strong","",title),el("small","",desc));f.append(el("span","sp-pass-feature-icon",mark),copy);return f;}
 function render(){
  if(!dialog.open)return;dialog.replaceChildren();
  const body=el("div","sp-pass-body"),header=el("header","sp-pass-header");
  header.append(el("span","sp-pass-kicker","ORBIVYX  /  SEMESTER PASS"),button("×","sp-pass-close",()=>close()));header.children[1].disabled=busy;header.children[1].setAttribute("aria-label",tr("Închide","Close"));body.append(header);
  if(receipt){
   const success=el("section","sp-pass-success");success.append(el("span","sp-pass-success-icon","✓"),el("small","sp-pass-badge",tr("ACTIVARE SIMULATĂ","SIMULATED ACTIVATION")),el("h2","",tr("Bine ai venit în Semester Pass!","Welcome to Semester Pass!")),el("p","",tr("Ai deblocat Math Studio și planificarea avansată a sesiunii.","Math Studio and advanced exam planning are unlocked.")),el("strong","sp-pass-expiry",tr("Acces până la ","Access until ")+date(receipt.expiresAt)),el("p","sp-pass-muted",receipt.method==="demo_ron"?tr("0 lei încasați. Nicio plată reală.","0 RON charged. No real payment."):tr("Orbit Points cheltuiți: ","Orbit Points spent: ")+number(receipt.pointsSpent)),button(tr("Deschide Magic Notebook","Open Magic Notebook"),"sp-pass-cta",()=>{close();options.openNotebook();}),button(tr("Înapoi la Studio","Back to Studio"),"sp-pass-secondary",()=>close()));body.append(success);dialog.append(body);return;
  }
  const main=el("div","sp-pass-main"),ticket=el("section","sp-pass-ticket");ticket.append(art());
  const ticketCopy=el("div","sp-pass-ticket-copy");ticketCopy.append(el("span","sp-pass-badge",tr("180 ZILE · ACCESS PASS","180 DAYS · ACCESS PASS")),el("h2","",tr("Un semestru.\nMai multă putere.","One semester.\nMore power.")),el("p","",tr("Matematică avansată și o sesiune sub control.","Advanced math and exam season under control.")),el("span","sp-pass-ticket-status",statusLine()));ticket.append(ticketCopy);main.append(ticket);
  const benefits=el("section","sp-pass-benefits");benefits.append(el("h3","",tr("Ce deblochezi acum","What you unlock today")),
   feature("∑",tr("20 instrumente avansate","20 advanced tools"),tr("Analiză, matrici, sisteme, grafice, inginerie.","Calculus, matrices, systems, graphs, engineering.")),
   feature("✦","Magic Notebook",tr("Caiete conectate, laboratoare interactive și slidere.","Connected notebooks, interactive labs and sliders.")),
   feature("✧",tr("4 teme Mythic + 14 iconuri premium","4 Mythic themes + 14 premium icons"),tr("Patru universuri animate peste Legendary în modul Complete, plus iconuri incluse pe durata Pass-ului.","Four animated worlds above Legendary in Full mode, plus icons included while the Pass is active.")),
   feature("◎","Exam Command Center",tr("Plan de studiu adaptiv, capitole, cronometru și progres cloud.","Adaptive study plan, topics, focus timer and cloud progress.")),
   feature("☁",tr("Cloud & offline","Cloud & offline"),tr("Caiete per cont, sincronizare și calcule locale.","Account notebooks, sync and local calculations.")));
  main.append(benefits);
  const compare=el("div","sp-pass-compare");compare.append(el("span","",tr("Gratuit · 19 instrumente","Free · 19 tools")),el("strong","",tr("Pass · toate cele 40","Pass · all 40 entries")));main.append(compare);
  if(!session){main.append(el("p","sp-pass-info",tr("Conectează-te la Orbivyx pentru activarea simulată.","Sign in to Orbivyx for simulated activation.")));}
  else{
   const methods=el("section","sp-pass-methods"),ready=!!data?.simulationEnabled&&!loading;
   methods.append(el("h3","",data?.active?tr("Prelungește cu 180 de zile","Extend by 180 days"):tr("Alege metoda de activare","Choose activation method")));
   methods.append(methodCard("demo_ron",tr("Plată simulată","Simulated payment"),price(),tr("Nu încasăm bani, fără card.","No real charge, no card."),ready),
    methodCard("orbit_points","Orbit Points",op(),tr("Disponibil: ","Available: ")+(data?number(data.balance)+" OP":"—"),ready&&Number(data.balance)>=plan().orbitPoints));
   if(data&&!data.simulationEnabled)methods.append(el("p","sp-pass-info",tr("Simularea este dezactivată până la configurarea explicită a serverului de development.","Simulation is disabled until explicitly enabled on the development server.")));
   if(confirming&&ready){const confirm=el("div","sp-pass-confirm");confirm.append(el("strong","",tr("Confirmă activarea simulată","Confirm simulated activation")),el("p","",method==="demo_ron"?price()+" · "+tr("0 lei încasați","0 RON charged"):op()+" · "+tr("se scad din balanța de test","deducted from test balance")),el("small","sp-pass-muted",tr("Acces 180 de zile. Fără reînnoire automată.","180 days of access. No automatic renewal.")));if(!pending)confirm.append(button(tr("Schimbă metoda","Change method"),"sp-pass-secondary",()=>{confirming=false;render();}));methods.append(confirm);}
   if(error)methods.append(el("p","sp-pass-error",error));if(!data&&!loading)methods.append(button(tr("Verifică din nou","Check again"),"sp-pass-secondary",load));main.append(methods);
  }
  body.append(main);
  const footer=el("footer","sp-pass-footer");
  if(session){const ready=!!data?.simulationEnabled&&!loading&&(!busy)&&(method!=="orbit_points"||Number(data.balance)>=plan().orbitPoints||!!pending);
   const cta=button(busy?tr("Se activează…","Activating…"):pending?tr("Reîncearcă aceeași simulare","Retry same simulation"):confirming?tr("Confirmă simularea","Confirm simulation"):data?.active?tr("Prelungește Pass","Extend Pass"):tr("Activează Semester Pass","Activate Semester Pass"),"sp-pass-cta",()=>{if(!confirming){confirming=true;render();}else submit();});cta.disabled=!ready;footer.append(cta);}
  else footer.append(button(tr("Înapoi la Studio","Back to Studio"),"sp-pass-cta",()=>close()));
  footer.append(el("small","sp-pass-muted",tr("Preț demonstrativ · nicio plată reală · fără abonament recurent","Demo price · no real payments · no recurring subscription")));body.append(footer);dialog.append(body);
 }
 async function submit(){
  if(!valid()||busy||!data?.simulationEnabled||!confirming||!session)return;
  if(!pending){
   if(method==="orbit_points"&&Number(data.balance)<plan().orbitPoints)return;
   pending={planId:plan().id,method,requestId:options.idFactory()};pendingOwner=session;
  }
  const attempt=pending,owner=session,seq=++sequence;busy=true;error="";render();
  try{const r=await request("POST","/semester-pass/purchase",attempt);if(seq!==sequence||!valid()||!sameOwner(owner,session))return;receipt=r;pending=null;pendingOwner=null;options.onWallet(r,owner);}
  catch(e){if(seq!==sequence||!valid())return;setErr(e);if([400,401,402,403,409].includes(e?.status)){pending=null;pendingOwner=null;confirming=false;}}
  finally{if(seq===sequence&&valid()){busy=false;render();}}
 }
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 return {open,close,isOpen:()=>dialog.open};
}
root.OrbivyxSemesterPassUI={create};
})(globalThis);
