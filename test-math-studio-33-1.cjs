"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const M=require("./public/math-studio-engine");
let count=0;const pass=t=>{count++;console.log("PASS: "+t);};
const near=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<tol, a+" != "+b);
function engine(){
 assert.equal(M.calculate("1/3+1/6").exact,"1/2");
 assert.equal(M.calculate("0.1+0.2").exact,"3/10");
 assert.equal(M.calculate("sqrt(4/9)").exact,"2/3");
 assert.equal(M.calculate("-2^2").value,-4);
 assert.equal(M.calculate("2^3^2").value,512);
 assert.equal(M.calculate("2(3+4)").value,14);
 assert.equal(M.calculate("2²+3³").value,31);
 near(M.calculate("sin(π/2)").value,1);
 pass("Exact fractions, decimal arithmetic, square roots, precedence and natural symbols");
 const r=M.notebook(["a=1/3","3*a","K=2","f(x)=K/(x^2+3*x+2)","f(1)","diff(x(x+1),x)"]);
 assert.equal(r[1].exact,"1");assert.equal(r[4].exact,"1/3");near(M.evaluate(r[5].ast,{x:2}),5);
 const bumped=M.notebook(["K=4","f(x)=K/(x^2+3*x+2)","f(1)"]);
 assert.equal(bumped[2].exact,"2/3");pass("Variables preserve exact rational values; parameter and function dependencies recalculate");
 const d=M.notebook(["diff(x^3+2*x,x)","diff(sin(2*x),x)","integrate(x^2+3*x,x)","roots(x^2+3*x+2,x)","roots(x^2+1,x)","diff(x^x,x)","integrate(sin(x),x)"]);
 near(M.evaluate(d[0].ast,{x:2}),14);near(M.evaluate(d[1].ast,{x:.3}),2*Math.cos(.6));
 near(M.evaluate(d[2].ast,{x:3}),22.5);assert.deepEqual(d[3].roots.map(x=>x.re).sort(),[-1,-2]);assert.equal(d[4].roots[0].im,1);
 assert.equal(d[5].code,"unsupported_symbolic");assert.equal(d[6].code,"unsupported_symbolic");
 pass("Symbolic derivatives and polynomial integrals verified numerically; real and complex roots; unsupported cases explicit");
 const plots=M.notebook(["plot(1/x,x,-2,2)","bode(2,3,2,0.1,100)","bode(4,3,2,0.1,100)"]);
 const line=M.sample(plots[0],100);assert.equal(line[50].x,0);assert.equal(line[50].y,null);
 const p=M.sampleBode(plots[1],300),q=M.sampleBode(plots[2],300);for(let i=0;i<p.length;i++){near(q[i].magnitude-p[i].magnitude,20*Math.log10(2));near(q[i].phase,p[i].phase);}
 const at1=p[100];near(at1.x,0);near(at1.magnitude,20*Math.log10(2/Math.hypot(1,3)));near(at1.phase,-Math.atan2(3,1)*180/Math.PI);
 pass("Graph discontinuity omitted; Bode magnitude and phase match analytical transfer function");
 for(const bad of ["1/0","sqrt(-1)","0^0","2 3","1;alert(1)","constructor(1)","window.location","1e999","a=1","(".repeat(80)+"1"+")".repeat(80)])
  assert.throws(()=>M.calculate(bad),bad);
 const err=M.notebook(["oops(3)","2+2","k=2","f(x)=f(x)+1","f(1)"]);
 assert.equal(err[0].kind,"error");assert.equal(err[1].value,4);assert(err[3].kind==="error"&&err[4].kind==="error");
 assert.throws(()=>M.notebook(Array(41).fill("1")));
 pass("No dynamic evaluation: syntax, domain, recursion and resource bounds fail safely without blocking later rows");
 const matrices=M.notebook(["det(4,7,2,6)","inv(4,7,2,6)","det(1,2,3,0,1,4,5,6,0)","inv(1,2,3,0,1,4,5,6,0)","det(1/3,0,0,3)","inv(1,2,2,4)","det(pi,0,0,1)","det(1,2,3)","roots(x^2-3*x+2,x)","det(1,0,0,1)"]);
 assert.equal(matrices[0].text,"10");assert.deepEqual(matrices[1].inverse,[["3/5","-7/10"],["-1/5","2/5"]]);
 assert.equal(matrices[2].text,"1");assert.deepEqual(matrices[3].inverse,[["-24","18","5"],["20","-15","-4"],["-5","4","1"]]);
 assert.equal(matrices[4].text,"1");assert.equal(matrices[5].code,"matrix_singular");assert.equal(matrices[6].code,"matrix_rational");assert.equal(matrices[7].code,"arity");
 assert.deepEqual(matrices[8].coefficients,["2","-3","1"]);assert.equal(matrices[8].discriminant,"1");assert.equal(matrices[9].text,"1");
 pass("Exact 2x2/3x3 determinant and inverse, fractional values, singular rejection and true quadratic discriminant");
 const live=M.notebook(["# local note","a=2","f(x)=a*x^2","area(f(x),x,0,3)","area(f(x),x,3,0)","table(f(x),x,0,2,3)","solve2(2,1,5,1,-1,1)","solve2(0,0,1,0,0,0)","solve2(1,2,3,2,4,6)","phasor(3,4)","phasor(0,0)","table(1/x,x,-1,1,3)","table(x,x,0,1,22)"]);
 assert.equal(live[0].kind,"note");assert.equal(live[3].exact,"18");assert.equal(live[4].exact,"-18");assert.deepEqual(live[5].rows,[{x:0,y:0},{x:1,y:2},{x:2,y:8}]);
 assert.equal(live[6].text,"x = 2 · y = 1");assert.equal(live[7].solution,"none");assert.equal(live[8].solution,"infinite");near(live[9].magnitude,5);near(live[9].phase,Math.atan2(4,3)*180/Math.PI);assert.equal(live[10].phase,null);assert.equal(live[11].rows[1].y,null);assert.equal(live[12].code,"range");
 pass("Exact signed definite integrals, tables, two-equation systems, phasors and plain notes");
}
async function ui(){
 // Lightweight DOM contract: actual UI handlers, storage and MathML/SVG
 // construction are executed. Layout/pointer behavior remains a device test.
 const mem=new Map(),timers=new Map(),windowEvents={};let timer=0,confirmAnswer=true;
 class N{
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.events={};this._text="";this.value="";this.open=false;this.disabled=false;this.readOnly=false;this.className="";}
  get textContent(){return this._text+this.children.map(n=>n.textContent).join("");}
  set textContent(v){this._text=String(v);this.children=[];}
  get options(){return this.children.filter(n=>n.tagName==="option");}
  append(...nodes){for(const n of nodes){if(n.tagName==="#fragment")this.append(...n.children.slice());else{if(n.parentNode)n.parentNode.children=n.parentNode.children.filter(c=>c!==n);n.parentNode=this;this.children.push(n);}}}
  replaceChildren(...nodes){this._text="";for(const n of this.children)n.parentNode=null;this.children=[];this.append(...nodes);}
  setAttribute(k,v){this.attributes[k]=String(v);}removeAttribute(k){delete this.attributes[k];}
  addEventListener(k,f){this.events[k]=f;}
  dispatchEvent(e){return this.events[e.type]?.(e);}
  showModal(){this.open=true;this.modal=true;}show(){this.open=true;this.modal=false;}close(){this.open=false;this.modal=false;}focus(){this.events.focus?.();}remove(){}
  setSelectionRange(a,z){this.selectionStart=a;this.selectionEnd=z;}
  setRangeText(v,a,z){this.value=this.value.slice(0,a)+v+this.value.slice(z);this.setSelectionRange(a+v.length,a+v.length);}
  querySelector(sel){return find(this,n=>sel.startsWith("[data-")?Object.hasOwn(n.dataset,sel.slice(6,-1).replace(/-([a-z])/g,(_,x)=>x.toUpperCase())):false);}
 }
 function find(root,fn){if(fn(root))return root;for(const c of root.children){const r=find(c,fn);if(r)return r;}return null;}
 function all(root,fn){return (fn(root)?[root]:[]).concat(...root.children.map(n=>all(n,fn)));}
 const docBody=new N("body"),host=new N("div"),offlineButton=new N("button");host.id="math-studio-host";offlineButton.id="offline-math-studio";docBody.append(host,offlineButton);
 const document={body:docBody,createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t),createDocumentFragment:()=>new N("#fragment"),getElementById:id=>find(docBody,n=>n.id===id)};
 const localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)};
 const window={OrbivyxMath:M,OrbivyxMathCloud:require("./public/math-notebook-cloud"),currentLang:"ro",addEventListener:(k,f)=>windowEvents[k]=f};
 const state={user:{id:"A"},wallet:{isPro:false,proExpiresAt:null},courses:[{id:"c",name:"Automatică"}]};
 let payAdapter,payOpen=0;window.OrbivyxSemesterPassUI={create:options=>{payAdapter=options;return {open:()=>{payOpen++;},close:()=>true,isOpen:()=>false};}};
 const ctx={window,document,localStorage,state,token:"synthetic-A",crypto:global.crypto,Date,Blob,URL,Event:class{constructor(type){this.type=type;}},setTimeout:(fn,ms)=>{timers.set(++timer,{fn,ms});return timer;},clearTimeout:id=>timers.delete(id),confirm:()=>confirmAnswer,fetch:()=>{throw Error("Network forbidden");}};
 vm.runInNewContext(fs.readFileSync(require.resolve("./public/math-studio.js"),"utf8"),ctx);
 const studio=window.OrbivyxMathStudio,dialog=document.getElementById("math-studio-dialog"),button=text=>find(dialog,n=>n.tagName==="button"&&n.textContent===text);
 const openNotebook=options=>{studio.open(options);button("Magic Notebook").onclick();};
 const newBook=()=>dialog.querySelector("[data-ms-new-notebook]");
 const menu=()=>dialog.querySelector("[data-ms-notebook-menu-toggle]");
 const editor=()=>find(dialog,n=>n.className.includes("ms-notebook-editor"));
 const edit=()=>dialog.querySelector("[data-ms-notebook-edit]");
 const tile=label=>find(dialog,n=>n.tagName==="button"&&n.className.includes("ms-guide-tile")&&n.children.some(c=>c.textContent===label));
 const field=i=>find(dialog,n=>n.dataset.msGuideField===String(i));
 const result=()=>dialog.querySelector("[data-ms-guide-output]");
 const clickTile=label=>{let b=tile(label);if(!b){const f=dialog.querySelector("[data-ms-catalog-search]");if(f){f.value=label;f.events.input();b=tile(label);}}assert(b,label);b.onclick();};
 studio.open();assert(dialog.textContent.includes("Ce vrei să calculezi?"));assert(dialog.querySelector("[data-ms-hub-notebook]"));assert(dialog.textContent.includes("40 de instrumente · 21 Pass · 19 gratuite"));
 const cards=()=>all(dialog,n=>n.tagName==="button"&&n.className.includes("ms-guide-tile"));
 const hub=id=>find(dialog,n=>n.dataset.msHubGroup===id);
 assert.equal(cards().length,0);assert(hub("analysis")&&hub("algebra")&&hub("engineering")&&hub("data")&&hub("free"));
 hub("analysis").onclick();assert.equal(cards().length,7);assert(cards().every(n=>n.dataset.msAccess==="pass"));assert(tile("Derivată"));assert.equal(hub("analysis").attributes["aria-expanded"],"true");
 hub("free").onclick();assert.equal(cards().length,19);assert(cards().every(n=>n.dataset.msAccess==="free"));assert.equal(hub("analysis").attributes["aria-expanded"],"false");hub("free").onclick();assert.equal(cards().length,0);
 const filterAccess=id=>find(dialog,n=>n.dataset.msAccessFilter===id).onclick();filterAccess("free");assert.equal(cards().length,19);assert(!tile("Derivată")&&tile("Procent din valoare"));filterAccess("pass");assert.equal(cards().length,21);assert(tile("Determinant")&&!tile("Procent din valoare"));assert.equal(cards()[0].dataset.msAccess,"pass");filterAccess("all");
 assert(dialog.querySelector("[data-ms-hub-notebook]")&&cards().length===0);
 pass("Premium-first hub has five collapsed groups, promoted notebook, and compactly expands one group at a time");
 const added=["Procent din valoare","Variație procentuală","Regula de trei simplă","Simplificare fracții","Radical de ordin n","Logaritm","Trigonometrie","Notație științifică","CMMDC și CMMMC","Factorial","Combinări și aranjamente","Ecuație de gradul I","Determinant","Înmulțire matrici","Transpunere matrice","Sistem 3×3","Operații complexe","Dezvoltare polinomială","Regresie liniară","Triunghi dreptunghic","Legea lui Ohm","Număr Reynolds"];
 for(const name of added){clickTile(name);assert(result()&&result().textContent.trim(),name+" result");assert(!find(result(),n=>n.className==="ms-error"),name+" default error");assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="math"),name+" MathView");button("‹ Toate operațiile").onclick();}
 clickTile("Procent din valoare");assert(!field(0).readOnly&&!field(1).readOnly);assert(!button("＋ Adaugă în caiet"));field(0).value="100";field(0).events.input();const t100=[...timers.entries()].find(([,v])=>v.ms===100);assert(t100);timers.delete(t100[0]);t100[1].fn();assert(result().textContent.includes("15"));button("‹ Toate operațiile").onclick();
 pass("40 catalog entries, 19 free / 21 Pass, filters, all 22 new defaults and editable free percentage");
 const search=dialog.querySelector("[data-ms-catalog-search]");assert(search);
 search.value="presiune";search.events.input();assert(tile("Conversii de unități")&&!tile("Derivată"));clickTile("Conversii de unități");assert(result().textContent.includes("100 kPa"));assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="mtext"&&n.textContent==="bar"));assert(!field(0).readOnly);
 button("‹ Toate operațiile").onclick();find(dialog,n=>n.className==="ms-search-clear").onclick();assert(dialog.querySelector("[data-ms-hub-notebook]")&&hub("data")&&hub("free"));
 pass("Bilingual searchable catalog, category aliases and fully free conversion");
 clickTile("Calculator");button("AC").onclick();button("1").onclick();button("÷").onclick();button("3").onclick();button("+").onclick();button("1").onclick();button("÷").onclick();button("6").onclick();const calcResult=find(dialog,n=>n.className==="ms-calc-value");assert(calcResult.attributes["aria-label"]==="1/2");assert(find(calcResult,n=>n.tagName==="mfrac"));assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="mfrac"));button("Studio").onclick();
 clickTile("Ecuație");assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="msup"));assert(field(0).readOnly&&field(1).readOnly);assert(result().textContent.includes("x1 = 2"));assert(result().textContent.includes("Δ = b² − 4ac = 1"));assert(!button("＋ Adaugă în caiet"));
 button("Gradul I").onclick();assert(result().textContent.includes("x = 3"));assert(mem.size===0);
 button("‹ Toate operațiile").onclick();clickTile("Integrală");button("Gradul III").onclick();
 const integralView=dialog.querySelector("[data-ms-mathview]"),integralOps=all(integralView,n=>n.tagName==="mo").map(n=>n.textContent);
 assert(integralOps.includes("∫")&&integralOps.includes("(")&&integralOps.includes(")"));assert(find(integralView,n=>n.tagName==="mspace"));assert(find(integralView,n=>n.tagName==="mi"&&n.textContent==="d"&&n.attributes.mathvariant==="normal"));
 const mathSummary=find(dialog,n=>n.className==="ms-mobile-summary");assert(find(mathSummary,n=>n.tagName==="msup"));assert(find(mathSummary,n=>n.tagName==="mfrac"));assert(find(mathSummary,n=>n.tagName==="mi"&&n.textContent==="C"));assert(!mathSummary.textContent.includes("^"));assert(find(result(),n=>n.tagName==="mi"&&n.textContent==="C"));
 pass("Natural integral grouping, differential spacing, and typeset symbolic/fraction results");
 button("‹ Toate operațiile").onclick();clickTile("Integrală definită");assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="msubsup"));assert(result().textContent.includes("9"));button("‹ Toate operațiile").onclick();clickTile("Determinant");assert(result().textContent.includes("det(A) = 10"));assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="mtable"));assert(field(0).readOnly);button("‹ Toate operațiile").onclick();clickTile("Matrice inversă");assert(result().textContent.includes("A⁻¹"));button("2×2 · singulară").onclick();assert(result().textContent.includes("Inversa nu există"));studio.close();
 pass("Operation-first home; free guided examples calculate actual results and explanations but do not grant paid editing");
 openNotebook();assert(dialog.open);assert(newBook().disabled);assert(dialog.querySelector("[data-ms-editor]").readOnly);
 assert(all(dialog,n=>n.tagName==="svg").length>=2);
 const slider=find(dialog,n=>n.tagName==="input"&&n.attributes["aria-label"]==="K");assert(slider);slider.value="4";slider.events.input();
 const delayed=[...timers.entries()].find(([,v])=>v.ms===90);assert(delayed);timers.delete(delayed[0]);delayed[1].fn();assert(dialog.textContent.includes("K = 4"));
 assert.equal(mem.size,0);studio.close();
 pass("Free users see interactive Bode demo, can move sliders, and cannot edit/save a premium notebook");
 state.wallet={isPro:true,proExpiresAt:new Date(Date.now()+3600000).toISOString()};
 assert(studio.activePass(state.wallet));assert(!studio.activePass({isPro:true,proExpiresAt:"2000-01-01"}));
 openNotebook();assert(!newBook().disabled);newBook().onclick();
 assert(editor().hidden);assert(dialog.textContent.includes("Formule care prind viață"));
 assert(!button("Descarcă .txt")&&!button("Șterge caietul")&&!button("Simboluri")&&!button("Automatică"));
 assert.equal(dialog.querySelector("[data-ms-editor]").value,"");
 menu().onclick();assert(button("Descarcă .txt")&&button("Detalii caiet")&&button("Șabloane de calcul")&&button("Șterge caietul"));assert(!find(dialog,n=>n.attributes["aria-label"]==="Titlu caiet"));button("Detalii caiet").onclick();assert(find(dialog,n=>n.attributes["aria-label"]==="Titlu caiet"));menu().onclick();assert(!button("Descarcă .txt"));
 edit().onclick();assert(!editor().hidden);
 let ta=dialog.querySelector("[data-ms-editor]");assert(!ta.readOnly);assert(dialog.querySelector("[data-ms-notebook-symbols]").hidden);button("Simboluri").onclick();assert(!dialog.querySelector("[data-ms-notebook-symbols]").hidden);assert(dialog.querySelector("[data-ms-notebook-help]").hidden);
 button("Ajutor").onclick();assert(!dialog.querySelector("[data-ms-notebook-help]").hidden);
 ta.value="p=3\np^2";ta.events.input();button("Gata").onclick();assert(editor().hidden);assert(dialog.querySelector("[data-ms-results]").textContent.includes("p = 3"));assert(!button("Simboluri"));assert(!dialog.querySelector("[data-ms-notebook-menu]"));
 assert(studio.close());const saved=JSON.parse(mem.get("orbivyx.math-studio.v1:A"));assert.equal(saved.books[0].source,"p=3\np^2");assert(!JSON.stringify(saved).includes("synthetic-A"));
 openNotebook();assert(editor().hidden);assert.equal(dialog.querySelector("[data-ms-editor]").value,"p=3\np^2");
 state.user={id:"B"};ctx.token="synthetic-B";windowEvents.storage({key:"studyapp_token",oldValue:"synthetic-A",newValue:"synthetic-B"});assert(!dialog.open);
 openNotebook();assert(!dialog.textContent.includes("Caiet nou"));assert(dialog.querySelector("[data-ms-editor]").readOnly);
 studio.close();assert(!mem.has("orbivyx.math-studio.v1:B"));
 pass("Active Pro preview unlocks local persistence, owner scoping and account-switch cleanup; no auth token stored");
 pass("Reading-first notebook, empty initial page, progressive options, explicit editor and hidden symbols/help");
 state.user={id:"A"};ctx.token="synthetic-A";state.wallet={isPro:true,proExpiresAt:"2000-01-01"};
 openNotebook();assert(newBook().disabled);const select=dialog.querySelector("[data-ms-notebook-select]");select.value=saved.books[0].id;select.onchange();assert(dialog.querySelector("[data-ms-editor]").readOnly);assert.equal(dialog.querySelector("[data-ms-editor]").value,"p=3\np^2");edit().onclick();assert(!editor().hidden&&dialog.querySelector("[data-ms-editor]").readOnly);menu().onclick();assert(button("Descarcă .txt")&&!button("Șterge caietul"));studio.close();
 openNotebook({offline:true});assert(newBook().disabled);assert(dialog.querySelector("[data-ms-editor]").readOnly);studio.close();
 pass("Expiry preserves read-only export of saved work; cold offline only opens the free demo/calculator");
 state.wallet={isPro:true,proExpiresAt:new Date(Date.now()+3600000).toISOString()};
 openNotebook();assert(editor().hidden);button("+ Adaugă bloc").onclick();assert(tile("Derivată"));clickTile("Derivată");assert(!field(0).readOnly);assert(result().textContent.includes("Metoda"));
 const expr=field(0);expr.value="";expr.setSelectionRange(0,0);expr.focus();button("x").onclick();button("x²").onclick();assert.equal(expr.value,"x^2");const tick=()=>{const t=[...timers.entries()].find(([,v])=>v.ms===100);assert(t);timers.delete(t[0]);t[1].fn();};tick();assert(result().textContent.includes("2"));assert(!button("＋ Adaugă în caiet").disabled);
 button("＋ Adaugă în caiet").onclick();assert(editor().hidden);assert(dialog.querySelector("[data-ms-editor]").value.includes("diff((x^2),x)"));studio.close();
 const saved2=JSON.parse(mem.get("orbivyx.math-studio.v1:A"));assert(saved2.books.find(b=>b.id===saved.books[0].id).source.includes("diff((x^2),x)"));
 studio.open();clickTile("Matrice inversă");button("3×3").onclick();assert(field(8));for(let i=0;i<9;i++){field(i).value=(i%4===0?"2":"0");field(i).events.input();}tick();assert(result().textContent.includes("det(A) = 8"));assert(result().textContent.includes("A⁻¹"));button("＋ Adaugă în caiet").onclick();assert(dialog.querySelector("[data-ms-editor]").value.includes("inv("));studio.close();
 studio.open();clickTile("Grafic");assert(all(result(),n=>n.tagName==="svg").length===1);field(1).value="5";field(1).events.input();tick();assert(result().textContent.includes("Interval"));studio.close();
 pass("Premium visual keypad, editable forms, validation, exact matrix grid and one-click saving to notebooks");
 // Real interactive template and per-block editing, using the current book context.
 openNotebook();newBook().onclick();const lab=find(dialog,n=>n.tagName==="button"&&n.className==="ms-lab-card"&&n.textContent.includes("Parabolă interactivă"));assert(lab);lab.onclick();
 assert(dialog.querySelector("[data-ms-results]").textContent.includes("x1 = 2"));assert(dialog.textContent.includes("Legat de"));assert(!dialog.querySelector("[data-ms-spotlight]").hidden);assert(find(dialog.querySelector("[data-ms-spotlight]"),n=>n.tagName==="svg"));
 const cSlider=find(dialog,n=>n.tagName==="input"&&n.attributes["aria-label"]==="c");cSlider.value="0";cSlider.events.input();const rTimer=[...timers.entries()].find(([,v])=>v.ms===90);assert(rTimer);timers.delete(rTimer[0]);rTimer[1].fn();assert(dialog.querySelector("[data-ms-results]").textContent.includes("x1 = 3"));assert(dialog.querySelector("[data-ms-spotlight]").textContent.includes("x1 = 3"));
 button("+ Adaugă bloc").onclick();clickTile("Parametru");field(0).value="d";field(0).events.input();field(1).value="3";field(1).events.input();tick();button("＋ Adaugă în caiet").onclick();
 let dIndex=dialog.querySelector("[data-ms-editor]").value.split("\n").findIndex(l=>l==="d=3");assert(dIndex>=0);
 button("+ Adaugă bloc").onclick();clickTile("Calcul");field(0).value="d*2";field(0).events.input();tick();assert(result().textContent.includes("6"));button("＋ Adaugă în caiet").onclick();
 const editD=find(dialog,n=>n.dataset.msCellEdit===String(dIndex));assert(editD);editD.onclick();assert.equal(field(0).value,"d");field(1).value="5";field(1).events.input();tick();button("Salvează blocul").onclick();
 const cells=dialog.querySelector("[data-ms-editor]").value.split("\n");assert(cells.includes("d=5")&&!cells.includes("d=3"));assert(dialog.querySelector("[data-ms-results]").textContent.includes("10"));assert(dialog.textContent.includes("Legat de"));
 button("+ Adaugă bloc").onclick();clickTile("Notiță");field(0).value="Verifică derivata";field(0).events.input();tick();button("＋ Adaugă în caiet").onclick();assert(dialog.querySelector("[data-ms-results]").textContent.includes("Verifică derivata"));studio.close();
 pass("Magic Notebook template, live slider dependencies, context-aware linked blocks, per-block edit and academic notes");
 const beforeOptOut=mem.get("orbivyx.math-studio.v1:A");
 mem.set("orbivyx.offline.device-mode.v1","off");state.wallet={isPro:true,proExpiresAt:new Date(Date.now()+3600000).toISOString()};openNotebook();newBook().onclick();confirmAnswer=false;assert.equal(studio.close(),false);assert(dialog.open);assert.equal(mem.get("orbivyx.math-studio.v1:A"),beforeOptOut);studio.close(true);
 pass("Shared-device opt-out never writes saved notebooks and unsaved content requires explicit dismissal");
 const html=fs.readFileSync(require.resolve("./public/index.html"),"utf8"),sw=fs.readFileSync(require.resolve("./public/sw.js"),"utf8");
 for(const asset of ["math-studio.js","math-studio-engine.js","math-studio.css","math-notebook-cloud.js","semester-pass-ui.js"]){assert(html.includes(asset+"?v=market-35.2.1"));assert(sw.includes(asset+"?v=market-35.2.1"));}
 assert(html.includes('data-tab="math-studio"')&&html.includes('id="tab-math-studio"')&&html.includes('id="math-studio-host"')&&html.includes('id="offline-math-studio"'));assert(!html.includes('id="open-math-studio-btn"')&&!html.includes('class="ms-utility-card"'));assert(html.indexOf("math-studio-engine.js")<html.indexOf("math-studio.js"));
 const css=fs.readFileSync(require.resolve("./public/math-studio.css"),"utf8");
 assert(css.includes("@container math-ui (max-width:710px)")&&css.includes(".ms-dialog.ms-embedded")&&css.includes(".ms-nav-graphic"));
 // Execute the actual application's tab router against the real Math Studio handlers.
 const app=fs.readFileSync(require.resolve("./public/app.js"),"utf8");const a=app.indexOf("function switchTab(name) {"),z=app.indexOf("/* ================= SWIPE GESTURES",a);
 const navState={active:"home",scroll:0};const paneNode=name=>({classList:{add(){navState.active=name;},remove(){}}});
 const prevGet=document.getElementById;document.getElementById=id=>id.startsWith("tab-")?paneNode(id.slice(4)):prevGet(id);
 document.querySelectorAll=()=>[];document.querySelector=sel=>sel===".content"?{scrollTo(){navState.scroll++;}}:null;
 ctx.releaseGradesChart=()=>{};ctx.closeMobileMenu=()=>{};ctx.renderHome=()=>{};
 vm.runInNewContext(app.slice(a,z),ctx);
 confirmAnswer=true;navState.active="home";ctx.switchTab("math-studio");assert(studio.isEmbeddedOpen());assert.equal(dialog.parentNode,host);assert(!dialog.modal);assert.equal(navState.active,"math-studio");assert.equal(navState.scroll,1);assert(!find(dialog,n=>n.className==="ms-close"));
 clickTile("Grafic");const graph=find(result(),n=>n.tagName==="svg");assert(graph&&graph.attributes.viewBox==="0 0 400 242");const labels=all(graph,n=>n.tagName==="text").map(n=>n.textContent);assert(labels.some(l=>l==="0"));assert(labels.every(l=>l.length<14));
 button("Magic Notebook").onclick();newBook().onclick();assert(editor().hidden);confirmAnswer=false;ctx.switchTab("home");assert.equal(navState.active,"math-studio");assert(studio.isEmbeddedOpen());
 confirmAnswer=true;ctx.switchTab("home");assert.equal(navState.active,"home");assert(!dialog.open&&!studio.isEmbeddedOpen()&&host.children.length===0);
 offlineButton.events.click();assert(dialog.open&&dialog.modal&&!studio.isEmbeddedOpen());assert.equal(dialog.parentNode,docBody);assert(find(dialog,n=>n.className==="ms-close"));studio.close();
 assert(app.includes('["math-studio","exam-center"].includes(currentTabName())'));
 pass("Sidebar-native routing, cancelled navigation on unsaved data, clean teardown and modal cold fallback; responsive graph labels");
 const snapshotKey="orbivyx.math-studio.v1:A",model=require("./public/math-notebook-cloud");let remote={revision:0,books:[]},requests=[];
 ctx.AbortController=global.AbortController;ctx.fetch=async(path,opts)=>{
  assert.equal(path,"/api/math-notebooks");assert.equal(opts.headers.Authorization,"Bearer synthetic-A");assert.equal(opts.cache,"no-store");requests.push(opts.method);
  if(opts.method==="PUT"){const body=JSON.parse(opts.body);if(body.revision!==remote.revision)return {status:409,ok:false,json:async()=>({error:"notebook_conflict"})};remote={revision:remote.revision+1,books:JSON.parse(JSON.stringify(body.books))};}
  return {status:200,ok:true,json:async()=>JSON.parse(JSON.stringify(remote))};
 };
 const syncTick=async()=>{const t=[...timers.entries()].find(([,v])=>v.ms===0);assert(t,"expected immediate cloud timer");timers.delete(t[0]);await t[1].fn();};
 mem.delete("orbivyx.offline.device-mode.v1");openNotebook();await syncTick();assert(remote.books.length>0&&requests.includes("PUT"));assert(dialog.querySelector("[data-ms-cloud-state]").textContent.includes("Sincronizat"));
 const cloudId="from-device-B";remote.books.push({id:cloudId,title:"Other device",courseId:"",source:"5"});remote.revision++;
 windowEvents.focus();await syncTick();assert(dialog.querySelector("[data-ms-notebook-select]").options.some(o=>o.value===cloudId));
 assert(JSON.parse(mem.get(snapshotKey)).books.some(b=>b.id===cloudId));assert(!mem.get(snapshotKey).includes("synthetic-A"));studio.close();
 const localBefore=mem.get(snapshotKey);mem.set("orbivyx.offline.device-mode.v1","off");openNotebook();await syncTick();assert(dialog.querySelector("[data-ms-notebook-select]").options.some(o=>o.value===cloudId));assert.equal(mem.get(snapshotKey),localBefore);
 newBook().onclick();button("Formule").onclick();let cloudOnly=dialog.querySelector("[data-ms-editor]");cloudOnly.value="9";cloudOnly.events.input();button("Gata").onclick();await syncTick();assert(remote.books.some(b=>b.source==="9"));assert.equal(mem.get(snapshotKey),localBefore);assert(studio.close());
 pass("Actual Math Studio cloud UI uploads, pulls another device, and supports cloud-only opt-out without local writes");
 mem.delete("orbivyx.offline.device-mode.v1");let madeNotes=[];window.OrbivyxMathSaveNote=async(data,t,id)=>{assert.equal(id,"A");assert.equal(t,"synthetic-A");madeNotes.push(data);return {id:"note-1",queued:true};};
 studio.open();clickTile("Integrală numerică");assert(result().textContent.includes("≈ 2"));assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="msubsup"));const noteSave=button("Salvează în Notițe");assert(noteSave&&!noteSave.disabled);await noteSave.onclick();assert.equal(madeNotes.length,1);assert(madeNotes[0].content.includes("∫")&&madeNotes[0].content.includes("≈ 2"));assert(noteSave.disabled);
 button("‹ Toate operațiile").onclick();clickTile("Vectori 3D");assert(result().textContent.includes("90°"));assert(find(dialog.querySelector("[data-ms-mathview]"),n=>n.tagName==="mtable"));button("‹ Toate operațiile").onclick();clickTile("Statistică");assert(result().textContent.includes("Mediană"));field(0).value="2,4,6";field(0).events.input();tick();assert(result().textContent.includes("4"));button("‹ Toate operațiile").onclick();clickTile("Conversii de unități");button("Temperatură").onclick();assert(result().textContent.includes("77 °F"));button("＋ Adaugă în caiet").onclick();assert(dialog.querySelector("[data-ms-editor]").value.includes("convert((25),C,F)"));studio.close();
 pass("New tools have natural MathView, editable controls, cloud-compatible notebook saving and explicit Notes export");
 studio.open();const sfield=dialog.querySelector("[data-ms-catalog-search]");sfield.value="vascozitate dinamica";sfield.events.input();assert(tile("Conversii de unități"));clickTile("Conversii de unități");
 let domain=dialog.querySelector("[data-ms-unit-domain]"),quantity=dialog.querySelector("[data-ms-unit-quantity]");assert(domain.value==="fluids"&&quantity.value==="dynamic_viscosity");assert(result().textContent.includes("1000 mPa·s"));
 domain.value="thermal";domain.onchange();quantity=dialog.querySelector("[data-ms-unit-quantity]");assert(quantity.options.some(o=>o.value==="heat_transfer")&&quantity.options.some(o=>o.value==="diffusivity")&&!quantity.options.some(o=>o.value==="molar_mass"));quantity.value="heat_transfer";quantity.onchange();
 const unit=i=>find(dialog,n=>n.dataset.msGuideUnit===String(i));unit(1).value="kcalphm2K";unit(1).onchange();unit(2).value="Wpm2K";unit(2).onchange();assert(result().textContent.includes("1.16222222222 W/(m²·K)"));button("⇄ Inversează unitățile").onclick();assert(result().textContent.includes("kcalₜₕ/(h·m²·K)"));
 const mini=dialog.querySelector("[data-ms-unit-search]");mini.value="cSt";mini.events.input();const match=find(dialog,n=>n.className==="ms-unit-match"&&n.textContent.includes("Vâscozitate cinematică"));assert(match);match.onclick();assert.equal(unit(1).value,"cSt");assert.equal(unit(2).value,"m2ps");assert(dialog.querySelector("[data-ms-unit-quantity]").value==="diffusivity");studio.close();
 assert(css.includes(".ms-mathview{position:sticky")&&css.includes(".ms-mobile-summary:not(:empty){position:static"));
 pass("Search-to-category, seven-domain selector, compatible unit options, swap, and sticky MathView CSS");
 state.wallet={isPro:false,proExpiresAt:null};studio.open();clickTile("Procent din valoare");assert(!field(0).readOnly&&button("Salvează în Notițe")&&!button("＋ Adaugă în caiet"));field(0).value="300";field(0).events.input();tick();assert(result().textContent.includes("45"));await button("Salvează în Notițe").onclick();assert(madeNotes.at(-1).content.includes("45"));studio.close();
 studio.open({offline:true});clickTile("Legea lui Ohm");assert(!field(0).readOnly&&!button("Salvează în Notițe"));field(0).value="24";field(0).events.input();tick();assert(result().textContent.includes("4 A"));studio.close();
 pass("Free users can edit, export Notes while signed in, and calculate cold offline without Pass");
 state.wallet={isPro:false,proExpiresAt:null,balance:20000};studio.open();dialog.querySelector("[data-ms-hub-notebook]").onclick();assert.equal(payOpen,1);
 assert(!studio.activePass(state.wallet));const session=payAdapter.session();payAdapter.onWallet({active:true,expiresAt:new Date(Date.now()+180*86400000).toISOString(),balance:11000},session);
 assert(studio.realPass(state.wallet)&&studio.activePass(state.wallet));assert.equal(state.wallet.isPro,false);assert.equal(state.wallet.balance,11000);
 payAdapter.openNotebook();assert(!newBook().disabled);studio.close();
 pass("Actual Math Studio banner opens Pass checkout; activation unlocks Magic Notebook without changing legacy Pro");
}
(async()=>{engine();await ui();console.log("ALL MATH STUDIO TESTS PASSED ("+count+")");})().catch(e=>{console.error(e);process.exitCode=1;});
