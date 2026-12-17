import {experiment,relative} from './harness.ts'
import {proximity} from '../src/collision/convex.ts'
import {sat,narrow} from '../src/collision/narrow.ts'
import {box,collider,sphere,type Geometry} from '../src/geometry/shapes.ts'
import {triangleShell} from '../src/geometry/mesh.ts'
import {zero,expQ,type V} from '../src/math/linear.ts'
import {hertz,pressure} from '../src/constraints/hertz.ts'
import {Lab} from '../src/experiments/lab.ts'
import {hertzExperiment} from '../src/experiments/contact.ts'

export function testContact(){
 experiment(1,'GJK 与 EPA 对照 SAT',check=>{
  let seed=0x4017
  const next=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const random=():V=>[next()-.5,next()-.5,next()-.5]
  let wrong=0,unconverged=0,err=0,overlap=0
  for(let i=0;i<500;i++){
   const a:Geometry={...collider(box(.6,1,.7)),q:expQ(random(),5),p:zero()}
   const b:Geometry={...collider(box(.8,.5,.4)),q:expQ(random(),5),p:random().map(x=>x*2) as V}
   const hits=sat(a,b,0),p=proximity(a,b)
   if(!p.converged)unconverged++
   if((hits.length>0)!==(p.gap<0))wrong++
   if(hits.length){overlap++;err=Math.max(err,Math.abs(p.gap+Math.max(...hits.map(h=>h.depth))))}
  }
  check('碰撞判定不一致',wrong,0);check('未收敛',unconverged,0);check('穿透深度差',err,1e-6,'m')
  return {samples:500,overlap,wrong,unconverged,err}
 })
 experiment(1,'三角壳与球接触',check=>{
  const shell=triangleShell([[0,0,0],[0,0,1],[1,0,0]],[[0,1,2]],.01)
  const a:Geometry={...shell[0],p:zero()},b:Geometry={...collider(sphere(.2)),p:[.3,.15,.3]}
  const hit=narrow(a,b)[0]
  check('初始压入误差',Math.abs(hit.depth-.05),1e-12,'m')
  check('外法线偏差',Math.abs(hit.n[1]-1),1e-12)
  b.p=[.8,.1,.8];check('三角外误判',narrow(a,b).length,0)
 })
 experiment(1,'赫兹压力与弹性碰撞能量',check=>{
  const E=20e6,r=.09,m=1,v=.5
  const ref=(.5*m*v**2/(.4*(4/3)*E*Math.sqrt(r)))**.4
  const result=hertz(r,E,ref)
  let integral=0
  const dr=result.contactRadius/10000
  for(let i=0;i<10000;i++){const rr=(i+.5)*dr;integral+=2*Math.PI*rr*dr*pressure(result,rr)}
  check('压力面积分误差',relative(integral,result.force),1e-5)
  const l=new Lab(hertzExperiment),damped=new Lab(hertzExperiment,{eta:.5})
  let max=0,drift=0,start=-1,end=-1
  for(let i=0;i<480;i++){
   l.step();damped.step()
   const {indent,balance,force}=l.read()
   if(force>0){if(start<0)start=l.w.time;end=l.w.time}
   max=Math.max(max,indent/1000);drift=Math.max(drift,relative(balance,.5*m*v*v))
  }
  check('最大压入相对误差',relative(max,ref),.001)
  check('无阻尼能量漂移',drift,1e-9)
  check('阻尼耗能检查',Number(!(damped.rig.primary.v[1]>0&&damped.rig.primary.v[1]<v)),0)
  return {max,ref,measuredDuration:end-start+l.dt,peakPressure:result.peakPressure,peakForce:result.force,drift}
 })
}
