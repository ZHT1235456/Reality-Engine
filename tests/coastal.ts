import {experiment,relative} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {marine} from '../src/experiments/marine.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {calm,Incident,type SurfaceSpec} from '../src/hydro/sea.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {WaveSurface} from '../src/hydro/wave-surface.ts'
import {capillaryTension,surfaceSlope,windSea} from '../src/hydro/wind-sea.ts'
import {PropellerWash,SurfaceWash,levelKernel,jetAge,spreadJet,washBudget,washSlice,width0} from '../src/hydro/wash.ts'
import {type V,X,zero,norm} from '../src/math/linear.ts'

export function testCoastal(){
 experiment(7,'近岸方向谱 · 有限水深、含流运动学边界与可见波面',check=>{
  let dispersion=0,moment=0,bed=0,kinematic=0,pressure=0,slope=0,height=0,normal=0
  const dt=2e-6
  let states=0
  for(const depth of [.22,.81,2,12]){
   const s:SurfaceSpec={...calm,depth,current:[.73,0,-.29]}
   const w={height:.034,period:1.42,direction:2.2,chop:.041,windHeading:-1.04}
   const q=windSea(s,w.chop,w.windHeading)
   moment=Math.max(moment,Math.abs(q.hs-w.chop))
   for(const m of q.resolved.concat(q.ripples)){
    const gamma=q.ripples.includes(m)?capillaryTension:0
    dispersion=Math.max(dispersion,relative(m.omega**2,(s.g*m.k+gamma*m.k**3/s.rho)*Math.tanh(m.k*depth)))
   }
   const g=new WaveGrid(s,w,256),l=new Incident(s,w)
   const mesh=new WaveSurface(38,24,1.5),p=new Float32Array(3*mesh.count**2),n=p.slice()
   for(const t of [0,.36,3.07,11.93]){
    const [u,,v]=s.current,center:V=[-1.14+1.1*t,0,-.71*t]
    mesh.fill(g,center,t,p,n)
    const I=Math.round((center[0]-u*t)/g.step),J=Math.round((center[2]-v*t)/g.step)
    for(let j=0;j<mesh.count;j+=4)for(let i=0;i<mesh.count;i+=3){
     const r=g.sample(I+mesh.indices[i],J+mesh.indices[j],t),h=(j*mesh.count+i)*3
     const [x,y,z]=r.p,[dx,,dz]=r.grad
     const slope0=surfaceSlope(q.resolved,x,z,t)
     const m=1/Math.hypot(1,dx,dz)
     height=Math.max(height,Math.abs(y-p[h+2]))
     normal=Math.max(normal,Math.hypot(n[h]+dx*m,n[h+1]-dz*m,n[h+2]-m))
     pressure=Math.max(pressure,Math.abs(l.head([x,0,z],t)-y))
     bed=Math.max(bed,Math.abs(l.velocity([x,-depth,z],t)[1]))
     const conv=(e:number)=>l.level(x+e*u,z+e*v,t+e)
     kinematic=Math.max(kinematic,Math.abs((conv(dt)-conv(-dt))/(2*dt)-l.velocity([x,0,z],t)[1]))
     const gx=(l.level(x+dt,z,t)-l.level(x-dt,z,t))/(2*dt)
     const gz=(l.level(x,z+dt,t)-l.level(x,z-dt,t))/(2*dt)
     const sLong=-l.amplitude*l.k*Math.sin(l.phase(x,z,t))
     slope=Math.max(slope,Math.hypot(gx-slope0[0]-sLong*l.direction[0],gz-slope0[2]-sLong*l.direction[2]))
     states++
    }
   }
  }
  check('重力和毛细重力色散关系相对残差',dispersion,1e-14)
  check('4√m₀ 谱矩误差',moment,1e-15,'m')
  check('床面穿透速度',bed,1e-12,'m/s')
  check('静水面上的线性运动学边界残差',kinematic,1e-8,'m/s')
  check('动态压头与水面高程不符',pressure,1e-14,'m')
  check('波面斜率中心差分偏差',slope,1e-8)
  check('FP32 可见高程最大误差',height,1e-8,'m')
  check('FP32 可见单位法向最大误差',normal,1e-7)
  return {states,dispersion,moment,bed,kinematic,pressure,slope,height,normal}
 })
 experiment(7,'双桨近场 · 反冲输运、水平切面、卷气开关和消散',check=>{
  const w=new PropellerWash(calm)
  const dt=1/240
  w.release(0,0,dt,zero(),.16,X,0,0,1)
  w.release(1,0,dt,zero(),-.08,X,17,1.38,0)
  check('停转或干盘仍释放',w.frame(dt).length,0)
  w.release(0,0,dt,zero(),.16,X,18,2.7,1)
  check('完全浸没时卷气',w.entrained,0)
  const t=.436,a=w.frame(t),f=new SurfaceWash(239,1.65)
  const theory=spreadJet(2.7,t-dt/2)
  check('推进反向水冲量偏差',Math.abs(a[4]+18*dt)+Math.abs(a[5]),1e-8,'N·s')
  check('速度宽度乘积相对误差',relative(theory.speed*theory.sigma,width0*2.7),1e-8)
  check('扩散位移律偏差',Math.abs(theory.distance+a[0]),1e-7,'m')
  check('超出耗散预算',Math.max(0,a[6]-w.input[0],-a[6]),0,'J')
  f.fill(a,[a[0],0,0],calm,washSlice)
  const read=f.probe(a[0],0)!
  const integral=f.vx.reduce((s,x)=>s+x,0)*f.dx*f.dx*calm.rho
  const expected=a[4]*levelKernel(a[2],a[3],calm.depth,washSlice)
  check('切面冲量积分相对尾差',relative(integral,expected),3e-5)
  check('中心点解析探针相对偏差',relative(read.ux,expected/(2*Math.PI*a[3]**2*calm.rho)),1e-6)
  const sampled=f.interpolate(a[0],0)!
  // 1-exp(-r²/2σ²) <= r²/2σ². Each axis contributes at most dx²/4
  // to the weighted squared distance of a bilinear interpolant.
  check('中心双线性插值相对偏差',relative(sampled.ux,read.ux),f.dx**2/(4*a[3]**2)+1e-6)
  check('逆向与越界探针',+(read.ux>=0||f.probe(4,3)!==undefined),0)
  let normalization=0
  for(const h of [.22,2])for(const d of [0,.007,.5*h,h])for(const width of [.0269,.14,.72]){
   let sum=0
   for(let j=0;j<512;j++)sum+=levelKernel(d,width,h,(j+.5)*h/512)
   normalization=Math.max(normalization,Math.abs(sum*h/512-1))
  }
  check('镜像核竖直质量积分偏差',normalization,1e-12)
  w.release(1,t,dt,[0,0,.25],.015,X,-13,-1.8,.75)
  const packet=w.frame(t+dt)
  check('反转、卷气或左右识别失效',+(w.entrained<=0||packet[14]<=0||packet[17]<=0||packet[19]!==1),0)
  f.fill(packet,zero(),calm)
  const fresh=f.display().slice()
  check('未见扰动',+!fresh.some(Boolean),0)
  w.trim(t+jetAge+1)
  const empty=w.frame(t+jetAge+1)
  f.fill(empty,zero(),calm)
  check('过期数据残留',empty.length+Number(f.display().some(Boolean)),0)
  return {input:w.input,gas_m3:w.entrained,normalization,read,sampled,integral,expected}
 })
 experiment(7,'M-140 近岸装备 · 排水、航速、桨停机与逐帧重演',check=>{
  const l=new Lab(marine,entryParameters('usv')),base=new Lab(marine)
  const row=(k:Lab)=>{
   const model=k.rig.assemblies!.ship,v=k.read()
   return {parts:model.parts.length,proxies:model.colliders.length,mass:v.mass,displaced:v.displaced,draft_mm:v.draft,GM:v.GM}
  }
  const stock=row(base),coast=row(l)
  check('相同水密船体的静排水质量差',Math.abs(coast.displaced-coast.mass),1e-7,'kg')
  check('增装件未反映到质量和吃水',+(stock.parts>=coast.parts||stock.mass>=coast.mass||stock.draft_mm>=coast.draft_mm||coast.GM<=0),0)
  for(let j=0;j<370;j++)l.step()
  const v=l.read(),frame=l.frame(),water=frame.wash!,top=new SurfaceWash()
  check('偏离巡航目标',Math.abs(v.surge-l.p.target),.12,'m/s')
  check('直航时触碰固定设施',v.berthImpulse,0,'N·s')
  top.fill(water,frame.bodies.ship.p,l.rig.ocean!.spec)
  const speed=()=>top.vx.reduce((a,x,j)=>Math.max(a,Math.hypot(x,top.vz[j])),0)
  const surface=speed()
  top.fill(water,frame.bodies.ship.p,l.rig.ocean!.spec,washSlice)
  const submerged=speed()
  check('近水面衰减或出流方向错误',+(submerged<=surface||surface<=0||top.vx.some(x=>x>0)),0)
  l.act('blackout',1)
  while(l.w.tick<503)l.step()
  const after=l.frame(),p=after.values
  check('左桨断电后转速比',Math.abs(p.leftRpm/p.rightRpm),.19)
  check('超过回放预算',Math.max(0,after.wash!.buffer.byteLength-washBudget),0,'bytes')
  const replay=Lab.restore(marine,l.recipe()).frame()
  check('重演位置偏差',norm(after.bodies.ship.p.map((x,i)=>x-replay.bodies.ship.p[i]) as V),0,'m')
  check('重演射流记录不一致',+(after.wash!.length!==replay.wash!.length||after.wash!.some((x,i)=>x!==replay.wash![i])),0)
  return {stock,coast,surge:v.surge,surface,submerged,leftRpm:p.leftRpm,rightRpm:p.rightRpm,packets:after.wash!.length/10}
 })
 experiment(7,'近岸设施 · 固定导标和混凝土岸壁的首次碰撞',check=>{
  const cases=[]
  for(const [name,params] of conditions.usv.slice(-2)){
   const lab=new Lab(marine,params)
   let contact
   for(let j=0;j<600;j++){
    lab.step()
    contact??=lab.w.events.find(e=>e.jn>1e-6)
    if(contact&&lab.w.time-contact.time>.15)break
   }
   if(!contact)throw Error(name+' 无接触')
   const v=lab.read()
   check(name+' 接触对象不符',+(![contact.tagA,contact.tagB].includes(name.includes('导标')?'导标 4':'混凝土岸壁')),0)
   check(name+' 碰撞前异常法向速度',+(contact.before>=0||contact.after<0||contact.jn<=0),0)
   check(name+' 接触增能',Math.max(0,contact.work),1e-8,'J')
   check(name+' 最大穿透',v.berthDepth,.2,'mm')
   check(name+' 额外触底冲量',v.bedImpulse,0,'N·s')
   cases.push({name,s:contact.time,x:contact.x,pair:[contact.tagA,contact.tagB],J_Ns:contact.jn,work_J:contact.work,max_mm:v.berthDepth})
  }
  return {cases}
 })
}
