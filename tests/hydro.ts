import {readFileSync} from 'node:fs'
import {boxSkin,requireClosed} from '../src/geometry/loft.ts'
import {catamaran} from '../src/models/vessel.ts'
import {type V,zero,unit,scale,dot,plus,sub,cross,norm,add,rotate,unrotate,expQ,X,Y,Z,mv,madd,diag,inverse} from '../src/math/linear.ts'
import {Body} from '../src/dynamics/body.ts'
import {box,combine,part} from '../src/geometry/shapes.ts'
import {Compartment,immersed,pressureLoad,waterMoment} from '../src/hydro/section.ts'
import {equilibrium,tangentStiffness,hydrostatics} from '../src/hydro/statics.ts'
import {Wake,calm,still,Incident,waveNumber,type Patch} from '../src/hydro/sea.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {addedWrench,designAdded,rudderForce,frictionCoefficient} from '../src/hydro/loads.ts'
import {orifice,changeMass,massAffine} from '../src/hydro/flood.ts'
import {slot} from '../src/hydro/opening.ts'
import {compression,crushLaw} from '../src/hydro/crush.ts'
import {Thruster,bollard,diskFraction} from '../src/hydro/propulsion.ts'
import {flare} from './flare.ts'
import {experiment,relative} from './harness.ts'

export function testHydro(){
 experiment(7,'排水体积、水线面、浮心与横摇刚度的解析解',check=>{
  const mesh=boxSkin([2,.5,.8]),r=immersed(mesh,Y,.1)
  requireClosed(mesh)
  check('排水体积',Math.abs(r.volume-2*.8*.35),1e-12,'m³')
  check('水线面积',Math.abs(r.area-2*.8),1e-12,'m²')
  check('浮心坐标',norm(sub(r.center,[0,-.075,0])),1e-12,'m')
  check('水线面二次矩',Math.abs(waterMoment(r,X)-2*.8**3/12),1e-12,'m⁴')
  const H=998.2*9.81
  const k=tangentStiffness(r,Y,zero(),X,H)
  check('小角恢复刚度',relative(k,H*(2*.8**3/12-.075*r.volume)),2e-12)
  check('静水压力梯度',relative(pressureLoad(mesh,mesh.vertices.map(x=>.1-x[1]),H).force[1],H*r.volume),1e-12)
  const filtered=immersed(mesh,Y,1)
  check('全浸没水线面积',filtered.area,1e-15)
  check('干舱排水体积',immersed(mesh,Y,-.26).volume,0)
  return {k,r}
 })
 experiment(7,'500 种倾斜与液量 · 体积反解、三角面压力及形状导数',check=>{
  const s=boxSkin([2,.5,.8]),c=new Compartment(s)
  let max=0,mx=0,it=0,areas=0
  for(let i=0;i<500;i++){
   const n=unit([Math.cos(i),.3*Math.sin(i*1.73),.9*Math.sin(i)]),v=(1+i%100)/101*c.capacity
   const a=c.fill(n,v),p=pressureLoad(s,s.vertices.map(x=>a.level-dot(n,x)),1)
   it=Math.max(it,a.iterations)
   max=Math.max(max,Math.abs(a.volume-v))
   mx=Math.max(mx,norm(sub(p.force,scale(n,v))),norm(sub(p.torque,cross(a.center,p.force))))
   const q=immersed(s,n,a.level+1e-6).volume-immersed(s,n,a.level-1e-6).volume
   areas=Math.max(areas,Math.abs(q/.000002-a.area))
  }
  check('体积反解误差',max,3e-12,'m³')
  check('压力积分与浮力法差异，单位重度与单位长度归一化',mx,3e-12)
  check('水线面积与体积差分导数',areas,2e-8,'m²')
  check('最大迭代数',it,48)
  return {it}
 })
 experiment(7,'M-140 密封壳静浮平衡、载荷偏心与恢复力矩差分',check=>{
  const states=[]
  for(const [payload,shift,density] of [[0,0,998.2],[10,.165,998.2],[12,-.12,1025]]){
   const {model,cells}=catamaran(payload,shift)
   const shells=cells.map(c=>c.outer)
   shells.forEach(requireClosed)
   const q=equilibrium(shells,model.props,density)
   const {s,up,level}=q,G=model.props.center
   check('平衡方程残差 · '+payload,q.residual,2e-10)
   check('静浮排水质量 · '+payload,relative(density*s.volume,model.props.mass),2e-10)
   check('横纵向初稳性为正 · '+payload,Number(q.rollGM<=0||q.pitchGM<=0),0)
   const H=density*9.81
   for(const axis of [X,Z]){
    const k=tangentStiffness(s,up,G,axis,H)
    const moment=(a:number)=>{
     const n=unrotate(expQ(axis,a),up),p=hydrostatics(shells,n,level+dot(sub(n,up),G))
     return H*p.volume*dot(axis,cross(sub(p.center,G),n))
    }
    const d=.000001
    check('旋转恢复刚度变分 '+payload+' / '+(axis===X?'横':'纵'),relative((moment(-d)-moment(d))/(2*d),k),1e-7)
   }
   states.push({payload,shift,density,mass:model.props.mass,up,level,rollGM:q.rollGM,pitchGM:q.pitchGM,
    iterations:q.iterations,parts:model.parts.length,colliders:model.colliders.length})
  }
  check('加装配重增加吃水',Number(states[1].level<=states[0].level),0)
  return {states}
 })
 experiment(7,'有限水深色散、随流频移、海底法向速度及频谱网格重建',check=>{
  let dispersion=0,bed=0,surface=0,err=0,slope=0
  for(const H of [.12,2,14,100])for(const P of [.2,1,3,10,46]){
   const w=2*Math.PI/P,k=waveNumber(w,9.81,H)
   dispersion=Math.max(dispersion,relative(k*9.81*Math.tanh(H*k),w*w))
   const a=new Incident({...calm,current:[.37,0,-.21],depth:H},{height:Math.min(.004,.34/k),direction:.59,period:P})
   bed=Math.max(bed,Math.abs(a.velocity([.7,-H,1.5],1.02)[1]))
   const x:V=[.43,0,.19],t=.244,h=1e-7
   const eta=(t:number)=>a.level(x[0]+a.surface.current[0]*t,x[2]+a.surface.current[2]*t,t)
   const vz=a.velocity(plus(x,a.surface.current,t),t)[1]
   surface=Math.max(surface,Math.abs((eta(t+h)-eta(t-h))/(2*h)-vz))
  }
  check('深浅水色散关系',dispersion,2e-12)
  check('底面渗透速度',bed,1e-11,'m/s')
  check('自由面运动学边界',surface,2e-8,'m/s')
  for(const band of [0,10,24]){
   const s={...calm,band,current:[.15,0,-.21] as V},w=new Wake(s),g=new WaveGrid(s,still,128)
   w.time=1.2
   w.state.forEach((_,i)=>w.state[i]=.001*Math.sin(i*172))
   g.reconstruct(w.state)
   for(let i=-200;i<=300;i++){
    const {p,grad:v}=g.sample(i*17%333,i,1.2),x=w.sample(p)
    err=Math.max(err,Math.abs(x.eta-p[1]));slope=Math.max(slope,norm(sub(v,x.grad)))
   }
  }
  check('1,503 处逆变换高程差',err,1e-12,'m')
  check('1,503 处逆变换梯度差',slope,2e-12)
 })
 experiment(7,'波场功率守恒、进水质量及船体虚功互易',check=>{
  let max=0,mass=0,reciprocal=0
  for(const decay of [0,.42]){
   const a=new Wake({...calm,decay})
   let acquired=0
   for(let i=0;i<1500;i++){
    const t=i/120,p:V=[t,0,0],volume=.02+.001*Math.sin(9*t),sink=i%11===4?1.2e-6:0
    acquired+=sink
    a.advance([{p,volume,area:.18,flotation:p}],t,sink?[{p,volume:sink}]:[])
    max=Math.max(max,Math.abs(a.energy()+a.loss-a.work))
    mass=Math.max(mass,Math.abs(a.massChange-calm.rho*(volume-.02-acquired)))
    if(i%5!==2)continue
    const v:V=[.76,.022,-.09],dy=-.032
    const patch:Patch={p,volume,area:.18,flotation:zero()}
    const r=a.load(patch)
    const f=(u:number)=>calm.rho*calm.g*(volume-u*patch.area*dy)*a.sample(plus(p,v,u),true).eta
    reciprocal=Math.max(reciprocal,Math.abs((f(1e-6)-f(-1e-6))/2e-6+dot(r.side,v)+r.lift[1]*dy))
   }
  }
  check('E + 衰减 − 源功',max,2e-10,'J')
  check('外部水体质量残差',mass,2e-11,'kg')
  check('滑移与水线体积虚位移的功率差',reciprocal,1e-7,'W')
 })
 experiment(7,'附加惯量 · 六维动量与功率、接触冲量响应',check=>{
  const props=part(box(1,.35,.55),32)
  const b=new Body({id:'float',shape:box(1,.35,.55),mass:32,p:[3,.8,.9],q:expQ([.13,-.6,.26]),v:[1,.4,.2],w:[.11,.23,.36]})
  const J=designAdded(props),stream:V=[.2,0,-.5],u=unrotate(b.q,sub(b.v,stream)),w=unrotate(b.q,b.w)
  const F:V=[-4,13,5],N:V=[2,1,-3]
  b.applyForce(rotate(b.q,F));b.applyTorque(rotate(b.q,N))
  const r=addedWrench(b,zero(),stream,J)
  const P=madd(diag(b.mass),J.linear),H=madd(b.inertia,J.angular)
  const p=mv(P,u),L=mv(H,w),du=sub(r.a,cross(w,u))
  check('平动方程',norm(sub(add(mv(P,du),cross(w,p)),F)),1e-12)
  check('转动方程',norm(sub(add(mv(H,r.alpha),add(cross(w,L),cross(u,p))),N)),1e-12)
  check('能量导数与外力功率',Math.abs(dot(p,du)+dot(L,r.alpha)-dot(F,u)-dot(N,w)),1e-12,'W')
  b.contactMetric=r.metric
  const v=b.v,old=b.w,j:V=[1,4,-.54],x=b.world([.5,.1,.2])
  const dv=mv(inverse(P),unrotate(b.q,j)),dw=mv(inverse(H),unrotate(b.q,cross(sub(x,b.p),j)))
  b.contactImpulse(j,x)
  check('线冲量响应',norm(sub(sub(b.v,v),rotate(b.q,dv))),1e-13,'m/s')
  check('角冲量响应',norm(sub(sub(b.w,old),rotate(b.q,dw))),1e-13,'rad/s')
  check('ITTC 线 Re=10⁷',relative(frictionCoefficient(1e7),.003),1e-14)
  let gain=0
  for(let i=0;i<50;i++){
   const v:V=[1.2*Math.sin(i),.3,.47*Math.cos(2.1*i)],n=rotate(expQ(Y,.31*i),Z)
   gain=Math.max(gain,dot(v,rudderForce(v,n,.13,998.2)))
  }
  check('舵流相对能量增量上界',gain,1e-14,'W')
 })
 experiment(7,'通气矩形孔口 · 双向、局部浸没、动量及 FLARE 试验',check=>{
  const base={area:.0018,height:.06,inside:-1,outside:.09,g:9.81,cd:.62}
  let error=0,mom=0,center=0
  for(const A of [-.05,-.02,.01,.04,.1])for(const B of [-1,-.013,.021,.19]){
   const v=slot({...base,inside:A,outside:B})
   const n=18000,h=base.height/n,q=base.area/n
   let f=0,m=0,c=0,z=0
   for(let k=0;k<n;k++){
    const y=h*(k+.5)-.5*base.height,d=Math.max(0,B-y)-Math.max(0,A-y)
    const r=Math.sign(d)*Math.sqrt(2*base.g*Math.abs(d))*q*base.cd
    f+=r;m+=d*q;c+=r*y;z+=d*q*y
   }
   error=Math.max(error,Math.abs(f-v.rate))
   mom=Math.max(mom,Math.abs(m-v.pressure),Math.abs(v.rate*Math.abs(v.jet)/(2*base.cd*base.g)-m))
   center=Math.max(center,Math.abs(c-v.rate*v.flowY),Math.abs(z-v.pressure*v.pressureY))
  }
  check('薄片中点积分 · 流量',error,2e-9,'m³/s')
  check('薄片中点积分 · 水头与动量通量',mom,2e-12,'m³')
  check('流量与压力一阶矩归一化差',center,1e-10)
  const v=orifice({...base,inside:.022,step:.01,surface:.45})
  check('点孔隐式流量',Math.abs(v-.01*base.area*base.cd*Math.sqrt(2*base.g*(.09-.022-v/.45))),2e-15,'m³')
  const results=flare()
  check('时间步减半最大差',results.numerical.max,.015,'mm')
  check('固定系数对 81 点图线 RMSE · 回归上限',results.fixed,2,'mm')
  check('Re 模型对 81 点图线 RMSE · 回归上限',results.dynamic,2,'mm')
  return results
 })
 experiment(7,'可变质量系统 · 孔口通量与内移质量的守恒条件',check=>{
  const p=part(box(1,.4,.75),32),other=part(box(.15,.25,.21),1.4,[.325,.112,.27])
  const b=new Body({id:'test',shape:box(1,.4,.75),mass:32,p:[3,.8,.9],q:expQ([.13,-.6,.26]),v:[1,.4,.2],w:[.11,.23,.36]})
  const port=b.world([.4,.12,.38]),v:V=[.5,1,.7]
  const P=scale(b.v,b.mass),H=add(b.L,cross(b.p,P)),enter=scale(v,other.mass)
  const newP=add(P,enter),newH=add(H,cross(port,enter))
  const first=plus(scale(b.p,b.mass),port,other.mass)
  changeMass(b,combine([p,other]),[{mass:other.mass,p:port,velocity:v}])
  for(const kind of ['进水后','舱内重分布后']){
   if(kind==='舱内重分布后')changeMass(b,combine([p,massAffine(other,diag(1.3,.67,1),zero())]),[])
   check(kind+'一次矩',norm(sub(first,scale(b.p,b.mass))),2e-13,'kg·m')
   check(kind+'动量',norm(sub(newP,scale(b.v,b.mass))),2e-13,'kg·m/s')
   check(kind+'对原点角动量',norm(sub(newH,add(b.L,cross(b.p,newP)))),2e-13,'kg·m²/s')
  }
 })
 experiment(7,'T200 留出工况插值与转子能量平衡',check=>{
  const {samples}=JSON.parse(readFileSync('reports/t200.json','utf8')) as {samples:{voltage:number;duty:number;python:number[];measured:number[]}[]}
  let discrepancy=0,rms=0
  for(const {voltage,duty,python,measured} of samples){
   const a=bollard(voltage,duty)
   discrepancy=Math.max(discrepancy,Math.abs(Math.abs(a.rpm)-python[0]),Math.abs(a.power-python[1]),Math.abs(a.thrust-python[2]))
   rms+=(a.thrust-measured[2])**2
  }
  check('留出点数量差',Math.abs(samples.length-63),0)
  check('TypeScript 与 Python 最大绝对差，各量按 SI 或 rpm',discrepancy,1e-9)
  const motor=new Thruster()
  let spin=0,work=0,staticDiff=0
  for(const duty of [.91,-.51,.45,-1]){
   const fit=bollard(16,duty)
   for(let i=0;i<1800;i++){
    motor.step(1/240,duty,16,998.2,1,0)
    work=Math.max(work,Math.abs(motor.driveWork-motor.propWork-.5*motor.inertia*motor.omega**2))
   }
   spin=Math.max(spin,relative(motor.rpm,fit.rpm))
   staticDiff=Math.max(staticDiff,relative(motor.thrust,fit.thrust))
  }
  check('静态转速偏差',spin,1e-11)
  check('稳态推力偏差',staticDiff,1e-6)
  check('角动量中点法 · 能量差',work,5e-9,'J')
  check('半浸没面积比例',Math.abs(diskFraction(0,.038)-.5),1e-15)
  motor.step(1/240,1,16,998.2,0,0)
  check('完全出水的模型推力',Math.abs(motor.thrust),0,'N')
  return {forceRMSE:Math.sqrt(rms/samples.length)}
 })
 experiment(7,'艏部等效折弯带 · 屈服、硬化与卸载',check=>{
  const law=crushLaw(.00145),d=.057,z=compression(law,0,d)
  check('塑性一致性',relative(z.force,law.yieldForce+law.hardening*z.plastic),1e-12)
  check('卸载残余力',compression(law,z.plastic,z.plastic).force,0,'N')
  check('弹性重载塑性增量',Math.abs(compression(law,z.plastic,z.plastic+.0001).plastic-z.plastic),0)
  const a=law.yieldForce/law.k
  const work=.5*law.yieldForce*a+.5*(d-a)*(z.force+law.yieldForce)
  check('分段功积分与各能量项',Math.abs(work-z.hardening-z.plasticWork-.5*law.k*(d-z.plastic)**2),2e-11,'J')
  return {law,d,z}
 })
}
