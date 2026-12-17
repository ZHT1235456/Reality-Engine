import {readFileSync,writeFileSync} from 'node:fs'
import {ContactOdometer,SplitLegOdometry,type ContactOptions} from '../src/robotics/odometry.ts'
import {go2Foot} from '../src/robotics/go2.ts'
import {read3} from '../src/multibody/floating.ts'
import {interpolate} from '../src/sensors/optics.ts'
import {qnorm,rotate,unrotate,Y,X,expQ,mul,conj,logQ,norm,sub,plus,scale,add,type V,type Q} from '../src/math/linear.ts'

const dir='.local/jeplo/'
function binary(p:string){
 const b=readFileSync(dir+p+'.f64')
 return new Float64Array(b.buffer,b.byteOffset,b.byteLength/8)
}
function quantile(d:number[],q:number){return [...d].sort((a,b)=>a-b)[Math.min(d.length-1,Math.floor(q*d.length))]}
function metrics(d:number[]){
 if(!d.length||!d.every(Number.isFinite))throw Error('Empty or invalid error series')
 return {n:d.length,mae:d.reduce((s,f)=>s+Math.abs(f),0)/d.length,
  rmse:Math.sqrt(d.reduce((s,f)=>s+f*f,0)/d.length),p95:quantile(d.map(Math.abs),.95),
  max:d.reduce((s,f)=>Math.max(s,Math.abs(f)),0),mean:d.reduce((s,f)=>s+f,0)/d.length}
}
const yaw=(q:Q)=>{const v=rotate(q,X);return Math.atan2(-v[2],v[0])}
const qq=(a:ArrayLike<number>,i:number)=>qnorm([a[i],a[i+1],a[i+2],a[i+3]])
type Estimate={t:number;q:Q;p:V;v:V;age:number;legs:number;scatter:number}
type Ref={t:number;q:Q;p:V;v:V;use:boolean}
const offsets=[7,0,6,10]
const deg=180/Math.PI
function samples(a:Float64Array){
 const states=[]
 if(a.length%39)throw Error('Bad JEPLO obs stride')
 for(let k=0;k<a.length;k+=39){
  const q=qq(a,k+1),w=read3(a,k+5)
  const f=Array.from({length:4},(_,i)=>go2Foot(i,a.subarray(k+11,k+23),a.subarray(k+23,k+35),q,w,a[k+35+i]-offsets[i]))
  states.push({t:a[k],q,f,acc:plus(rotate(q,read3(a,k+8)),Y,-9.81)})
 }
 return states
}
function reference(a:Float64Array){
 const truth:Ref[]=[]
 if(a.length%12)throw Error('Bad JEPLO ref stride')
 for(let k=0;k<a.length;k+=12)truth.push({t:a[k],p:read3(a,k+1),q:qq(a,k+4),v:read3(a,k+8),use:a[k+11]===1})
 return truth
}
type Parameters=Partial<ContactOptions>&{split?:number;slow?:Partial<ContactOptions>}
function evaluate(sensor:ReturnType<typeof samples>,truth:Ref[],options:Parameters,trace=false){
 const {split,slow,...fast}=options
 const od=split?new SplitLegOdometry(fast,slow,split):new ContactOdometer(fast)
 const states:Estimate[]=sensor.map(({t,q,f,acc})=>{
  od.push(t,f,acc)
  return {t,q,p:od.p,v:od.v,age:t-od.observed,legs:od.loaded,scatter:od.spread}
 })
 // Only the scorer sees optical ground truth. Pose integration started at
 // the first encoder packet with p=0. Alignment fixes one translation and yaw.
 const matched:{ref:Ref;est:Estimate}[]=[]
 let j=0
 for(const ref of truth){
  const t=ref.t
  while(j+1<states.length&&states[j+1].t<t)j++
  if(j+1>=states.length||t<states[j].t)continue
  const a=states[j],b=states[j+1]
  const w=(t-a.t)/(b.t-a.t)
  const est={...a,t,...interpolate(a,b,w),v:plus(a.v,sub(b.v,a.v),w)}
  matched.push({ref,est})
 }
 const init=matched[0],align=expQ(Y,yaw(init.ref.q)-yaw(init.est.q))
 const start=init.ref.t
 const drift:number[]=[],dist:number[]=[],angles:number[]=[],velocity:number[]=[],vertical:number[]=[],bias:V[]=[],source:number[]=[],speed:number[]=[]
 const missing:number[]=[],scatter:number[]=[],nlegs=[0,0,0,0,0],xy:number[]=[],dy:number[]=[]
 const series:number[][]=[]
 let left=0,path=0
 for(let i=0;i<matched.length;i++){
  const {ref:r,est:e}=matched[i]
  const dp=add(init.ref.p,rotate(align,sub(e.p,init.est.p)))
  const er=sub(dp,r.p),speedRef=norm(r.v)
  const dv=sub(unrotate(e.q,e.v),unrotate(r.q,r.v))
  const da=norm(logQ(mul(mul(align,e.q),conj(r.q))))*deg
  if(i)path+=norm(sub(r.p,matched[i-1].ref.p))
  angles.push(da);dist.push(norm(er));dy.push(er[1]);xy.push(Math.hypot(er[0],er[2]))
  if(!e.legs)missing.push(e.age)
  nlegs[e.legs]++
  if(e.legs>=2)scatter.push(e.scatter)
  if(r.use){
   source.push(speedRef);velocity.push(norm(dv));bias.push(dv)
   vertical.push(rotate(align,e.v)[1]-r.v[1])
   speed.push(norm(e.v)-speedRef)
  }
  // Relative displacement in a moving one-second window. No per-window realignment.
  const target=r.t-1
  while(left+1<i&&matched[left+1].ref.t<target)left++
  const old=matched[left],later=matched[left+1]
  if(old.ref.t<=target&&later&&later.ref.t-old.ref.t<=.024){
   const f=(target-old.ref.t)/(later.ref.t-old.ref.t)
   const refp=plus(old.ref.p,sub(later.ref.p,old.ref.p),f),estp=plus(old.est.p,sub(later.est.p,old.est.p),f)
   drift.push(norm(sub(rotate(align,sub(e.p,estp)),sub(r.p,refp))))
  }
  if(trace&&(i===matched.length-1||!(i%10)))series.push([r.t-start,norm(er),da,e.legs,e.scatter,r.use?norm(dv):-1,r.use?speedRef:-1,norm(e.v)].map(x=>+x.toFixed(5)))
 }
 return {options:od.config,seconds:matched.at(-1)!.ref.t-start,path,aligned:matched.length,
  velocity:metrics(velocity),bias:scale(bias.reduce(add),1/bias.length),speed:metrics(speed),
  refSpeed:metrics(source),vertical:metrics(vertical),position:metrics(dist),planar:metrics(xy),height:metrics(dy),
  attitude:metrics(angles),rpe1:metrics(drift),final:dist.at(-1)!,endPercent:100*dist.at(-1)!/path,nlegs,
  scatter:scatter.length?metrics(scatter):undefined,lost:100*missing.length/matched.length,
  longestGap:missing.length?metrics(missing).max:0,series:trace?series:undefined}
}
const trial:Record<string,Parameters>={
 split:{split:.8},noRoll:{split:.8,rolling:false,slow:{rolling:false}},high:{biasTime:.6,huber:.08},
 all:{rolling:false,weighted:false,onset:0,huber:1e6,all:true},
 point:{rolling:false},rolling:{},kinematic:{inertial:0},unfiltered:{fusion:0,onset:0,huber:1e6},
}
const tune=process.argv.includes('--tune')
if(tune){
 for(const split of [.12,.24,.4,.8])for(const huber of [.05,.08,.12])trial['split'+split+'_'+huber]={split,huber}
 for(const inertial of [0,.5,.8,1])for(const huber of [.04,.08,.12,.2])trial['geo'+inertial+'_'+huber]={inertial,huber,biasTime:.6,anchorTime:.09}
 for(const biasTime of [.08,.15,.3,.6,1.2])for(const huber of [.12,.22,.5,2])trial['i'+biasTime+'_'+huber]={biasTime,huber}
 for(const threshold of [5,10,15,20,30])for(const fusion of [.008,.018,.035,.06,.1]){
  trial['contact'+threshold+'_t'+fusion]={threshold,release:threshold*.5,fusion}
 }
}
const keys=(process.argv.includes('--holdout')&&!tune)?['Mask2','Stairs',...(process.argv.includes('--extra')?['Box','Mix']:[])]:['Mask2']
const out=keys.map(key=>{
 const meta=JSON.parse(readFileSync(dir+key+'-meta.json','utf8'))
 const input=samples(binary(key+'-obs')),ref=reference(binary(key+'-ref'))
 console.log(key,'  vRMSE   vz    speedNorm    position   H    V     RPE1   end   angle°   lost%')
 const runs=Object.entries(trial).map(([name,settings])=>{
  const v=evaluate(input,ref,settings,name==='split'||name==='noRoll')
  console.log(name.padEnd(17),[v.velocity.rmse,v.vertical.rmse,v.speed.rmse,v.position.rmse,v.planar.rmse,v.height.rmse,v.rpe1.rmse,v.final,v.attitude.rmse,v.lost].map(x=>x.toFixed(4)).join(' '))
  return {name,...v}
 })
 return {meta,runs}
})
if(keys.length>1)writeFileSync('reports/jeplo.json',JSON.stringify({offsets,out})+'\n')
else writeFileSync(dir+'development.json',JSON.stringify({offsets,out})+'\n')
