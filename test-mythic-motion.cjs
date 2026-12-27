"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),M=require("./public/mythic-motion"),{SHOP_CATALOG}=require("./shop-catalog");
const themes=Object.keys(M.TYPES);let count=0;const pass=t=>{console.log("PASS: "+t);count++;};
function fakeCtx(){
 const ops=[];const gradient=()=>({addColorStop:(...a)=>ops.push(["stop",...a])});
 const base={globalAlpha:1,createLinearGradient:(...a)=>{ops.push(["linear",...a]);return gradient();},createRadialGradient:(...a)=>{ops.push(["radial",...a]);return gradient();},ops};
 return new Proxy(base,{get:(o,k)=>k in o?o[k]:(...a)=>ops.push([k,...a]),set:(o,k,v)=>{o[k]=v;return true;}});
}
function environment(){
 let next=0,now=0,featureKind="home",reduced=false,badCanvas=false,queued=new Map(),events=new Map(),winEvents=new Map(),observers=[],canvases=[];
 const root={dataset:{visualPerformance:"full",theme:"dark"},removeAttribute:k=>delete root.dataset[k.replace(/^data-/,"").replace(/-([a-z])/g,(_,x)=>x.toUpperCase())]};
 class Node{
  constructor(name,w,h){this.name=name;this.w=w;this.h=h;this.children=[];this.attrs={};this.parentElement=null;}
  prepend(n){this.children.unshift(n);n.parentElement=this;}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.parentElement=null;}
  getBoundingClientRect(){const p=this.parentElement;return {width:p?.w||this.w,height:p?.h||this.h};}
  setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}
 }
 const host=new Node("content",390,844),home=new Node("home",390,152),exam=new Node("exam",390,165),math=new Node("math",390,140);
 const doc={documentElement:root,hidden:false,getElementById:id=>id==="swipe-area"?host:null,
  querySelector:q=>q.includes("#tab-"+featureKind+".active")?({home,exam,"exam-center":exam,"math-studio":math}[featureKind]||null):null,
  createElement:()=>{const n=new Node("canvas",0,0);n.ctx=fakeCtx();n.getContext=()=>badCanvas?null:n.ctx;canvases.push(n);return n;},
  addEventListener:(k,fn)=>events.set(k,fn),removeEventListener:(k,fn)=>{if(events.get(k)===fn)events.delete(k);}
 };
 // use actual selector tokens for tabs
 featureKind="home";
 class Observer{constructor(fn){this.fn=fn;this.stopped=false;observers.push(this);}observe(){}unobserve(){}disconnect(){this.stopped=true;}}
 const win={devicePixelRatio:3,matchMedia:()=>({matches:reduced}),requestAnimationFrame:fn=>{const id=++next;queued.set(id,fn);return id;},cancelAnimationFrame:id=>queued.delete(id),MutationObserver:Observer,ResizeObserver:Observer,addEventListener:(k,fn)=>winEvents.set(k,fn),removeEventListener:(k,fn)=>{if(winEvents.get(k)===fn)winEvents.delete(k);}};
 const step=()=>{now+=17;const old=[...queued.values()];queued.clear();old.forEach(fn=>fn(now));};
 return {win,doc,root,events,winEvents,observers,canvases,host,home,exam,math,queued,step,setKind:k=>featureKind=k,setReduced:v=>reduced=v,setBad:v=>badCanvas=v,change:()=>observers.filter(o=>!o.stopped).forEach(o=>o.fn())};
}
(()=>{
 // Four different drawing signatures, deterministic particles and non-identical time-dependent frames.
 const signatures=[];
 for(const id of themes){
  const type=M.TYPES[id],p=M.particles(type,true);assert(p.length>=50);assert.deepEqual(p,M.particles(type,true));
  const a=fakeCtx(),b=fakeCtx(),bg=fakeCtx();
  M.render(a,id,390,152,1,true,"dark",p);M.render(b,id,390,152,3,true,"dark",p);M.render(bg,id,390,844,3,false,"light",M.particles(type));
  assert(a.ops.length>500);assert(bg.ops.length>500);assert.notDeepEqual(a.ops,b.ops);
  signatures.push(JSON.stringify(a.ops.slice(0,100)));
 }
 assert.equal(new Set(signatures).size,4);
 pass("Four distinct moving scenes, >=50 hero particles, deterministic time variation and light-mode background");
 const env=environment(),fx=M.create(env.win,env.doc);
 env.root.dataset.visualPerformance="eco";fx.apply(themes[0]);assert.equal(fx.state().canvases,0);assert.equal(env.queued.size,0);
 env.root.dataset.visualPerformance="full";env.setReduced(true);fx.apply(themes[0]);assert.equal(fx.state().canvases,0);env.setReduced(false);
 fx.apply(themes[0]);assert.equal(fx.state().canvases,2);assert.equal(env.queued.size,1);assert.equal(env.root.dataset.mythicMotion,"on");assert.equal(env.home.attrs["data-mythic-feature"],"on");
 env.step();env.step();assert(env.canvases[0].ctx.ops.some(x=>x[0]==="clearRect"));assert.equal(env.queued.size,1);assert(env.canvases[0].width<=Math.ceil(390*2.5));
 const prev=env.canvases.length;fx.apply(themes[0]);assert.equal(env.canvases.length,prev);assert.equal(env.queued.size,1);
 env.setKind("exam-center");env.change();assert.equal(env.home.children.length,0);assert.equal(env.home.attrs["data-mythic-feature"],undefined);assert.equal(env.exam.children.length,1);assert.equal(fx.state().canvases,2);
 env.doc.hidden=true;env.events.get("visibilitychange")();assert.equal(env.queued.size,0);env.doc.hidden=false;env.events.get("visibilitychange")();assert.equal(env.queued.size,1);
 fx.apply(themes[1]);assert.equal(env.host.children.length,1);assert.equal(env.queued.size,1);assert.equal(fx.state().theme,themes[1]);assert(env.observers.some(x=>x.stopped));
 env.root.dataset.visualPerformance="eco";fx.apply(themes[1]);assert.equal(fx.state().canvases,0);assert.equal(env.queued.size,0);assert.equal(env.host.children.length,0);assert.equal(env.exam.children.length,0);assert.equal(env.root.dataset.mythicMotion,undefined);assert(!env.events.has("visibilitychange"));assert(!env.winEvents.has("resize"));
 env.root.dataset.visualPerformance="full";env.setBad(true);fx.apply(themes[2]);assert.equal(fx.state().canvases,0);assert.equal(env.queued.size,0);assert.equal(env.root.dataset.mythicMotion,undefined);env.setBad(false);fx.apply(themes[2]);fx.stop();assert.equal(env.queued.size,0);assert.equal(env.host.children.length,0);
 pass("One RAF, maximum two canvases, responsive DPR, live tab changes, hidden-page pause, Eco/reduced-motion, failed-canvas fallback and complete cleanup");
 const html=fs.readFileSync("public/index.html","utf8"),sw=fs.readFileSync("public/sw.js","utf8"),css=fs.readFileSync("public/mythic-motion.css","utf8");
 for(const asset of ["mythic-motion.js","mythic-motion.css"]){assert(html.includes(asset+"?v=market-35.2.1"));assert(sw.includes(asset+"?v=market-35.2.1"));}
 assert(html.indexOf("mythic-motion.js")<html.indexOf("themes.js"));
 assert(css.includes('data-visual-performance="eco"] :is(.mythic-motion-bg,.mythic-motion-feature){display:none!important}'));assert(css.includes("prefers-reduced-motion"));assert(css.includes("pointer-events:none"));assert(css.includes("mythic-control-flow"));
 const calls=[],root={dataset:{theme:"dark",visualPerformance:"full"},style:{setProperty(){},removeProperty(){}},removeAttribute:k=>delete root.dataset[k.replace(/^data-/,"").replace(/-([a-z])/g,(_,x)=>x.toUpperCase())],classList:{toggle(){}}},events={};
 const ctx={window:{OrbivyxMythicMotion:{apply:id=>calls.push("apply:"+id),stop:()=>calls.push("stop")}},document:{documentElement:root,querySelector:()=>null,addEventListener:(k,f)=>events[k]=f}};
 vm.runInNewContext(fs.readFileSync("public/themes.js","utf8"),ctx);
 const engine=ctx.window.OrbivyxThemes,i=SHOP_CATALOG.find(x=>x.id===themes[0]);
 engine.apply(i);assert.deepEqual(calls,["stop","apply:"+i.id]);root.dataset.visualPerformance="eco";events["orbivyx-visual-change"]();assert.deepEqual(calls.slice(-2),["stop","apply:"+i.id]);engine.apply(SHOP_CATALOG.find(x=>x.id==="theme-sunset"));assert.equal(calls.at(-1),"stop");engine.reset();assert.equal(calls.at(-1),"stop");
 pass("Native theme-engine activation/reset, SW precache, animated chrome and fail-closed CSS for Eco");
 console.log("ALL MYTHIC MOTION TESTS PASSED ("+count+")");
})()
