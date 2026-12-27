"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),C=require("./public/course-customization");
const wait=()=>new Promise(r=>setImmediate(r));
class N{constructor(){this.value="";this.innerHTML="";this.textContent="";this.style={setProperty(){}};this.events={};this.classList={contains:()=>false};}addEventListener(k,f){this.events[k]=f;}setAttribute(){}replaceChildren(){this.innerHTML="";}}
(async()=>{
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,new N());return nodes.get(id);};
 let calls=[],toast=[],rendered=0;
 const course={id:"c",user_id:"A",name:"Energy",color:"#5b5bf0",iconKey:"math"};
 const state={user:{id:"A"},wallet:{},courses:[course]};
 const window={currentLang:"ro",OrbivyxCourseCustomization:C};
 const ctx={window,document:{getElementById:$},state,token:"A",activeCourseDetailId:"c",showToast:t=>toast.push(t),renderCourses:()=>rendered++,renderHome(){},api:async(m,p,b)=>{calls.push({m,p,b});return {...course,...b};},Date};
 vm.runInNewContext(fs.readFileSync("public/orbivyx-polish.js","utf8"),ctx);
 const ui=window.OrbivyxPolish,click=(node,data)=>$(node).events.click({target:{closest:()=>({dataset:data,disabled:false})}});
 $("course-color").value="#5b5bf0";$("course-name").value="<Energy>";ui.resetCourse();assert.equal($("ov-course-preview-name").textContent,"<Energy>");assert.equal(ui.selectedIcon(),"book");assert($("ov-course-icon-chooser").innerHTML.includes("14 iconuri premium"));
 click("ov-course-icon-chooser",{ov:"expand"});assert($("ov-course-icon-chooser").innerHTML.includes("data-icon=\"bolt\""));assert($("ov-course-icon-chooser").innerHTML.includes("ov-icon-locked"));
 click("ov-course-icon-chooser",{ov:"icon",icon:"bolt"});assert.equal(ui.selectedIcon(),"book");assert(toast.at(-1).includes("Semester Pass"));
 click("ov-course-icon-chooser",{ov:"icon",icon:"math"});assert.equal(ui.selectedIcon(),"math");
 state.wallet={semesterPassActive:true,semesterPassExpiresAt:"2099-01-01"};ui.refresh();click("ov-course-icon-chooser",{ov:"icon",icon:"bolt"});assert.equal(ui.selectedIcon(),"bolt");assert(ui.mark({iconKey:"bolt",color:"#f00;bad"}).includes("#5b5bf0"));assert(!ui.mark({iconKey:"bolt",color:"#f00;bad"}).includes("bad"));
 ui.detail(course);click("ov-course-detail-customization",{ov:"expand"});click("ov-course-detail-customization",{ov:"icon",icon:"thermal"});click("ov-course-detail-customization",{ov:"save-icon"});await wait();
 assert.equal(calls.at(-1).b.iconKey,"thermal");assert.equal(course.iconKey,"thermal");assert(rendered>0);
 console.log("PASS: preview, free/locked/paid icon picker, safe theme color and cloud edit");
 $("task-type").value="tema";$("task-due-date").value=ui.localDate();ui.refreshTask();assert($("ov-task-types").innerHTML.includes("data-type=\"examen\""));
 click("ov-task-types",{type:"examen"});assert.equal($("task-type").value,"examen");assert.equal($("ov-task-title").textContent,"Examen nou");assert($("ov-task-hint").textContent.includes("Exam Command Center"));
 click("ov-task-dates",{offset:"1"});assert.equal($("task-due-date").value,ui.localDate(1));assert.equal($("task-type").hidden,true);
 ui.clear();assert.equal(ui.selectedIcon(),"book");assert.equal($("ov-course-detail-customization").innerHTML,"");
 console.log("PASS: visual task types, preserved native values, local quick dates, logout cleanup");
 console.log("ALL POLISH UI TESTS PASSED (2)");
})().catch(e=>{console.error(e);process.exitCode=1;});
