"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=name=>fs.readFileSync(path.join(__dirname,"public",name),"utf8").replace(/^\uFEFF/,"").replace(/\r\n/g,"\n");
const app=read("app.js");let passed=0;
function pass(label){passed++;console.log("PASS: "+label);}
function fragment(a,b){
  const start=app.indexOf(a),end=app.indexOf(b,start+a.length);
  assert.ok(start>=0&&end>start,"Missing anchor: "+a);
  return app.slice(start,end);
}

function visualTests(){
  const nodes={},events=[],storage=new Map(),media={touch:{matches:true},reduced:{matches:false}};
  for(const entry of Object.values(media))entry.addEventListener=(_type,fn)=>entry.change=fn;
  const select={options:[{},{},{}],value:"",addEventListener:(_type,fn)=>select.change=fn};
  nodes["orbivyx-visual-effects"]=select;
  nodes["orbivyx-visual-label"]={};
  nodes["orbivyx-visual-hint"]={};
  const root={dataset:{},lang:"ro"};
  const doc={documentElement:root,getElementById:id=>nodes[id],dispatchEvent:e=>events.push(e.type),
    getAnimations:()=>[{playState:"running",effect:{getTiming:()=>({iterations:Infinity})}},{playState:"paused"}],
    getElementsByTagName:()=>Array(12)};
  const window={matchMedia:q=>q.includes("reduced-motion")?media.reduced:media.touch,location:{origin:"https://orbivyx.example"}};
  const ctx={document:doc,window,navigator:{deviceMemory:8},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    MutationObserver:class{observe(){}},CustomEvent:class{constructor(type){this.type=type;}},
    URL,performance:{getEntriesByType:()=>[{name:"https://orbivyx.example/api/wallet/packages"},{name:"https://orbivyx.example/auth/me?private=secret"},{name:"https://example.net/opencv.js"}]},
    console:{table(){}}
  };
  vm.runInNewContext(read("performance-mode.js"),ctx);
  assert.equal(root.dataset.visualPerformance,"eco");
  assert.equal(select.value,"auto");
  assert.equal(events.length,1);
  select.value="full";select.change();
  assert.equal(root.dataset.visualPerformance,"full");
  assert.equal(storage.get("orbivyx_visual_effects"),"full");
  media.reduced.matches=true;media.reduced.change();assert.equal(root.dataset.visualPerformance,"eco");
  media.reduced.matches=false;media.reduced.change();assert.equal(root.dataset.visualPerformance,"full");
  select.value="auto";select.change();assert.equal(root.dataset.visualPerformance,"eco");
  media.touch.matches=false;media.touch.change();assert.equal(root.dataset.visualPerformance,"full");
  pass("Automatic, Full and Economy work; OS reduced-motion takes precedence");
  const count=events.length;media.touch.change();assert.equal(events.length,count);
  const stats=window.OrbivyxPerformance.snapshot();
  assert.equal(stats.domNodes,12);assert.equal(stats.runningInfiniteAnimations,1);
  assert.equal(stats.apiRequests,2);assert.equal(stats.shopOfferRequests,1);
  assert.equal(stats.optionalLibraryRequests,1);assert.ok(!JSON.stringify(stats).includes("secret"));
  pass("Performance snapshot records aggregate measurements without credentials or URLs");
  const css=read("performance-mode.css");
  assert.match(css,/data-visual-performance="eco"/);
  assert.match(css,/\.genesis-star/);assert.match(css,/\.crown-dust/);
  assert.match(css,/backdrop-filter:none!important/);
  assert.doesNotMatch(css,/animation\s*:\s*none!important[^}]*home-attendance-loading-dot/);
  pass("Economy targets decorative animations and expensive blur, not the attendance loader");
}

function themeTests(){
  const listeners={};
  function el(tag){
    const node={tag,children:[],dataset:{},className:"",style:{values:{},setProperty(k,v){this.values[k]=v;},removeProperty(k){delete this.values[k];}},
      classList:{toggle(){}},setAttribute(k,v){if(k==="class")this.className=v;else this[k]=v;},
      removeAttribute(k){if(k==="data-cosmetic-theme")delete this.dataset.cosmeticTheme;else if(k==="data-theme-rarity")delete this.dataset.themeRarity;},
      appendChild(c){if(c.tag==="fragment"){for(const child of c.children)this.appendChild(child);}else{this.children.push(c);c.parent=this;}},
      prepend(c){this.children.unshift(c);c.parent=this;},
      remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;},
      querySelector(selector){for(const c of this.children){if(selector.startsWith(".")&&c.className.split(" ").includes(selector.slice(1)))return c;const sub=c.querySelector(selector);if(sub)return sub;}return null;}
    };
    return node;
  }
  const root=el("html"),container=el("main"),hero=el("div");container.appendChild(hero);
  root.dataset.visualPerformance="eco";
  const document={documentElement:root,hidden:false,
    getElementById:id=>id==="swipe-area"?container:null,
    createElement:el,createDocumentFragment:()=>el("fragment"),createElementNS:(_ns,tag)=>el(tag),
    querySelector:s=>s==="#tab-home .hero-card"?hero:container.querySelector(s),addEventListener:(k,fn)=>listeners[k]=fn};
  const window={matchMedia:()=>({matches:true})};
  vm.runInNewContext(read("themes.js"),{window,document,Math});
  const engine=window.OrbivyxThemes,item={type:"theme",id:"theme-genesis",rarity:"legendary",colors:{primary:"#112233",accent:"#445566"}};
  engine.apply(item);
  assert.equal(container.querySelector(".genesis-starfield").children.length,16);
  assert.equal(root.style.values["--primary"],"#112233");
  const old=container.querySelector(".genesis-starfield");engine.apply(item);
  assert.equal(container.querySelector(".genesis-starfield"),old);
  root.dataset.visualPerformance="full";listeners["orbivyx-visual-change"]();
  assert.equal(container.querySelector(".genesis-starfield").children.length,45);
  assert.equal(root.style.values["--primary"],"#112233");
  root.dataset.visualPerformance="eco";listeners["orbivyx-visual-change"]();
  engine.apply({...item,id:"theme-celestial-crown"});
  assert.equal(container.querySelector(".crown-particles").children.length,12);
  assert.equal(container.querySelector(".genesis-starfield"),null);
  engine.apply({...item,id:"theme-cyber-protocol"});
  assert.equal(container.querySelector(".cyber-circuit-layer").children.length,4);
  engine.reset();
  assert.equal(container.querySelector(".cyber-circuit-layer"),null);
  assert.equal(root.dataset.cosmeticTheme,undefined);
  pass("Economy creates fewer particles/paths; Full restores the theme and colors");
}

function domTests(){
  let writes=0,active="tab-home";
  const calls=[];
  const ctx=vm.createContext({state:{user:{id:"u"}},document:{querySelector:()=>({id:active})},
    renderHome:()=>calls.push("home"),renderNotes:()=>calls.push("notes"),renderCourses:()=>calls.push("courses"),renderTasks:()=>calls.push("tasks"),
    renderSchedule:()=>calls.push("schedule"),renderGradesTab:()=>calls.push("grades"),renderSummaryTab:()=>calls.push("summary")});
  vm.runInContext(fragment("function renderAll()","const params = new URLSearchParams"),ctx);
  vm.runInContext("renderAll()",ctx);assert.deepEqual(calls,["home"]);
  for(const tab of ["notes","courses","tasks","schedule","grades","summary","utilities"]){active="tab-"+tab;vm.runInContext("renderAll()",ctx);}
  assert.deepEqual(calls,["home","notes","courses","tasks","schedule","grades","summary"]);
  ctx.state.user=null;vm.runInContext("renderAll()",ctx);assert.equal(calls.length,7);
  assert.match(fragment("function switchTab(name)","/* ================= SWIPE GESTURES"),/renderNotes\(\)/);
  pass("Global updates render one active panel; Utilities and logout do no hidden rendering");
  const ctx2=vm.createContext({});
  vm.runInContext(fragment("const homeMarkup = new WeakMap();","function renderHomeFocusCard()"),ctx2);
  const node={firstChild:null,lastChild:null,childNodes:[],set innerHTML(value){writes++;this.firstChild=this.lastChild={value};this.childNodes=[this.firstChild];}};
  ctx2.node=node;ctx2.markup="one";
  assert.equal(vm.runInContext("updateHomeMarkup(node,markup)",ctx2),true);
  assert.equal(vm.runInContext("updateHomeMarkup(node,markup)",ctx2),false);assert.equal(writes,1);
  node.innerHTML="external";
  assert.equal(vm.runInContext("updateHomeMarkup(node,markup)",ctx2),true);
  ctx2.markup="new";assert.equal(vm.runInContext("updateHomeMarkup(node,markup)",ctx2),true);
  assert.equal(writes,4);
  pass("Unchanged Home content preserves DOM identity; external replacement and new data refresh it");
  const home=fragment("function renderHome()","/* ================= GRADES");
  assert.doesNotMatch(home,/renderHomeSchedulePreview\(\)|renderCoursesCarousel\(\)/);
  assert.match(home,/renderHomeContextual\(\)/);
  assert.match(fragment("function renderNotes(selectId)","function renderNotesListOnly"),/!state\.notes\.some\(note => note\.id === activeNoteId\)/);
  pass("Home no longer builds obsolete duplicate lists; note selection validates current account data");
}

function n(initial=[]){
  const set=new Set(initial);
  return {textContent:"",innerHTML:"",classList:{contains:x=>set.has(x),toggle(x,v){if(v)set.add(x);else set.delete(x);}},replaceChildren(){this.innerHTML="";},addEventListener(){}};
}

async function offerTests(){
  const ids={
    "modal-overlay":n(),"modal-shop":n(),"shop-panel-items":n(),"shop-panel-collection":n(["hidden"]),
    "shop-panel-packages":n(["hidden"]),"shop-offers-status":n(["hidden"]),"shop-offers-retry":n(["hidden"]),
    "shop-offers-message":n(),"shop-packages-grid":n(),"shop-pro-plans-grid":n()
  };
  let now=1000000,packageRenders=0,planRenders=0;
  let jobs=[];
  const ctx=vm.createContext({
    state:{user:{id:"a"},wallet:{},spPackages:[],proPlans:[]},token:"a",
    document:{getElementById:id=>ids[id]},window:{currentLang:"ro"},Date:{now:()=>now},
    api:(method,url)=>new Promise((resolve,reject)=>jobs.push({method,url,resolve,reject})),
    renderShopPackages:()=>packageRenders++,renderProPlans:()=>planRenders++
  });
  vm.runInContext(fragment("function shopPanelVisible(target)","function openShop(target)"),ctx);
  const load=()=>vm.runInContext("loadShopOffers()",ctx);
  await load();assert.equal(jobs.length,0);
  const bootstrap=fragment("  const [\n    courses,","  loginScreen.classList.add");
  assert.doesNotMatch(bootstrap,/wallet\/packages|wallet\/pro-plans/);
  assert.match(bootstrap,/shop\/catalog/);
  pass("Post-login bootstrap skips the two shop offer routes; active theme catalog stays available");
  ids["shop-panel-items"].classList.toggle("hidden",true);ids["shop-panel-packages"].classList.toggle("hidden",false);
  let p=load();assert.equal(load(),p);assert.equal(jobs.length,2);
  jobs[0].resolve([{id:"package"}]);jobs[1].resolve([{id:"pro"}]);assert.equal(await p,true);
  assert.equal(packageRenders,1);assert.equal(planRenders,1);
  assert.equal(ctx.state.spPackages[0].id,"package");
  await load();assert.equal(jobs.length,2);assert.equal(packageRenders,2);
  pass("Visible package panel loads both offers once and reuses them within TTL");
  now+=300001;p=load();assert.equal(jobs.length,4);jobs[2].reject(new Error("network"));jobs[3].resolve([]);assert.equal(await p,false);
  assert.equal(ids["shop-offers-retry"].classList.contains("hidden"),false);
  p=load();assert.equal(jobs.length,6);jobs[4].resolve([]);jobs[5].resolve([]);await p;
  assert.equal(ids["shop-offers-status"].classList.contains("hidden"),true);
  pass("Expired offers refresh; failed requests can be retried");
  now+=300001;p=load();ctx.token="b";ctx.state.user={id:"b"};ctx.state.spPackages=[];ctx.state.proPlans=[];
  jobs[6].resolve([{id:"old"}]);jobs[7].resolve([{id:"old"}]);assert.equal(await p,false);assert.equal(ctx.state.spPackages.length,0);
  p=load();jobs[8].resolve([{id:"new"}]);jobs[9].resolve([]);await p;
  assert.equal(ctx.state.spPackages[0].id,"new");
  pass("Offers cannot cross sessions, even when an old request finishes late");
  assert.match(fragment("function renderShopItems()","SHOP — COSMETIC DESCRIPTIONS"),/if \(!shopPanelVisible\("items"\)\) return;/);
  assert.match(fragment("function openModal(id)","UTILITARE"),/disconnectShopArtwork\(\)/);
  pass("Shop renders only the selected panel and releases artwork observer on close");
}

async function historyTests(){
  const list=n();let visible=false,jobs=[],timers=new Set(),timerSeq=0;
  const ctx=vm.createContext({state:{user:{id:"u"}},token:"a",shopPanelVisible:()=>visible,
    document:{getElementById:()=>list},AbortController,window:{currentLang:"ro"},
    t:k=>k,escapeHtml:v=>String(v),getStudyPointsTransactionDescription:t=>t.description,
    setTimeout:()=>{timers.add(++timerSeq);return timerSeq;},clearTimeout:id=>timers.delete(id),
    api:(_m,_p,_body,_form,signal)=>new Promise((resolve,reject)=>{jobs.push({resolve,reject,signal});signal.addEventListener("abort",()=>reject(new Error("aborted")),{once:true});})
  });
  vm.runInContext(fragment("let shopHistoryRequest = null;","/* ================= TABS"),ctx);
  const load=force=>vm.runInContext("loadStudyPointsHistory("+!!force+")",ctx);
  await load();assert.equal(jobs.length,0);
  visible=true;let p=load();assert.equal(load(),p);assert.equal(jobs.length,1);
  let newer=load(true);assert.equal(jobs[0].signal.aborted,true);assert.equal(jobs.length,2);
  await p;
  jobs[1].resolve({transactions:[]});await newer;
  assert.match(list.innerHTML,/shop_history_empty/);assert.equal(timers.size,0);
  pass("History waits for Packages, shares pending request, cancels outdated fetch and clears timers");
  p=load();ctx.token="b";ctx.state.user={id:"b"};list.innerHTML="new user";
  jobs[2].resolve({transactions:[{description:"OLD",created_at:new Date().toISOString()}]});await p;
  assert.equal(list.innerHTML,"new user");assert.equal(timers.size,0);
  pass("Old history response is ignored after account switch");
}
(async()=>{visualTests();themeTests();domTests();await offerTests();await historyTests();console.log("ALL PERFORMANCE FINAL TESTS PASSED ("+passed+")");})().catch(err=>{console.error(err);process.exitCode=1;});
