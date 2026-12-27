"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "public", name), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
const app = read("app.js");
let passed = 0;
const pass = label => { passed++; console.log("PASS: " + label); };
function fragment(begin, end) {
  const a = app.indexOf(begin), b = app.indexOf(end, a + begin.length);
  assert.ok(a >= 0 && b > a, "Missing source anchor: " + begin);
  return app.slice(a,b);
}

async function loaderTests() {
  const scripts=[], timers=new Map();
  let nextTimer=0;
  const window={};
  const document={head:{append(s){scripts.push(s);}},createElement(tag){
    assert.equal(tag,"script");return {remove(){this.removed=true;}};
  }};
  const context={window,document,setTimeout(fn,ms){assert.equal(ms,30000);timers.set(++nextTimer,fn);return nextTimer;},clearTimeout:id=>timers.delete(id)};
  const html=read("index.html");
  assert.doesNotMatch(html,/<script[^>]+src="https:\/\/[^"]*(?:chart\.js|jspdf|opencv\.js)/i);
  assert.ok(html.indexOf("performance-loader.js?v=market-35.2.1") < html.indexOf("app.js?v=market-35.2.1"));
  assert.ok(html.includes('src="performance-loader.js?v=market-35.2.1"'));
  vm.runInNewContext(read("performance-loader.js"),context);
  assert.equal(scripts.length,0);
  assert.equal(timers.size,0);
  pass("Startup inserts no optional third-party scripts or timers");

  const load=window.OrbivyxLibraries.load;
  await assert.rejects(load("constructor"),/Unknown optional library/);
  const a=load("chart"),b=load("chart");
  assert.equal(a,b);
  assert.equal(scripts.length,1);
  assert.equal(scripts[0].src,"https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js");
  window.Chart=function(){};
  scripts[0].onload();
  await Promise.all([a,b]);
  await load("chart");
  assert.equal(scripts.length,1);
  assert.equal(timers.size,0);
  pass("Concurrent chart requests share one load; loaded library is reused");

  const pdf=load("pdf");
  assert.equal(scripts[1].src,"https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  assert.equal(scripts[1].referrerPolicy,"no-referrer");
  scripts[1].onerror();
  await assert.rejects(pdf,/could not be loaded/);
  assert.equal(scripts[1].removed,true);
  let retried=load("pdf");
  scripts[2].onload(); // success response, but no usable global
  await assert.rejects(retried,/did not initialize/);
  retried=load("pdf");
  window.jspdf={jsPDF:function(){}};
  scripts[3].onload();
  await retried;
  assert.equal(timers.size,0);
  pass("PDF loader handles connection failure, invalid response and successful retry");

  const cv=load("opencv");
  assert.equal(scripts[4].src,"https://docs.opencv.org/4.x/opencv.js");
  [...timers.values()][0]();
  await assert.rejects(cv,/timed out/);
  assert.equal(scripts[4].removed,true);
  const cvRetry=load("opencv");
  scripts[5].onload();
  await cvRetry;
  await load("opencv");
  assert.equal(scripts.length,6);
  assert.equal(timers.size,0);
  pass("OpenCV is lazy, supports timeout/retry and does not reload during runtime initialization");

  assert.match(fragment("async function createDocumentScannerPdf()","documentScannerContinueButton?.addEventListener"),/await window\.OrbivyxLibraries\.load\("pdf"\)/);
  assert.match(fragment("async function waitForDocumentScannerOpenCv(","function orderDocumentScannerCorners"),/await window\.OrbivyxLibraries\.load\("opencv"\)/);
  assert.match(fragment("async function waitForDocumentScannerOpenCv(","function orderDocumentScannerCorners"),/typeof candidate\.warpPerspective === "function"/);
  pass("Scanner retains its existing PDF export and OpenCV runtime readiness checks");
}
function node(initial=[]) {
  const classes=new Set(initial);
  return {textContent:"",classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c),toggle(c,force){if(force===undefined)force=!classes.has(c);if(force)classes.add(c);else classes.delete(c);}},addEventListener(){},getContext:()=>({})};
}
async function chartTests() {
  const ids={
    "tab-grades":node(["active"]),"grades-body":node(),"grades-chart":node(),
    "chart-empty-state":node(["hidden"]),"chart-load-status":node(["hidden"]),
    "chart-load-message":node(),"chart-load-retry":node(["hidden"])
  };
  ids["grades-chart"].parentElement=node();
  let calls=0,loads=0,created=0,destroyed=0,lastConfig,resolveLoad,rejectLoad;
  let points=[];
  function Chart(_ctx,config) {created++;lastConfig=config;this.destroy=()=>{destroyed++;};}
  const course={id:"c",grades:[]};
  const ctx=vm.createContext({
    gradesChartRequest:0,gradesChartInstance:null,
    state:{user:{id:"u"},courses:[course]},token:"session",activeGradesCourseId:"c",
    document:{getElementById:id=>ids[id],documentElement:{getAttribute:()=> "dark"}},
    getComputedStyle:()=>({getPropertyValue:()=>"#5b5bf0"}),
    computeAverageEvolution:()=>{calls++;return points;},
    computeGradingResult:()=>({policy:{mode:"weighted"},scaleMax:10}),
    gradingModeLabel:m=>m,
    window:{currentLang:"ro",devicePixelRatio:3,OrbivyxLibraries:{load(name){
      assert.equal(name,"chart");loads++;return new Promise((ok,fail)=>{resolveLoad=ok;rejectLoad=fail;});
    }}}
  });
  vm.runInContext(fragment("function releaseGradesChart()","function renderGradesBody()"),ctx);
  const run=()=>vm.runInContext("renderGradesChart()",ctx);
  await run();
  assert.equal(loads,0);assert.equal(calls,1);
  assert.equal(ids["chart-empty-state"].classList.contains("hidden"),false);
  assert.equal(ids["grades-chart"].parentElement.classList.contains("hidden"),true);
  ids["tab-grades"].classList.remove("active");
  points=[{label:"Lab",value:8}];
  await run();
  assert.equal(loads,0);assert.equal(calls,1);
  pass("Hidden charts and subjects without grades do not load Chart.js");

  ids["tab-grades"].classList.add("active");
  let work=run();
  assert.equal(loads,1);
  assert.match(ids["chart-load-message"].textContent,/încarcă/);
  rejectLoad(new Error("network"));
  await work;
  assert.equal(created,0);
  assert.equal(ids["chart-load-retry"].classList.contains("hidden"),false);
  pass("Chart load failure leaves the gradebook available and shows Retry");

  work=run();
  assert.equal(loads,2);
  ids["tab-grades"].classList.remove("active");
  vm.runInContext("releaseGradesChart()",ctx);
  ctx.window.Chart=Chart;resolveLoad();
  await work;
  assert.equal(created,0);
  pass("Leaving the tab during chart load prevents a late chart render");

  ids["tab-grades"].classList.add("active");
  await run();
  assert.equal(created,1);
  assert.equal(lastConfig.options.animation,false);
  assert.equal(lastConfig.options.devicePixelRatio,2);
  assert.deepEqual(Array.from(lastConfig.data.datasets[0].data),["8.00"]);
  assert.equal(lastConfig.options.scales.y.max,10);
  vm.runInContext("releaseGradesChart()",ctx);
  assert.equal(destroyed,1);
  assert.equal(ctx.gradesChartInstance,null);
  pass("Chart keeps grade data/scale intact, caps canvas density, disables animation and is destroyed");

  delete ctx.window.Chart;
  work=run();
  ctx.token="other";
  ctx.state.user={id:"other"};
  ctx.window.Chart=Chart;resolveLoad();await work;
  assert.equal(created,1);
  pass("Delayed chart load cannot render data from a previous login");

  assert.match(fragment("function switchTab(name)","/* ================= SWIPE GESTURES"),/name !== "grades"\) releaseGradesChart\(\)/);
  assert.match(fragment("function logout(force = false)",'document.getElementById("logout-btn").addEventListener'),/releaseGradesChart\(\)/);
  assert.match(fragment("function renderGradesTab()","function computeAverageEvolution"),/OrbivyxGradePlannerUI\?\.refresh\(\)\) \{\n\s*releaseGradesChart\(\)/);
  pass("Chart cleanup is wired to navigation, logout and the planner view");
}
function homeTests() {
  let visible=true,calls=0,now=10000;
  const ctx=vm.createContext({
    state:{user:{id:"u"}},homeAttendanceVisible:()=>visible,
    homeAttendanceRender:()=>calls++,renderHomeContextual:()=>calls++,
    Date:{now:()=>now},document:{addEventListener(){}},window:{addEventListener(){}},
    setInterval(){}
  });
  vm.runInContext(fragment("function tickVisibleHome()","window.renderHomeFocusCard"),ctx);
  vm.runInContext(fragment("let lastHomeResume = 0;","function homeAttendanceType"),ctx);
  vm.runInContext("tickVisibleHome()",ctx);
  assert.equal(calls,1);
  visible=false;vm.runInContext("tickVisibleHome();refreshHomeOnResume()",ctx);
  assert.equal(calls,1);
  visible=true;vm.runInContext("refreshHomeOnResume();refreshHomeOnResume()",ctx);
  assert.equal(calls,2);
  now+=1001;vm.runInContext("refreshHomeOnResume()",ctx);
  assert.equal(calls,3);
  assert.doesNotMatch(fragment("let lastHomeResume = 0;","function homeAttendanceType"),/invalidateHomeAttendance\(\)/);
  assert.match(fragment("function renderHome()","/* ================= GRADES"),/if \(!state\.user \|\| !document\.getElementById\("tab-home"\)\?\.classList\.contains\("active"\)\) return;/);
  pass("Background Home ticks stop; focus and visibility events share one TTL-respecting refresh");
  ctx.state.user=null;vm.runInContext("tickVisibleHome();refreshHomeOnResume()",ctx);
  assert.equal(calls,3);
  pass("No Home refresh without an authenticated user");
}
async function countsTest() {
  const grid={innerHTML:"",querySelectorAll:()=>[]};
  const courses=[{id:"a",name:"Alpha"},{id:"b",name:"Beta"},{id:"c",name:"Gamma"}];
  const notes=[{course_id:"a"},{course_id:"a"},{course_id:"b"},{course_id:null}];
  const tasks=[{course_id:"a",status:"open"},{course_id:"a",status:"done"},{course_id:"c",status:"open"},{course_id:"c",status:"open"}];
  let noteReads=0,taskReads=0;
  const wrap=(rows,inc)=>rows.map(row=>new Proxy(row,{get(target,key){if(key==="course_id")inc();return target[key];}}));
  const ctx=vm.createContext({
    state:{courses,notes:wrap(notes,()=>noteReads++),tasks:wrap(tasks,()=>taskReads++)},
    document:{getElementById:()=>grid},window:{},t:k=>k
  });
  vm.runInContext(fragment("function escapeHtml(str)","/* ===== Meniul de acțiuni pentru orar ===== */"),ctx);
  vm.runInContext(fragment("async function renderCourses()","async function openCourseDetail"),ctx);
  await vm.runInContext("renderCourses()",ctx);
  assert.match(grid.innerHTML,/Alpha[\s\S]*?2 notes_count<\/span><span>1 active_tasks_count/);
  assert.match(grid.innerHTML,/Beta[\s\S]*?1 notes_count<\/span><span>0 active_tasks_count/);
  assert.match(grid.innerHTML,/Gamma[\s\S]*?0 notes_count<\/span><span>2 active_tasks_count/);
  // One pass over notes/tasks, not one full scan per subject.
  assert.equal(noteReads,8);assert.equal(taskReads,6);
  pass("Course counters preserve values and index notes/tasks in one pass each");
}
(async()=>{await loaderTests();await chartTests();homeTests();await countsTest();console.log("ALL PERFORMANCE TESTS PASSED ("+passed+")");})().catch(error=>{console.error(error);process.exitCode=1;});
