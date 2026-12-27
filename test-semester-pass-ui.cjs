"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{PLAN}=require("./semester-pass-store");
class N{
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this._text="";this.className="";this.disabled=false;this.open=false;this.events={};}
 set textContent(v){this._text=String(v);this.children=[];}get textContent(){return this._text+this.children.map(n=>n.textContent).join("");}
 append(...n){this.children.push(...n);}replaceChildren(...n){this._text="";this.children=n;}setAttribute(k,v){this.attributes[k]=String(v);}
 showModal(){this.open=true;}close(){this.open=false;}addEventListener(k,f){this.events[k]=f;}
}
const body=new N("body"),document={body,createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t)};
function find(n,fn){if(fn(n))return n;for(const c of n.children){const found=find(c,fn);if(found)return found;}return null;}
const wait=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const ctx={document,AbortController,setTimeout,clearTimeout,Intl,Date};vm.runInNewContext(fs.readFileSync(require.resolve("./public/semester-pass-ui.js"),"utf8"),ctx);
 const session={account:"A",token:"test"},calls=[],walletUpdates=[];let balance=20000,active=false,expiresAt=null,enabled=true,lost=true,seq=0,openedNotebook=0;const receipts=new Map();
 const ui=ctx.OrbivyxSemesterPassUI.create({lang:()=>"ro",session:()=>session,current:s=>s===session,
 request:async(m,p,b)=>{calls.push({m,p,b});if(m==="GET")return {plan:PLAN,balance,active,expiresAt,legacyProActive:true,simulationEnabled:enabled};
  const prev=receipts.get(b.requestId);if(prev)return prev;
  const cost=b.method==="orbit_points"?PLAN.orbitPoints:0;balance-=cost;active=true;expiresAt=new Date((expiresAt?Date.parse(expiresAt):Date.now())+180*86400000).toISOString();
  const r={plan:PLAN,balance,active,expiresAt,method:b.method,pointsSpent:cost,simulationEnabled:enabled};receipts.set(b.requestId,r);
  if(lost){lost=false;throw Error("network lost");}return r;
 },idFactory:()=>("request-"+(++seq)).padEnd(16,"x"),onWallet:r=>walletUpdates.push(r),openNotebook:()=>{openedNotebook++;}});
 const dialog=body.children[0],button=text=>find(dialog,n=>n.tagName==="button"&&n.textContent===text),method=id=>find(dialog,n=>n.dataset.spPayMethod===id);
 ui.open();await wait();assert(dialog.open);assert(dialog.textContent.includes("19,99 lei")&&dialog.textContent.includes("9.000 OP")&&dialog.textContent.includes("Pro preview activ"));
 method("orbit_points").onclick();button("Activează Semester Pass").onclick();assert.equal(calls.filter(c=>c.m==="POST").length,0);assert(dialog.textContent.includes("se scad din balanța de test"));
 button("Confirmă simularea").onclick();await wait();assert.equal(balance,11000);assert(dialog.textContent.includes("Nu am putut confirma"));const first=calls.find(c=>c.m==="POST").b.requestId;
 button("Reîncearcă aceeași simulare").onclick();await wait();assert.equal(balance,11000);assert.equal(calls.filter(c=>c.m==="POST").at(-1).b.requestId,first);assert(dialog.textContent.includes("Bine ai venit"));assert(dialog.textContent.includes("9.000"));button("Deschide Magic Notebook").onclick();assert.equal(openedNotebook,1);assert(!dialog.open);
 console.log("PASS: explicit method selection, confirmation, lost-response retry, no duplicate simulated debit, success state");
 ui.open();await wait();method("demo_ron").onclick();button("Prelungește Pass").onclick();button("Confirmă simularea").onclick();await wait();assert.equal(balance,11000);assert(dialog.textContent.includes("0 lei încasați"));ui.close();
 enabled=false;ui.open();await wait();assert(dialog.textContent.includes("Simularea este dezactivată"));assert(button("Prelungește Pass").disabled);ui.close();
 console.log("PASS: simulated RON no real charge; server-disabled simulation has no activation action");
 console.log("ALL SEMESTER PASS UI TESTS PASSED (2)");
})().catch(e=>{console.error(e);process.exitCode=1;});
