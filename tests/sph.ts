import {experiment,relative} from './harness.ts'
import {SPH,sphWater,type SphSpec} from '../src/fluid/sph.ts'
import {kernelNormalization,wendland} from '../src/fluid/neighbors.ts'
import {inner} from '../src/math/sparse.ts'
import {zero,norm,sub,type V} from '../src/math/linear.ts'

export function testSPH(){
 experiment(7,'SPH · Wendland 核积分、壁面镜像与密度雅可比',check=>{
  let integral=0
  for(let i=0;i<10000;i++){const r=(i+.5)/1e4;integral+=42*r*r*wendland(r)/1e4}
  check('连续三维核归一误差',Math.abs(integral-1),1e-12)
  const s=new SPH({cells:[8,9,7],dx:.04,lo:[-.2,0,-.1]},sphWater,()=>true),a=s.neighbors
  check('含壁面和角落的均匀密度偏差',Math.max(...a.eta.map(r=>Math.abs(r-1))),1e-13)
  const v=s.v.map((_,i)=>Math.sin(.65*i))
  for(let i=0;i<s.x.length;i++)s.x[i]+=.003*Math.cos(i*1.42)
  a.build(s.x)
  const eta=a.eta.map((_,i)=>a.rate(i,v)),h=1e-7
  a.build(s.x.map((x,i)=>x-h*v[i]))
  const r=a.eta.slice()
  a.build(s.x.map((x,i)=>x+h*v[i]))
  check('密度率与扰动差分',Math.max(...eta.map((x,i)=>Math.abs(x-(a.eta[i]-r[i])/(2*h)))),1e-7,'1/s')
  return {integral,normalization:kernelNormalization(s.spec.ratio)}
 })
 experiment(7,'SPH · 力与势能梯度、散度修正及中心黏性力',check=>{
  const s=new SPH({cells:[12,12,12],dx:.05,lo:[-.3,-.3,-.3]},{...sphWater,method:'wcsph'},(x,y,z)=>Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<.15,(x,y,z)=>[.15-2*x-z,-2*y,.25-2*z+x])
  s.x=s.x.map(x=>x*.88);s.neighbors.build(s.x)
  function state(){
   const u=s.state(zero()),L=zero(),m=s.particleMass
   for(let i=0;i<s.count;i++)for(let k=0;k<3;k++){
    const a=3*i+(k+1)%3,b=3*i+(k+2)%3
    L[k]+=m*(s.x[a]*s.v[b]-s.x[b]*s.v[a])
   }
   return {P:u.linear,L,kinetic:u.kinetic}
  }
  const before=state(),v=s.v.slice(),h=1e-7
  const U=(t:number)=>{s.neighbors.build(s.x.map((x,i)=>x+t*v[i]));return s.compressionEnergy()}
  const d=(U(h)-U(-h))/(2*h)
  U(0);s.tait(h)
  const power=s.particleMass*inner(s.v.map((w,i)=>(w-v[i])/h),v)
  check('压力功率与储能变化率',relative(power,-d),1e-7)
  const tait=state()
  s.v.set(v)
  const projection=s.correct(.005,false),projected=state()
  check('修正后最大压缩率残差',projection.residual,s.spec.tolerance)
  check('无密度偏置投影应当耗能',+(projection.work>=0),0)
  s.v.set(v)
  s.neighbors.transport(s.x,s.v,.001,s.acc,s.curl)
  check('黏性力正功次数',+(inner(v,s.acc)>=0),0)
  for(let i=0;i<v.length;i++)s.v[i]+=.001*s.acc[i]
  const viscous=state(),states=[tait,projected,viscous]
  check('线动量最大偏差',Math.max(...states.map(a=>norm(sub(a.P,before.P)))),1e-11,'kg m/s')
  check('角动量最大偏差',Math.max(...states.map(a=>norm(sub(a.L,before.L)))),1e-11,'kg m²/s')
  return {before,tait,projection,projected,viscous,power,d}
 })
 experiment(7,'SPH · 双压力修正与弱可压缩溃流',check=>{
  const methods:SphSpec['method'][]=['dfsph','wcsph']
  const rows=methods.flatMap(method=>[false,true].map(rest=>{
   const s=new SPH({cells:[25,15,5],lo:zero(),dx:.06},{...sphWater,method},(x,y)=>rest?y<.3:x<.3&&y<.6)
   const g:V=[0,-9.81,0],a=s.state(g)
   let peakEnergy=0,peakSpeed=0,over=0,excess=0
   const frames=method==='dfsph'?60:30
   for(let j=0;j<frames;j++){
    s.advance(1/60,g)
    const b=s.state(g)
    peakSpeed=Math.max(peakSpeed,s.maxSpeed)
    over=Math.max(over,s.maxOver)
    peakEnergy=Math.max(peakEnergy,(b.total+s.compressionEnergy())/a.total-1)
    for(let i=0;i<s.x.length;i++)excess=Math.max(excess,.5*s.pitch-s.x[i],s.x[i]+.5*s.pitch-s.neighbors.hi[i%3])
   }
   const b=s.state(g)
   return {method,rest,frames,substeps:s.steps,mass:a.mass,deltaMass:Math.abs(b.mass-a.mass),peakSpeed,peakEnergy,over,
    excess,maxResidual:s.maxResidual,failed:s.failed,ratio:b.total/a.total,front:b.front,dy:b.p[1]-a.p[1]}
  }))
  check('质量最大变化',Math.max(...rows.map(a=>a.deltaMass)),1e-12,'kg')
  check('粒子体积边界越界',Math.max(...rows.map(a=>a.excess)),1e-12,'m')
  check('最大总能量相对超量',Math.max(...rows.map(a=>a.peakEnergy)),.001)
  check('DFSPH 未收敛投影数',rows.reduce((s,r)=>s+r.failed,0),0)
  check('静水质心最大漂移',Math.max(...rows.filter(a=>a.rest).map(a=>Math.abs(a.dy))),.002,'m')
  check('粗网格粒子密度最大超量',Math.max(...rows.map(a=>a.over)),.06)
  return {rows,note:'密度超量仅统计压缩。自由面缺邻居使低密度不能等同真实体积膨胀。局部静水噪声仍显著。'}
 })
}
