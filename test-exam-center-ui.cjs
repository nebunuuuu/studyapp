"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),M=require("./public/exam-center-model");
const wait=()=>new Promise(r=>setImmediate(r));
(async()=>{
 let html="",active=true,online=true,pass=true,lose=false,conflict=false,newExam=0,paywall=0,sequence=0;
 const handlers={},events={},host={set innerHTML(v){html=v;},get innerHTML(){return html;},replaceChildren(){html="";},addEventListener(k,f){handlers[k]=f;},querySelector(){return null;},contains(){return false;}};
 let remote={revision:0,plan:M.empty()},calls=[];
 const state={user:{id:"A"},wallet:{semesterPassActive:true,semesterPassExpiresAt:"2099-01-01"},courses:[{id:"c",name:"Energy"}],tasks:[{id:"E",title:"<Exam>",type:"examen",due:M.today(),status:"todo",course_id:"c"}]};
 const navigator={get onLine(){return online;}};
 const window={currentLang:"ro",OrbivyxExamModel:M,OrbivyxMathStudio:{activePass:()=>pass,openPass(){paywall++;}},OrbivyxOfflineEdit:{offline:()=>!online},addEventListener(k,f){events[k]=f;}};
 const taskType={value:""},document={activeElement:null,getElementById(id){return id==="exam-center-host"?host:id==="tab-exam-center"?{classList:{contains:()=>active}}:id==="new-task-btn"?{click(){newExam++;}}:id==="task-type"?taskType:null;}};
 const ctx={window,document,state,token:"abc",navigator,crypto:{randomUUID:()=>String(++sequence)},Date,Intl,AbortController,setTimeout:(...a)=>{const t=setTimeout(...a);t.unref();return t;},clearTimeout,setInterval:()=>1,clearInterval(){},confirm:()=>true,switchTab(){active=false;},FormData:class{constructor(t){this.t=t;}get(k){return this.t.fields[k];}},fetch:async(url,opts)=>{
  calls.push({url,method:opts.method,body:opts.body?JSON.parse(opts.body):null,auth:opts.headers.Authorization});
  if(opts.method==="PUT"){
   const b=JSON.parse(opts.body);
   if(conflict){conflict=false;remote={revision:remote.revision+1,plan:{...remote.plan,dailyMinutes:120}};return {ok:false,status:409,json:async()=>({...remote,error:"plan_conflict"})};}
   if(!M.same(remote.plan,b.plan)){assert.equal(b.revision,remote.revision);remote={revision:remote.revision+1,plan:b.plan};}
   if(lose){lose=false;throw Error("lost");}
  }
  return {ok:true,status:200,json:async()=>structuredClone(remote)};
 }};
 vm.runInNewContext(fs.readFileSync("public/exam-center.js","utf8"),ctx);
 const ui=window.OrbivyxExamCenter,click=(ec,exam,topic,minutes)=>handlers.click({target:{closest:()=>({dataset:{ec,exam,topic,minutes},disabled:false})}});
 const form=(title,minutes)=>handlers.submit({target:{matches:()=>true,fields:{title,minutes}},preventDefault(){}});
 state.tasks.push({id:"F",title:"Electric",type:"examen",due:new Date((M.dayNumber(M.today())+3)*86400000).toISOString().slice(0,10),status:"todo",course_id:"c"},{id:"G",title:"Fluids",type:"examen",due:new Date((M.dayNumber(M.today())+12)*86400000).toISOString().slice(0,10),status:"todo",course_id:"c"});
 ui.open();await wait();assert(html.includes("Misiunea de azi"));assert(html.includes("Orizontul sesiunii"));assert(html.includes("<strong>3</strong><small>zile"));assert(html.includes("<strong>12</strong><small>zile"));assert(html.includes("&lt;Exam&gt;"));assert(!html.includes("<Exam>"));
 click("new");assert.equal(newExam,1);assert.equal(taskType.value,"examen");
 click("exam","E");assert(html.includes("Ce ai de învățat?"));form("Capitol <script>",60);await wait();
 assert.equal(remote.plan.plans[0].topics[0].title,"Capitol <script>");assert(html.includes("Capitol &lt;script&gt;"));assert(!html.includes("<script>"));
 click("today");assert(html.includes("60 min")||html.includes("1 h"));click("start","E","1",25);assert(html.includes("SESIUNE DE STUDIU"));assert(html.includes("25:00"));click("pause");assert(html.includes("Continuă"));click("finish");await wait();assert.equal(remote.plan.plans[0].topics[0].done,25);assert.equal(remote.plan.spent,25);assert(!html.includes("SESIUNE DE STUDIU"));
 console.log("PASS: native exam creation, escaped user data, cloud topic save and focus timer with explicit completion");
 lose=true;click("log","E","1",25);await wait();assert(html.includes("Reîncearcă"));assert.equal(remote.plan.spent,50);const attempted=calls.at(-1).body;click("retry");await wait();assert.equal(remote.plan.spent,50);assert.deepEqual(calls.at(-1).body,attempted);
 conflict=true;click("log","E","1",10);await wait();assert(html.includes("alt dispozitiv"));assert.equal(remote.plan.spent,50);assert.equal(remote.plan.dailyMinutes,120);
 online=false;events.offline();const count=calls.length;click("log","E","1",10);assert.equal(calls.length,count);assert(html.includes("Offline"));online=true;
 console.log("PASS: lost-response retry is idempotent, remote conflict retained, offline writes prevented");
 pass=false;ui.refresh();assert(html.includes("Explorează Semester Pass"));click("pass");assert.equal(paywall,1);
 active=true;ui.guardLogout(true);assert.equal(html,"");state.user={id:"B"};ctx.token="new";remote={revision:0,plan:M.empty()};ui.open();await wait();assert(!html.includes("Capitol &lt;script&gt;"));assert.equal(calls.at(-1).auth,"Bearer new");
 console.log("PASS: free preview and paywall link, logout clears private plan, new account uses new token");
 console.log("ALL EXAM CENTER UI TESTS PASSED (3)");
})().catch(e=>{console.error(e);process.exitCode=1;});
