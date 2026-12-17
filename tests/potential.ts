import {type V,plus,mul,expQ,dot,norm,sub} from '../src/math/linear.ts'
import {PanelSource} from '../src/hydro/potential.ts'
import {Wake,calm,steadySpectrum} from '../src/hydro/sea.ts'
import {boxSkin} from '../src/geometry/loft.ts'
import {sheets,stations} from '../src/hydro/loads.ts'
import {MarineSystem,marine} from '../src/experiments/marine.ts'
import {Lab,parameters} from '../src/experiments/lab.ts'
import {experiment,relative} from './harness.ts'
export function testPotential(){
 experiment(7,'湿面模态积分 · 矩形体解析傅里叶系数与积分阶次',check=>{
  const s={...calm,band:5,depth:.85,current:[.11,0,-.28] as V,spread:.043}
  const k=new Wake(s),size:V=[.14,.12,.08],p:V=[.06,.012,-.13],time=.87
  const d=.5*size[1]-p[1],A=size[0]*size[2]
  const mesh=boxSkin(size,p)
  const patch={volume:d*A,p,area:A,flotation:[p[0],0,p[2]] as V}
  const coeff=(order:2|4)=>{
   const src=new PanelSource(s,k.m,order)
   const v=src.project([{mesh,patch}],p,time)
   const sinc=(x:number)=>x===0?1:Math.sin(x)/x
   let error=0
   for(const [i,q] of k.m.entries()){
    const z=Math.hypot(q.kx,q.kz),H=s.depth
    const phase=q.kx*(p[0]-s.current[0]*time)+q.kz*(p[2]-s.current[2]*time)
    const h=(Math.sinh(z*H)-Math.sinh(z*(H-d)))/(z*Math.cosh(z*H))
    const c=2*q.filter*A*h*sinc(q.kx*size[0]*.5)*sinc(q.kz*size[2]*.5)/s.length**2
    const r=Math.hypot(v[i*2+1]-c*Math.cos(phase),v[2*i+2]-c*Math.sin(phase))/c
    error=Math.max(error,r)
   }
   return error
  }
  const a=coeff(2),b=coeff(4)
  check('四次精度积分规则最大差',b,2e-6)
  check('四次与二次求积误差比',b/a,.015)
  return {a,b}
 })
 experiment(7,'M-140 切面滑移与六自由度波压力 · 对势能作中心差分',check=>{
  const a=new MarineSystem(parameters(marine,{roll:7,pitch:1}))
  const {b,center}=a,o=b.p,q=b.q
  let max=0,translation=0
  for(const band of [4,10,20])for(const order of [2,4] as const){
   const spec={...a.fluid,spread:.045,band},wake=new Wake(spec),src=new PanelSource(spec,wake.m,order)
   const state=wake.state.map((_,i)=>.0008*Math.cos(i*36))
   for(const [v,w] of [[[.5,-.032,-.44],[.29,-.8,.62]],[[0,.1,0],[0,0,0]],[[0,0,0],[0,0,.47]]] as [V,V][]){
    const U=(h:number)=>{
     b.p=plus(o,v,h);b.q=mul(expQ(w,h),q)
     const p=stations(b,center,a.vessel.cells)
     src.project(sheets(b,center,p),b.p,.1)
     return src.potential(state)
    }
    const deriv=(U(1e-6)-U(-1e-6))/2e-6
    U(0)
    const amp=src.reactions(state).reduce((a,p)=>a+dot(p.force,v)+dot(p.torque,w),0)
    max=Math.max(max,Math.abs(deriv+amp))
    if(!norm(w))translation=Math.max(translation,Math.abs(deriv+amp))
   }
  }
  check('刚体虚功互易误差',max,5e-8,'W')
  check('纯升沉虚功互易误差',translation,5e-8,'W')
  check('测试位姿回置检查',norm(sub(b.p,o)),0)
 })
 experiment(7,'面元辐射模式 · 横浪响应、能量账本与时间步敏感性',check=>{
  const run=(panels:number,hz:number)=>{
   const l=new Lab(marine,{auto:0,wave:.08,waveDir:90,panels,band:7},hz)
   for(let i=0;i<hz;i++)l.step()
   const x=l.read()
   return {hz,panels,roll:x.roll,y:x.y,maxRoll:x.maxRoll,energy:x.waveEnergy,balance:x.waveBalance,
    transfer:x.hullWaveInput+x.feedbackWork,bytes:x.sourceBytes,samples:x.sourceSamples}
  }
  const x=run(1,240),y=run(2,240),z=run(1,480)
  check('四次与二次船壳面积分横摇峰值差',relative(x.maxRoll,y.maxRoll),.003)
  check('时间步减半横摇峰值变化',relative(x.maxRoll,z.maxRoll),.04)
  check('子步加密后功差比',Math.abs(z.transfer/x.transfer),.75)
  check('波源功率账本',Math.max(Math.abs(x.balance),Math.abs(y.balance),Math.abs(z.balance)),1e-9,'J')
  return {x,y,z}
 })
}
export function steadyPanels(s:MarineSystem,band:number,spread:number,order:2|4=4){
 const spec={...s.fluid,band,spread},wake=new Wake(spec),src=new PanelSource(spec,wake.m,order)
 const v=src.project(sheets(s.b,s.center,s.slices),s.b.p,0)
 return (speed:number)=>steadySpectrum(spec,v,speed)
}
