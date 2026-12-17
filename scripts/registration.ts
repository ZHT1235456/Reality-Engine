import {readFileSync,writeFileSync} from 'node:fs'
import {dir,metrics,yaw,binary,reference,samples,deg} from '../reference/leg-stream.ts'
import {SplitLegOdometry} from '../src/robotics/odometry.ts'
import {PoseHistory,ScanOdometry,deskewReturns,type StampedPose} from '../src/sensors/scan-motion.ts'
import {relativePose,type ScanOptions} from '../src/sensors/registration.ts'
import {type Q,identity,unit,zero,scale,plus,fromTo,rotate,add,sub,mul,conj,expQ,logQ,Y,norm} from '../src/math/linear.ts'

function trajectory(key:string){
 const od=new SplitLegOdometry()
 const stream=new PoseHistory()
 for(const {t,q,f,acc} of samples(binary(key+'-obs'))){
  od.push(t,f,acc)
  stream.push({t,p:od.p,q})
 }
 return stream
}
function score(rows:StampedPose[],ref:PoseHistory,full:boolean){
 const overlap=rows.flatMap(r=>{const a=ref.at(r.t,.024);return a?[{a,r}]:[]})
 const start=overlap[0],align=full?mul(start.a.q,conj(start.r.q)):expQ(Y,yaw(start.a.q)-yaw(start.r.q))
 const error=new PoseHistory(),obs=new PoseHistory(),truth=new PoseHistory(),local:number[]=[],angle:number[]=[]
 const position:number[]=[],attitude:number[]=[],lag:number[]=[],vertical:number[]=[],planar:number[]=[]
 const trace:number[][]=[]
 let length=0
 for(const [i,{a,r}] of overlap.entries()){
  const p=add(rotate(align,sub(r.p,start.r.p)),start.a.p)
  const e=sub(p,a.p),da=norm(logQ(mul(mul(align,r.q),conj(a.q))))*deg
  position.push(norm(e));attitude.push(da);vertical.push(e[1]);planar.push(Math.hypot(e[0],e[2]))
  if(i)length+=norm(sub(a.p,overlap[i-1].a.p))
  const lagged=error.at(r.t-1,.075)
  const k=obs.at(r.t-1,.075),g=truth.at(r.t-1,.075)
  if(lagged&&k&&g){
   lag.push(norm(sub(e,lagged.p)))
   const d=relativePose(k,r),u=relativePose(g,a)
   local.push(norm(sub(d.p,u.p)));angle.push(deg*norm(logQ(mul(d.q,conj(u.q)))))
  }
  obs.push(r);truth.push({...a,t:r.t})
  error.push({t:r.t,p:e,q:r.q})
  if(i%4===0||i===overlap.length-1)trace.push([r.t-start.r.t,norm(e),e[1],da].map(a=>+a.toFixed(6)))
 }
 return {length,seconds:overlap.at(-1)!.r.t-start.r.t,position:metrics(position),attitude:metrics(attitude),
  body1:metrics(local),angle1:metrics(angle),rpe1:metrics(lag),height:metrics(vertical),planar:metrics(planar),final:position.at(-1)!,series:trace}
}
const test=process.argv.includes('--test')
export function evaluate(key:string,name:string,legs:PoseHistory,cloudData:Buffer,deskew:boolean,opt:Partial<ScanOptions>={}){
 const estimator=new ScanOdometry(opt)
 const estimated:StampedPose[]=[],nominal:StampedPose[]=[]
 let leveling:Q=identity(),support=0
 const cost:number[]=[],count:number[]=[],residual:number[]=[],turn:number[]=[],shift:number[]=[],condition:number[]=[]
 let raw=0,used=0,skipped=0
 for(let i=0;i<cloudData.length;){
  const start=cloudData.readDoubleLE(i),span=cloudData.readDoubleLE(i+8),n=cloudData.readUInt32LE(i+16)
  raw+=cloudData.readUInt32LE(i+20)
  const t=start+span,prior=legs.at(t)
  const s=performance.now(),data=new Float32Array(cloudData.buffer,cloudData.byteOffset+i+24,n*4)
  i+=24+16*n
  if(!prior){skipped++;continue}
  const cloud=deskewReturns(data,start,t,legs,deskew)
  used+=cloud.length
  const a=estimator.push(t,prior,cloud)
  if(estimated.length===19){
   // Optional indoor datum from a horizontal floor hypothesis at startup.
   const patches=estimator.map.patches().filter(h=>{
    const r=sub(h.p,a.pose.p)
    return Math.hypot(r[0],r[2])<2.5&&r[1]<-.065&&r[1]>-.68&&Math.abs(h.n[1])>.97
   })
   if(patches.length>=12){
    let up=Y
    for(let i=0;i<4;i++){
     let m=zero()
     for(const h of patches){
      const n=scale(h.n,Math.sign(h.n[1]))
      const w=Math.min(40,h.count)/(1+(norm(sub(n,up))/.025)**2)
      m=plus(m,n,w)
     }
     up=unit(m,Y)
    }
    leveling=fromTo(up,Y);support=patches.length
   }
  }
  cost.push(performance.now()-s);count.push(a.matches);residual.push(a.rmse)
  turn.push(a.turn*deg);shift.push(a.shift);condition.push(a.conditioning)
  nominal.push({t,p:prior.p,q:prior.q});estimated.push({t,...a.pose})
  if(estimated.length%500===0)console.log(key,name,estimated.length,'frames',a.matches,'points',estimator.map.size,'cells',a.rmse.toFixed(5),'m')
  if(test&&estimated.length===225)break
 }
 // Ground truth is not read until estimation has finished.
 const ref=new PoseHistory()
 for(const r of reference(binary(key+'-ref')))ref.push(r)
 const level=estimated.slice(19).map(r=>({t:r.t,p:rotate(leveling,r.p),q:mul(leveling,r.q)}))
 console.log('Level correction',leveling,support)
 const table={leveled:score(level,ref,false),nominal:score(nominal.slice(19),ref,false),aligned:score(estimated.slice(19),ref,false),rigid:score(estimated.slice(19),ref,true)}
 for(const [label,score] of Object.entries(table)){
  console.log(key,name,label,'position, planar, vertical, angle, 1 second, final, ms, body, rot',
  [score.position.rmse,score.planar.rmse,score.height.rmse,score.attitude.rmse,score.rpe1.rmse,score.final,metrics(cost).mean,score.body1.rmse,score.angle1.rmse].map(n=>n.toFixed(5)).join(' '))
 }
 return {key,name,leveling,support,deskew,options:estimator.map.options,skipped,raw,used,scans:estimated.length,rejected:estimator.rejected,
  patches:estimator.map.patches().length,voxels:estimator.map.size,
  cost:metrics(cost),matches:metrics(count),fit:metrics(residual),turn:metrics(turn),shift:metrics(shift),pivot:metrics(condition),table}
}
const holdout=process.argv.includes('--holdout')&&!test
const keys=holdout?['Mask2','Stairs',...(process.argv.includes('--extra')?['Box','Mix']:[])]:['Mask2']
const report:ReturnType<typeof evaluate>[]=[]
for(const key of keys){
 const trajectoryStream=trajectory(key),data=readFileSync(dir+key+'-lidar.bin')
 const ao=(name:string,deskew:boolean,opt?:Partial<ScanOptions>)=>report.push(evaluate(key,name,trajectoryStream,data,deskew,opt))
 ao('column',true)
 if(!holdout&&!test&&process.argv.includes('--tune'))for(const [i,p] of [
 {size:.15,distance:.060,coarse:.08,iterations:5},{size:.32,kernel:.017},{size:.20,limit:64,kernel:.015},{coarse:.15,iterations:3},{size:.40,coarse:.18,iterations:5}
 ].entries())ao('test'+i,true,p)
 if(!test&&!process.argv.includes('--only'))ao('rigidScan',false)
}
writeFileSync(holdout?'reports/registration.json':dir+'icp-dev.json',JSON.stringify(report)+'\n')
