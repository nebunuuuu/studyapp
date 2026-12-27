"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name =>
  fs.readFileSync(path.join(__dirname, "public", name), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
let passed = 0;
const pass = label => { passed++; console.log("PASS: " + label); };
const origin = "https://orbivyx.example";
const key = req => typeof req === "string" ? req : req.url;
function fakeWorker() {
  const handlers = {}, stores = new Map(), deleted = [], network = [];
  let offline = false, skip = 0, claimed = 0, failInstall = false;
  const cacheStorage = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return {
        async addAll(requests) {
          if (failInstall) throw new Error("asset unavailable");
          requests.forEach(req => {
            assert.equal(req.cache, "reload");
            map.set(key(req), "cached:" + key(req));
          });
        },
        async match(req) {return map.get(key(req));}
      };
    },
    async keys() {return [...stores.keys()];},
    async delete(name) {deleted.push(name);return stores.delete(name);}
  };
  const ctx = vm.createContext({
    URL, Request, Response, caches: cacheStorage,
    self: {location:{origin},addEventListener:(type,fn)=>handlers[type]=fn,
      skipWaiting:async()=>{skip++;},clients:{claim:async()=>{claimed++;}}},
    fetch: async (req, opts) => {
      network.push({url:req.url,opts});
      if (offline) throw new Error("offline");
      return new Response("network:" + req.url);
    }
  });
  vm.runInContext(read("sw.js"),ctx);
  const event = async type => {
    let promise;
    handlers[type]({waitUntil:p=>{promise=p;}});
    await promise;
  };
  function request(route, mode="cors", method="GET") {
    let promise;
    handlers.fetch({request:{url:new URL(route, origin).href, mode, method},respondWith:p=>promise=p});
    return promise;
  }
  return {ctx,handlers,stores,deleted,network,event,request,
    setOffline:v=>offline=v,setFail:v=>failInstall=v,getCounts:()=>({skip,claimed})};
}

async function workerTests() {
  const h=fakeWorker();
  const assets=Array.from(vm.runInContext("SHELL_FILES",h.ctx));
  const html=read("index.html");
  const refs=[...html.matchAll(/(?:src|href)="(\/?[A-Za-z0-9._/-]+\.(?:js|css|json|png)(?:\?[^"]*)?)"/g)].map(m=>"/"+m[1].replace(/^\//,""));
  for (const ref of refs) {
    assert.ok(assets.includes(ref), "Missing shell entry: "+ref);
    if (/\.(?:js|css)\?/.test(ref)) assert.ok(ref.endsWith("?v=market-35.2.1"));
    if (/\.(?:js|css)$/.test(ref)) assert.fail("Unversioned local asset: "+ref);
  }
  assert.equal(assets.length,new Set(assets).size);
  assert.ok(assets.every(a=>!/^\/(?:api|auth)(?:\/|$)/.test(a)));
  pass("HTML and all local release assets match the service worker");

  h.setFail(true);
  await assert.rejects(h.event("install"),/asset unavailable/);
  assert.equal(h.getCounts().skip,0);
  h.setFail(false);
  await h.event("install");
  assert.equal(h.getCounts().skip,1);
  pass("Activation requested only after successful shell caching");

  h.stores.set("orbivyx-shell-v12",new Map());
  h.stores.set("unrelated-cache",new Map());
  await h.event("activate");
  assert.deepEqual(h.deleted,["orbivyx-shell-v12"]);
  assert.ok(h.stores.has("unrelated-cache"));
  assert.equal(h.getCounts().claimed,1);
  pass("Only old Orbivyx shell caches are removed");

  let r=await h.request("/","navigate");
  assert.equal(await r.text(),"network:"+origin+"/");
  assert.equal(h.network.at(-1).opts.cache,"no-cache");
  pass("Online navigation requests fresh HTML");
  r=await h.request("/app.js?v=market-35.2.1");
  assert.equal(r,"cached:"+origin+"/app.js?v=market-35.2.1");
  pass("Versioned static asset uses matching release cache");
  assert.equal(h.request("/app.js?v=older"),undefined);
  assert.equal(h.request("/uploads/personal.pdf"),undefined);
  assert.equal(h.request("/?token=fake","navigate"),undefined);
  assert.equal(h.request("/auth/google/callback?code=fake","navigate"),undefined);
  assert.equal(h.request("https://other.example/x.js"),undefined);
  assert.equal(h.request("/style.css?v=market-35.2.1","cors","POST"),undefined);
  pass("Unknown, personal, query-token and cross-origin requests bypass the shell cache");

  r=await h.request("/api/courses");
  assert.equal(await r.text(),"network:"+origin+"/api/courses");
  assert.equal(h.network.at(-1).opts.cache,"no-store");
  r=await h.request("/auth/me");
  assert.equal(h.network.at(-1).opts.cache,"no-store");
  assert.equal(r.status,200);
  pass("API and authentication are fetched without caching");

  h.setOffline(true);
  r=await h.request("/api/schedule/shares/import","cors","POST");
  assert.equal(r.status,503);
  assert.equal(r.headers.get("Cache-Control"),"no-store");
  assert.equal(r.headers.get("X-Orbivyx-Offline"),"1");
  assert.ok((await r.json()).error);
  r=await h.request("/auth/me");
  assert.equal(r.status,503);
  pass("Offline API/auth requests return an explicit 503");
  assert.equal(await h.request("/","navigate"),"cached:"+origin+"/index.html");
  assert.equal(await h.request("/index.html","navigate"),"cached:"+origin+"/index.html");
  pass("Offline fallback is limited to the public HTML shell");
  let reply;
  h.handlers.message({data:{type:"ORBIVYX_SHELL_VERSION"},source:{postMessage:v=>{reply=v;}}});
  assert.equal(reply.release,"market-35.2.1");
  pass("Worker reports its release for update notices");
}
async function noticeTests() {
  const handlers={}, docHandlers={}, winHandlers={}, elems={};
  let reloads=0,updates=0,replyRequests=0,now=1000000,appended=0;
  const makeNode=()=>({hidden:false,textContent:"",handlers:{},addEventListener(k,f){this.handlers[k]=f;},setAttribute(k,v){this[k]=v;}});
  const controller={postMessage(v){assert.equal(v.type,"ORBIVYX_SHELL_VERSION");replyRequests++;}};
  const navigator={
    onLine:true,serviceWorker:{controller,addEventListener:(k,f)=>handlers[k]=f,
      register:async(url,opts)=>{assert.equal(url,"/sw.js");assert.equal(opts.updateViaCache,"none");return {update:async()=>{updates++;}};}}
  };
  const context={
    navigator,
    document:{readyState:"loading",hidden:false,documentElement:{lang:"ro"},body:{append(){appended++;}},
      createElement(){const node=makeNode();node.querySelector=s=>elems[s]??(elems[s]=makeNode());elems.banner=node;return node;},
      addEventListener:(k,f)=>docHandlers[k]=f},
    window:{location:{reload(){reloads++;}},addEventListener:(k,f)=>winHandlers[k]=f},
    MutationObserver:class {observe(){}},
    Date:{now:()=>now}
  };
  vm.runInNewContext(read("campus-release.js"), context);
  await winHandlers.load();
  assert.equal(replyRequests,1);
  handlers.message({source:controller,data:{type:"ORBIVYX_SHELL_VERSION",release:"market-35.2.1"}});
  assert.equal(appended,0);
  handlers.message({source:{},data:{type:"ORBIVYX_SHELL_VERSION",release:"untrusted"}});
  assert.equal(appended,0);
  pass("No update notice on first install or matching page/worker versions");
  handlers.controllerchange();
  assert.equal(replyRequests,2);
  handlers.message({source:controller,data:{type:"ORBIVYX_SHELL_VERSION",release:"campus-30.7"}});
  assert.equal(appended,1);
  assert.equal(reloads,0);
  elems[".orn-dismiss"].handlers.click();
  assert.equal(elems.banner.hidden,true);
  handlers.message({source:controller,data:{type:"ORBIVYX_SHELL_VERSION",release:"campus-30.7"}});
  assert.equal(elems.banner.hidden,true);
  handlers.message({source:controller,data:{type:"ORBIVYX_SHELL_VERSION",release:"campus-30.8"}});
  assert.equal(elems.banner.hidden,false);
  elems[".orn-reload"].handlers.click();
  assert.equal(reloads,1);
  pass("Update notice can be dismissed; reload only happens after explicit click");
  await winHandlers.focus();
  assert.equal(updates,0);
  now+=300001;
  await docHandlers.visibilitychange();
  assert.equal(updates,1);
  await winHandlers.focus();
  assert.equal(updates,1);
  pass("Update checks are throttled on returning to the app");
}
async function sharingTests() {
  const source=read("schedule-sharing-ui.js");
  const fragment=source.slice(source.indexOf("  async function execute(body)"),source.indexOf("  function close()"));
  assert.ok(fragment.includes("async function refreshImportedData"));
  let failRefresh=true,imports=0,reads=0,rendered=0,invalidated=0,active=true,deferred;
  const state={courses:[],scheduleEntries:[]};
  const ctx=vm.createContext({
    state,active:()=>active,requireOk:v=>v,savePending:()=>{},clearPending:()=>{},
    result:null,stage:"review",prepared:{},preview:{},code:"ORB",refreshFailed:false,
    api:async(method,url)=>{
      if(method==="POST"){imports++;return {result:{counts:{}}};}
      reads++;
      if (deferred) await deferred;
      if(failRefresh)throw new Error("connection");
      return [url];
    },
    renderAll:()=>rendered++,
    window:{invalidateHomeAttendance:()=>invalidated++}
  });
  vm.runInContext(fragment,ctx);
  await vm.runInContext('execute({requestId:"fake"})',ctx);
  assert.equal(ctx.stage,"success");
  assert.equal(ctx.refreshFailed,true);
  assert.equal(imports,1);
  failRefresh=false;
  await vm.runInContext("refreshImportedData()",ctx);
  assert.equal(imports,1);
  assert.equal(reads,4);
  assert.equal(rendered,1);
  assert.equal(invalidated,1);
  assert.equal(ctx.refreshFailed,false);
  assert.deepEqual(state.courses,["/courses"]);
  pass("Refresh failure after successful import can be retried without another import");
  const old=state.courses;
  let release;
  deferred=new Promise(r=>release=r);
  const running=vm.runInContext("refreshImportedData()",ctx);
  active=false;release();await running;
  assert.equal(state.courses,old);
  assert.equal(rendered,1);
  assert.ok(source.includes("token===ownerToken"));
  pass("Late import refresh does not write into a different session");
}
async function summaryTests() {
  const source=read("app.js");
  const start=source.indexOf("let summaryRenderSequence = 0;");
  const end=source.indexOf("/* ================= REMINDERS",start);
  assert.ok(start>=0&&end>start);
  let jobs=[],toasts=0;
  const body={innerHTML:""};
  const ctx=vm.createContext({
    state:{user:{id:"a"},courses:[]},token:"a",
    document:{getElementById:id=>id==="summary-body"?body:{classList:{add(){},remove(){}}}},
    api:()=>new Promise((resolve,reject)=>jobs.push({resolve,reject})),
    showToast:()=>toasts++,t:v=>v,escapeHtml:v=>String(v),
    window:{currentLang:"ro"},computeGradingResult:()=>null
  });
  vm.runInContext(source.slice(start,end),ctx);
  let first=vm.runInContext("renderSummaryTab()",ctx);
  let second=vm.runInContext("renderSummaryTab()",ctx);
  jobs[1].resolve([{period:"newest",courses:[]}]);await second;
  jobs[0].resolve([{period:"stale",courses:[]}]);await first;
  assert.ok(body.innerHTML.includes("newest")&&!body.innerHTML.includes("stale"));
  pass("Latest Summary request wins when responses arrive out of order");
  first=vm.runInContext("renderSummaryTab()",ctx);
  ctx.token="b";ctx.state.user={id:"b"};
  jobs[2].reject(new Error("old session"));await first;
  assert.equal(toasts,0);
  pass("Summary ignores stale requests after account changes");
}
async function sessionTests() {
  const source=read("app.js");
  const begin=source.indexOf("async function bootstrapFailure(");
  const end=source.indexOf("  const coreController = new AbortController();",begin);
  assert.ok(begin>=0&&end>begin);
  const fragment=source.slice(begin,end)+"}";
  let status=503,removed=0,notices=0;
  const ctx=vm.createContext({
    token:"session",state:{user:null},AUTH:"/auth",authHeaders:()=>({}),
    fetch:async()=>({ok:false,status}),AbortController,setTimeout,clearTimeout,
    localStorage:{removeItem(){removed++;}},
    window:{currentLang:"ro"},showToast:()=>notices++,
    loginScreen:{classList:{remove(){}}},appScreen:{classList:{add(){}}}
  });
  vm.runInContext(fragment,ctx);
  await vm.runInContext("bootstrapApp()",ctx);
  assert.equal(ctx.token,"session");assert.equal(removed,0);assert.equal(notices,1);
  status=401;
  await vm.runInContext("bootstrapApp()",ctx);
  assert.equal(ctx.token,null);assert.equal(removed,1);
  pass("Temporary server failure preserves session token; 401 still clears it");
}
(async()=>{await workerTests();await noticeTests();await sharingTests();await summaryTests();await sessionTests();console.log("ALL CAMPUS RELEASE TESTS PASSED ("+passed+")");})().catch(error=>{console.error(error);process.exitCode=1;});
