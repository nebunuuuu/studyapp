"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{SHOP_CATALOG,RARITIES}=require("./shop-catalog");
const themes=SHOP_CATALOG.filter(i=>i.passIncluded),css=fs.readFileSync("public/mythic-themes.css","utf8"),html=fs.readFileSync("public/index.html","utf8"),sw=fs.readFileSync("public/sw.js","utf8"),app=fs.readFileSync("public/app.js","utf8");
let count=0;const pass=t=>{console.log("PASS: "+t);count++;};
const lum=x=>x.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const prop=(s,k)=>s.match(new RegExp("--"+k+":(#[0-9a-f]{6})"))[1];
(async()=>{
 assert.equal(themes.length,4);assert(themes.every(i=>i.rarity==="mythic"&&i.passIncluded&&i.price===0&&i.edition.en&&i.edition.ro));assert(RARITIES.mythic.order>RARITIES.legendary.order);
 const allSvg=[];
 for(const i of themes){
  const suffix=i.id.replace("theme-pass-",""),file="icons/mythic-"+suffix+".svg",art=fs.readFileSync("public/"+file,"utf8");
  assert(art.startsWith("<svg"));assert(art.includes('viewBox="0 0 640 360"'));assert(!/<(?:script|image|foreignObject|animate|filter)\b/i.test(art));assert(!/\bhref\s*=|\bon\w+\s*=/.test(art));assert(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(art));assert(Buffer.byteLength(art)<5000);
  assert(css.includes(file+"?v=market-35.2.1"));assert(sw.includes("/"+file+"?v=market-35.2.1"));allSvg.push(art);
  const base=css.match(new RegExp('data-theme-id="'+i.id+'"\\]\\{([^}]+)\\}'))[1];
  const light=css.match(new RegExp('html\\[data-cosmetic-theme="'+i.id+'"\\]\\{([^}]+)\\}'))[1];
  const dark=css.match(new RegExp('html\\[data-theme="dark"\\]\\[data-cosmetic-theme="'+i.id+'"\\]\\{([^}]+)\\}'))[1];
  for(const [tokens,c] of [[light,i.colors],[dark,i.colors.dark]])for(const surface of [prop(tokens,"surface"),prop(tokens,"bg")]){
   assert(ratio(prop(tokens,"text"),surface)>=4.5);assert(ratio(prop(tokens,"text-muted"),surface)>=4.5);assert(ratio(c.primary,surface)>=4.5);
  }
  assert(ratio(prop(base,"myth-button-start"),"#ffffff")>=4.5);assert(ratio(prop(base,"myth-button-end"),"#ffffff")>=4.5);
 }
 assert.equal(new Set(allSvg).size,4);assert(html.includes("mythic-themes.css?v=market-35.2.1"));assert(sw.includes("mythic-themes.css?v=market-35.2.1"));
 assert(css.includes('data-theme-rarity="mythic"][data-visual-performance="eco"]'));assert(css.includes("prefers-reduced-motion"));assert(css.includes("orbivyx-background"));
 pass("Four real Mythic catalog entries, distinct local SVG scenes cached in shell; light/dark text and button color contrast >= 4.5:1");
 const styles=new Map(),eventHandlers={},root={dataset:{theme:"light",visualPerformance:"full"},style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)},removeAttribute:k=>delete root.dataset[k.replace(/^data-/,"").replace(/-([a-z])/g,(_,x)=>x.toUpperCase())],classList:{toggle(){}}};
 const doc={documentElement:root,hidden:false,querySelector:()=>null,getElementById:()=>{throw Error("Mythic must not create particle layers");},addEventListener:(k,fn)=>eventHandlers[k]=fn};
 const ctx={window:{},document:doc};vm.runInNewContext(fs.readFileSync("public/themes.js","utf8"),ctx);
 const engine=ctx.window.OrbivyxThemes;
 for(const i of themes){
  engine.apply(i);assert.equal(root.dataset.cosmeticTheme,i.id);assert.equal(root.dataset.themeRarity,"mythic");assert.equal(styles.get("--primary"),i.colors.primary);
  root.dataset.theme="dark";engine.refresh();assert.equal(styles.get("--primary"),i.colors.dark.primary);
  root.dataset.visualPerformance="eco";eventHandlers["orbivyx-visual-change"]();assert.equal(root.dataset.cosmeticTheme,i.id);
  root.dataset.theme="light";engine.refresh();assert.equal(styles.get("--primary"),i.colors.primary);root.dataset.visualPerformance="full";
 }
 const regular=SHOP_CATALOG.find(i=>i.id==="theme-sunset");engine.apply(regular);assert.equal(root.dataset.themeRarity,regular.rarity);assert.equal(styles.get("--primary"),regular.colors.primary);engine.apply(null);assert.equal(root.dataset.cosmeticTheme,undefined);assert.equal(root.dataset.themeRarity,undefined);assert.equal(styles.size,0);
 pass("Theme engine light/dark refresh, eco mode, switching to regular theme and reset without particle DOM");
 let applied=[],ownerPass=true,remaining=60000,ended=0,purchases=[],opened=0,stopped=0,switched=[];
 const previewNodes={};for(const id of ["theme-preview-bar","theme-preview-name","theme-preview-buy","theme-preview-close","theme-preview-timer","theme-preview-progress"])previewNodes[id]={style:{},textContent:"",classList:{toggle(){},remove(){},add(){}}};
 const c={state:{shopCatalog:SHOP_CATALOG,wallet:{ownedItems:[]},user:{id:"A"}},previewThemeId:themes[0].id,previewDeadline:60000,PREVIEW_DURATION:30,Date:{now:()=>60000-remaining},previewTimer:null,previewPurchaseBusy:false,document:{getElementById:id=>previewNodes[id]},window:{currentLang:"ro",OrbivyxMathStudio:{openPass(){opened++;}}},t:()=>"Buy",passCosmeticsActive:()=>ownerPass,getShopItemDisplayName:i=>i.name,stopPreviewTimer:()=>stopped++,endThemePreview:()=>ended++,equipShopItem:i=>applied.push(i),openPurchaseDialog:i=>purchases.push(i),switchTab:i=>switched.push(i),showToast(){}};
 function fragment(a,b){const x=app.indexOf(a),y=app.indexOf(b,x);assert(x>=0&&y>x);return app.slice(x,y);}
 const cx=vm.createContext(c);
 vm.runInContext(fragment("function themePreviewDuration()","let previewTimer"),cx);
 vm.runInContext(fragment("function updatePreviewCountdown()","function startPreviewTimer()"),cx);
 vm.runInContext(fragment("function renderThemePreviewBar()","function startThemePreview("),cx);
 vm.runInContext(fragment("function buyPreviewTheme()",'document.getElementById("theme-preview-close")'),cx);
 assert.equal(cx.themePreviewDuration(),60);cx.updatePreviewCountdown();assert.equal(previewNodes["theme-preview-timer"].textContent,"01:00");assert.equal(previewNodes["theme-preview-progress"].style.width,"100%");
 remaining=30000;cx.updatePreviewCountdown();assert.equal(previewNodes["theme-preview-timer"].textContent,"00:30");assert.equal(previewNodes["theme-preview-progress"].style.width,"50%");
 cx.renderThemePreviewBar();assert.equal(previewNodes["theme-preview-buy"].textContent,"Aplică · 0 OP");cx.buyPreviewTheme();assert.equal(applied[0],themes[0].id);assert.equal(purchases.length,0);
 ownerPass=false;cx.renderThemePreviewBar();assert.equal(previewNodes["theme-preview-buy"].textContent,"Vezi Pass");cx.buyPreviewTheme();assert.equal(opened,1);assert.equal(ended,1);assert.deepEqual(switched,["math-studio"]);
 cx.previewThemeId=regular.id;assert.equal(cx.themePreviewDuration(),30);cx.buyPreviewTheme();assert.equal(purchases[0],regular.id);
 remaining=0;cx.updatePreviewCountdown();assert.equal(ended,2);assert.equal(stopped,1);
 pass("60-second Mythic preview, legitimate Pass apply/upgrade and regular 30-second OP flow; timer expiry restores");
 console.log("ALL MYTHIC THEME TESTS PASSED ("+count+")");
})().catch(e=>{console.error(e);process.exitCode=1;});
