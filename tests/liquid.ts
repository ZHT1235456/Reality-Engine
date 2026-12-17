import {experiment,relative} from './harness.ts'
import {MAC} from '../src/fluid/mac.ts'
import {Liquid,freshwater} from '../src/fluid/liquid.ts'
import {SurfaceStress} from '../src/fluid/capillary.ts'
import {velocityAt} from '../src/fluid/advection.ts'
import {type V,type M,zero,mv,add} from '../src/math/linear.ts'
import {evaluateColumns} from './column.ts'
const g:V=[0,-9.81,0]
export function testLiquid(){
 experiment(7,'交错网格 · 静水压、自由面、封闭域与压力功',check=>{
  const rows=[]
  for(const nz of [1,8])for(const height of [.51,4]){
   const m=new MAC({lo:[0,0,0],cells:[18,15,nz],dx:.05})
   m.setLiquid((_x,y)=>y-height)
   m.force(.01,g)
   const staticWater=m.project(.01,1000,1e-10)
   let err=0,v=0
   if(height<4){
    for(const i of m.wet.subarray(0,m.count))err=Math.max(err,Math.abs(m.pressure[i]-1000*9.81*(height-m.center(i)[1])))
   }
   m.forFaces((d,i)=>{v=Math.max(v,Math.abs(m.v[d][i]));m.v[d][i]=Math.sin(.274*i+1.8*d)})
   const projection=m.project(.005,1,1e-10)
   rows.push({nz,height,err,v,staticWater,projection})
  }
  check('含非对齐自由面的最大压力误差',Math.max(...rows.map(r=>r.err)),1e-5,'Pa')
  check('重力平衡后的速度上限',Math.max(...rows.map(r=>r.v)),1e-8,'m/s')
  check('投影后最大散度',Math.max(...rows.map(r=>r.projection.max)),1e-7,'1/s')
  check('投影正交性 · 面权能量差',Math.max(...rows.map(({projection:p})=>Math.abs(p.work+p.reduction))),1e-11,'J 或 J/m')
  check('压力迭代相对残差',Math.max(...rows.map(r=>r.projection.relative)),1e-10)
  return {rows}
 })
 experiment(7,'APIC · 仿射场往返与相容散度插值',check=>{
  const C:M=[.3,.45,.12,.35,-.15,.06,.25,-.06,-.15]
  const a=new Liquid({lo:[0,0,0],cells:[10,9,8],dx:.1},freshwater,()=>true,(x,y,z)=>add([.2,.1,-.7],mv(C,[x,y,z])))
  for(let i=0;i<a.count;i++)a.G.set(C,9*i)
  const initial=a.v.slice()
  a.transfer(true);a.transfer(false)
  check('往返速度',Math.max(...a.v.map((x,i)=>Math.abs(x-initial[i]))),1e-13,'m/s')
  check('往返梯度',Math.max(...a.G.map((x,i)=>Math.abs(x-C[i%9]))),1e-12,'1/s')
  const m=a.grid
  m.forFaces((d,i)=>m.v[d][i]=Math.sin(.8*i+.7*d))
  const projection=m.project(.001,998,1e-11)
  const u=new Float64Array(3),h=1e-6
  let err=0
  for(let i=0;i<70;i++){
   const x:V=[.5+.33*Math.sin(i),.45+.34*Math.cos(i*.877),.4+.26*Math.cos(i*.54)]
   let div=0
   for(let k=0;k<3;k++){
    x[k]+=h;velocityAt(m,...x,u);const l=u[k]
    x[k]-=2*h;velocityAt(m,...x,u);x[k]+=h
    div+=(l-u[k])/(2*h)
   }
   err=Math.max(err,Math.abs(div))
  }
  check('70 点中心差分最大散度',err,1e-8,'1/s')
  return {err,projection}
 })
 experiment(7,'黏性扩散 · 滑移壁正弦模态与空间收敛',check=>{
  const rows=[8,16,32,64].map(n=>{
   const dx=1/n,nu=.02,dt=.1*dx*dx/nu
   const s=new Liquid({lo:zero(),dx,cells:[n,4,1]},{...freshwater,nu},()=>true)
   const m=s.grid
   m.forFaces((d,i)=>{if(d===0)m.v[d][i]=Math.sin(Math.PI*m.coords(i)[0]/n)})
   const k=m.index(n/2,1,0)
   s.diffuse(dt)
   const a=(1-m.v[0][k])/dt
   return {n,dt,error:relative(a,nu*Math.PI**2),loss:s.viscousLoss}
  })
  check('空间截断误差收敛因子至少 3.8',Math.max(...rows.slice(1).map((r,i)=>r.error/rows[i].error)),1/3.8)
  check('最细网格的模态衰减率偏差',rows.at(-1)!.error,.00021)
  check('黏性负耗散次数',rows.filter(r=>r.loss<=0).length,0)
  return {rows}
 })
 experiment(7,'拉普拉斯压差 · 毛细压力边界与离散曲率误差分离',check=>{
  const radius=.0625,sigma=.072,target=2*sigma/radius
  const rows=[16,24,32,48].flatMap(n=>{
   const m=new MAC({lo:[-.1,-.1,-.1],cells:[n,n,n],dx:.2/n})
   m.setLiquid((x,y,z)=>Math.hypot(x,y,z)-radius)
   const s=new SurfaceStress(m),f=m.phi.map(v=>Math.min(1,Math.max(0,.5-v)))
   return [0,2,4].map(passes=>{
    for(const a of m.v)a.fill(0)
    s.setBoundary(sigma,passes?s.curvature(f,passes):s.kappa.fill(2/radius))
    const p=m.project(.001,998,1e-9)
    let mean=0,error=0,v=0
    m.forFaces((d,i)=>{v=Math.max(v,Math.abs(m.v[d][i]))})
    for(let j=0;j<m.count;j++){
     const x=m.pressure[m.wet[j]]
     mean+=x/m.count;error+=relative(x,target)/m.count
    }
    return {n,passes,mean,error,v,max:p.max}
   })
  })
  check('解析曲率的压力相对 MAE',Math.max(...rows.filter(r=>!r.passes).map(r=>r.error)),1e-7)
  check('估算曲率的压力相对 MAE',Math.max(...rows.filter(r=>r.passes).map(r=>r.error)),.04)
  check('估算曲率的单步寄生速度',Math.max(...rows.map(r=>r.v)),1e-3,'m/s')
  return {radius,sigma,target,rows}
 })
 experiment(7,'三维液柱与封闭槽 · 静平衡、体积估计与能量上限',check=>{
  const rows=[{q:2,rest:true},{q:2,rest:false},{q:3,rest:false},{q:4,rest:false}].map(({q,rest})=>{
   const n=6,s=new Liquid({lo:zero(),cells:[5*n,3*n,n],dx:.3/n},{...freshwater,subdivision:q},(x,y)=>rest?y<.3:x<.3&&y<.6)
   const a=s.state(g)
   let peak=0,speed=0
   for(let i=0;i<120;i++){
    s.advance(1/120,g)
    peak=Math.max(peak,s.state(g).total/a.total-1);speed=Math.max(speed,s.maxSpeed)
   }
   s.mark()
   const b=s.state(g)
   return {q,rest,particles:s.count,mass:b.mass,massError:relative(b.mass,a.mass),peak,speed,steps:s.steps,failed:s.failed,
    occupied:s.volumeEstimate/s.volume,volume:s.volume,hits:s.hits,net:b.total/a.total,residual:s.maxResidual,div:s.maxDivergence}
  })
  check('静水平衡的最大速度',rows[0].speed,1e-5,'m/s')
  check('未收敛步',rows.reduce((n,r)=>n+r.failed,0),0)
  check('最大质量相对差',Math.max(...rows.map(r=>r.massError)),1e-13)
  check('平动加重力势能最大相对超量',Math.max(...rows.map(r=>r.peak)),.005)
  check('点距加密后截断占积误差下降',+(rows[1].occupied>=rows[2].occupied||rows[2].occupied>=rows[3].occupied),0)
  check('最密标记点的占积估计相对偏差',Math.abs(1-rows[3].occupied),.06)
  return {rows}
 })
 experiment(7,'Martin–Moyce · 公开水柱数据、独立留出与加密复算',check=>{
  const {selected:a,blind:b,all}=evaluateColumns()
  check('公开到达时刻缺测数',Math.abs(a.raw.n+b.raw.n-36),0)
  check('加密与留出未收敛步数',all.reduce((n,r)=>n+r.failed,0),0)
  check('总质量相对误差',Math.max(...all.map(r=>r.massError)),1e-13)
  check('平动加重力势能最大相对超量',Math.max(...all.map(r=>r.peakExcess)),.005)
  return {note:'测量误差单列于 reports/column.md。此处只验证协议执行和数值性质。',development:a,holdout:b}
 })
}
