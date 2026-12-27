"use strict";
const assert=require("node:assert/strict"),C=require("./public/math-notebook-cloud"),{createMathNotebookStore,attachMathNotebookRoutes}=require("./math-notebook-store");
const clone=v=>JSON.parse(JSON.stringify(v));
const book=(id,source)=>({id,title:"Notebook "+id,courseId:"",source});
let count=0;const pass=t=>{count++;console.log("PASS: "+t);};
function fakeServer(){
 const users=new Map([["A",true],["B",true],["expired",false]]),vault=new Map(),calls=[];
 const run=async(sql,args=[])=>{
  calls.push({sql,args:clone(args)});
  if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK")return {rows:[]};
  const id=args[0],v=vault.get(id);
  if(sql.includes("LEFT JOIN math_notebook_vault"))return {rows:users.has(id)?[{id,revision:v?.revision??null,books:v?.books??null}]:[]};
  if(sql.includes("FROM users WHERE id=$1 FOR UPDATE"))return {rows:users.has(id)?[{id,active_pro:users.get(id)}]:[]};
  if(sql.startsWith("SELECT revision,books"))return {rows:v?[clone(v)]:[]};
  if(sql.startsWith("INSERT INTO math_notebook_vault")){vault.set(id,{revision:args[1],books:JSON.parse(args[2])});return {rows:[]};}
  throw Error("Unexpected SQL "+sql);
 };
 return {store:createMathNotebookStore({query:run,connect:async()=>({query:run,release(){}})}),users,vault,calls};
}
function device(server,userId="A"){
 let rec=C.record({version:1,books:[],active:"demo"}),writeAllowed=true,loseAck=false,localVersion=0,editDuringPut=null;
 const idFactory=()=> "copy-"+(localVersion++);
 const sync=async(keepBoth=false)=>C.syncOnce({
  read:()=>({raw:JSON.stringify(rec),record:clone(rec)}),
  commit:(snap,next)=>{if(snap.raw!==JSON.stringify(rec))return false;rec=clone(next);return true;},
  get:async()=>{const r=await server.store.get(userId);if(r.status!==200)throw Error("get");return r.data;},
  put:async b=>{const r=await server.store.put(userId,b);if(r.status===409)return {conflict:true};if(r.status!==200)throw Error("put"+r.status);if(editDuringPut){editDuringPut();editDuringPut=null;}if(loseAck){loseAck=false;throw Error("network lost");}return r.data;},
  canWrite:()=>writeAllowed,keepBoth,idFactory,suffix:" (local)"
 });
 return {sync,change:b=>{rec.books=clone(b);},get:()=>clone(rec),lock:()=>{writeAllowed=false;},loseAck:()=>{loseAck=true;},during:fn=>{editDuringPut=fn;}};
}
(async()=>{
 const s=fakeServer();const a=device(s),b=device(s);
 a.change([book("a","x=1")]);assert.equal((await a.sync()).status,"synced");
 assert.equal(s.vault.get("A").revision,1);assert.equal((await b.sync()).status,"synced");assert.equal(b.get().books[0].source,"x=1");assert.equal(b.get().active,"a");
 assert.deepEqual((await s.store.get("B")).data,{revision:0,books:[]});assert.equal((await s.store.put("A",{revision:0,books:[book("x","2")]})).status,409);
 assert.equal((await s.store.put("A",{revision:0,books:[book("a","x=1")]})).status,200);assert.equal(s.vault.get("A").revision,1);
 pass("Account-scoped cloud storage and first-device upload, second-device download, CAS and idempotent retry");
 a.change([book("a","x=2")]);b.change([book("a","x=1"),book("b","y=3")]);await a.sync();assert.equal((await b.sync()).status,"synced");assert.equal(b.get().books.find(x=>x.id==="a").source,"x=2");assert.equal(b.get().books.find(x=>x.id==="b").source,"y=3");await a.sync();
 pass("Disjoint device edits merge without overwriting existing notebooks");
 a.change([book("a","x=4"),book("b","y=3")]);b.change([book("a","x=5"),book("b","y=3")]);await a.sync();assert.equal((await b.sync()).status,"conflict");assert.equal(s.vault.get("A").books.find(x=>x.id==="a").source,"x=4");assert.equal(b.get().books.find(x=>x.id==="a").source,"x=5");
 assert.equal((await b.sync(true)).status,"synced");assert.equal(s.vault.get("A").books.length,3);assert(s.vault.get("A").books.some(x=>x.source==="x=5"&&x.id!=="a"));await a.sync();
 pass("Concurrent edit conflict makes no writes; explicit keep-both preserves both versions");
 const all=a.get().books;a.change(all.filter(x=>x.id!=="a"));b.change(b.get().books.map(x=>x.id==="a"?{...x,source:"x=6"}:x));await a.sync();assert.equal((await b.sync()).status,"conflict");await b.sync(true);assert(s.vault.get("A").books.some(x=>x.id==="a"&&x.source==="x=6"));
 pass("Deletion versus edit conflict preserves edited material only after explicit resolution");
 const err=device(s);await err.sync();err.change([...err.get().books,book("pending","z=7")]);err.loseAck();await assert.rejects(err.sync());assert(err.get().cloud.pending);err.change(err.get().books.map(x=>x.id==="pending"?{...x,source:"z=8"}:x));assert.equal((await err.sync()).status,"synced");assert(s.vault.get("A").books.some(x=>x.id==="pending"&&x.source==="z=8"));assert.equal(err.get().cloud.pending,null);
 err.change(err.get().books.map(x=>x.id==="pending"?{...x,source:"z=9"}:x));err.during(()=>err.change(err.get().books.map(x=>x.id==="pending"?{...x,source:"z=10"}:x)));assert.equal((await err.sync()).status,"retry");assert.equal(err.get().books.find(x=>x.id==="pending").source,"z=10");await err.sync();assert(s.vault.get("A").books.some(x=>x.id==="pending"&&x.source==="z=10"));
 pass("Lost response and edits during in-flight upload preserve latest local changes and retry safely");
 const expired=device(s,"expired");expired.lock();expired.change([book("e","x=2")]);assert.equal((await expired.sync()).status,"locked");assert(!s.vault.has("expired"));assert.equal((await s.store.put("expired",{revision:0,books:[book("e","2")]})).status,403);
 assert.equal((await s.store.put("A",{revision:-1,books:[]})).status,400);assert.equal((await s.store.put("A",{revision:1,books:Array(21).fill(book("x","1"))})).status,400);assert.equal((await s.store.put("A",{revision:1,books:[book("x","x".repeat(513))]})).status,400);
 assert.equal((await s.store.get("unknown")).status,401);
 const legacy=C.record({version:1,books:[book("legacy","2")],active:"legacy"});assert.deepEqual(legacy.cloud,C.empty());assert(!JSON.stringify(legacy).includes("token"));
 const large=Array.from({length:20},(_,i)=>book("l"+i,"1"));const remote=[book("r","2")];const merged=C.merge([],large,remote);assert.throws(()=>C.books(merged.merged),/notebook_limit/);
 pass("Server-side entitlement, bounds and owner checks; legacy local record remains compatible; overflow stops without loss");
 const routes={};attachMathNotebookRoutes({get:(p,h)=>routes.GET=h,put:(p,h)=>routes.PUT=h},s.store);
 const invoke=async(method,req)=>{let code=200,body,headers={};const res={set(k,v){headers[k]=v;return this;},status(c){code=c;return this;},json(v){body=v;return this;}};await routes[method](req,res);return {code,body,headers};};
 const denied=await invoke("GET",{userId:"A",headers:{},query:{token:"not-header"}});assert.equal(denied.code,401);
 const ok=await invoke("GET",{userId:"B",headers:{authorization:"Bearer synthetic"}});assert.equal(ok.code,200);assert.equal(ok.headers["Cache-Control"],"private, no-store");assert.equal(ok.body.books.length,0);
 pass("Authenticated routes reject query-only credentials and set no-store for private data");
 console.log("ALL CLOUD NOTEBOOK TESTS PASSED ("+count+")");
})().catch(e=>{console.error(e);process.exitCode=1;});
