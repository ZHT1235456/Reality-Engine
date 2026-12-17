import {experiment} from './harness.ts'
import {go2Foot} from '../src/robotics/go2.ts'
import {ContactOdometer,SplitLegOdometry,stanceVelocity,padSamples,type ContactSample} from '../src/robotics/odometry.ts'
import {expQ,identity,zero,norm,scale,sub,add,cross,mul,type V} from '../src/math/linear.ts'
import {RobotSystem,quadruped} from '../src/experiments/legged.ts'
import {parameters} from '../src/experiments/lab.ts'

export function testOdometry(){
 experiment(8,'Go2 单腿运动学 · 机身与 12 编码器中心差分、足垫滚动',check=>{
  const flat=Array(12).fill(0),gyro:V=[-.13,.91,.27],q=expQ([.25,.6,-.14])
  let direct=0,jac=0
  for(let j=0;j<4;j++){
   const f=go2Foot(j,flat,flat,identity(),zero(),0)
   direct=Math.max(direct,norm(sub(f.p,[j<2?.1914:-.1954,-.426,j%2?-.142:.142])))
   for(let s=1;s<=20;s++){
    const a=flat.map((_,i)=>Math.sin(s*.31+i)),v=flat.map((_,i)=>4*Math.cos(s*.41-i))
    const fk=(t:number)=>go2Foot(j,a.map((x,i)=>x+v[i]*t),v,mul(q,expQ(gyro,t)),gyro,60)
    const dt=2e-6,p=fk(0),fd=scale(sub(fk(dt).p,fk(-dt).p),.5/dt)
    jac=Math.max(jac,norm(sub(p.v,fd)))
   }
  }
  check('中性构型足球中心',direct,1e-14,'m')
  check('80 次中心差分',jac,4e-10,'m/s')
  const pad={p:zero(),v:zero(),r:.04,w:[0,0,-7] as V,load:50}
  check('足垫纯滚动反演',norm(sub(stanceVelocity(pad,true),[.28,0,0])),1e-14,'m/s')
  check('点接触对照',norm(stanceVelocity(pad,false)),0)
  const sys=new RobotSystem(false,parameters(quadruped),1/240)
  const loads=sys.model.pads.map(()=>[0,40,0] as V)
  const a=sys.plant.s
  a.u.set([.8,.11,.5,.3,.45,-.1])
  const v1=padSamples(sys.model,sys.model.tree.pose(a),loads)
  a.u.set([-.4,1.2,-.2])
  const v2=padSamples(sys.model,sys.model.tree.pose(a),loads)
  check('消除基座平移速度',Math.max(...v1.map((f,i)=>norm(sub(f.v,v2[i].v)))),1e-14)
 })
 experiment(8,'接触速度融合 · 静摩擦、原始载荷滞回、腾空惯性传播和滑移异常',check=>{
  const foot=(load:number,v:V=[1,0,0]):ContactSample=>({load,r:.02,v:scale(v,-1),p:[0,-.3,0],w:zero()})
  const d=new ContactOdometer(),state:number[]=[]
  for(const [i,load] of [11,16,12,8,7,11].entries()){
   d.push(i*.01,[foot(load)],zero());state.push(d.loaded)
  }
  check('承载门限状态',+('0,1,1,1,0,0'!==state.join()),0)
  const obs=new ContactOdometer()
  const a:V=[.5,-9.81,1.2]
  for(let i=0;i<=100;i++)obs.push(i*.002,[foot(i===0?40:0)],a)
  check('200 ms 丢接触速度',norm(sub(obs.v,add([1,0,0],scale(a,.2)))),2e-13,'m/s')
  check('200 ms 丢接触位置',norm(sub(obs.p,add([.2,0,0],scale(a,.02)))),2e-13,'m')
  const good=new SplitLegOdometry(),bad=new ContactOdometer({huber:1e6})
  for(let i=0;i<=500;i++){
   const pads=[foot(50),foot(60),foot(40),foot(30,i>=200&&i<280?[-6,2,0]:[1,0,0])]
   good.push(i*.002,pads,zero());bad.push(i*.002,pads,zero())
  }
  const ref:V=[1,0,0],e=norm(sub(ref,good.p))
  check('滑移对位移影响',e,.02,'m')
  check('相对无稳健权重',e/norm(sub(ref,bad.p)),.1)
  let fail=false
  try{good.push(1,[foot(25)],zero())}catch{fail=true}
  check('拒绝同一时刻重复样本',+!fail,0)
  return {state,robust:good.p,plain:bad.p}
 })
 experiment(8,'支撑锚点与慢变加计偏置 · 纯转动滚动补偿及观测约束',check=>{
  const d=new ContactOdometer({anchorTime:.1,biasTime:.6,onset:0})
  const v:V=[.33,0,.21],r=.03,w:V=[v[2]/r,0,-v[0]/r]
  const n:V=[0,1,0],a:V=[.16,-.22,.09]
  let peak=0
  for(let j=0;j<=4500;j++){
   const t=j*.002
   const feet=[{p:zero(),v:zero(),r,w,n,load:30}]
   d.push(t,feet,a)
   peak=Math.max(peak,norm(sub(d.p,scale(cross(w,n),t*r))))
  }
  check('在线表观偏置',norm(sub(d.bias,a)),2e-5,'m/s²')
  check('滚动锚点最大位移误差',peak,.002,'m')
  check('计数',Math.abs(4500-d.anchorCount),0)
  return {bias:d.bias,final:d.p}
 })
}
