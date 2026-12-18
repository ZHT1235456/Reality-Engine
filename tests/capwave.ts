import {strict as assert} from 'node:assert'
import {experiment,relative} from './harness.ts'
import {Lab,parameters} from '../src/experiments/lab.ts'
import {capwave,waveCase} from '../src/experiments/capwave.ts'
import {WaveChannel,columnProfile,fluxCurvature,standingFrequency} from '../src/fluid/wave-channel.ts'
import {contactCos} from '../src/fluid/meniscus.ts'
import {standingPeriod} from '../src/diagnostics/standing.ts'
import {SimulationStream} from '../src/experiments/stream.ts'
import {gridVtk,validField} from '../src/experiments/fields.ts'
import {sectionSources} from '../src/experiments/cross-section.ts'
import {probeColumn,sectionOfWater} from '../src/geometry/water-section.ts'
import {MeniscusSurface} from '../src/geometry/meniscus-surface.ts'
import {MeniscusPath} from '../src/geometry/meniscus-path.ts'
import {WettedPatch} from '../src/geometry/wetted.ts'

const base=waveCase(parameters(capwave,{left:90,right:90,amplitude:.02,drag:0,inviscid:1}))
export function testCapwave(){
 experiment(7,'毛细波 · 水柱积分、压力势与端壁接触角',check=>{
  const p={...base,left:47,right:124}
  const dx=p.length/p.nx,c0=contactCos(p.left),c1=contactCos(p.right)
  const h=Float64Array.from({length:p.nx},(_,i)=>p.depth+.0006*Math.sin(.28*i+.001*i*i))
  const k=fluxCurvature(h,dx,c0,c1),q=h.map((_,i)=>Math.sin(i*.195+.43))
  const energy=(y:Float64Array)=>{
   let potential=0
   for(let i=1;i<y.length;i++)potential+=Math.hypot(dx,y[i]-y[i-1])
   return potential-y[0]*c0-y.at(-1)!*c1
  }
  const eps=1e-7
  const plus=energy(h.map((v,i)=>v+eps*q[i])),minus=energy(h.map((v,i)=>v-eps*q[i]))
  const gradient=k.reduce((s,v,i)=>s+v*q[i]*dx,0)
  check('表面积梯度与端壁功',relative((plus-minus)/(2*eps),gradient),2e-8)
  check('曲率面积分与合力',Math.abs(dx*k.reduce((a,b)=>a+b,0)+c0+c1),1e-13)
  let error=0,jump=0,worst=0
  for(const ns of [2,3,4,7,16]){
   const y=columnProfile(h,dx,c0,c1,ns)
   const slope=(i:number)=>(y[i+1]-y[i])*ns/dx
   const flux=(a:number)=>a/Math.hypot(1,a)
   error=Math.max(error,Math.abs(flux(slope(0))+c0),Math.abs(flux(slope(y.length-2))-c1))
   for(let i=0;i<h.length;i++){
    let sum=0
    for(let j=ns*i;j<ns*(i+1);j++)sum+=(y[j]+y[j+1])*.5
    worst=Math.max(worst,Math.abs(sum/ns-h[i]))
    if(i)jump=Math.max(jump,Math.abs(slope(i*ns)-slope(i*ns-1)))
   }
  }
  check('端壁实际割线余弦差',error,1e-11)
  check('列边缘斜率差',jump,1e-11)
  check('逐列平均水位差',worst,1e-14,'m')
  assert.throws(()=>columnProfile(h,dx,c0,c1,1),RangeError)
  assert.throws(()=>new WaveChannel({...base,nx:19}),RangeError)
  assert.throws(()=>new WaveChannel({...base,amplitude:.025}),RangeError)
 })
 experiment(7,'气液减压投影 · 静水、异质壁与非零压差静平衡',check=>{
  let speed=0,error=0,div=0,jump=0,mean=0
  const statics=[]
  for(const [left,right] of [[90,90],[56,124],[65,82],[122,130]]){
   const p={...base,left,right,amplitude:0}
   const w=new WaveChannel(p),s=w.flow,{m}=s
   const initial=w.h.slice(),rho=p.liquid-p.gas
   const q=rho*p.g*p.depth-p.sigma*(contactCos(left)+contactCos(right))/p.length
   for(let j=0;j<24;j++){
    w.step(.001)
    speed=Math.max(speed,s.maxSpeed)
   }
   const x=m.index(5,0,0)
   const reference=p.g*(p.gas*(p.height-w.dx/2)-p.liquid*w.dx/2)+q
   error=Math.max(error,Math.abs(m.pressure[x]-reference))
   jump=Math.max(jump,Math.abs(Math.max(...w.load)-Math.min(...w.load)))
   mean=Math.max(mean,Math.max(...initial.map((v,i)=>Math.abs(v-w.h[i]))))
   div=Math.max(div,s.maxDivergence)
   statics.push({left,right,q,pressure:m.pressure[x],reference,maxSpeed:s.maxSpeed})
  }
  check('静止界面寄生面速',speed,1e-9,'m/s')
  check('恢复静水与毛细压差',error,1e-7,'Pa')
  check('平衡势极差',jump,1e-7,'Pa')
  check('列高变化',mean,1e-11,'m')
  check('压力投影散度',div,1e-7,'1/s')
  const w=new WaveChannel(base),s=w.flow
  s.f[s.m.index(1,s.m.ny-2,0)]=.7
  assert.throws(()=>w.step(.0001),/翻卷/)
  return {statics}
 })
 experiment(7,'毛细波 · 双流体色散与独立水深偏移',check=>{
  const records=[]
  for(const depth of [.010,.01047])for(const nx of [18,36]){
   const p={...base,depth,nx}
   const w=new WaveChannel(p),s=w.flow,a=[w.mode()],exact=standingFrequency(p)
   const e=w.energy().total
   let drift=0,min=1,max=1
   for(let i=0;i<96;i++){
    w.step(1/240);a.push(w.mode())
    drift=Math.max(drift,Math.abs(s.volume()/s.volume0-1))
    const E=w.energy().total/e
    min=Math.min(min,E);max=Math.max(max,E)
   }
   const period=standingPeriod(1/240,a)
   assert.ok(period.frequency)
   const frequency=period.frequency,err=relative(frequency,exact)
   records.push({depth,nx,frequency,exact,err,min,max,drift})
   check(nx+' 格 '+(depth*1000)+' mm 频率差',err,nx===36?.009:.025)
   check('相对体积漂移',drift,1e-10)
   check('能量最大偏离',Math.max(1-min,max-1),nx===36?.06:.1)
  }
  check('两种水深加密误差比',Math.max(records[1].err/records[0].err,records[3].err/records[2].err),.4)
  assert.equal(standingPeriod(1/240,[1e-12,-1e-12,1e-12,-1e-12,1e-12]).frequency,undefined)
  return {records}
 })
 experiment(7,'动态角 · 接触线耗散、壁面响应与载荷重放',check=>{
  const l=new Lab(capwave,{amplitude:0,relaxed:0,mesh:0,left:55,right:55})
  let negative=0,loss=0,angle=0,drift=0,peak=0,residual=0
  for(let i=0;i<72;i++){
   if(i===32)l.act('drive',.15)
   if(i===41)l.act('frequency',2.3)
   l.step()
   const v=l.read()
   negative=Math.max(negative,loss-v.lineLoss);loss=v.lineLoss
   drift=Math.max(drift,Math.abs(v.drift));peak=Math.max(peak,v.speed)
   residual=Math.max(residual,Math.abs(v.numerical))
   angle=Math.max(angle,Math.abs(contactCos(v.actualLeft)-contactCos(55)+v.vl*1e-6*l.p.drag/base.sigma))
   assert.equal(v.limited,0)
  }
  assert.ok(loss>0&&peak>1)
  check('耗散倒退',negative,1e-12,'µJ')
  check('接触线非平衡余弦差',angle,1e-10)
  check('体积漂移',drift,1e-5,'ppm')
  check('分步动能残差',residual,1e-9,'µJ')
  const r=Lab.restore(capwave,l.recipe())
  assert.deepEqual(r.frame(),l.frame())
  return {recipe:l.recipe(),last:l.read(),loss,peak}
 })
}

export function testWaveMesh(){
 experiment(9,'超出量槽范围 · 工作线程批次保护与历史帧恢复',check=>{
  const stream=new SimulationStream()
  const l=new Lab(capwave,{left:45,right:45,drag:0,height:14,g:8,amplitude:1,harmonic:1,drive:.9,frequency:4,relaxed:0,mesh:0})
  const epoch=1
  const start=stream.execute({op:'init',epoch,recipe:l.recipe()})!
  const clone=structuredClone(start.result,{transfer:start.transfer})
  assert.equal(start.result.frames[0].field!.waterline!.byteLength,0)
  assert.deepEqual(clone.frames[0],l.frame())
  const partial=stream.execute({op:'advance',n:192,epoch})!.result
  assert.match(partial.error!,/量槽范围|超出单一水柱|顶盖/)
  const final=partial.frames.at(-1)!,r=partial.recipe!
  assert.ok(r.tick>20&&r.tick<192)
  check('最后有效帧偏移',Math.abs(r.tick-final.tick)+Math.abs(r.tick-partial.frames.length),0)
  const repeated=Lab.restore(capwave,r)
  assert.deepEqual(repeated.frame(),final)
  assert.throws(()=>repeated.step())
  assert.ok(stream.execute({op:'advance',n:1,epoch})!.result.error)
  const early={...r,tick:10}
  const reset=stream.execute({op:'init',epoch:2,recipe:early})!
  assert.deepEqual(reset.result.frames.at(-1),partial.frames[9])
  assert.equal(stream.execute({op:'advance',n:1,epoch}),undefined)
  stream.execute({op:'act',epoch:2,id:'drive',arg:0})
  const end=stream.execute({op:'advance',n:182,epoch:2})!.result
  assert.equal(end.error,undefined)
  const replay=Lab.restore(capwave,end.recipe!)
  assert.deepEqual(end.frames.at(-1),replay.frame())
  check('换载后全程帧数',Math.abs(replay.w.tick-192),0)
  const unsorted={...r,actions:[{tick:5,id:'drive',arg:0},{tick:4,id:'drive',arg:1}]}
  const bad=stream.execute({op:'init',epoch:3,recipe:unsorted})!.result
  assert.match(bad.error!,/history/)
  assert.equal(bad.recipe,undefined)
  assert.equal(bad.frames.length,0)
  const badAction={...r,actions:[{tick:12,id:'drive',arg:0},{tick:16,id:'drive',arg:900}]}
  const short=stream.execute({op:'init',epoch:4,recipe:badAction})!.result
  assert.match(short.error!,/Out of range/)
  assert.equal(short.recipe?.tick,15)
  assert.equal(short.recipe?.actions.length,1)
  assert.deepEqual(Lab.restore(capwave,short.recipe!).frame(),short.frames.at(-1))
  return {pause:r.tick,error:partial.error,branch:end.recipe!}
 })
 experiment(9,'水柱 · 守恒曲面、原始 PLIC 剖面与两相单元导出',check=>{
  let error=0,loss=0,path=0,open=0
  const maxEnd:number[]=[]
  for(const normal of [0,1,2]){
   const l=new Lab(capwave,{normal}),grid=l.rig.grid!,spec=grid.liquid!,cap=spec.capillary!
   const n=new MeniscusSurface(spec),c=new MeniscusPath(n),patch=new WettedPatch()
   let edge=0
   for(let i=0;i<10;i++){
    l.step()
    const f=l.frame().field!,line=f.waterline!
    validField(grid,f)
    if(!i){
     assert.throws(()=>validField(grid,{...f,waterline:undefined}))
     const text=gridVtk(grid,f,l.w.time)
     assert.ok(text.includes('DIMENSIONS 37 25 2')&&text.includes('CELL_DATA 864')&&text.includes('VECTORS velocity double'))
    }
    const items=sectionSources({display:spec,sample:f,recipe:l.recipe()})
    assert.deepEqual(items.map(v=>v.id),['column','plic'])
    n.columns(line);c.load(n);patch.update(n,4)
    assert.equal(patch.area,0)
    assert.ok(patch.total>0)
    const sec=items.map(s=>{
     loss=Math.max(loss,Math.abs(s.volume*1e6-l.read().volume)*1e3)
     return sectionOfWater(s,.006)
    })
    for(let j=0;j<=2*cap.nx;j++){
     const x=spec.size[0]*j/(2*cap.nx)
     const profile=.5*(line[Math.floor(.5*j)]+line[Math.ceil(.5*j)])
     const a=probeColumn(sec[0],x),b=probeColumn(sec[1],x)
     open+=Number(!a.closed||!b.closed||a.gap!==0||b.gap!==0)
     const optical=c.path([x+spec.lo[0],spec.lo[1],0],[0,1,0])
     path=Math.max(path,Math.abs(profile-optical))
     error=Math.max(error,Math.abs(profile-a.depth))
     if(j===0||j===2*cap.nx)edge=Math.max(edge,Math.abs(profile-b.depth))
    }
   }
   maxEnd.push(edge)
  }
  check('逐格与水柱最大水量差',loss,.002,'µL')
  check('剖面最大差',error,3e-9,'m')
  check('竖直光程最大差',path,5e-9,'m')
  check('开口或离底列',open,0,'列')
  check('水柱法与镜像法端壁高度差之比',maxEnd[0]/maxEnd[1],.55)
  return {maxEnd}
 })
}
