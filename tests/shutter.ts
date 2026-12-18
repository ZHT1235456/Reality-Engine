import {experiment} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment,catalog} from '../src/experiments/catalog.ts'
import {canSample,expose,type ExposureJob,shaftAngle} from '../src/experiments/shutter.ts'
import {norm,sub} from '../src/math/linear.ts'

function job(l:Lab,seconds:number,count=128):ExposureJob{
 return {op:'expose',recipe:l.recipe(),seconds,count,target:l.frame()}
}
export function testShutter(){
 experiment(9,'有限快门 · 跨 TOI 反弹的解析路径',check=>{
  let height=0,wall=0,clearance=0,wrong=0,times=0,points=0,span=0
  for(const hz of [60,120,240,480,960]){
   const l=new Lab(getExperiment('drop'),{},hz)
   const t=Math.sqrt(2*l.p.h/l.p.g)
   while(l.w.time<t+.048)l.step()
   const {samples,duration,order}=expose(l.def,job(l,.1,512))
   if(new Set(order).size!==samples.length)wrong++
   for(const [k,s] of samples.entries()){
    const y=s.bodies.ball.p[1]-l.p.r,dt=s.time-t
    const theory=dt<0?l.p.h-.5*l.p.g*s.time**2:l.p.e*l.p.g*t*dt-.5*l.p.g*dt*dt
    height=Math.max(height,Math.abs(y-theory))
    clearance=Math.max(clearance,-y)
    times=Math.max(times,Math.abs(s.time-l.w.time+duration*(1-(k+.5)/samples.length)))
    points++
   }
   for(const speed of [200,2000]){
    const m=new Lab(getExperiment('wall'),{angle:0,speed,width:.2},hz)
    const pos=-.0901,hit=(2+pos)/speed
    while(m.w.time<=hit+.0002)m.step()
    const e=expose(m.def,job(m,.1,512))
    span=Math.max(span,Math.abs(e.duration-m.w.time))
    for(const s of e.samples){
     const x=s.bodies.ball.p[0]
     const expected=pos+(s.time-hit)*speed*(s.time<hit?1:-m.p.e)
     wall=Math.max(wall,Math.abs(x-expected))
     clearance=Math.max(clearance,x-pos);points++
    }
   }
  }
  check('重力反弹高度偏差',height,2e-10,'m')
  check('薄壁路径偏差',wall,2e-10,'m')
  check('穿透',clearance,1e-11,'m')
  check('重排重复',wrong,0)
  check('曝光时间节点',times,1e-11,'s')
  check('短历史截断',span,1e-11,'s')
  return {points}
 })
 experiment(9,'有限快门 · 高转速方向、角加速度与相位折返',check=>{
  let sign=0,rate=0,turns=0,err=0
  for(const hz of [30,60,120,480,960]){
   const l=new Lab(getExperiment('prop'),{rpm:5950},hz)
   while(l.w.time<.74)l.step()
   const old=l.frame()
   l.step()
   const w0=old.values.rpm*Math.PI/30,w1=l.read().rpm*Math.PI/30
   const a=expose(l.def,job(l,l.dt,64))
   turns=Math.max(turns,.5*(w0+w1)*l.dt/(2*Math.PI))
   let prev=old.extra.angle
   for(const p of a.samples){
    const z=p.extra.angle
    const s=p.time-old.time
    err=Math.max(err,Math.abs(z-(old.extra.angle-w0*s-.5*(w1-w0)*s*s/l.dt)))
    if(z>prev+1e-12)sign++
    prev=z
   }
   const b=expose(l.def,job(l,1/125,256))
   for(let i=1;i<b.samples.length;i++){
    const delta=b.samples[i].extra.angle-b.samples[i-1].extra.angle
    const rpm=-Math.atan2(Math.sin(delta),Math.cos(delta))*b.samples.length/b.duration*30/Math.PI
    if(rpm<0)sign++
    rate=Math.max(rate,Math.abs(rpm-l.read().rpm))
   }
  }
  check('不足一圈的最大单步增量',Math.max(0,2-turns),0)
  check('方向反转次数',sign,0)
  check('时域增量与角加速度积分',err,3e-10,'rad')
  check('稳态反演转速偏差',rate,.2,'rpm')
  check('多圈变速解析角',Math.abs(shaftAngle(.123,400,900,.1,.057)-(.123+400*.057+2500*.057**2)),1e-13,'rad')
  return {turns,rate,err}
 })
 experiment(9,'隔离曝光 · 子步轨迹与载荷历史不变',check=>{
  let samples=0,changed=0,segments=0,mismatch=0,accept=0
  const ids=[]
  for(const d of catalog.filter(d=>canSample(d.id))){
   const l=new Lab(d)
   const n=d.id==='landing'?146:d.id==='uav'?90:Math.min(36,Math.ceil(d.hz*d.duration))
   for(let k=0;k<n;k++){
    if(k===n-2&&d.id==='uav')l.act('impulse',.24)
    if(k===n-6&&d.id==='uav')l.act('fail',0)
    if(k===n-4&&d.id==='prop')l.act('rpm',6300)
    if(k===n-2&&d.id==='gears')l.act('drive',-6)
    l.step()
   }
   if(d.id==='uav')l.act('restore',1)
   const data=job(l,.1,64),pre=JSON.stringify(data)
   const a=expose(d,data)
   if(pre!==JSON.stringify(job(l,.1,64)))changed++
   ids.push(d.id)
   segments+=a.segments
   for(const p of a.samples){
    samples++
    for(const b of Object.values(p.bodies)){
     mismatch=Math.max(mismatch,Math.abs(Math.hypot(...b.q)-1))
     if(!Number.isFinite(norm(b.p)))changed++
    }
   }
   // The exposure instance must reject a recording from another state.
   if(d.id==='uav'){
    data.target.bodies.quad.p[0]+=.001
    try{expose(d,data);accept++}catch(e){if(!String(e).includes('末态'))throw e}
   }
  }
  check('未核对场景',Math.abs(16-ids.length),0)
  check('源记录变化或非有限值',changed,0)
  check('四元数漂移',mismatch,1e-11)
  check('接受错误末态',accept,0)
  return {ids,samples,segments}
 })
 experiment(9,'受约束中点漂移 · 分段末点回到求解状态',check=>{
  let end=0,qdiff=0,intervals=0
  const l=new Lab(getExperiment('landing'),{tilt:19,v0:2.1})
  for(let i=0;i<140;i++){
   const once=job(l,.0001,1)
   l.step()
   const f=l.frame(),a=expose(l.def,job(l,1.e-10,1)).samples[0]
   for(const [key,b] of Object.entries(f.bodies)){
    end=Math.max(end,norm(sub(b.p,a.bodies[key].p)))
    qdiff=Math.max(qdiff,Math.hypot(...b.q.map((v,j)=>v-a.bodies[key].q[j])))
    intervals++
   }
   if(once.recipe.tick+1!==f.tick)throw Error('时间步不连续')
  }
  check('闭合位置偏差',end,2e-8,'m')
  check('闭合四元数偏差',qdiff,2e-7)
  return {intervals}
 })
}
