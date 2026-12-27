/* Orbivyx Math Studio 33.10: bounded, deterministic local expression engine.
   No eval, Function, network or AI. Exact rational arithmetic when supported;
   symbolic differentiation and polynomial integration/roots on defined subsets. */
(function(root,factory){const v=factory();if(typeof module==="object"&&module.exports)module.exports=v;else root.OrbivyxMath=v;})(globalThis,function(){
"use strict";
const MAX_TEXT=512,MAX_NODES=2000,MAX_LINES=40;
class MathError extends Error{constructor(code){super(code);this.code=code;}}
const fail=c=>{throw new MathError(c);};
const num=v=>({t:"n",v:String(v)}),sym=v=>({t:"s",v}),op=(v,a,b)=>({t:"o",v,a,b}),fn=(v,a)=>({t:"f",v,a});
const funcs=Object.freeze({sin:Math.sin,cos:Math.cos,tan:x=>Math.abs(Math.cos(x))<1e-14?NaN:Math.tan(x),asin:Math.asin,acos:Math.acos,atan:Math.atan,sqrt:Math.sqrt,ln:Math.log,log:Math.log10,exp:Math.exp,abs:Math.abs,floor:Math.floor,ceil:Math.ceil});
const constants=Object.freeze({pi:Math.PI,e:Math.E});
const special=new Set(["diff","integrate","roots","plot","bode","det","inv","solve2","phasor","area","table","convert","vector","stats","numint","evalat","interp","percent","pctchange","proportion","reducefrac","nthroot","logarithm","trig","sci","gcdlcm","factorial","combinatorics","linear","matmul","transpose","solve3","complexop","regression","triangle","ohm","reynolds","expandpoly"]);
const own=(o,k)=>Object.hasOwn(o,k);
const safeName=n=>/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(n)&&!["constructor","prototype","__proto__"].includes(n);
const reserved=n=>own(funcs,n)||own(constants,n)||special.has(n);
function tokens(raw){
 const s=String(raw).replace(/π/g,"pi").replace(/×|·/g,"*").replace(/÷/g,"/").replace(/−/g,"-").replace(/²/g,"^2").replace(/³/g,"^3");
 if(s.length>MAX_TEXT)fail("too_long");
 const arr=[];let i=0;
 while(i<s.length){
  if(/\s/.test(s[i])){i++;continue;}
  let m=s.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
  if(m){if(!Number.isFinite(Number(m[0]))||m[0].length>40)fail("number_range");arr.push({t:"n",v:m[0]});i+=m[0].length;continue;}
  m=s.slice(i).match(/^[A-Za-z][A-Za-z0-9_]*/);
  if(m){if(!safeName(m[0]))fail("invalid_name");arr.push({t:"s",v:m[0]});i+=m[0].length;continue;}
  if("+-*/^(),".includes(s[i])){arr.push({t:s[i],v:s[i++]});continue;}
  fail("syntax");
 }
 arr.push({t:"end"});return arr;
}
function parse(raw){
 const ts=tokens(raw);let i=0,depth=0;
 const take=()=>ts[i++],peek=()=>ts[i].t;
 function atom(){
  if(++depth>64)fail("complex");
  const x=take();let a;
  if(x.t==="n")a=num(x.v);
  else if(x.t==="s"){
   if(peek()==="("){
    take();const args=[];if(peek()!==")"){args.push(expr(0));while(peek()===","){take();args.push(expr(0));}}
    if(take()?.t!==")")fail("syntax");a=fn(x.v,args);
   }else a=sym(x.v);
  }else if(x.t==="("){a=expr(0);if(take()?.t!==")")fail("syntax");}
  else if(x.t==="+"||x.t==="-"){a=expr(25);if(x.t==="-")a=op("neg",a);}
  else fail("syntax");
  depth--;return a;
 }
 function expr(min){
  let a=atom();
  for(;;){
   const t=peek(),implicit=["s","("].includes(t)||t==="n"&&ts[i-1]?.t===")";
   const p=implicit?20:({"+":10,"-":10,"*":20,"/":20,"^":30}[t]||0);
   if(p<=min)break;
   if(!implicit)take();
   a=op(implicit?"*":t,a,expr(t==="^"?p-1:p));
  }
  return a;
 }
 const result=expr(0);if(peek()!=="end")fail("syntax");return result;
}
const finite=x=>{if(!Number.isFinite(x))fail("domain");return Object.is(x,-0)?0:x;};
function budget(){let n=0;return ()=>{if(++n>MAX_NODES)fail("complex");};}
function expand(node,env,variables=new Set(),tick=budget(),chain=[]){
 tick();
 if(node.t==="n")return node;
 if(node.t==="s"){
  if(variables.has(node.v)||own(constants,node.v))return node;
  if(own(env.values,node.v))return env.values[node.v];
  fail("unknown_variable");
 }
 if(node.t==="o")return op(node.v,expand(node.a,env,variables,tick,chain),node.b&&expand(node.b,env,variables,tick,chain));
 if(node.t==="f"){
  if(own(funcs,node.v)){if(node.a.length!==1)fail("arity");return fn(node.v,[expand(node.a[0],env,variables,tick,chain)]);}
  const f=env.functions[node.v];
  if(!f&&node.a.length===1&&(variables.has(node.v)||own(env.values,node.v)||own(constants,node.v)))
   return op("*",expand(sym(node.v),env,variables,tick,chain),expand(node.a[0],env,variables,tick,chain));
  if(!f||node.a.length!==1||chain.includes(node.v)||chain.length>16)fail("unknown_function");
  const argument=expand(node.a[0],env,variables,tick,chain);
  const local=new Set(variables);local.add(f.param);
  const expanded=expand(f.body,env,local,tick,[...chain,node.v]);
  return substitute(expanded,f.param,argument,tick);
 }
 fail("syntax");
}
function assertSize(root){
 const stack=[[root,0]];let count=0;
 while(stack.length){const [n,d]=stack.pop();if(!n||++count>MAX_NODES||d>100)fail("complex");
  if(n.t==="o"){stack.push([n.a,d+1]);if(n.b)stack.push([n.b,d+1]);}
  else if(n.t==="f")for(const a of n.a)stack.push([a,d+1]);
 }
 return root;
}
function substitute(n,name,value,tick=budget()){
 tick();
 if(n.t==="s")return n.v===name?value:n;
 if(n.t==="n")return n;
 if(n.t==="o")return op(n.v,substitute(n.a,name,value,tick),n.b&&substitute(n.b,name,value,tick));
 return fn(n.v,n.a.map(x=>substitute(x,name,value,tick)));
}
function evaluate(n,vars=Object.create(null),tick=budget()){
 tick();
 if(n.t==="n")return finite(Number(n.v));
 if(n.t==="s"){if(own(vars,n.v))return finite(vars[n.v]);if(own(constants,n.v))return constants[n.v];fail("unknown_variable");}
 if(n.t==="f"){if(!own(funcs,n.v)||n.a.length!==1)fail("unknown_function");return finite(funcs[n.v](evaluate(n.a[0],vars,tick)));}
 const a=evaluate(n.a,vars,tick);if(n.v==="neg")return -a;
 const b=evaluate(n.b,vars,tick);
 switch(n.v){case"+":return finite(a+b);case"-":return finite(a-b);case"*":return finite(a*b);case"/":if(b===0)fail("domain");return finite(a/b);case"^":if(a===0&&b<=0)fail("domain");return finite(a**b);default:fail("syntax");}
}
function gcd(a,b){a=a<0n?-a:a;b=b<0n?-b:b;while(b)[a,b]=[b,a%b];return a||1n;}
function rational(a,b=1n){
 if(!b)fail("domain");if(b<0n){a=-a;b=-b;}const g=gcd(a,b);a/=g;b/=g;
 if(a.toString().length>180||b.toString().length>180)fail("exact_limit");return {a,b};
}
function rationalLiteral(v){
 const match=String(v).match(/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);if(!match)return null;
 const exp=Number(match[4]||0)-(match[3]||"").length;if(Math.abs(exp)>100)return null;
 const a=BigInt((match[1]||"")+(match[2]+(match[3]||"")||"0"));
 return exp>=0?rational(a*10n**BigInt(exp)):rational(a,10n**BigInt(-exp));
}
function isqrt(n){
 if(n<0n)return null;if(n<2n)return n;
 let a=1n<<BigInt(Math.ceil(n.toString(2).length/2));
 for(let b=(a+n/a)/2n;b<a;b=(a+n/a)/2n)a=b;
 return a*a===n?a:null;
}
function exact(n,tick=budget()){
 tick();if(n.t==="n")return rationalLiteral(n.v);
 if(n.t==="f"&&n.v==="sqrt"&&n.a.length===1){const r=exact(n.a[0],tick);if(!r)return null;if(r.a<0n)fail("domain");const a=isqrt(r.a),b=isqrt(r.b);return a===null||b===null?null:rational(a,b);}
 if(n.t!=="o")return null;
 const a=exact(n.a,tick);if(!a)return null;if(n.v==="neg")return rational(-a.a,a.b);
 const b=exact(n.b,tick);if(!b)return null;
 switch(n.v){
 case"+":return rational(a.a*b.b+b.a*a.b,a.b*b.b);
 case"-":return rational(a.a*b.b-b.a*a.b,a.b*b.b);
 case"*":return rational(a.a*b.a,a.b*b.b);
 case"/":return rational(a.a*b.b,a.b*b.a);
 case"^":if(b.b!==1n||b.a>100n||b.a< -100n)return null;if(a.a===0n&&b.a<=0n)fail("domain");
  if(Math.max(a.a.toString().length,a.b.toString().length)*Math.abs(Number(b.a))>220)fail("exact_limit");return b.a<0n?rational(a.b**(-b.a),a.a**(-b.a)):rational(a.a**b.a,a.b**b.a);
 default:return null;
 }
}
const format=x=>{if(!Number.isFinite(x))return "—";if(x===0)return "0";return Number(x.toPrecision(12)).toString();};
const rtext=x=>x.b===1n?String(x.a):String(x.a)+"/"+String(x.b);
function scalar(n){
 let r=null;try{r=exact(n);}catch(e){if(e.code!=="exact_limit")throw e;}
 const value=r?finite(Number(r.a)/Number(r.b)):evaluate(n);
 return {value,exact:r?rtext(r):null,text:r?rtext(r):format(value)};
}
const prec=n=>n.t==="o"?({"+":10,"-":10,"*":20,"/":20,"neg":25,"^":30}[n.v]):99;
function stringify(n,parent=0){
 if(!n)return "";if(n.t==="n"||n.t==="s")return n.v==="pi"?"π":n.v;
 if(n.t==="f")return n.v+"("+n.a.map(x=>stringify(x)).join(", ")+")";
 const p=prec(n);
 let text=n.v==="neg"?"−"+stringify(n.a,p):stringify(n.a,p+(n.v==="^"?1:0))+" "+({ "*":"×","-":"−","/":"/","^":"^"}[n.v]||n.v)+" "+stringify(n.b,p+(["-","/"].includes(n.v)?1:0));
 return p<parent?"("+text+")":text;
}
const isNum=(n,v)=>n?.t==="n"&&Number(n.v)===v;
function domainSafe(n,tick=budget()){
 tick();if(n.t==="s"||n.t==="n")return true;
 if(n.t==="f")return ["sin","cos","exp"].includes(n.v)&&domainSafe(n.a[0],tick);
 if(n.t==="o")return ["+","-","*","neg"].includes(n.v)&&domainSafe(n.a,tick)&&(!n.b||domainSafe(n.b,tick))||
  n.v==="^"&&n.b?.t==="n"&&Number.isInteger(Number(n.b.v))&&Number(n.b.v)>=1&&domainSafe(n.a,tick);
 return false;
}
function simplify(n,tick=budget()){
 tick();if(n.t==="n"||n.t==="s")return n;
 if(n.t==="f")return fn(n.v,n.a.map(x=>simplify(x,tick)));
 const a=simplify(n.a,tick),b=n.b&&simplify(n.b,tick),v=n.v;
 if(v==="neg"&&a.t==="n")return num(-Number(a.v));
 if(v==="+"&&isNum(a,0))return b;if((v==="+"||v==="-")&&isNum(b,0))return a;
 if(v==="*"&&(isNum(a,0)&&domainSafe(b)||isNum(b,0)&&domainSafe(a)))return num(0);
 if(v==="*"&&isNum(a,1))return b;if((v==="*"||v==="/")&&isNum(b,1))return a;
 if(v==="^"&&isNum(b,1))return a;
 if(a.t==="n"&&b?.t==="n"){
  try{const r=exact(op(v,a,b));if(r&&r.b===1n&&r.a.toString().length<=20)return num(r.a);}catch{}
 }
 return op(v,a,b);
}
function derivative(n,x,tick=budget()){
 tick();const d=a=>derivative(a,x,tick);
 if(n.t==="n")return num(0);if(n.t==="s")return num(n.v===x?1:0);
 if(n.t==="o"){
  const a=n.a,b=n.b;
  switch(n.v){
   case"neg":return op("neg",d(a));case"+":case"-":return op(n.v,d(a),d(b));
   case"*":return op("+",op("*",d(a),b),op("*",a,d(b)));
   case"/":return op("/",op("-",op("*",d(a),b),op("*",a,d(b))),op("^",b,num(2)));
   case"^":if(b.t!=="n")fail("unsupported_symbolic");return op("*",op("*",b,op("^",a,num(Number(b.v)-1))),d(a));
  }
 }
 if(n.t==="f"){
  const a=n.a[0];let outer;
  switch(n.v){case"sin":outer=fn("cos",[a]);break;case"cos":outer=op("neg",fn("sin",[a]));break;case"tan":outer=op("/",num(1),op("^",fn("cos",[a]),num(2)));break;
   case"exp":outer=fn("exp",[a]);break;case"ln":outer=op("/",num(1),a);break;case"log":outer=op("/",num(1),op("*",a,fn("ln",[num(10)])));break;case"sqrt":outer=op("/",num(1),op("*",num(2),fn("sqrt",[a])));break;default:fail("unsupported_symbolic");}
  return op("*",outer,d(a));
 }fail("unsupported_symbolic");
}
// Polynomials use exact rational coefficients for literals and algebra.
const addR=(a,b)=>rational(a.a*b.b+b.a*a.b,a.b*b.b);
const negR=a=>rational(-a.a,a.b);
const mulR=(a,b)=>rational(a.a*b.a,a.b*b.b);
const divR=(a,b)=>rational(a.a*b.b,a.b*b.a);
const trim=p=>{while(p.length>1&&p.at(-1).a===0n)p.pop();if(p.length>21)fail("unsupported_symbolic");return p;};
const zero=()=>rational(0n);
const plus=(a,b,negative=false)=>trim(Array.from({length:Math.max(a.length,b.length)},(_,i)=>addR(a[i]||zero(),negative?negR(b[i]||zero()):b[i]||zero())));
function multiply(a,b){if(a.length+b.length>22)fail("unsupported_symbolic");const p=Array.from({length:a.length+b.length-1},zero);for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)p[i+j]=addR(p[i+j],mulR(a[i],b[j]));return trim(p);}
function polynomial(n,x,tick=budget()){
 tick();if(n.t==="n"){const r=exact(n);if(!r)fail("unsupported_symbolic");return [r];}
 if(n.t==="s"&&n.v===x)return [zero(),rational(1n)];
 if(n.t!=="o")fail("unsupported_symbolic");
 const a=polynomial(n.a,x,tick);if(n.v==="neg")return a.map(negR);
 const b=polynomial(n.b,x,tick);
 switch(n.v){case"+":case"-":return plus(a,b,n.v==="-");case"*":return multiply(a,b);case"/":if(b.length!==1||b[0].a===0n)fail("unsupported_symbolic");return a.map(v=>divR(v,b[0]));
 case"^":if(b.length!==1||b[0].b!==1n||b[0].a<0n||b[0].a>20n)fail("unsupported_symbolic");let p=[rational(1n)];for(let i=0;i<Number(b[0].a);i++)p=multiply(p,a);return p;default:fail("unsupported_symbolic");}
}
function ratAst(r){return r.b===1n?num(r.a):op("/",num(r.a),num(r.b));}
function polyAst(p,x){
 let result=null;for(let i=p.length-1;i>=0;i--){
  const v=p[i];if(v.a===0n)continue;const negative=v.a<0n,abs=rational(negative?-v.a:v.a,v.b);
  const term=i===0?ratAst(abs):i===1?sym(x):op("^",sym(x),num(i));
  const expr=i&&!(abs.a===1n&&abs.b===1n)?op("*",ratAst(abs),term):term;
  result=result?op(negative?"-":"+",result,expr):negative?op("neg",expr):expr;
 }return result||num(0);
}
// Small exact rational matrices, intentionally limited to square 2×2 / 3×3.
function matrixResult(kind,entries){
 const n=entries.length===4?2:entries.length===9?3:0;if(!n)fail("arity");
 const cells=entries.map(ast=>{const r=exact(ast);if(!r)fail("matrix_rational");return r;});
 const rows=Array.from({length:n},(_,i)=>cells.slice(i*n,(i+1)*n));
 const minor=(m,i,j)=>m.filter((_,k)=>k!==i).map(row=>row.filter((_,k)=>k!==j));
 const determinant=m=>m.length===1?m[0][0]:m[0].reduce((sum,v,j)=>{
  const t=mulR(v,determinant(minor(m,0,j)));return addR(sum,j%2?negR(t):t);
 },zero());
 const det=determinant(rows),details={size:n,entries:rows.map(row=>row.map(rtext)),determinant:rtext(det)};
 if(kind==="det")return {kind:"matrix",operation:kind,text:rtext(det),...details};
 if(det.a===0n)fail("matrix_singular");
 const inverse=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>{
  const r=determinant(minor(rows,j,i));return rtext(divR((i+j)%2?negR(r):r,det));
 }));
 return {kind:"matrix",operation:kind,inverse,text:inverse.map(row=>row.join("  ")).join(" | "),...details};
}
function rootResult(p){
 p=trim(p);const v=p.map(x=>Number(x.a)/Number(x.b));
 if(v.length===1)return {kind:"roots",text:v[0]===0?"all_real":"no_roots",roots:[]};
 if(v.length===2){const r=divR(negR(p[0]),p[1]);return {kind:"roots",text:"x = "+rtext(r),roots:[{re:-v[0]/v[1],im:0}]};}
 if(v.length!==3)fail("unsupported_symbolic");
 try{
  const [C,B,A]=p,dis=addR(mulR(B,B),negR(mulR(rational(4n),mulR(A,C))));
  if(dis.a>=0n){const da=isqrt(dis.a),db=isqrt(dis.b);
   if(da!==null&&db!==null){const sq=rational(da,db),den=mulR(rational(2n),A);
    const r1=divR(addR(negR(B),sq),den),r2=divR(addR(negR(B),negR(sq)),den);
    const list=rtext(r1)===rtext(r2)?[r1]:[r1,r2];
    return {kind:"roots",text:list.map((r,i)=>"x"+(i+1)+" = "+rtext(r)).join(" · "),roots:list.map(r=>({re:finite(Number(r.a)/Number(r.b)),im:0}))};
   }
  }
 }catch(e){if(e.code!=="exact_limit")throw e;}
 const scale=Math.max(...v.map(Math.abs));if(!Number.isFinite(scale)||!scale)fail("domain");
 const [c,b,a]=v.map(x=>x/scale);if(a===0)fail("domain");
 const disc=b*b-4*a*c;
 if(disc<0){const re=finite(-b/(2*a)),im=finite(Math.sqrt(-disc)/Math.abs(2*a));return {kind:"roots",text:"x = "+format(re)+" ± "+format(im)+"i",roots:[{re,im},{re,im:-im}],approx:true};}
 const sq=Math.sqrt(disc),q=-.5*(b+(b<0?-sq:sq));
 const roots=(disc===0?[-b/(2*a)]:q===0?[0,-b/a]:[q/a,c/q]).map(finite);
 return {kind:"roots",text:roots.map((x,i)=>"x"+(i+1)+" ≈ "+format(x)).join(" · "),roots:roots.map(re=>({re,im:0})),approx:true};
}
// Display labels and SI reference factors. Temperature is affine, not a pure ratio.
// SI reference factors. NIST SP 811 Appendix B.9 for non-SI units;
// calorie = thermochemical, Btu = International Table, US liquid gallon.
// Separate absolute temperatures, temperature intervals, mass/volume flow,
// power/torque and electric real/apparent/reactive quantities.
const UNIT_DOMAINS=Object.freeze([
 {id:"general",ro:"General",en:"General"},
 {id:"fluids",ro:"Fluide și hidraulică",en:"Fluids & hydraulics"},
 {id:"thermal",ro:"Termic și energetică",en:"Thermal & energy"},
 {id:"mechanical",ro:"Mecanică și construcții",en:"Mechanical & civil"},
 {id:"electrical",ro:"Electric și electronică",en:"Electrical & electronics"},
 {id:"chemistry",ro:"Chimie și materiale",en:"Chemistry & materials"},
 {id:"data",ro:"Informatică și telecom",en:"Computing & telecom"}
]);
const UNIT_GROUPS=Object.freeze([
 {id:"length",domain:"general",ro:"Lungime",en:"Length",units:[["nm","nm",1e-9],["um","µm",1e-6],["mm","mm",.001],["cm","cm",.01],["m","m",1],["km","km",1000],["inch","in",.0254],["ft","ft",.3048],["yd","yd",.9144],["mile","mi",1609.344]]},
 {id:"area",domain:"general",ro:"Suprafață",en:"Area",units:[["mm2","mm²",1e-6],["cm2","cm²",1e-4],["m2","m²",1],["ha","ha",10000],["km2","km²",1e6],["in2","in²",.0254**2],["ft2","ft²",.3048**2],["acre","acre (international)",4046.8564224]]},
 {id:"volume",domain:"general",ro:"Volum",en:"Volume",units:[["mm3","mm³",1e-9],["cm3","cm³",1e-6],["mL","mL",1e-6],["L","L",.001],["m3","m³",1],["in3","in³",.0254**3],["ft3","ft³",.3048**3],["galUS","gal (US liquid)",.003785411784]]},
 {id:"mass",domain:"general",ro:"Masă",en:"Mass",units:[["mg","mg",1e-6],["g","g",.001],["kg","kg",1],["tonne","t",1000],["lb","lb",.45359237],["oz","oz",.45359237/16]]},
 {id:"time",domain:"general",ro:"Timp",en:"Time",units:[["us","µs",1e-6],["ms","ms",.001],["s","s",1],["min","min",60],["h","h",3600],["day","d",86400]]},
 {id:"angle",domain:"general",ro:"Unghi",en:"Angle",units:[["rad","rad",1],["deg","°",Math.PI/180],["grad","gon",Math.PI/200],["rev","rev",2*Math.PI],["arcmin","′",Math.PI/10800],["arcsec","″",Math.PI/648000]]},
 {id:"speed",domain:"general",ro:"Viteză",en:"Speed",units:[["mps","m/s",1],["kmph","km/h",1/3.6],["mph","mph",1609.344/3600],["ftps","ft/s",.3048],["knot","kn",1852/3600]]},
 {id:"acceleration",domain:"mechanical",ro:"Accelerație",en:"Acceleration",units:[["mps2","m/s²",1],["cmps2","cm/s²",.01],["ftps2","ft/s²",.3048],["g0","g₀",9.80665]]},
 {id:"pressure",domain:"fluids",related:["mechanical","thermal"],ro:"Presiune / tensiune mecanică",en:"Pressure / mechanical stress",units:[["Pa","Pa",1],["kPa","kPa",1000],["MPa","MPa",1e6],["GPa","GPa",1e9],["mbar","mbar",100],["bar","bar",100000],["atm","atm",101325],["at","at (kgf/cm²)",98066.5],["psi","psi",6894.757293168],["ksi","ksi",6894757.293168],["torr","Torr",101325/760],["mmHg","mmHg (conv.)",133.322387415],["mmH2O","mmH₂O (conv.)",9.80665],["mH2O","mH₂O (conv.)",9806.65]],note:["Presiuni în aceeași referință; nu se transformă manometric în absolut. Coloanele de apă sunt convenționale.","Pressures must use the same reference; gauge/absolute are not interchangeable. Water columns are conventional."]},
 {id:"vol_flow",domain:"fluids",ro:"Debit volumetric",en:"Volume flow rate",units:[["m3ps","m³/s",1],["m3pmin","m³/min",1/60],["m3ph","m³/h",1/3600],["Lps","L/s",.001],["Lpmin","L/min",.001/60],["Lph","L/h",.001/3600],["ft3ps","ft³/s",.3048**3],["cfm","ft³/min",.3048**3/60],["gpmUS","gal/min (US)",.003785411784/60]],note:["Debit la aceleași condiții de temperatură și presiune; Nm³/h nu este același lucru cu m³/h real.","Flow at the same temperature/pressure conditions; normal and actual volume flow are not interchangeable."]},
 {id:"mass_flow",domain:"fluids",ro:"Debit masic",en:"Mass flow rate",units:[["kgps","kg/s",1],["kgpmin","kg/min",1/60],["kgph","kg/h",1/3600],["gps","g/s",.001],["gph","g/h",.001/3600],["tph","t/h",1000/3600],["lbph","lb/h",.45359237/3600]]},
 {id:"density",domain:"fluids",ro:"Densitate",en:"Mass density",units:[["kgpm3","kg/m³",1],["gpcm3","g/cm³",1000],["kgpL","kg/L",1000],["gpmL","g/mL",1000],["lbpft3","lb/ft³",.45359237/.3048**3]]},
 {id:"specific_volume",domain:"fluids",ro:"Volum specific",en:"Specific volume",units:[["m3pkg","m³/kg",1],["Lpkg","L/kg",.001],["cm3pg","cm³/g",.001],["ft3plb","ft³/lb",.3048**3/.45359237]]},
 {id:"dynamic_viscosity",domain:"fluids",ro:"Vâscozitate dinamică (μ)",en:"Dynamic viscosity (μ)",units:[["Pas","Pa·s",1],["mPas","mPa·s",.001],["uPas","µPa·s",1e-6],["Pvisc","P (poise)",.1],["cP","cP",.001]]},
 {id:"diffusivity",domain:"fluids",related:["thermal"],ro:"Vâscozitate cinematică / difuzivitate (ν, α)",en:"Kinematic viscosity / diffusivity (ν, α)",units:[["m2ps","m²/s",1],["cm2ps","cm²/s",1e-4],["mm2ps","mm²/s",1e-6],["St","St",1e-4],["cSt","cSt",1e-6]]},
 {id:"surface_tension",domain:"fluids",ro:"Tensiune superficială",en:"Surface tension",units:[["Npm","N/m",1],["mNpm","mN/m",.001],["dynpcm","dyn/cm",.001]]},
 {id:"permeability",domain:"fluids",ro:"Permeabilitate intrinsecă",en:"Intrinsic permeability",units:[["m2perm","m²",1],["um2perm","µm²",1e-12],["darcy","D (darcy)",9.869233e-13],["mD","mD",9.869233e-16]]},
 {id:"temperature",domain:"thermal",ro:"Temperatură absolută",en:"Absolute temperature",units:[["C","°C",1,273.15],["K","K",1,0],["F","°F",5/9,273.15-32*5/9],["Rankine","°R",5/9,0]],note:["Temperatură absolută. Pentru ΔT folosește categoria Diferență de temperatură.","Absolute temperature. For ΔT use Temperature difference."]},
 {id:"temp_difference",domain:"thermal",ro:"Diferență de temperatură (ΔT)",en:"Temperature difference (ΔT)",units:[["dK","ΔK",1],["dC","Δ°C",1],["dF","Δ°F",5/9],["dR","Δ°R",5/9]],note:["Diferențele folosesc doar factorul de scară, fără offset.","Temperature differences use scale factors, not offsets."]},
 {id:"energy",domain:"thermal",related:["electrical","mechanical"],ro:"Energie / lucru / căldură",en:"Energy / work / heat",units:[["J","J",1],["kJ","kJ",1000],["MJ","MJ",1e6],["GJ","GJ",1e9],["Wh","Wh",3600],["kWh","kWh",3600000],["MWh","MWh",3.6e9],["cal","calₜₕ",4.184],["kcal","kcalₜₕ",4184],["Btu","Btuᵢₜ",1055.05585262],["eV","eV",1.602176634e-19],["ftlbfJ","ft·lbf",.3048*.45359237*9.80665]]},
 {id:"power",domain:"thermal",related:["electrical","mechanical"],ro:"Putere reală / termică / mecanică",en:"Real / thermal / mechanical power",units:[["W","W",1],["mW","mW",.001],["kW","kW",1000],["MW","MW",1e6],["GW","GW",1e9],["CP","CP (metric)",735.49875],["hp","hp (mechanical)",550*.3048*.45359237*9.80665],["Btuph","Btuᵢₜ/h",1055.05585262/3600],["kcalph","kcalₜₕ/h",4184/3600]]},
 {id:"specific_energy",domain:"thermal",ro:"Entalpie / energie specifică",en:"Specific enthalpy / energy",units:[["Jpkg","J/kg",1],["kJpkg","kJ/kg",1000],["MJpkg","MJ/kg",1e6],["Jpg","J/g",1000],["kcalpkg","kcalₜₕ/kg",4184],["Btuplb","Btuᵢₜ/lb",1055.05585262/.45359237]]},
 {id:"heat_capacity",domain:"thermal",ro:"Capacitate termică",en:"Heat capacity",units:[["JpK","J/K",1],["kJpK","kJ/K",1000],["calpK","calₜₕ/K",4.184],["BtupdF","Btuᵢₜ/Δ°F",1055.05585262*9/5]]},
 {id:"specific_heat",domain:"thermal",ro:"Căldură specifică / entropie specifică",en:"Specific heat / specific entropy",units:[["JpkgK","J/(kg·K)",1],["kJpkgK","kJ/(kg·K)",1000],["JpgK","J/(g·K)",1000],["calpgK","calₜₕ/(g·K)",4184],["BtuplbdF","Btuᵢₜ/(lb·Δ°F)",1055.05585262/.45359237*9/5]]},
 {id:"thermal_conductivity",domain:"thermal",ro:"Conductivitate termică (λ)",en:"Thermal conductivity (λ)",units:[["WpmK","W/(m·K)",1],["mWpmK","mW/(m·K)",.001],["kWpmK","kW/(m·K)",1000],["kcalphmK","kcalₜₕ/(h·m·K)",4184/3600],["BtuphftdF","Btuᵢₜ/(h·ft·Δ°F)",1055.05585262/(3600*.3048)*9/5]]},
 {id:"heat_transfer",domain:"thermal",ro:"Coeficient transfer termic (h, U)",en:"Heat transfer coefficient (h, U)",units:[["Wpm2K","W/(m²·K)",1],["kWpm2K","kW/(m²·K)",1000],["kcalphm2K","kcalₜₕ/(h·m²·K)",4184/3600],["Btuphft2dF","Btuᵢₜ/(h·ft²·Δ°F)",1055.05585262/(3600*.3048**2)*9/5]]},
 {id:"heat_flux",domain:"thermal",ro:"Densitate flux termic",en:"Heat flux density",units:[["Wpm2","W/m²",1],["kWpm2","kW/m²",1000],["Wpcm2","W/cm²",10000],["Btuphft2","Btuᵢₜ/(h·ft²)",1055.05585262/(3600*.3048**2)]]},
 {id:"thermal_resistance",domain:"thermal",ro:"Rezistență termică",en:"Thermal resistance",units:[["KpW","K/W",1],["KpkW","K/kW",.001],["mKpW","mK/W",.001],["CpdW","Δ°C/W",1]]},
 {id:"thermal_resistance_area",domain:"thermal",ro:"Rezistență termică pe suprafață",en:"Area thermal resistance",units:[["m2KpW","m²·K/W",1],["m2KpkW","m²·K/kW",.001],["ft2dFhpBtu","ft²·Δ°F·h/Btuᵢₜ",.3048**2*(5/9)*3600/1055.05585262]]},
 {id:"heat_energy_density",domain:"thermal",ro:"Densitate energetică volumică",en:"Volumetric energy density",units:[["Jpm3","J/m³",1],["kJpm3","kJ/m³",1000],["MJpm3","MJ/m³",1e6],["kWhpm3","kWh/m³",3600000]]},
 {id:"force",domain:"mechanical",ro:"Forță",en:"Force",units:[["N","N",1],["kN","kN",1000],["MN","MN",1e6],["kgf","kgf",9.80665],["tf","tf",9806.65],["lbf","lbf",.45359237*9.80665]]},
 {id:"torque",domain:"mechanical",ro:"Moment de forță / cuplu",en:"Torque / moment",units:[["Nm","N·m",1],["kNm","kN·m",1000],["Nmm","N·mm",.001],["kgfm","kgf·m",9.80665],["lbfft","lbf·ft",.45359237*9.80665*.3048],["lbfin","lbf·in",.45359237*9.80665*.0254]]},
 {id:"rotation",domain:"mechanical",ro:"Turație / viteză unghiulară",en:"Rotation rate / angular speed",units:[["rpm","rot/min",2*Math.PI/60],["rps","rot/s",2*Math.PI],["radps","rad/s",1],["degps","°/s",Math.PI/180]]},
 {id:"linear_load",domain:"mechanical",ro:"Sarcină distribuită liniar",en:"Distributed line load",units:[["NpmLoad","N/m",1],["kNpm","kN/m",1000],["Npmill","N/mm",1000],["lbfpf","lbf/ft",.45359237*9.80665/.3048]]},
 {id:"area_moment",domain:"mechanical",ro:"Moment de inerție geometric (I)",en:"Second moment of area (I)",units:[["mm4","mm⁴",1e-12],["cm4","cm⁴",1e-8],["m4","m⁴",1],["in4","in⁴",.0254**4],["ft4","ft⁴",.3048**4]]},
 {id:"section_modulus",domain:"mechanical",ro:"Modul de rezistență (W)",en:"Section modulus",units:[["mm3sec","mm³",1e-9],["cm3sec","cm³",1e-6],["m3sec","m³",1],["in3sec","in³",.0254**3]]},
 {id:"mass_moment",domain:"mechanical",ro:"Moment de inerție masic (J)",en:"Mass moment of inertia (J)",units:[["kgm2","kg·m²",1],["kgcm2","kg·cm²",1e-4],["gcm2","g·cm²",1e-7],["lbft2","lb·ft²",.45359237*.3048**2]]},
 {id:"strain",domain:"mechanical",ro:"Deformație specifică",en:"Strain",units:[["strainOne","m/m",1],["strainPct","%",.01],["mmperm","mm/m",.001],["microstrain","µε",1e-6]]},
 {id:"voltage",domain:"electrical",ro:"Tensiune electrică",en:"Voltage",units:[["uV","µV",1e-6],["mV","mV",.001],["V","V",1],["kV","kV",1000],["MV","MV",1e6]]},
 {id:"current",domain:"electrical",ro:"Curent electric",en:"Current",units:[["nA","nA",1e-9],["uA","µA",1e-6],["mA","mA",.001],["A","A",1],["kA","kA",1000]]},
 {id:"resistance",domain:"electrical",ro:"Rezistență electrică",en:"Electrical resistance",units:[["mohm","mΩ",.001],["ohm","Ω",1],["kohm","kΩ",1000],["Mohm","MΩ",1e6],["Gohm","GΩ",1e9]]},
 {id:"capacitance",domain:"electrical",ro:"Capacitate electrică",en:"Capacitance",units:[["pF","pF",1e-12],["nF","nF",1e-9],["uF","µF",1e-6],["mF","mF",.001],["farad","F",1]]},
 {id:"inductance",domain:"electrical",ro:"Inductanță",en:"Inductance",units:[["nH","nH",1e-9],["uH","µH",1e-6],["mH","mH",.001],["H","H",1]]},
 {id:"frequency",domain:"electrical",related:["mechanical","data"],ro:"Frecvență",en:"Frequency",units:[["mHz","mHz",.001],["Hz","Hz",1],["kHz","kHz",1e3],["MHz","MHz",1e6],["GHz","GHz",1e9]]},
 {id:"charge",domain:"electrical",ro:"Sarcină electrică",en:"Electric charge",units:[["coulomb","C",1],["mC","mC",.001],["uC","µC",1e-6],["Ah","Ah",3600],["mAh","mAh",3.6]]},
 {id:"conductance",domain:"electrical",ro:"Conductanță",en:"Conductance",units:[["uS","µS",1e-6],["mS","mS",.001],["S","S",1]]},
 {id:"resistivity",domain:"electrical",ro:"Rezistivitate electrică",en:"Electrical resistivity",units:[["ohmm","Ω·m",1],["ohmcm","Ω·cm",.01],["ohmmm2pm","Ω·mm²/m",1e-6],["uohmcm","µΩ·cm",1e-8]]},
 {id:"conductivity",domain:"electrical",related:["chemistry"],ro:"Conductivitate electrică",en:"Electrical conductivity",units:[["Spm","S/m",1],["Spcm","S/cm",100],["mSpcm","mS/cm",.1],["uSpcm","µS/cm",1e-4]]},
 {id:"apparent_power",domain:"electrical",ro:"Putere aparentă",en:"Apparent power",units:[["VA","VA",1],["kVA","kVA",1000],["MVA","MVA",1e6]],note:["Puterea aparentă nu se convertește direct în W fără factorul de putere.","Apparent power does not convert directly to watts without power factor."]},
 {id:"reactive_power",domain:"electrical",ro:"Putere reactivă",en:"Reactive power",units:[["var","var",1],["kvar","kvar",1000],["Mvar","Mvar",1e6]]},
 {id:"magnetic_density",domain:"electrical",ro:"Inducție magnetică",en:"Magnetic flux density",units:[["T","T",1],["mT","mT",.001],["uT","µT",1e-6],["gauss","G",1e-4]]},
 {id:"magnetic_flux",domain:"electrical",ro:"Flux magnetic",en:"Magnetic flux",units:[["Wb","Wb",1],["mWb","mWb",.001],["uWb","µWb",1e-6],["Mx","Mx",1e-8]]},
 {id:"amount",domain:"chemistry",ro:"Cantitate de substanță",en:"Amount of substance",units:[["umol","µmol",1e-6],["mmol","mmol",.001],["mol","mol",1],["kmol","kmol",1000]]},
 {id:"molar_concentration",domain:"chemistry",ro:"Concentrație molară",en:"Molar concentration",units:[["molpm3","mol/m³",1],["molpL","mol/L",1000],["mmolpL","mmol/L",1],["umolpL","µmol/L",.001]]},
 {id:"mass_concentration",domain:"chemistry",ro:"Concentrație masică",en:"Mass concentration",units:[["kgpm3conc","kg/m³",1],["gpl","g/L",1],["mgpL","mg/L",.001],["ugpL","µg/L",1e-6]],note:["Concentrația masică nu se convertește direct în molară fără masa molară.","Mass concentration does not convert to molar concentration without molar mass."]},
 {id:"molar_mass",domain:"chemistry",ro:"Masă molară",en:"Molar mass",units:[["kgpmol","kg/mol",1],["gpmol","g/mol",.001],["kgpkmol","kg/kmol",.001]]},
 {id:"molar_energy",domain:"chemistry",ro:"Entalpie / energie molară",en:"Molar enthalpy / energy",units:[["Jpmol","J/mol",1],["kJpmol","kJ/mol",1000],["kJpkmol","kJ/kmol",1],["kcalpmol","kcalₜₕ/mol",4184]]},
 {id:"molar_heat",domain:"chemistry",ro:"Capacitate termică molară",en:"Molar heat capacity",units:[["JpmolK","J/(mol·K)",1],["kJpmolK","kJ/(mol·K)",1000],["kJpkmolK","kJ/(kmol·K)",1]]},
 {id:"ratio",domain:"chemistry",ro:"Fracție / procent / ppm",en:"Fraction / percentage / ppm",units:[["ratioOne","fracție",1],["pct","%",.01],["permille","‰",.001],["ppm","ppm",1e-6],["ppb","ppb",1e-9]],note:["Raport cu aceeași bază (masică, volumică etc.); nu este convertor mg/L ↔ ppm.","Ratios must use the same basis (mass, volume, etc.); not a mg/L ↔ ppm converter."]},
 {id:"data_size",domain:"data",ro:"Dimensiune date",en:"Data size",units:[["bit","bit",.125],["byte","B (byte)",1],["kB","kB",1000],["MB","MB",1e6],["GB","GB",1e9],["TB","TB",1e12],["KiB","KiB",1024],["MiB","MiB",1024**2],["GiB","GiB",1024**3],["TiB","TiB",1024**4]]},
 {id:"data_rate",domain:"data",ro:"Rată de transfer date",en:"Data transfer rate",units:[["bps","bit/s",1],["kbps","kbit/s",1000],["Mbps","Mbit/s",1e6],["Gbps","Gbit/s",1e9],["Bps","B/s",8],["MBps","MB/s",8e6],["MiBps","MiB/s",8*1024**2]]}
]);
const units=Object.fromEntries(UNIT_GROUPS.flatMap(g=>g.units.map(([id,label,scale,offset=0])=>[id,{group:g.id,label,scale,offset}])));
function convertUnit(value,from,to){
 if(!own(units,from)||!own(units,to)||units[from].group!==units[to].group)fail("unit_mismatch");
 const a=units[from],b=units[to],si=finite(value*a.scale+a.offset);
 if(a.group==="temperature"&&si< -1e-9)fail("domain");
 const v=finite((a.group==="temperature"?Math.max(0,si):si)-b.offset)/b.scale;finite(v);
 const result=Object.is(v,-0)?0:v;
 return {kind:"conversion",from:a.label,to:b.label,input:value,value:result,text:format(result)+" "+b.label};
}
function vectorResult(n){
 if(n.length!==6)fail("arity");if(n.some(v=>Math.abs(v)>1e12))fail("range");
 const a=n.slice(0,3),b=n.slice(3),dot=finite(a.reduce((sum,v,i)=>sum+v*b[i],0)),
 cross=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]].map(finite),
 normA=Math.hypot(...a),normB=Math.hypot(...b);
 const angle=normA&&normB?Math.acos(Math.max(-1,Math.min(1,a.reduce((sum,v,i)=>sum+(v/normA)*(b[i]/normB),0))))*180/Math.PI:null;
 return {kind:"vector",a,b,dot,cross,normA,normB,angle,text:"u·v = "+format(dot)+"; u×v = ("+cross.map(format).join(", ")+")"};
}
function statsResult(values){
 if(values.length<1||values.length>50)fail("range");if(values.some(v=>Math.abs(v)>1e12))fail("range");
 let mean=0,m2=0;values.forEach((v,i)=>{const d=v-mean;mean+=d/(i+1);m2+=d*(v-mean);});
 const n=values.length,s=values.slice().sort((a,b)=>a-b),mid=n>>1,median=n%2?s[mid]:(s[mid-1]+s[mid])/2;
 const variance=Math.max(0,m2/n),sampleStd=n>1?Math.sqrt(Math.max(0,m2/(n-1))):null;
 return {kind:"stats",count:n,mean,median,min:s[0],max:s.at(-1),variance,popstd:Math.sqrt(variance),sampleStd,text:"n = "+n+"; mean = "+format(mean)+"; median = "+format(median)+"; σ = "+format(Math.sqrt(variance))};
}
function numericIntegral(ast,x,a,b){
 if(Math.max(Math.abs(a),Math.abs(b))>1e6)fail("range");
 let seen=0;const tick=()=>{if(++seen>180000)fail("numerical_unstable");};
 const f=t=>evaluate(ast,{[x]:t},tick);
 // Composite Simpson with repeated grid refinement. Estimate only for well-behaved continuous functions.
 if(a===b){f(a);return {kind:"numerical",value:0,estimate:0,panels:0,text:"0"};}
 let old=null,stable=0;
 for(let n=16;n<=2048;n*=2){
  const h=(b-a)/n;let sum=f(a)+f(b);
  for(let i=1;i<n;i++)sum+=((i%2)?4:2)*f(a+i*h);
  const v=finite(sum*h/3);
  if(old!==null){const delta=Math.abs(v-old)/15,tol=1e-9*(1+Math.abs(v));if(delta<=tol)stable++;else stable=0;
   if(stable>=3&&n>=128)return {kind:"numerical",value:v,estimate:delta,panels:n,text:format(v)};
  }old=v;
 }
 fail("numerical_unstable");
}

const TOOL_OPS=new Set(["percent","pctchange","proportion","reducefrac","nthroot","logarithm","trig","sci","gcdlcm","factorial","combinatorics","linear","matmul","transpose","solve3","complexop","regression","triangle","ohm","reynolds"]);
const metric=(ro,en,value,math=false)=>({label:[ro,en],value:String(value),math});
function toolResult(operation,metrics){return {kind:"tool",operation,metrics,text:metrics.map(m=>m.label[1]+" = "+m.value).join(" · ")};}
function toolNumber(op,ro,en,value){return toolResult(op,[metric(ro,en,format(finite(value)))]);}
function integer(n,max=100n){const r=exact(n);if(!r||r.b!==1n||r.a< -max||r.a>max)fail("integer_required");return r.a;}
function fact(n){let out=1n;for(let i=2n;i<=n;i++)out*=i;return out;}
function matrixRational(args){return args.map(n=>{const r=exact(n);if(!r)fail("matrix_rational");return r;});}
function solveThree(args){
 if(args.length!==12)fail("arity");
 const q=matrixRational(args),a=Array.from({length:3},(_,i)=>q.slice(i*4,i*4+4));let rank=0;
 for(let col=0;col<3&&rank<3;col++){
  const pivot=a.findIndex((r,i)=>i>=rank&&r[col].a!==0n);if(pivot<0)continue;
  [a[rank],a[pivot]]=[a[pivot],a[rank]];const den=a[rank][col];a[rank]=a[rank].map(v=>divR(v,den));
  for(let i=0;i<3;i++){if(i===rank)continue;const factor=a[i][col];if(factor.a!==0n)a[i]=a[i].map((v,j)=>addR(v,negR(mulR(factor,a[rank][j]))));}
  rank++;
 }
 if(a.some(r=>r.slice(0,3).every(v=>v.a===0n)&&r[3].a!==0n))return {kind:"system3",solution:"none",text:"none"};
 if(rank<3)return {kind:"system3",solution:"infinite",text:"infinite"};
 const solution=a.map(r=>rtext(r[3]));return {kind:"system3",solution:"unique",values:solution,text:["x","y","z"].map((k,i)=>k+" = "+solution[i]).join(" · ")};
}
function extraTool(ast,context){
 const name=ast.v,raw=ast.a;
 if(name==="trig"||name==="complexop"){
  const count=name==="trig"?2:5;if(raw.length!==count||raw.at(-1)?.t!=="s")fail("arity");
  const mode=raw.at(-1).v,nums=raw.slice(0,-1).map(n=>scalar(assertSize(expand(n,context))).value);
  if(name==="trig"){
   if(!["deg","rad"].includes(mode)||Math.abs(nums[0])>1e12)fail("range");const angle=nums[0]*(mode==="deg"?Math.PI/180:1),sn=Math.sin(angle),cs=Math.cos(angle);
   const clean=v=>Math.abs(v)<1e-14?0:v;
   return toolResult(name,[metric("sin","sin",format(clean(sn))),metric("cos","cos",format(clean(cs))),metric("tan","tan",Math.abs(cs)<1e-14?"—":format(sn/cs))]);
  }
  if(!["add","sub","mul","div"].includes(mode)||nums.some(n=>Math.abs(n)>1e12))fail("range");
  const [a,b,c,d]=nums;let re,im;
  if(mode==="add"){re=a+c;im=b+d;}else if(mode==="sub"){re=a-c;im=b-d;}else if(mode==="mul"){re=a*c-b*d;im=a*d+b*c;}
  else{const scale=Math.max(Math.abs(c),Math.abs(d));if(!scale)fail("domain");const p=c/scale,q=d/scale,den=p*p+q*q;re=(a/scale*p+b/scale*q)/den;im=(b/scale*p-a/scale*q)/den;}
  finite(re);finite(im);return toolResult(name,[metric("Z","Z",format(re)+(im<0?" − ":" + ")+format(Math.abs(im))+"i"),metric("Modul","Magnitude",format(finite(Math.hypot(re,im))))]);
 }
 const args=raw.map(n=>assertSize(expand(n,context))),arity=n=>{if(args.length!==n)fail("arity");};
 const val=i=>scalar(args[i]).value,resultScalar=(ast,ro="Rezultat",en="Result")=>{const r=scalar(assertSize(ast));return toolResult(name,[metric(ro,en,r.text,!!r.exact)]);};
 if(name==="percent"){arity(2);return resultScalar(op("/",op("*",args[0],args[1]),num(100)));}
 if(name==="pctchange"){arity(2);return resultScalar(op("*",op("/",op("-",args[1],args[0]),args[0]),num(100)),"Variație (%)","Change (%)");}
 if(name==="proportion"){arity(3);return resultScalar(op("/",op("*",args[1],args[2]),args[0]));}
 if(name==="reducefrac"){arity(2);const a=integer(args[0],10n**90n),b=integer(args[1],10n**90n);const r=rational(a,b);return toolResult(name,[metric("Fracție simplificată","Reduced fraction",rtext(r),true)]);}
 if(name==="nthroot"){arity(2);const n=integer(args[1],1000n),a=val(0);if(n<1n||a<0&&n%2n===0n)fail("domain");if(n===1n)return resultScalar(args[0]);const x=(a<0?-1:1)*Math.abs(a)**(1/Number(n));return toolNumber(name,"Rădăcină","Root",x);}
 if(name==="logarithm"){arity(2);const x=val(0),b=val(1);if(x<=0||b<=0||b===1)fail("domain");return toolNumber(name,"Logaritm","Logarithm",Math.log(x)/Math.log(b));}
 if(name==="sci"){arity(1);const x=val(0);if(!x)return toolResult(name,[metric("Notație științifică","Scientific notation","0"),metric("Notație inginerească","Engineering notation","0")]);
  const parts=x.toExponential(10).split("e"),e=Number(parts[1]),eng=e-(e%3+3)%3;
  const mant=Number(parts[0]),engMant=mant*10**(e-eng);return toolResult(name,[metric("Notație științifică","Scientific notation",format(mant)+"*10^("+e+")",true),metric("Notație inginerească","Engineering notation",format(engMant)+"*10^("+eng+")",true)]);
 }
 if(name==="gcdlcm"){arity(2);let a=integer(args[0],10n**85n),b=integer(args[1],10n**85n);a=a<0n?-a:a;b=b<0n?-b:b;const d=a===0n&&b===0n?0n:gcd(a,b),l=d===0n?0n:a/d*b;return toolResult(name,[metric("CMMDC","GCD",d),metric("CMMMC","LCM",l)]);}
 if(name==="factorial"){arity(1);const n=integer(args[0]);if(n<0n)fail("range");return toolResult(name,[metric("Factorial","Factorial",fact(n))]);}
 if(name==="combinatorics"){arity(2);const n=integer(args[0]),k=integer(args[1]);if(n<0n||k<0n||k>n)fail("range");const p=fact(n)/fact(n-k);return toolResult(name,[metric("Combinări","Combinations",p/fact(k)),metric("Aranjamente","Permutations",p)]);}
 if(name==="linear"){arity(3);const [a,b,c]=matrixRational(args);const p=trim([addR(b,negR(c)),a]),r=rootResult(p);r.coefficients=p.map(rtext);return r;}
 if(name==="matmul"){arity(8);const q=matrixRational(args),a=q.slice(0,4),b=q.slice(4),result=Array.from({length:2},(_,i)=>Array.from({length:2},(_,j)=>rtext(addR(mulR(a[2*i],b[j]),mulR(a[2*i+1],b[2+j])))));return {kind:"matrix_operation",operation:name,rows:result,text:result.map(r=>r.join("  ")).join(" | ")};}
 if(name==="transpose"){arity(6);const a=matrixRational(args),result=Array.from({length:3},(_,i)=>[rtext(a[i]),rtext(a[3+i])]);return {kind:"matrix_operation",operation:name,rows:result,text:result.map(r=>r.join("  ")).join(" | ")};}
 if(name==="solve3")return solveThree(args);
 if(name==="regression"){
  if(args.length<4||args.length>100||args.length%2)fail("arity");
  const values=args.map(n=>scalar(n).value);if(values.some(n=>Math.abs(n)>1e12))fail("range");const points=[];for(let i=0;i<values.length;i+=2)points.push([values[i],values[i+1]]);
  const n=points.length,mx=points.reduce((s,p)=>s+p[0],0)/n,my=points.reduce((s,p)=>s+p[1],0)/n;
  let xx=0,xy=0,yy=0;for(const [x,y] of points){xx+=(x-mx)**2;xy+=(x-mx)*(y-my);yy+=(y-my)**2;}
  if(xx===0)fail("domain");const slope=finite(xy/xx),intercept=finite(my-slope*mx),r2=yy===0?null:Math.min(1,Math.max(0,(xy/Math.sqrt(xx)/Math.sqrt(yy))**2));
  return toolResult(name,[metric("Pantă a","Slope a",format(slope)),metric("Ordonată b","Intercept b",format(intercept)),metric("R²","R²",r2===null?"—":format(r2))]);
 }
 if(name==="triangle"){arity(2);const a=val(0),b=val(1);if(a<=0||b<=0)fail("range");const c=Math.hypot(a,b),angle=Math.atan2(a,b)*180/Math.PI;return toolResult(name,[metric("Ipotenuză","Hypotenuse",format(finite(c))),metric("Arie","Area",format(finite(a*b/2))),metric("Perimetru","Perimeter",format(finite(a+b+c))),metric("Unghi opus lui a","Angle opposite a",format(angle)+"°"),metric("Unghi opus lui b","Angle opposite b",format(90-angle)+"°")]);}
 if(name==="ohm"){arity(2);const u=val(0),r=val(1);if(r<=0)fail("range");return toolResult(name,[metric("Curent","Current",format(finite(u/r))+" A"),metric("Putere rezistivă","Resistive power",format(finite(u*u/r))+" W")]);}
 if(name==="reynolds"){arity(4);const [rho,v,d,mu]=args.map(n=>scalar(n).value);if(rho<=0||v<0||d<=0||mu<=0)fail("range");return toolNumber(name,"Număr Reynolds","Reynolds number",rho*v*d/mu);}
 fail("syntax");
}

function env(){return {values:Object.create(null),functions:Object.create(null)};}
function processLine(line,context){
 const source=String(line).trim();if(!source)return {kind:"empty"};
 if(source.length>MAX_TEXT)fail("too_long");
 if(source.startsWith("#"))return {kind:"note",text:source.slice(1).trim()};
 const assignment=source.match(/^([A-Za-z][A-Za-z0-9_]{0,23})(?:\(([A-Za-z][A-Za-z0-9_]{0,23})\))?\s*=\s*(.+)$/);
 if(assignment){
  const [,name,param,body]=assignment;if(!safeName(name)||reserved(name)||param&&(!safeName(param)||reserved(param)))fail("invalid_name");
  const ast=parse(body);
  if(param){assertSize(expand(ast,context,new Set([param])));context.functions[name]={param,body:ast};delete context.values[name];return {kind:"function",name,param,ast,text:name+"("+param+")",source};}
  const expanded=assertSize(expand(ast,context)),r=scalar(expanded);context.values[name]=expanded;delete context.functions[name];return {kind:"variable",name,ast:expanded,...r};
 }
 const ast=parse(source);
 if(ast.t==="f"&&special.has(ast.v)){
  if(TOOL_OPS.has(ast.v))return extraTool(ast,context);
  if(ast.v==="det"||ast.v==="inv"){
   return matrixResult(ast.v,ast.a.map(n=>assertSize(expand(n,context))));
  }
  if(ast.v==="solve2"){
   if(ast.a.length!==6)fail("arity");
   const q=ast.a.map(n=>{const r=exact(assertSize(expand(n,context)));if(!r)fail("matrix_rational");return r;});
   const [a,b,c,d,e,f]=q,sub=(x,y)=>addR(x,negR(y)),D=sub(mulR(a,e),mulR(b,d)),Dx=sub(mulR(c,e),mulR(b,f)),Dy=sub(mulR(a,f),mulR(c,d));
   if(D.a===0n){const zeroA=[a,b,d,e].every(v=>v.a===0n);const solution=zeroA?(c.a===0n&&f.a===0n?"infinite":"none"):(Dx.a===0n&&Dy.a===0n?"infinite":"none");return {kind:"system",solution,determinant:rtext(D),text:solution};}
   const x=rtext(divR(Dx,D)),y=rtext(divR(Dy,D));return {kind:"system",solution:"unique",x,y,determinant:rtext(D),dx:rtext(Dx),dy:rtext(Dy),text:"x = "+x+" · y = "+y};
  }
  if(ast.v==="phasor"){
   if(ast.a.length!==2)fail("arity");
   const [re,im]=ast.a.map(n=>scalar(assertSize(expand(n,context))).value);
   const magnitude=finite(Math.hypot(re,im)),phase=magnitude===0?null:finite(Math.atan2(im,re)*180/Math.PI);
   return {kind:"phasor",re,im,magnitude,phase,text:format(magnitude)+(phase===null?"":" ∠ "+format(phase)+"°")};
  }
  if(ast.v==="convert"){
   if(ast.a.length!==3||ast.a[1]?.t!=="s"||ast.a[2]?.t!=="s")fail("arity");
   return convertUnit(scalar(assertSize(expand(ast.a[0],context))).value,ast.a[1].v,ast.a[2].v);
  }
  if(["vector","stats","interp"].includes(ast.v)){
   const vals=ast.a.map(n=>scalar(assertSize(expand(n,context))).value);
   if(ast.v==="vector")return vectorResult(vals);
   if(ast.v==="stats")return statsResult(vals);
   if(vals.length!==5)fail("arity");const [x1,y1,x2,y2,x]=vals;if(x1===x2)fail("domain");
   const value=finite(y1+(y2-y1)*((x-x1)/(x2-x1)));
   return {kind:"interpolation",value,x1,y1,x2,y2,x,extrapolated:x<Math.min(x1,x2)||x>Math.max(x1,x2),text:format(value)};
  }
  if(ast.v==="bode"){
   if(ast.a.length!==5)fail("arity");
   const [K,a,b,wmin,wmax]=ast.a.map(n=>scalar(assertSize(expand(n,context))).value);
   if(K<=0||Math.abs(K)>1e8||Math.abs(a)>1e8||Math.abs(b)>1e8||wmin<=0||wmax<=wmin||wmax>1e6||wmin<1e-6)fail("range");
   return {kind:"bode",K,a,b,range:[wmin,wmax],text:"K / (s² + a·s + b)"};
  }
  const [expression,variable,...bounds]=ast.a;
  if(!expression||variable?.t!=="s"||reserved(variable.v))fail("syntax");
  const x=variable.v, expanded=assertSize(expand(expression,context,new Set([x])));
  if(ast.v==="plot"){
   if(bounds.length!==0&&bounds.length!==2)fail("arity");
   const range=bounds.length?bounds.map(n=>scalar(expand(n,context)).value):[-10,10];
   if(!range.every(Number.isFinite)||range[0]>=range[1]||Math.max(...range.map(Math.abs))>1e6||range[1]-range[0]<1e-8)fail("range");
   return {kind:"plot",ast:expanded,variable:x,range};
  }
  if(ast.v==="evalat"){
   if(bounds.length!==1)fail("arity");const at=assertSize(expand(bounds[0],context)),out=scalar(assertSize(substitute(expanded,x,at)));
   return {kind:"evaluation",variable:x,at:scalar(at).value,...out};
  }
  if(ast.v==="numint"){
   if(bounds.length!==2)fail("arity");const [a,b]=bounds.map(n=>scalar(assertSize(expand(n,context))).value);return numericIntegral(expanded,x,a,b);
  }
  if(ast.v==="area"){
   if(bounds.length!==2)fail("arity");
   const [lo,hi]=bounds.map(n=>assertSize(expand(n,context)));
   const a=scalar(lo).value,b=scalar(hi).value;
   if(Math.max(Math.abs(a),Math.abs(b))>1e6)fail("range");
   const p=polynomial(expanded,x),anti=polyAst([zero(),...p.map((v,i)=>divR(v,rational(BigInt(i+1))))],x);
   const delta=assertSize(op("-",substitute(anti,x,hi),substitute(anti,x,lo))),result=scalar(delta);
   return {kind:"definite",ast:anti,variable:x,lo:a,hi:b,...result};
  }
  if(ast.v==="table"){
   if(bounds.length!==3)fail("arity");const [a,b,count]=bounds.map(n=>scalar(assertSize(expand(n,context))).value);
   if(a>=b||Math.max(Math.abs(a),Math.abs(b))>1e6||!Number.isInteger(count)||count<2||count>21)fail("range");
   const rows=Array.from({length:count},(_,i)=>{const xx=a+(b-a)*i/(count-1);let yy=null;try{yy=evaluate(expanded,{[x]:xx});}catch{}return {x:xx,y:yy};});
   return {kind:"table",variable:x,rows,text:rows.map(r=>format(r.x)+": "+format(r.y)).join(" | ")};
  }
  if(bounds.length)fail("arity");
  if(ast.v==="expandpoly"){const result=polyAst(polynomial(expanded,x),x);return {kind:"symbolic",operation:"expand",ast:result,text:stringify(result),variable:x};}
  if(ast.v==="diff"){
   let result,method="rules";try{const p=polynomial(expanded,x);result=polyAst(trim(p.slice(1).map((v,i)=>mulR(v,rational(BigInt(i+1))))||[zero()]),x);method="polynomial";}catch{result=simplify(derivative(expanded,x));}
   assertSize(result);return {kind:"symbolic",operation:"diff",method,ast:result,text:stringify(result),variable:x};
  }
  if(ast.v==="integrate"){
   const p=polynomial(expanded,x),result=polyAst([zero(),...p.map((v,i)=>divR(v,rational(BigInt(i+1))))],x);
   return {kind:"symbolic",operation:"integrate",ast:result,text:stringify(result)+" + C",variable:x};
  }
  const p=polynomial(expanded,x),r=rootResult(p);
  r.coefficients=p.map(rtext);
  if(p.length===3)try{r.discriminant=rtext(addR(mulR(p[1],p[1]),negR(mulR(rational(4n),mulR(p[2],p[0])))));}catch(e){if(e.code!=="exact_limit")throw e;}
  return r;
 }
 const expanded=assertSize(expand(ast,context));return {kind:"scalar",ast:expanded,...scalar(expanded)};
}
function calculate(source){const c=env(),r=processLine(source,c);if(r.kind!=="scalar")fail("calculator_scalar");return r;}
function notebook(lines){
 if(!Array.isArray(lines)||lines.length>MAX_LINES)fail("too_many_lines");
 const context=env();return lines.map(line=>{try{return processLine(line,context);}catch(e){return {kind:"error",code:e instanceof MathError?e.code:"complex"};}});
}
function sampleBode(result,count=400){
 if(result.kind!=="bode")fail("syntax");const [a,b]=result.range,N=Math.min(600,Math.max(20,count|0)),out=[];
 for(let i=0;i<=N;i++){const w=a*(b/a)**(i/N),re=result.b-w*w,im=result.a*w,mag=Math.hypot(re,im);out.push({x:Math.log10(w),magnitude:mag?20*Math.log10(result.K/mag):null,phase:mag?-Math.atan2(im,re)*180/Math.PI:null});}return out;
}
function sample(result,count=400){
 if(result.kind!=="plot")fail("syntax");const [a,b]=result.range,N=Math.min(600,Math.max(20,count|0)),out=[];
 for(let i=0;i<=N;i++){const x=a+(b-a)*i/N;let y=null;try{y=evaluate(result.ast,{[result.variable]:x});if(Math.abs(y)>1e12)y=null;}catch{}out.push({x,y});}
 return out;
}
return Object.freeze({MathError,parse,evaluate,calculate,notebook,sample,sampleBode,stringify,format,UNIT_GROUPS,UNIT_DOMAINS,MAX_LINES,MAX_TEXT});
});
