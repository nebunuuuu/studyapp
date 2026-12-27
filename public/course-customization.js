/* One allowlist and one SVG vocabulary shared by UI and server. */
(function(root,factory){const v=factory();if(typeof module==="object"&&module.exports)module.exports=v;else root.OrbivyxCourseCustomization=v;})(globalThis,function(){
"use strict";
const entries=[
 ["book","Carte","Book",false,"M3 5h6a3 3 0 0 1 3 3v12a4 4 0 0 0-3-2H3z M21 5h-6a3 3 0 0 0-3 3v12a4 4 0 0 1 3-2h6z"],
 ["math","Matematică","Math",false,"M19 4H6l7 8-7 8h13 M17 8v-4 M17 20v-4"],
 ["atom","Fizică","Physics",false,"M4 12a8 3.8 35 1 0 16 0 8 3.8 35 1 0-16 0 M4 12a8 3.8-35 1 0 16 0 8 3.8-35 1 0-16 0 M12 11.8v.4"],
 ["flask","Chimie","Chemistry",false,"M9 3h6 M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3 M7 15h10"],
 ["code","Informatică","Computer science",false,"M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16"],
 ["chart","Economie","Economics",false,"M4 3v17h17 M8 16v-5 M13 16V8 M18 16V4"],
 ["leaf","Biologie","Biology",false,"M5 19C1 7 11 4 21 3c0 11-4 20-16 16z M5 19 16 8"],
 ["language","Limbi străine","Languages",false,"M3 5h13 M9 3v2 M6 8c2 5 5 7 9 9 M13 5c-1 5-4 9-10 12 M14 21l4-10 4 10 M16 17h4"],
 ["history","Istorie","History",false,"M3 9 12 3l9 6z M5 10v8 M10 10v8 M14 10v8 M19 10v8 M3 21h18"],
 ["art","Artă","Art",false,"M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 0-4h-1a2 2 0 1 1 0-4h3a6 6 0 0 0 0-10z M7 9h.1 M11 6h.1 M5 13h.1"],
 ["bolt","Energetică","Energy",true,"M13 2 4 14h7l-1 8 10-13h-7z"],
 ["circuit","Electrotehnică","Electrical",true,"M3 7h5v10h8V7h5 M3 5v4 M21 5v4 M8 12h8 M12 9v6"],
 ["thermal","Termodinamică","Thermodynamics",true,"M10 4a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0z M12 7v10 M17 5h3 M17 9h2"],
 ["fluid","Mecanica fluidelor","Fluid mechanics",true,"M12 3C10 7 5 11 5 15a7 7 0 0 0 14 0c0-4-5-8-7-12z M8 15q0 4 4 4"],
 ["gear","Inginerie","Engineering",true,"M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"],
 ["wave","Automatică","Control systems",true,"M2 12h3l3-7 5 14 3-7h6 M3 4v16h18"],
 ["matrix","Algebră","Algebra",true,"M7 3H4v18h3 M17 3h3v18h-3 M9 8h.1 M15 8h.1 M9 16h.1 M15 16h.1"],
 ["chip","Electronică","Electronics",true,"M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4 M10 10h4v4h-4z"],
 ["globe","Geografie","Geography",true,"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c-5 5-5 13 0 18 M12 3c5 5 5 13 0 18"],
 ["medical","Medicină","Medicine",true,"M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"],
 ["scale","Drept","Law",true,"M12 3v17 M6 21h12 M3 7h18 M5 7l-3 8h6z M19 7l-3 8h6z"],
 ["architecture","Arhitectură","Architecture",true,"M12 3 3 21h18z M12 10l-5 10 M12 10l5 10 M8 16h8"],
 ["rocket","Aerospațial","Aerospace",true,"M8 16 4 13l4-3c3-5 7-7 12-7 0 5-2 9-7 12l-3 5z M14 8l2 2 M5 18l-2 3 3-1"],
 ["brain","Psihologie","Psychology",true,"M12 6a4 4 0 0 0-7 3 4 4 0 0 0 1 7 4 4 0 0 0 6 3 M12 6a4 4 0 0 1 7 3 4 4 0 0 1-1 7 4 4 0 0 1-6 3z M8 10l2 2 M16 10l-2 2"]
].map(([id,ro,en,pass,path])=>Object.freeze({id,ro,en,pass,path}));
const byId=new Map(entries.map(x=>[x.id,x]));
const get=id=>byId.get(id)||null;
function active(wallet,now=Date.now()){return (wallet?.semesterPassActive===true&&Date.parse(wallet.semesterPassExpiresAt)>now)||(wallet?.isPro===true&&Date.parse(wallet.proExpiresAt)>now);}
function valid(id){return typeof id==="string"&&byId.has(id);}
function allowed(id,pass){const item=get(id);return !!item&&(!item.pass||pass===true);}
function effective(id,pass){return allowed(id,pass)?id:"book";}
function svg(id,pass=true){const x=get(effective(id,pass));return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="'+x.path+'"/></svg>';}
return Object.freeze({entries:Object.freeze(entries),get,active,valid,allowed,effective,svg});
});
