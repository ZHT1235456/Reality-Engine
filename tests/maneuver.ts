import {readFileSync} from 'node:fs'
import {type V,sub,dot,scale,plus,zero,axes,mv,norm,add} from '../src/math/linear.ts'
import {leastSquares} from '../src/math/least-squares.ts'
import {type TrialModel,Maneuver,maneuverForces,maneuverJacobian,LoadResponse,twinLoad,yellowfishPWM} from '../src/hydro/maneuver.ts'
import {experiment} from './harness.ts'

type Case={fleet:string;setting:string;state:number[];model:TrialModel;forces:V[];expected:number[]}
const reference=()=>JSON.parse(readFileSync('data/maneuver/reference.json','utf8')) as {scipy:string;cases:Case[]}
const init=(r:Case)=>({p:r.state.slice(0,3) as V,v:r.state.slice(3) as V})
export function testManeuver(){
 experiment(8,'三自由度操纵 · 陀螺功、阻尼功与解析雅可比',check=>{
  const {cases}=reference()
  let power=0,derivative=0,loss=Infinity,residual=0
  for(const r of cases){
   const m=r.model,b=new Maneuver(m,init(r))
   for(let j=0;j<160;j++){
    const u:V=[1.2*Math.sin(.17*j+.3),Math.cos(.13*j-.1),Math.sin(.21*j+.4)]
    const {gyro,drag}=maneuverForces(m,u)
    loss=Math.min(loss,dot(u,drag))
    power=Math.max(power,Math.abs(dot(u,gyro)))
    const jac=maneuverJacobian(m,u)
    if(u.every(x=>Math.abs(x)>1e-4))for(const n of axes){
     const h=1e-5
     const d=scale(sub(maneuverForces(m,plus(u,n,h)).rhs,maneuverForces(m,plus(u,n,-h)).rhs),.5/h)
     derivative=Math.max(derivative,norm(sub(d,mv(jac,n))))
    }
    b.step(.025,r.forces[j%8])
    residual=Math.max(residual,Math.abs(b.residual))
   }
  }
  check('陀螺和升力净功率',power,2e-12,'W')
  check('负耗散功率',Math.max(0,-loss),0,'W')
  check('载荷解析导数与中心差分',derivative,2e-7)
  check('功、耗散与动能差',residual,2e-9,'J')
  return {derivative,loss,power,residual}
 })
 experiment(8,'三自由度时域推进 · 18 个非恒定载荷与 SciPy DOP853 对照',check=>{
  const {cases,scipy}=reference()
  const rows=[10,20,40,80,160].map(n=>{
   let x=0,v=0,w=0
   for(const r of cases){
    const b=new Maneuver(r.model,init(r))
    for(const f of r.forces)for(let j=0;j<n;j++)b.step(.25/n,f)
    const errors=[...b.p,...b.v,b.work,b.loss].map((y,i)=>Math.abs(y-r.expected[i]))
    x=Math.max(x,...errors.slice(0,3));v=Math.max(v,...errors.slice(3,6));w=Math.max(w,...errors.slice(6))
   }
   return {n,x,v,w}
  })
  const last=rows.at(-1)!
  check('测试数量差',Math.abs(cases.length-18),0)
  check('位姿与航向最大绝对差',last.x,2e-5,'m 或 rad')
  check('首末步长误差比上限',last.x/rows[0].x,1/175)
  check('速度与角速度最大绝对差',last.v,3e-5,'m/s 或 rad/s')
  check('功与耗能差',last.w,.003,'J')
  return {scipy,rows}
 })
 experiment(8,'推进器响应 · 区间均值、非对称死区与单轴解析衰减',check=>{
  const a=new LoadResponse([2,0,.04]),f:V=[10,-8,9]
  let total=zero()
  for(let i=1;i<=64;i++)total=add(total,scale(a.step(.0125,f),.0125))
  const exact:V=[10*(.8+2*Math.expm1(-.4)),-6.4,9*(.8+.04*Math.expm1(-20))]
  check('载荷时间积分',norm(sub(total,exact)),2e-13)
  check('正反死区',Math.abs(yellowfishPWM(.077))+Math.abs(yellowfishPWM(-.092)),0)
  check('等推力偏航矩',Math.abs(twinLoad(.5,.5)[2]),0)
  check('左右互换反向',Math.abs(twinLoad(.55,.2)[2]+twinLoad(.2,.55)[2]),0)
  const s=reference().cases[0].model
  s.damping=zero();s.quadratic=[18,0,0];s.resistance=zero()
  const b=new Maneuver(s,{v:[-2,0,0],p:zero()})
  for(let j=0;j<1000;j++)b.step(.001,zero())
  check('倒航单轴阻尼速度',Math.abs(b.v[0]+2/(1+36/s.inertia[0])),2e-7,'m/s')
  return {total,exact,v:b.v}
 })
 experiment(8,'有界非线性最小二乘 · 鲁棒拟合、边界投影及重复性',check=>{
  const fit=()=>leastSquares([{name:'amplitude',min:0,max:5,start:4},{name:'rate',min:.5,max:1.5,start:1}],
   ([a,b])=>Float64Array.from({length:101},(_,i)=>a*Math.exp(-.01*i*b)-2*Math.exp(-.01*i*.5)+(i===0?80:0)),{huber:.001,tol:1e-12})
  const v=fit()
  check('边界与振幅',norm([v.values[0]-2,v.values[1]-.5,0]),2e-4)
  check('下降性',+v.trace.some((v,i,r)=>i&&v>r[i-1]),0)
  check('重复求解一致',+(JSON.stringify(fit())!==JSON.stringify(v)),0)
  return v
 })
}
