/* Explicit, development-only OP package confirmation. Durable per-tab retry; never a real payment. */
(function(){
"use strict";
const tr=(ro,en)=>window.currentLang==="en"?en:ro;
const num=n=>Number(n).toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO");
const ron=b=>Number(b/100).toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO",{minimumFractionDigits:2,maximumFractionDigits:2})+(window.currentLang==="en"?" RON":" lei");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
let dialog=null,owner=null,pkg=null,attempt=null,busy=false,receipt=null,error="",seq=0;
const identity=()=>state.user?.id&&token?{id:state.user.id,token}:null;
const current=()=>!!owner&&state.user?.id===owner.id&&token===owner.token;
const key=id=>"orbivyx.market.pending.v1:"+encodeURIComponent(id);
const validAttempt=a=>a&&typeof a.packageId==="string"&&typeof a.requestId==="string"&&/^[A-Za-z0-9-]{16,80}$/.test(a.requestId);
function read(id){try{const a=JSON.parse(sessionStorage.getItem(key(id)));return validAttempt(a)?a:null;}catch{return null;}}
function persist(){if(!owner)return;try{if(attempt)sessionStorage.setItem(key(owner.id),JSON.stringify(attempt));else sessionStorage.removeItem(key(owner.id));}catch{}}
function button(label,act,cls="",disabled=false){return '<button type="button" class="btn '+cls+'" data-market-purchase="'+act+'" '+(disabled?"disabled":"")+'>'+esc(label)+'</button>';}
function ensure(){
 if(dialog)return dialog;dialog=document.createElement("dialog");dialog.id="market-package-dialog";dialog.className="market-package-dialog";dialog.setAttribute("aria-label",tr("Simulare pachet OP","OP package simulation"));document.body.append(dialog);
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 dialog.addEventListener("click",e=>{if(e.target===dialog){close();return;}const b=e.target.closest("[data-market-purchase]");if(!b||b.disabled)return;const a=b.dataset.marketPurchase;if(a==="close")close();if(a==="confirm")submit();});
 return dialog;
}
function close(force=false){if(busy&&!force)return false;++seq;if(dialog?.open)dialog.close();dialog?.replaceChildren();busy=false;receipt=null;error="";return true;}
function guardLogout(force=false){if(busy&&!force)return false;close(true);owner=pkg=attempt=null;return true;}
function open(packageId){
 const who=identity();if(!who||!state.wallet||busy)return;
 if(!current()){owner=who;attempt=read(who.id);}
 const requested=state.spPackages.find(x=>x.id===packageId);
 if(!requested||requested.simulationEnabled!==true)return;
 // An ambiguous prior request is retried rather than replaced by another credit request.
 const pending=attempt&&state.spPackages.find(x=>x.id===attempt.packageId);
 if(attempt&&!pending){showToast(tr("Există o simulare neconfirmată pentru un pachet vechi. Verifică istoricul înainte de a continua.","An old package simulation is unconfirmed. Check history before continuing."));return;}
 pkg=pending||requested;receipt=null;error=attempt&&requested.id!==pkg.id?tr("Mai întâi verifică simularea anterioară.","Resolve the previous simulation first."):"";
 ensure().showModal();render();
}
function render(){
 if(!dialog?.open||!pkg||!current())return;
 const balance=Number(state.wallet?.balance||0);
 const body=receipt?'<div class="market-purchase-success"><span class="market-success-mark">✓</span><small>'+tr("SIMULARE REUȘITĂ","SIMULATION COMPLETE")+'</small><h2>+'+num(receipt.gained)+' OP</h2><p>'+tr("Soldul a fost actualizat.","Your balance has been updated.")+'</p><strong>'+num(receipt.balance)+' OP</strong><p>'+tr("0 lei încasați · fără plată reală","0 RON charged · no real payment")+'</p></div>'+button(tr("Înapoi la Shop","Back to Shop"),"close","btn-primary"):
 '<div class="market-purchase-emblem" aria-hidden="true">◉</div><small class="market-demo-chip">'+tr("SIMULARE DE TEST","TEST SIMULATION")+'</small><h2>'+num(pkg.sp)+' OP</h2><p class="market-purchase-intro">'+tr("Confirmă pachetul demonstrativ.","Confirm the demo package.")+'</p>'+
 '<div class="market-purchase-breakdown"><div><span>'+tr("Preț demonstrativ","Demo price")+'</span><strong>'+ron(pkg.priceBani)+'</strong></div><div><span>'+tr("Puncte adăugate","Points added")+'</span><strong>+'+num(pkg.sp)+' OP</strong></div><div><span>'+(attempt?tr("Sold cunoscut","Last known balance"):tr("Sold estimat","Estimated balance"))+'</span><strong>'+num(attempt?balance:balance+pkg.sp)+' OP</strong></div><div class="market-no-charge"><span>'+tr("Sumă încasată","Actual charge")+'</span><strong>'+ron(0)+'</strong></div></div>'+
 '<p class="market-purchase-note">'+tr("Nu introduci card și nu se încasează bani. Punctele se adaugă doar în mediul de test.","No card and no real money. Points are added only in the development environment.")+'</p>'+
 (error?'<p role="status" class="market-purchase-error">'+esc(error)+'</p>':"")+
 '<div class="market-purchase-actions">'+button(tr("Anulează","Cancel"),"close","btn-ghost",busy)+button(busy?tr("Se verifică…","Checking…"):attempt?tr("Reîncearcă aceeași simulare","Retry same simulation"):tr("Confirmă simularea","Confirm simulation"),"confirm","btn-primary",busy)+'</div>';
 dialog.innerHTML='<header class="market-purchase-head"><span>ORBIVYX  /  ORBIT POINTS</span>'+button("×","close","market-purchase-x",busy)+'</header><section class="market-purchase-body">'+body+'</section>';
}
async function submit(){
 if(!current()||busy||!dialog?.open||!pkg||pkg.simulationEnabled!==true)return;
 if(!attempt){attempt={packageId:pkg.id,requestId:typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("")};persist();}
 const s=++seq,pending=attempt,ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);busy=true;error="";render();
 try{
  const r=await api("POST","/wallet/redeem-package",pending,false,ctl.signal);
  if(!current()||seq!==s)return;
  if(r.simulated!==true||r.chargedBani!==0||r.package?.id!==pending.packageId||r.gained!==pkg.sp||!Number.isSafeInteger(r.balance))throw Error("unconfirmed_response");
  state.wallet.balance=r.balance;receipt=r;attempt=null;persist();updateWalletPill();renderShopPackages();loadStudyPointsHistory(true);
 }catch(e){
  if(!current()||seq!==s)return;
  const code=e.data?.error||e.message;
  error=({simulation_disabled:tr("Simularea este dezactivată pe acest server.","Simulation is disabled on this server."),invalid_package:tr("Pachetul nu mai este disponibil.","Package is no longer available."),request_conflict:tr("Cerere deja asociată unui alt pachet. Verifică istoricul.","Request belongs to another package. Check history."),balance_limit:tr("Limita portofelului a fost atinsă.","Wallet limit reached.")})[code]||tr("Salvarea nu a fost confirmată. Reîncearcă aceeași simulare fără riscul dublării punctelor.","Save not confirmed. Retry the same simulation without duplicate points.");
  if([400,403,409].includes(e.status)){attempt=null;persist();}
 }finally{clearTimeout(timer);if(current()&&seq===s){busy=false;render();}}
}
window.OrbivyxMarketPurchase={open,close,guardLogout};
})();
