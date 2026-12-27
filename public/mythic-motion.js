/* Mythic Motion 34.4 — four original procedural celestial scenes.
   Pure scene renderer + one shared, lifecycle-managed RAF. No network, audio, or external assets. */
(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else root.OrbivyxMythicMotion=api.create(root,root.document);
})(globalThis,function(){
"use strict";
const PI=Math.PI,TAU=PI*2,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const TYPES=Object.freeze({
 "theme-pass-aurora":{kind:"aurora",colors:["#8ddaff","#99ffe0","#8aa9ff","#e1bdff"],seed:73,particles:115},
 "theme-pass-solstice":{kind:"solar",colors:["#ffe1a0","#ff954f","#ffd776","#fff4c9"],seed:219,particles:128},
 "theme-pass-lucid":{kind:"prism",colors:["#dfbaff","#c2a8ff","#9fdaff","#ffc2e4"],seed:523,particles:110},
 "theme-pass-aqua":{kind:"abyss",colors:["#9fffe6","#46d3e2","#65a9ff","#d5fff3"],seed:907,particles:122}
});
function rng(seed){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function particles(type,hero=false){
 const r=rng(type.seed+(hero?724:0)),n=hero?Math.floor(type.particles*.48):type.particles;
 return Array.from({length:n},()=>({x:r(),y:r(),phase:r()*TAU,speed:.018+r()*.075,size:.6+r()*2.2,drift:.015+r()*.09,color:Math.floor(r()*type.colors.length),bright:.3+.7*r()}));
}
function path(ctx,points,stroke,width=1,opacity=1,close=false,fill=null){
 if(!points.length)return;
 ctx.save();ctx.globalAlpha*=opacity;ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
 if(close)ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}ctx.restore();
}
function circle(ctx,x,y,r,color,alpha=1,stroke=false,width=1){
 if(r<=0)return;ctx.save();ctx.globalAlpha*=alpha;ctx.beginPath();ctx.arc(x,y,r,0,TAU);if(stroke){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}else{ctx.fillStyle=color;ctx.fill();}ctx.restore();
}
function glow(ctx,x,y,r,color,opacity=.4){
 if(r<=0)return;ctx.save();ctx.globalAlpha*=opacity;const g=ctx.createRadialGradient(x,y,0,x,y,r);
 g.addColorStop(0,color);g.addColorStop(.26,color+"88");g.addColorStop(1,color+"00");ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);ctx.restore();
}
function arc(ctx,x,y,r,from,to,col,width=1,alpha=1){
 if(r<=0)return;ctx.save();ctx.globalAlpha*=alpha;ctx.beginPath();ctx.arc(x,y,r,from,to);ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke();ctx.restore();
}
function orbit(ctx,x,y,r,tilt,phase,col,alpha=.7){
 ctx.save();ctx.translate(x,y);ctx.rotate(tilt);ctx.globalAlpha*=alpha;ctx.strokeStyle=col;ctx.lineWidth=1.2;ctx.beginPath();ctx.ellipse(0,0,r,r*.37,0,0,TAU);ctx.stroke();
 const px=Math.cos(phase)*r,py=Math.sin(phase)*r*.37;glow(ctx,px,py,12,col,.8);circle(ctx,px,py,2.4,col);ctx.restore();
}
function star(ctx,x,y,r,col,a){
 if(r<1.6){circle(ctx,x,y,r,col,a);return;}
 ctx.save();ctx.globalAlpha*=a;ctx.strokeStyle=col;ctx.lineWidth=.85;ctx.beginPath();ctx.moveTo(x-r*2,y);ctx.lineTo(x+r*2,y);ctx.moveTo(x,y-r*2);ctx.lineTo(x,y+r*2);ctx.stroke();circle(ctx,x,y,r*.58,col);ctx.restore();
}
function drift(ctx,type,pts,w,h,t,hero,scheme){
 for(const p of pts){
  let x,y;
  if(type.kind==="solar"){
   const a=p.phase+t*(.14+p.speed),r=(.11+p.x*.72)*Math.min(w,h);
   x=w*(hero?.76:.74)+Math.cos(a)*r;y=h*(hero?.5:.43)+Math.sin(a)*r*.8;
   if(!hero&&p.y>.54){x=((p.x+t*p.speed*.22)%1)*w;y=((p.y-t*p.speed*.23)%1+1)%1*h;}
  } else if(type.kind==="abyss"){
   x=((p.x+t*p.speed*.35)%1)*w;y=(p.y+Math.sin(t*.8+p.phase)*p.drift)*h;
  } else{
   x=((p.x+t*p.speed*.14)%1)*w;y=(p.y+Math.sin(t*.5+p.phase)*p.drift*.55)*h;
  }
  const blink=.3+.7*Math.pow((1+Math.sin(t*(.5+p.speed*8)+p.phase))/2,2);
  let a=(.24+.55*blink)*p.bright;
  if(scheme==="light"&&!hero)a*=.65;
  if(hero)a*=clamp((x/w-.25)*2,0,1);
  const c=type.colors[p.color];star(ctx,x,y,p.size,c,a);
  if(p.size>1.8&&blink>.65)glow(ctx,x,y,p.size*5,c,a*.40);
 }
}
function aurora(ctx,w,h,t,hero,scheme){
 const alpha=hero?1:scheme==="light"?.72:.90;
 // Layered dynamic curtains; luminous edge follows the same sinusoidal ridge.
 for(let k=0;k<6;k++){
  const pts=[],n=48,amp=h*(hero?.16:.13),baseline=h*(hero?.33:.20)+k*h*.056;
  for(let i=0;i<=n;i++){const f=i/n,x=w*f;const y=baseline+Math.sin(f*TAU*(.56+k*.025)+t*(.33+k*.025)+k*.6)*amp+Math.sin(f*TAU*1.32-t*.25+k)*amp*.32;pts.push([x,y]);}
  const colors=["#66afff","#8b94ff","#67f3dd","#98ffe8","#77bcff","#c7b1ff"],c=colors[k];
  ctx.save();ctx.globalAlpha=alpha*(hero?.68:.47);const g=ctx.createLinearGradient(0,0,w,h*.65);g.addColorStop(0,c+"00");g.addColorStop(.3,c+"75");g.addColorStop(.68,c+"db");g.addColorStop(1,c+"20");
  ctx.beginPath();ctx.moveTo(...pts[0]);for(const q of pts.slice(1))ctx.lineTo(...q);for(let i=pts.length-1;i>=0;i--)ctx.lineTo(pts[i][0],pts[i][1]+h*(.05+k*.006));ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.restore();
  path(ctx,pts,c,k===2?2.3:1.05,alpha*(hero?.75:.46));
 }
 // Moving meteors, staggered rather than random jumps between frames.
 for(let i=0;i<4;i++){const p=((t*.09+i*.277)%1),x=w*(.21+p*.78),y=h*(.02+p*.27+i*.015),a=Math.sin(p*PI);
  const g=ctx.createLinearGradient(x-65,y-23,x,y);g.addColorStop(0,"#a4eaff00");g.addColorStop(1,"#dffaff");path(ctx,[[x-65,y-23],[x,y]],g,1.3,a*.75);circle(ctx,x,y,1.6,"#efffff",a);}
}
function auroraOrb(ctx,x,y,r,t,type){
 // An atmospheric core rather than the Lucid faceted silhouette.
 glow(ctx,x,y,r*2.35,"#81f5db",.52);
 const sphere=ctx.createRadialGradient(x-r*.36,y-r*.30,r*.04,x,y,r);
 sphere.addColorStop(0,"#e8fff3");sphere.addColorStop(.29,"#87e9e3");sphere.addColorStop(.63,"#528aca");sphere.addColorStop(1,"#303a83");
 circle(ctx,x,y,r,sphere,.92);
 ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.clip();
 for(let k=0;k<7;k++){
  const pts=[];for(let i=0;i<38;i++){const f=i/37;pts.push([x-r+f*2*r,y-r*.50+k*r*.19+Math.sin(f*TAU*(.7+k*.04)+t*1.25+k*.8)*r*.23]);}
  path(ctx,pts,type.colors[k%type.colors.length],k%2?2:4,.64);
 }
 const core=[];for(let i=0;i<4;i++){const a=t*.8+i*PI/2;core.push([x+Math.cos(a)*r*.37,y+Math.sin(a)*r*.37]);}
 path(ctx,core,"#f0fff9",1.3,.88,true,"#a4fff2");glow(ctx,x,y,r*.54,"#dcfff5",.65);
 ctx.restore();circle(ctx,x,y,r,"#dcfff4",.9,true,1.4);
 for(let j=0;j<3;j++)orbit(ctx,x,y,r*(1.34+j*.17),-.72+j*.63,t*(.9-j*.3)+j*2,type.colors[j],.82-j*.12);
 arc(ctx,x,y,r*1.89,t*.18,t*.18+1.5,"#a7f7e6",1.1,.6);
 arc(ctx,x,y,r*1.89,t*.18+PI,t*.18+PI+1.2,"#aebfff",1.1,.65);
}
function solar(ctx,w,h,t,hero,scheme){
 const x=w*(hero?.78:.77),y=h*(hero?.52:.35),r=Math.min(w,h)*(hero?.26:.27);
 glow(ctx,x,y,r*2.7,"#ff9b56",hero?.54:scheme==="light"?.19:.36);
 // Solar corona with moving flame filaments.
 for(let i=0;i<36;i++){const a=i*TAU/36+t*.06,amp=.13+.22*(1+Math.sin(t*1.7+i*2.4))*.5,outer=r*(1+amp);const p1=[x+Math.cos(a)*r*.88,y+Math.sin(a)*r*.88],p2=[x+Math.cos(a+.045)*outer,y+Math.sin(a+.045)*outer],p3=[x+Math.cos(a+.11)*r*.94,y+Math.sin(a+.11)*r*.94];ctx.save();ctx.strokeStyle=i%3?"#ffbb67":"#ffe9ae";ctx.globalAlpha=hero?.68:.32;ctx.lineWidth=1+Math.sin(i+t)*.55;ctx.beginPath();ctx.moveTo(...p1);ctx.quadraticCurveTo(...p2,...p3);ctx.stroke();ctx.restore();}
 for(let j=0;j<4;j++){const rad=r*(1.16+j*.24),base=t*(j%2?-.13:.17)*(1+j*.2)+j*.66;for(let i=0;i<5;i++)arc(ctx,x,y,rad,base+i*TAU/5,base+i*TAU/5+.77,j%2?"#ffd284":"#fff0c1",j===1?2:1,hero?.75:.39);}
 const n=28;
 for(let i=0;i<n;i++){const an=i*TAU/n-t*.075,rad=r*1.94;path(ctx,[[x+Math.cos(an)*rad,y+Math.sin(an)*rad],[x+Math.cos(an)*(rad+(i%7===0?8:4)),y+Math.sin(an)*(rad+(i%7===0?8:4))]],"#f5bc73",1,hero?.65:.28);}
 if(hero){
  const g=ctx.createRadialGradient(x-r*.28,y-r*.33,r*.04,x,y,r);g.addColorStop(0,"#fff9d6");g.addColorStop(.41,"#ffda80");g.addColorStop(.76,"#f89d4c");g.addColorStop(1,"#ad4c30");circle(ctx,x,y,r,g);
  // An eclipse/terminator moves slowly across the glowing photosphere.
  ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.clip();for(let j=0;j<7;j++){const a=t*.22+j*.88;ctx.beginPath();ctx.moveTo(x-r,y+Math.sin(a)*r*.9);ctx.bezierCurveTo(x-r*.35,y+Math.sin(a+.5)*r*.85,x+r*.35,y+Math.sin(a+1.6)*r*.9,x+r,y+Math.sin(a+2)*r*.85);ctx.strokeStyle="#fff6c4";ctx.globalAlpha=.16;ctx.lineWidth=2;ctx.stroke();}
  const shadowx=x+r*(1.63+.9*Math.sin(t*.18));circle(ctx,shadowx,y-r*.13,r*.93,"#642820",.36);ctx.restore();circle(ctx,x,y,r,"#fff2b0",.9,true,1.4);
 }
 orbit(ctx,x,y,r*1.8,-.4,t*1.1,"#ffd78b",hero?.82:.48);orbit(ctx,x,y,r*2.0,.62,-t*.7,"#ff9958",hero?.62:.35);
}
function crystal(ctx,x,y,r,t,type,hero){
 const n=6,angle=t*.68,tilt=.20+Math.sin(t*.42)*.12,vertices=[];
 // 3D rotating six-sided prism with pyramidal caps, projected orthographically.
 const points=[{x:0,y:-1.22,z:0},{x:0,y:1.25,z:0}];
 for(const row of [-.40,.42])for(let i=0;i<n;i++){const a=i*TAU/n;points.push({x:Math.cos(a)*.70,y:row,z:Math.sin(a)*.70});}
 for(const p of points){const ax=p.x*Math.cos(angle)+p.z*Math.sin(angle),az=-p.x*Math.sin(angle)+p.z*Math.cos(angle),ay=p.y*Math.cos(tilt)-az*Math.sin(tilt),depth=p.y*Math.sin(tilt)+az*Math.cos(tilt);vertices.push({q:[x+ax*r,y+ay*r],depth});}
 const faces=[];
 for(let i=0;i<n;i++){const j=(i+1)%n;faces.push([0,2+i,2+j],[2+i,2+n+i,2+n+j,2+j],[1,2+n+j,2+n+i]);}
 faces.sort((a,b)=>a.reduce((s,j)=>s+vertices[j].depth,0)/a.length-b.reduce((s,j)=>s+vertices[j].depth,0)/b.length);
 glow(ctx,x,y,r*2.15,type.colors[1],hero?.50:.24);
 for(let i=0;i<faces.length;i++){const f=faces[i],shade=type.colors[(i+Math.floor(t*.14))%type.colors.length];const q=f.map(j=>vertices[j].q);path(ctx,q,"#f5f3ff",hero?1.1:.7,hero?.71:.35,true,shade);}
 const a=vertices[0].q,b=vertices[1].q;path(ctx,[a,b],"#f8f6ff",1,hero?.76:.40);
 orbit(ctx,x,y,r*1.48,-.4,t*.95,type.colors[0],hero?.84:.40);
 orbit(ctx,x,y,r*1.59,.48,-t*.67,type.colors[2],hero?.65:.25);
}
function prism(ctx,w,h,t,hero,scheme){
 const x=w*(hero?.78:.76),y=h*(hero?.52:.35),r=Math.min(w,h)*(hero?.26:.23);
 // Slowly rotating geometric lattice, moving prisms, and refracted spectral beams.
 for(let k=-2;k<5;k++){const a=t*.12+k*.65,rad=r*(1.4+(k+2)*.23),pts=[];for(let i=0;i<6;i++)pts.push([x+Math.cos(a+i*TAU/6)*rad,y+Math.sin(a+i*TAU/6)*rad]);path(ctx,pts,k%2?"#d1a9ff":"#b9d8ff",1,hero?.32:.22,true);}
 for(let k=0;k<7;k++){const a=t*.2+k*.26-.82,rad=r*(2.25+.3*Math.sin(t*.75+k)),col=["#fdc1e3","#e2b9ff","#a9b5ff","#91ddfa","#bcf2fa","#dfbcff","#ffcbec"][k];const p=[x+Math.cos(a)*rad,y+Math.sin(a)*rad];path(ctx,[[x,y],p],col,3,hero?.21:.12);path(ctx,[[x,y],p],col,.85,hero?.65:.35);}
 for(let k=0;k<(hero?4:9);k++){const a=t*.25+k*TAU/9,rad=r*(1.8+(k%3)*.52),cx=x+Math.cos(a)*rad,cy=y+Math.sin(a)*rad*.78,sz=3+k%4*2,pts=[];for(let j=0;j<3;j++)pts.push([cx+Math.cos(a*2+j*TAU/3)*sz,cy+Math.sin(a*2+j*TAU/3)*sz]);path(ctx,pts,"#f1d6ff",.8,hero?.58:.35,true,"#a98ff7");}
 if(hero)crystal(ctx,x,y,r,t,TYPES["theme-pass-lucid"],true);
}
function abyss(ctx,w,h,t,hero,scheme){
 const x=w*(hero?.78:.75),y=h*(hero?.52:.40),r=Math.min(w,h)*(hero?.28:.28);
 glow(ctx,x,y,r*2.3,"#4ee9d7",hero?.44:scheme==="light"?.15:.31);
 // Oscillating bathymetric waves and live sonar rings, with coherent Doppler-like tracks.
 for(let k=0;k<10;k++){const pts=[],n=44;for(let i=0;i<=n;i++){const f=i/n,amp=h*.072;pts.push([w*f,h*(.12+k*.082)+Math.sin(f*TAU*.86+t*.65+k*.55)*amp+Math.cos(f*TAU*1.53-t*.34+k)*amp*.33]);}path(ctx,pts,k%3===0?"#9effed":"#52cbdc",k%3===0?1.5:.75,hero?.30:.23);}
 for(let j=0;j<5;j++){const phase=(t*.21+j/5)%1,rad=r*(.45+phase*1.9);circle(ctx,x,y,rad,"#8effe5",(1-phase)*(hero?.68:.48),true,j===0?2:1);}
 const ang=t*.85,scan=hero?r*1.92:r*2.34;
 ctx.save();ctx.globalAlpha=hero?.18:.12;ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,scan,ang-.58,ang);ctx.closePath();const g=ctx.createRadialGradient(x,y,0,x,y,scan);g.addColorStop(0,"#b5fff000");g.addColorStop(.65,"#70f6e18e");g.addColorStop(1,"#70f6e1d0");ctx.fillStyle=g;ctx.fill();ctx.restore();
 path(ctx,[[x,y],[x+Math.cos(ang)*scan,y+Math.sin(ang)*scan]],"#c8fff3",1.4,hero?.83:.55);
 for(let i=0;i<24;i++){const a=i*TAU/24,rad=r*1.87;path(ctx,[[x+Math.cos(a)*rad,y+Math.sin(a)*rad],[x+Math.cos(a)*(rad+5),y+Math.sin(a)*(rad+5)]],"#a4ffea",i%6===0?2:1,hero?.57:.27);}
 if(hero){ctx.save();ctx.translate(x,y);ctx.rotate(t*.43);const pts=[];for(let i=0;i<8;i++){const a=i*PI/4,rad=i%2?r*.36:r*.90;pts.push([Math.cos(a)*rad,Math.sin(a)*rad]);}const f=ctx.createLinearGradient(-r,-r,r,r);f.addColorStop(0,"#c8fff3");f.addColorStop(.52,"#57e5ce");f.addColorStop(1,"#188d9c");path(ctx,pts,"#dffff8",1.5,.9,true,f);const inner=[[0,-r*.55],[r*.24,0],[0,r*.55],[-r*.24,0]];path(ctx,inner,"#d3fff2",1.3,1,true,"#0b6980");ctx.restore();glow(ctx,x,y,r*.55,"#e1fff4",.55);circle(ctx,x,y,4.2,"#f0fff7");orbit(ctx,x,y,r*1.34,.27,t*1.5,"#b6fff0",.72);}
}
function render(ctx,typeId,w,h,time,hero=false,scheme="dark",pts){
 const type=TYPES[typeId];if(!type||!ctx||!(w>0&&h>0))return;
 const t=time%3600;ctx.clearRect(0,0,w,h);ctx.save();ctx.lineJoin="round";ctx.lineCap="round";
 if(!hero&&scheme==="light")ctx.globalAlpha=.72;
 if(type.kind==="aurora"){aurora(ctx,w,h,t,hero,scheme);if(hero)auroraOrb(ctx,w*.78,h*.52,Math.min(w,h)*.25,t,type);}
 else if(type.kind==="solar")solar(ctx,w,h,t,hero,scheme);
 else if(type.kind==="prism")prism(ctx,w,h,t,hero,scheme);
 else abyss(ctx,w,h,t,hero,scheme);
 drift(ctx,type,pts||particles(type,hero),w,h,t,hero,scheme);
 ctx.restore();
}
function create(win,doc){
 let current=null,frameId=null,elapsed=0,last=null,background=null,feature=null,featureHost=null,observer=null,resizeObserver=null,started=false;
 const root=doc?.documentElement;
 const reduced=()=>!!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
 const eligible=()=>!!current&&root?.dataset.visualPerformance==="full"&&!reduced();
 function canvas(parent,cls,hero){
  const el=doc.createElement("canvas");el.className=cls;el.setAttribute("aria-hidden","true");el.setAttribute("role","presentation");el.tabIndex=-1;
  const ctx=el.getContext?.("2d",{alpha:true});if(!ctx)return null;
  parent.prepend(el);return {el,ctx,w:0,h:0,ratio:1,hero,pts:particles(TYPES[current],hero)};
 }
 function fit(s){
  if(!s)return;const rect=s.el.getBoundingClientRect();const w=Math.round(rect.width),h=Math.round(rect.height);
  if(w<=0||h<=0){s.w=s.h=0;return;}
  // Keep high-DPI on modern phones but avoid excessive allocations at large desktops.
  const scale=Math.min(2.5,Math.max(1,Number(win.devicePixelRatio)||1),Math.sqrt(6500000/(w*h)));
  if(w===s.w&&h===s.h&&Math.abs(scale-s.ratio)<.001)return;
  s.w=w;s.h=h;s.ratio=scale;s.el.width=Math.max(1,Math.round(w*scale));s.el.height=Math.max(1,Math.round(h*scale));s.ctx.setTransform(scale,0,0,scale,0,0);
 }
 function findFeature(){
  return doc.querySelector("#tab-home.active .hero-card")||doc.querySelector("#tab-exam-center.active .ec-hero")||doc.querySelector("#tab-math-studio.active .ms-pass-hero");
 }
 function reconcile(){
  if(!started||!eligible())return;
  const target=findFeature();
  if(target!==featureHost||feature&&feature.el.parentElement!==target){
   if(feature){resizeObserver?.unobserve(feature.el);feature.el.remove();}
   featureHost?.removeAttribute("data-mythic-feature");
   feature=null;featureHost=target||null;
   if(target){try{feature=canvas(target,"mythic-motion-feature",true);if(feature){target.setAttribute("data-mythic-feature","on");resizeObserver?.observe(feature.el);}}catch{feature=null;}}
  }
  fit(background);fit(feature);
 }
 function resize(){reconcile();}
 function tick(now){
  frameId=null;if(!started||!eligible()||doc.hidden){last=null;return;}
  if(last===null)last=now;
  const delta=now-last;if(delta>=12){elapsed+=Math.min(delta,50)/1000;last=now;
   const scheme=root.dataset.theme||"dark";
   try{
    if(background?.w>0)render(background.ctx,current,background.w,background.h,elapsed,false,scheme,background.pts);
    if(feature?.w>0)render(feature.ctx,current,feature.w,feature.h,elapsed,true,scheme,feature.pts);
   }catch{stop();return;}
  }
  frameId=win.requestAnimationFrame(tick);
 }
 function wake(){if(started&&eligible()&&!doc.hidden&&frameId===null){last=null;frameId=win.requestAnimationFrame(tick);}}
 function visibility(){
  if(doc.hidden){if(frameId!==null)win.cancelAnimationFrame(frameId);frameId=null;last=null;}
  else{reconcile();wake();}
 }
 function stop(){
  if(frameId!==null)win.cancelAnimationFrame(frameId);frameId=null;
  observer?.disconnect();resizeObserver?.disconnect();observer=resizeObserver=null;
  if(started){doc.removeEventListener("visibilitychange",visibility);win.removeEventListener("resize",resize);}
  background?.el.remove();feature?.el.remove();featureHost?.removeAttribute("data-mythic-feature");background=feature=featureHost=null;
  started=false;last=null;elapsed=0;current=null;root?.removeAttribute("data-mythic-motion");
 }
 function apply(id){
  if(id===current&&started&&eligible()){reconcile();wake();return;}
  stop();if(!TYPES[id]||!root||root.dataset.visualPerformance!=="full"||reduced()||typeof win.requestAnimationFrame!=="function")return;
  const host=doc.getElementById("swipe-area");if(!host||typeof doc.createElement!=="function")return;
  current=id;try{background=canvas(host,"mythic-motion-bg",false);}catch{stop();return;}
  if(!background){stop();return;}
  started=true;root.dataset.mythicMotion="on";
  if(typeof win.ResizeObserver==="function"){resizeObserver=new win.ResizeObserver(resize);resizeObserver.observe(background.el);}
  if(typeof win.MutationObserver==="function"){observer=new win.MutationObserver(reconcile);observer.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});}
  doc.addEventListener("visibilitychange",visibility);win.addEventListener("resize",resize,{passive:true});
  reconcile();wake();
 }
 return Object.freeze({apply,stop,state:()=>({theme:current,running:frameId!==null,canvases:Number(!!background)+Number(!!feature)})});
}
return Object.freeze({TYPES,particles,render,create});
});
