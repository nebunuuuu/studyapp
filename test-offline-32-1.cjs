"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const core = require("./public/offline-store.js");
const source = name => fs.readFileSync(path.join(__dirname, "public", name), "utf8").replace(/\r\n/g, "\n");
let passed = 0;
const pass = title => { passed++; console.log("PASS: " + title); };
const now = Date.now();
const mint = (id, salt = "one", expiry = Math.floor(now / 1000) + 3600) =>
  Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url") + "." +
  Buffer.from(JSON.stringify({ userId: id, exp: expiry })).toString("base64url") + "." + salt;
const tokenA = mint("A"), tokenB = mint("B"), anotherA = mint("A","two");
const user = id => ({ id, name:"Student "+id, language:"ro", email:"private@example.invalid", password:"never-store" });
const fixture = id => ({
  courses:[{id:"course-"+id,user_id:id,name:"Matematică",professor:"Prof",period:"Semestrul 1",
    gradingCategories:[{id:"exam",name:"Examen"}],grades:[{id:"grade",categoryId:"exam",label:"Test",value:0,maxValue:10}],
    resources:[{secret:"private.pdf"}],flashcardDecks:[]}],
  notes:[{id:"note-"+id,user_id:id,title:"Notiță "+id,content:"<img src=x onerror=alert(1)>\nText",course_id:"course-"+id,updated_at:"2026-12-27"}],
  tasks:[{id:"task-"+id,user_id:id,title:"Task",course_id:"course-"+id,due:"2026-12-30",status:"done"}],
  scheduleEntries:[{id:"schedule-"+id,user_id:id,title:"Curs",course_id:"course-"+id,day:1,startTime:"08:00",endTime:"10:00",room:"A101",parity:"odd"}],
  sessions:[{id:"attendance-"+id,courseId:"course-"+id,status:"present",sessionDate:"2026-12-21"}],
  wallet:{balance:999}, token:"never-store"
});
async function modelTests() {
  const a = await core.identity(tokenA,"A",now), b = await core.identity(tokenB,"B",now);
  assert.equal(a.userId,"A"); assert.equal(a.fingerprint.length,64);
  assert.equal(await core.identity(tokenA,"B",now),null);
  assert.equal(await core.identity(mint("A","expired",Math.floor(now/1000)-1),null,now),null);
  assert.equal(await core.identity("invalid",null,now),null);
  pass("Offline identity requires unexpired JWT claims and matches verified account");
  const rec=core.createSnapshot(a,user("A"),fixture("A"),now);
  assert(core.valid(rec,a,now));
  assert(!core.valid(rec,b,now)); assert(!core.valid(rec,await core.identity(anotherA,"A"),now));
  assert(!core.valid(rec,a,rec.expiresAt)); assert(!core.valid({...rec,savedAt:now+1},a,now));
  assert.equal(rec.expiresAt,Math.min(a.expiry,now+core.MAX_AGE));
  pass("Snapshot bound to exact previous token fingerprint; different login and expired copy denied");
  assert.equal(rec.data.courses[0].grades[0].value,0);
  assert.equal(rec.data.notes[0].content,fixture("A").notes[0].content);
  const json=JSON.stringify(rec);
  for(const secret of [tokenA,"private@example.invalid","never-store","private.pdf","wallet","password"]) assert(!json.includes(secret));
  pass("Projection retains grades, notes, schedule, tasks and attendance but not credentials, wallet or documents");
  assert.throws(()=>core.createSnapshot(a,user("A"),{...fixture("A"),notes:fixture("B").notes},now));
  assert.throws(()=>core.createSnapshot(a,user("A"),{...fixture("A"),sessions:null},now));
  assert.throws(()=>core.createSnapshot(a,user("B"),fixture("A"),now));
  assert.throws(()=>core.createSnapshot(a,user("A"),{...fixture("A"),notes:[{id:"big",content:"x".repeat(9*1024*1024)}]},now));
  pass("Wrong owner, incomplete lists and oversized copies rejected");
  assert(core.unavailable({status:503})); assert(core.unavailable({offlineNetwork:true}));
  for(const status of [400,401,403,404,409,500]) assert(!core.unavailable({status}));
  pass("Only transport failures and transient gateway failures permit fallback");
}
// In-memory IndexedDB transaction harness. Browser validation is a separate manual test.
function fakeIDB() {
  let record=null, exists=false, failWrite=false;
  const api={
    failNextWrite(){failWrite=true;},
    open(){
      const req={};
      const db={
        objectStoreNames:{contains:()=>exists},createObjectStore(){exists=true;},close(){},
        transaction(){
          let aborted=false, writes=[];
          const tx={error:null, abort(){aborted=true;tx.error=new Error("Aborted");queueMicrotask(()=>tx.onabort?.());},
            objectStore(){return {
              get(){const r={};queueMicrotask(()=>{r.result=record?structuredClone(record):undefined;r.onsuccess?.();});return r;},
              put(v){writes.push(()=>record=structuredClone(v));},
              delete(){writes.push(()=>record=null);}
            }}};
          setImmediate(()=>{
            if(aborted)return;
            if(failWrite&&writes.length){failWrite=false;tx.error=new Error("Quota exceeded");tx.onabort?.();return;}
            writes.forEach(fn=>fn());tx.oncomplete?.();
          });
          return tx;
        }
      };
      queueMicrotask(()=>{req.result=db;if(!exists)req.onupgradeneeded?.();req.onsuccess?.();});
      return req;
    }
  };return api;
}
async function storageTests() {
  const db=fakeIDB();global.indexedDB=db;
  const a=await core.identity(tokenA,"A"), b=await core.identity(tokenB,"B");
  const x=core.createSnapshot(a,user("A"),fixture("A")),y=core.createSnapshot(b,user("B"),fixture("B"));
  assert.equal(await core.read(),null);
  assert.equal(await core.write(x),true);assert.deepEqual(await core.read(),x);
  assert.equal(await core.write(y,()=>false),false);assert.deepEqual(await core.read(),x);
  db.failNextWrite();await assert.rejects(core.write(y));assert.deepEqual(await core.read(),x);
  pass("Read/write transaction guards and failed write preserve last complete snapshot");
  await core.write(y);await core.remove(r=>r.fingerprint===a.fingerprint);
  assert.deepEqual(await core.read(),y);
  await core.remove(r=>r.fingerprint===b.fingerprint);assert.equal(await core.read(),null);
  pass("Old-account removal cannot erase another account's copy");
}
function fakeNode(tag="div") {
  let own="";
  const events={};
  return {tag,children:[],dataset:{},hidden:false,disabled:false,open:false,attributes:{},
    get textContent(){return own+this.children.map(x=>x.textContent).join("");},
    set textContent(v){own=String(v??"");this.children=[];},
    get childElementCount(){return this.children.length;},
    setAttribute(k,v){this.attributes[k]=v;}, append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){own="";this.children=nodes;},
    addEventListener(type,fn){events[type]=fn;}, dispatch(type,event={}){return events[type]?.(event);},
    querySelectorAll(){return this.children;}, showModal(){this.open=true;},close(){this.open=false;},
    classList:{add(){},remove(){}}
  };
}
async function controllerTests() {
  global.indexedDB=fakeIDB();
  const memory=new Map([["studyapp_token",tokenA]]);
  const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
  const nodes={}, listeners={}, docListeners={}, swListeners={}, requests=[];
  const get=id=>nodes[id]??(nodes[id]=fakeNode());
  const nav=get("offline-tabs");
  for(const k of ["schedule","courses","notes","tasks"]){let btn=fakeNode("button");btn.dataset.offlineTab=k;nav.append(btn);}
  const document={documentElement:{lang:"ro"},hidden:false,getElementById:get,createElement:fakeNode,
    addEventListener:(type,fn)=>docListeners[type]=fn};
  let activeUser="A",data=fixture("A"),failNotes=false,pause=null,live=true,logoutCount=0,reloads=0,confirm=true;
  const worker={postMessage(){queueMicrotask(()=>swListeners.message?.({source:worker,data:{type:"ORBIVYX_SHELL_VERSION",release:"market-35.2.1"}}));}};
  let persistRequests=0,grant=false;
  const navigator={onLine:true,storage:{persisted:async()=>false,persist:async()=>{persistRequests++;return grant;}},serviceWorker:{controller:worker,addEventListener:(type,fn)=>swListeners[type]=fn}};
  const window={indexedDB:global.indexedDB,crypto:global.crypto,OrbivyxOfflineStore:core,confirm:()=>confirm,
    addEventListener:(type,fn)=>listeners[type]=fn,location:{reload(){reloads++;}},
    logout(){logoutCount++;const tok=localStorage.getItem("studyapp_token");window.OrbivyxOffline.revoke(tok);localStorage.removeItem("studyapp_token");}};
  const timers=new Map();let sequence=0;
  const schedule=(fn,ms)=>{let id=++sequence;timers.set(id,{fn,ms});return id;};
  const cancel=id=>timers.delete(id);
  const fetch=async (url,opts)=>{
    requests.push(url);
    assert.equal(opts.cache,"no-store");
    if(pause) await pause;
    if(!live)throw new TypeError("Offline");
    if(url==="/auth/me")return {ok:true,json:async()=>({user:user(activeUser)})};
    if(failNotes&&url==="/api/notes")return {ok:false,status:503};
    const values={"/api/courses":data.courses,"/api/notes":data.notes,"/api/tasks":data.tasks,
      "/api/schedule":data.scheduleEntries,"/api/attendance/v2/sessions":{sessions:data.sessions}};
    return {ok:true,json:async()=>structuredClone(values[url])};
  };
  vm.runInNewContext(source("offline-mode.js"),{window,document,navigator,localStorage,fetch,AbortController,
    Date,structuredClone,Promise,Error,MutationObserver:class{observe(){}},setTimeout:schedule,clearTimeout:cancel});
  const ctrl=window.OrbivyxOffline;
  const settle=async()=>{await new Promise(r=>setTimeout(r,20));for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};
  const until=async(predicate,label)=>{
    const deadline=Date.now()+2500;
    while(Date.now()<deadline){
      if(await predicate())return;
      await new Promise(r=>setTimeout(r,10));
    }
    assert.fail(label);
  };
  await ctrl.authenticated(tokenA,user("A"),data);await settle();
  let rec=await core.read();assert.equal(rec.owner,"A");
  assert.equal(requests.length,1); // The four core groups came from login already.
  assert.equal(localStorage.getItem(core.CONSENT),(await core.identity(tokenA,"A")).fingerprint);
  assert(get("offline-status").textContent.includes("Disponibil offline"));
  assert.equal(get("offline-refresh").hidden,true);
  pass("Verified login enables automatic local copy without a click or redundant bootstrap requests");
  assert.equal(persistRequests,0);assert(!get("offline-persist").hidden);
  await get("offline-persist").dispatch("click");await settle();
  assert.equal(persistRequests,1);assert(get("offline-persist-status").textContent.includes("nu a acordat"));
  grant=true;await get("offline-persist").dispatch("click");await settle();
  assert.equal(persistRequests,2);assert(get("offline-persist").hidden);
  assert(get("offline-persist-status").textContent.includes("persistentă acordată"));
  pass("Persistent storage requested only by deliberate click; denial never promises protection");

  const period=()=>[...timers.entries()].find(([,x])=>x.ms>=299000&&x.ms<=300000);
  assert(period(),"Missing five-minute refresh");
  requests.length=0;document.hidden=true;docListeners.visibilitychange();
  assert(!period());assert.equal(requests.length,0);
  document.hidden=false;docListeners.visibilitychange();
  const periodic=period();assert(periodic);
  timers.delete(periodic[0]);periodic[1].fn();await settle();
  assert.equal(requests.length,5);assert(period());
  pass("Five-minute copy refresh runs only in the foreground and re-arms after completion");
  requests.length=0;ctrl.changed("GET","/notes",tokenA);ctrl.changed("POST","/wallet/daily-bonus",tokenA);ctrl.changed("POST","/schedule/shares/plan",tokenA);ctrl.changed("POST","/schedule/scan/preview",tokenA);
  assert.equal([...timers.values()].filter(x=>x.ms===2200).length,0);
  data.notes[0].title="Updated";
  ctrl.changed("PUT","/notes/note-A",tokenA);ctrl.changed("PUT","/notes/note-A",tokenA);
  const scheduled=[...timers.entries()].filter(([,x])=>x.ms===2200);
  assert.equal(scheduled.length,1);timers.delete(scheduled[0][0]);scheduled[0][1].fn();await settle();
  assert.equal(requests.length,5);assert.equal((await core.read()).data.notes[0].title,"Updated");
  pass("Only acknowledged study writes trigger one debounced refresh; wallet and reads ignored");
  rec=await core.read();failNotes=true;await get("offline-refresh").dispatch("click");await settle();
  assert.deepEqual(await core.read(),rec);assert(get("offline-status").textContent.includes("Actualizare nereușită"));failNotes=false;
  pass("Partial refresh failure retains prior copy and signals the problem");
  live=false;navigator.onLine=false;listeners.offline();await settle();
  assert(!get("offline-workspace").open);assert(!period());
  pass("Warm connection loss does not block the normal application");
  assert(await ctrl.openFallback(tokenA,undefined,true));
  assert(get("offline-workspace").open);assert(get("offline-content").textContent.includes("Curs"));
  nav.dispatch("click",{target:{closest:()=>nav.children[1]}});
  assert(get("offline-content").textContent.includes("0 / 10"));assert(get("offline-content").textContent.includes("Prezent"));
  nav.dispatch("click",{target:{closest:()=>nav.children[2]}});
  assert(get("offline-content").textContent.includes("<img src=x onerror=alert(1)>"));
  assert.equal(get("offline-content").children[0].children[1].tag,"p");
  pass("Cold fallback workspace is read-only and untrusted note text is not HTML");
  window.OrbivyxOfflineEdit={attach:async()=>true,overlaySnapshot(){},recoveryStatus:()=>({ready:true,count:1,error:false})};
  const cold=await ctrl.openFallback(tokenA,undefined,true);assert(cold);assert(get("offline-workspace").open);
  assert(get("offline-draft-hint").textContent.includes("1 modificare păstrată local"));
  window.OrbivyxOfflineEdit.recoveryStatus=()=>({ready:false,count:0,error:true});
  assert(await ctrl.openFallback(tokenA,undefined,true));
  assert(get("offline-draft-hint").textContent.includes("nu au putut fi verificate"));
  delete window.OrbivyxOfflineEdit;
  pass("Cold fallback distinguishes recovered edits from unreadable outbox");

  assert.equal(await ctrl.openFallback(tokenB,undefined,true),false);
  assert.equal(await ctrl.openFallback(anotherA,undefined,true),false);
  pass("Cold fallback accepts only previously authenticated exact session");
  live=true;navigator.onLine=true;
  await get("offline-reconnect").dispatch("click");assert.equal(reloads,1);
  pass("Reconnect validates /auth/me and cold view reloads online app explicitly");
  // Logout must prevent a refresh that started in A from writing later.
  let release;pause=new Promise(r=>release=r);get("offline-refresh").dispatch("click");await settle();
  get("offline-logout").dispatch("click");await until(async()=>await core.read()===null,"Logout did not remove copy");
  assert.equal(logoutCount,1);assert.equal(await core.read(),null);assert(!get("offline-workspace").open);
  release();pause=null;await settle();assert.equal(await core.read(),null);
  pass("Offline logout removes private snapshot and late refresh cannot restore it");
  localStorage.setItem("studyapp_token",tokenB);activeUser="B";data=fixture("B");
  await ctrl.authenticated(tokenB,user("B"),data);await settle();
  assert.equal(localStorage.getItem(core.CONSENT),(await core.identity(tokenB,"B")).fingerprint);
  assert.equal((await core.read()).owner,"B");
  assert(!await ctrl.openFallback(tokenA,undefined,true));
  await get("offline-toggle").dispatch("click");await settle();
  assert.equal(await core.read(),null);assert.equal(localStorage.getItem(core.DEVICE_PREF),"off");
  assert.equal(localStorage.getItem(core.CONSENT),null);assert(!period());
  pass("A newly authenticated account gets its own copy; disabling deletes it and stops periodic work");
  requests.length=0;
  localStorage.setItem("studyapp_token",tokenA);activeUser="A";data=fixture("A");
  await ctrl.authenticated(tokenA,user("A"),data);await settle();
  assert.equal(await core.read(),null);assert.equal(requests.length,0);assert(!period());
  assert.equal(localStorage.getItem(core.DEVICE_PREF),"off");
  confirm=false;await get("offline-toggle").dispatch("click");await settle();
  assert.equal(await core.read(),null);assert.equal(localStorage.getItem(core.DEVICE_PREF),"off");
  confirm=true;await get("offline-toggle").dispatch("click");await settle();
  assert.equal(localStorage.getItem(core.DEVICE_PREF),null);
  assert.equal((await core.read()).owner,"A");assert(period());
  pass("Shared-device opt-out persists across account changes and re-enables only after a deliberate choice");
}
async function bootstrapTests() {
  const app=source("app.js");const start=app.indexOf("async function bootstrapFailure("),end=app.indexOf("async function bootstrapApp()",start);
  assert(start>=0&&end>start);
  const calls=[];let restored=true,removed=0;
  const ctx=vm.createContext({token:"A",state:{user:{id:"A"}},localStorage:{removeItem(){removed++;}},
    window:{currentLang:"ro",OrbivyxOffline:{revoke:tok=>calls.push("revoke:"+tok),unavailable:core.unavailable,openFallback:async(tok,user)=>{calls.push("restore:"+tok+":"+user);return restored;}}},
    loginScreen:{classList:{remove(){}}},appScreen:{classList:{add(){}}},showToast:()=>calls.push("toast")});
  vm.runInContext(app.slice(start,end),ctx);
  await vm.runInContext('bootstrapFailure({status:503},"A","A")',ctx);assert.deepEqual(calls,["restore:A:A"]);assert.equal(ctx.token,"A");assert.equal(removed,0);
  restored=false;await vm.runInContext('bootstrapFailure({offlineNetwork:true},"A")',ctx);assert(calls.includes("toast"));
  calls.length=0;await vm.runInContext('bootstrapFailure({status:401},"A")',ctx);assert.deepEqual(calls,["revoke:A"]);assert.equal(ctx.token,null);assert.equal(removed,1);
  ctx.token="B";calls.length=0;await vm.runInContext('bootstrapFailure({status:503},"A")',ctx);assert.equal(calls.length,0);
  pass("Bootstrap distinguishes temporary outage, explicit auth failure and stale account response");
  const html=source("index.html"),sw=source("sw.js");
  for(const filename of ["offline-store.js","offline-outbox.js","offline-edit.js","offline-mode.js","offline-mode.css"]) {
    assert(html.includes(filename+"?v=market-35.2.1"));assert(sw.includes(filename+"?v=market-35.2.1"));
  }
  assert(app.includes("OrbivyxOffline?.revoke(token)"));assert(app.includes("OrbivyxOffline?.changed(method, path, requestToken)"));
  assert(app.includes("Nesalvat — încearcă din nou online."));
  assert(sw.includes('"X-Orbivyx-Offline": "1"'));
  pass("Release shell and session, mutation, and note failure integration wired");
}
(async()=>{await modelTests();await storageTests();await controllerTests();await bootstrapTests();console.log("ALL OFFLINE SNAPSHOT TESTS PASSED ("+passed+")");})().catch(err=>{console.error(err);process.exitCode=1;});
