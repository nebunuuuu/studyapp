"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{SP_PACKAGES}=require("./shop-catalog");
const wait=()=>new Promise(r=>setImmediate(r));
class Dialog{
 constructor(){this.open=false;this.innerHTML="";this.events={};}
 setAttribute(){}addEventListener(k,f){this.events[k]=f;}showModal(){this.open=true;}close(){this.open=false;}replaceChildren(){this.innerHTML="";}
}
(async()=>{
 const store=new Map(),sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const state={user:{id:"A"},wallet:{balance:100},spPackages:SP_PACKAGES.map(p=>({...p,simulationEnabled:true}))};
 let dialog,credits=100,seq=0,lose=true,calls=[],spend=0,updates=0,receipts=new Map();
 const window={currentLang:"ro"},document={body:{append:node=>{dialog=node;}},createElement:()=>new Dialog()};
 const ctx={window,document,state,token:"A",sessionStorage,crypto:{randomUUID:()=>("request-"+(++seq)).padEnd(20,"x")},AbortController,setTimeout:(...a)=>{const t=setTimeout(...a);t.unref();return t;},clearTimeout,showToast(){},updateWalletPill(){updates++;},renderShopPackages(){},loadStudyPointsHistory(){},api:async(m,p,b)=>{
  calls.push(copy(b));if(!receipts.has(b.requestId)){const pkg=SP_PACKAGES.find(x=>x.id===b.packageId);credits+=pkg.sp;spend++;receipts.set(b.requestId,{simulated:true,balance:credits,gained:pkg.sp,package:pkg,chargedBani:0});if(lose){lose=false;throw Error("lost");}}
  return copy(receipts.get(b.requestId));
 }};
 function copy(x){return structuredClone(x);}
 vm.runInNewContext(fs.readFileSync("public/orbit-market-purchase.js","utf8"),ctx);
 const ui=window.OrbivyxMarketPurchase,click=act=>dialog.events.click({target:{closest:()=>({dataset:{marketPurchase:act},disabled:false})}});
 ui.open("op-1500");assert(dialog.open);assert(dialog.innerHTML.includes("9,99 lei"));assert(dialog.innerHTML.includes("0,00 lei"));assert.equal(calls.length,0);assert(dialog.innerHTML.includes("Confirmă simularea"));
 click("confirm");await wait();assert.equal(credits,1600);assert.equal(spend,1);assert.equal(state.wallet.balance,100);assert(dialog.innerHTML.includes("Reîncearcă aceeași simulare"));assert(store.size);
 const request=calls[0].requestId;click("close");assert(!dialog.open);
 // Reopen even on a different package, retry the same unconfirmed receipt.
 ui.open("op-8000");assert(dialog.innerHTML.includes("simularea anterioară"));assert(dialog.innerHTML.includes("9,99 lei"));click("confirm");await wait();assert.equal(calls.at(-1).requestId,request);assert.equal(spend,1);assert.equal(state.wallet.balance,1600);assert.equal(store.size,0);assert.equal(updates,1);assert(dialog.innerHTML.includes("0 lei încasați"));click("close");assert(!dialog.open);
 console.log("PASS: explicit confirmation, RON price and zero charge, durable replay after lost response and no duplicate points");
 ui.open("op-500");assert(dialog.open);click("close");assert.equal(spend,1);
 state.spPackages[0].simulationEnabled=false;ui.open("op-500");assert(!dialog.open);
 state.user={id:"B"};ctx.token="B";state.wallet.balance=0;ui.open("op-1500");assert(dialog.open);assert(!dialog.innerHTML.includes("Reîncearcă aceeași simulare"));ui.guardLogout(true);assert(!dialog.open);
 console.log("PASS: cancel has no credit, disabled simulation unavailable, owner isolation and logout close");
 console.log("ALL MARKET PURCHASE UI TESTS PASSED (2)");
})().catch(e=>{console.error(e);process.exitCode=1;});
