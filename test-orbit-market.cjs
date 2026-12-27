"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{SP_PACKAGES,SHOP_CATALOG,RARITIES,PRO_PLANS}=require("./shop-catalog"),{PLAN,simulationEnabled}=require("./semester-pass-store"),{createOrbitPointsStore}=require("./orbit-points-store");
const copy=v=>structuredClone(v);let count=0;const pass=t=>{console.log("PASS: "+t);count++;};
(async()=>{
 assert.deepEqual(SP_PACKAGES.map(p=>[p.sp,p.priceBani]),[[500,499],[1500,999],[3500,1999],[8000,3999]]);
 assert(SP_PACKAGES.every(p=>p.currency==="RON"&&Number.isInteger(p.priceBani)));
 assert(SP_PACKAGES.every((p,i)=>!i||p.sp/p.priceBani>SP_PACKAGES[i-1].sp/SP_PACKAGES[i-1].priceBani));
 assert(PLAN.priceBani===1999&&PLAN.orbitPoints===9000);assert(SP_PACKAGES.at(-1).sp<PLAN.orbitPoints);
 assert.equal(RARITIES.mythic.color,"#e45372");assert.equal(SHOP_CATALOG.filter(i=>i.passIncluded).length,4);
 assert(!simulationEnabled({NODE_ENV:"production",ORBIVYX_SEMESTER_PASS_SIMULATION:"1",ORBIVYX_SEMESTER_PASS_DEV_HOST:"dev.test",DATABASE_URL:"postgres://u:p@dev.test/db"}));
 pass("Four sensible integer-bani price tiers, improving OP/RON, unchanged Semester Pass and paid rarity");
 let user={id:"A",sp_balance:1000,is_pro:false},ledger=[],allowed=false,lock=Promise.resolve(),fail=false,other={id:"B",sp_balance:20};
 async function transaction(id,fn){
  const before=lock;let release;lock=new Promise(r=>release=r);await before;
  const u=id==="A"?user:id==="B"?other:null;if(!u){release();return {error:"unknown"};}
  const cp=copy({user,other,ledger});const query=async(sql,[owner,ref])=>({rows:ledger.filter(x=>x.user_id===owner&&x.reference_id===ref)});
  try{const r=await fn({query},u);if(r?.error)({user,other,ledger}=cp);return r;}
  catch(e){({user,other,ledger}=cp);throw e;}finally{release();}
 }
 const update=async(id,p)=>Object.assign(id==="A"?user:other,p);
 const log=async(id,amount,after,type,description,referenceId)=>{if(fail)throw Error("ledger");ledger.push({user_id:id,amount,balance_after:after,type,description,reference_id:referenceId});};
 const store=createOrbitPointsStore({withWalletTransaction:transaction,updateUserPg:update,addStudyPointsTransactionPg:log,enabled:()=>allowed});
 const body={packageId:"op-1500",requestId:"req-abcdefghijkl"};
 assert.equal((await store.purchase("A",body)).status,403);assert.equal(user.sp_balance,1000);assert(!store.offers()[0].simulationEnabled);
 allowed=true;assert(store.offers()[0].simulationEnabled);
 assert.equal((await store.purchase("A",{...body,priceBani:1})).status,400);assert.equal((await store.purchase("A",{packageId:"op-1500"})).status,400);
 const [first,again]=await Promise.all([store.purchase("A",body),store.purchase("A",body)]);
 assert.equal(first.data.chargedBani,0);assert(first.data.simulated);assert(again.data.replayed);assert.equal(user.sp_balance,2500);assert.equal(ledger.length,1);
 assert.equal((await store.purchase("A",{...body,packageId:"op-8000"})).status,409);
 const b=await store.purchase("B",body);assert.equal(b.data.balance,1520);assert.equal(user.sp_balance,2500);assert.equal(ledger.length,2);
 fail=true;await assert.rejects(store.purchase("A",{packageId:"op-500",requestId:"req-abcdefghijkl2"}));assert.equal(user.sp_balance,2500);assert.equal(ledger.length,2);fail=false;
 user.sp_balance=1999999999;assert.equal((await store.purchase("A",{packageId:"op-500",requestId:"req-abcdefghijkl3"})).status,409);
 pass("Guarded development credits, server-defined price, same request atomic replay, account isolation, rollback and balance ceiling");
 user.sp_balance=3000;
 const source=fs.readFileSync("db.js","utf8"),a=source.indexOf("async function activateProPg"),z=source.indexOf("\nasync function ",a+10);
 const ctx=vm.createContext({require,Date,withWalletTransaction:transaction,getProPlans:()=>PRO_PLANS,updateUserPg:update,addStudyPointsTransactionPg:log});vm.runInContext(source.slice(a,z),ctx);
 assert.equal((await ctx.activateProPg("A","pro-day",undefined)).error,"invalid_purchase");
 const r=await ctx.activateProPg("A","pro-day","pro-abcdefghijkl");assert.equal(r.balance,2900);assert(r.isPro);const expiry=r.proExpiresAt;
 const replay=await ctx.activateProPg("A","pro-day","pro-abcdefghijkl");assert(replay.replayed);assert.equal(replay.balance,2900);assert.equal(replay.proExpiresAt,expiry);
 assert.equal((await ctx.activateProPg("A","pro-week","pro-abcdefghijkl")).error,"request_conflict");
 pass("Short Pro plans keep prices, require an idempotency key and cannot charge or extend twice");
 const html=fs.readFileSync("public/index.html","utf8"),css=fs.readFileSync("public/orbit-market.css","utf8"),sw=fs.readFileSync("public/sw.js","utf8"),app=fs.readFileSync("public/app.js","utf8"),api=fs.readFileSync("api.js","utf8");
 assert(html.indexOf("market-close")<html.indexOf('id="shop-scroll"'));assert(html.indexOf('id="shop-balance-value"')<html.indexOf('id="shop-scroll"'));assert(css.includes("height:100dvh"));assert(css.includes(".market-scroll{grid-row:2;min-height:0"));assert(css.includes("grid-template-rows:auto minmax(0,1fr)"));assert(css.includes("#shop-items-grid{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-flow:row"));assert(css.includes("#shop-items-grid>.market-rarity-section{grid-column:1/-1;width:100%"));assert(css.includes("data-rarity=mythic"));assert(html.includes('class="market-wallet-plus"'));assert(html.includes('d="M8 3.5v9M3.5 8h9"'));assert(css.includes(".market-wallet-pill .market-wallet-plus{display:grid;place-items:center"));
 assert(sw.includes("orbit-market.css?v=market-35.2.1"));assert(sw.includes("orbit-market-purchase.js?v=market-35.2.1"));assert(api.includes("db.orbitPointsStore.offers()"));assert(api.includes("db.redeemPackagePg(req.userId,req.body)"));assert(source.includes('if(!orbitPointsStore.enabled())return {error:"simulation_disabled"}'));
 // Actual rarity and card templates: one row per rarity, no purchasable Mythic item for free users.
 const start=app.indexOf("function passCosmeticsActive()"),end=app.indexOf("function renderMyCollection()",start);
 const context=vm.createContext({window:{currentLang:"ro",OrbivyxCourseCustomization:{active:()=>false}},state:{wallet:{ownedItems:[]},shopCatalog:SHOP_CATALOG},escapeHtml:String,getShopArtwork:()=>"<svg/>",getShopItemDisplayName:i=>i.name,t:k=>k});
 vm.runInContext(app.slice(start,end),context);
 const mythic=context.renderPassThemes();assert(mythic.includes('data-rarity="mythic"'));assert(mythic.includes("Inclus în Pass / Pro"));assert(mythic.includes("data-pass-open"));assert(!mythic.includes("data-buy"));assert(mythic.includes("market-ruby-badge"));
 const common=context.marketCard(SHOP_CATALOG.find(i=>i.id==="theme-sunset"));assert(common.includes("60 OP"));assert(common.includes("data-buy"));
 context.window.OrbivyxCourseCustomization.active=()=>true;assert(context.renderPassThemes().includes("data-equip"));
 pass("Unified rarity carousel and premium entitlement CTA, fixed header, independent scroll, local shell and safe demo ad");
 console.log("ALL ORBIT MARKET TESTS PASSED ("+count+")");
})().catch(e=>{console.error(e);process.exitCode=1;});
