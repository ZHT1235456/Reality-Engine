import {experiment,relative} from './harness.ts'
import {virtualJoints} from '../reference/floating.ts'
import {FloatingTree,configuration} from '../src/multibody/floating.ts'
import {buildDog} from '../src/models/dog.ts'
import {buildHuman} from '../src/models/human.ts'
import {Articulated} from '../src/robotics/dynamics.ts'
import {footPosition,inverseLeg} from '../src/robotics/anatomy.ts'
import {coupling,driveSmall,Actuator,motor,torsion} from '../src/robotics/actuator.ts'
import {cross,expQ,Y,add,zero,norm,sub,inverse,type V} from '../src/math/linear.ts'
import {combine,box,part} from '../src/geometry/shapes.ts'
import {CentroidalQP,ForcePlanner,type Preview} from '../src/control/centroidal.ts'
import {lateralPreview} from '../src/control/balance.ts'
import {Terrain,flatRoad,stairSurface} from '../src/environment/terrain.ts'
import {RobotSystem,quadruped,humanoid} from '../src/experiments/legged.ts'
import {Lab,parameters,type Values} from '../src/experiments/lab.ts'
const g:V=[0,-9.81,0],hz=240
const ground=()=>({gravity:g,terrain:new Terrain({road:flatRoad(),extent:6}),self:true,iterations:12})
const error=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.max(...Array.from(a,(v,i)=>Math.abs(v-b[i])))
const summary=['distance','height','y','z','tilt','peakTilt','fall','power','load','peakLoad','peakTorque','peakStress','residual','numerical','unexplained','longestAir','air','flightCount','broken','offline','permanent','plasticWork','driveResidual','contactResidual','comV','maxHz']
function run(human:boolean,params:Values,seconds:number,actions:[number,string][]=[]){
 const sys=new RobotSystem(human,parameters(human?humanoid:quadruped,params),1/hz)
 let z=0,minSupport=5,maxSupport=0,unilateral=0
 for(let i=0;i<Math.round(seconds*hz);i++){
  for(const [t,id] of actions)if(i===Math.round(t*hz))sys.command(id)
  sys.step(1/hz)
  if(i%3===0){
   const r=sys.read();z=Math.max(z,Math.abs(r.z))
   minSupport=Math.min(minSupport,r.support)
   maxSupport=Math.max(maxSupport,r.support)
   for(let j=0;j<sys.model.legs.length;j++)unilateral=Math.max(unilateral,-r['foot'+j])
  }
 }
 const v=sys.read()
 const data={params,seconds,actions,peakOffset:z,minSupport,maxSupport,unilateral,...Object.fromEntries(summary.map(k=>[k,v[k]]))}
 return {sys,v,data}
}
export function testLegged(){
 experiment(6,'机器人命令与冲量设定独立 · 界面和批处理共用路径',check=>{
  for(const def of [quadruped,humanoid]){
   const l=new Lab(def,{target:0})
   l.act('push',2.4)
   const before=l.read()
   check(def.id+' 参数不产生外功',Math.abs(before.external),0,'J')
   l.act('kick',1)
   const after=l.read()
   check(def.id+' 瞬时外功等于动能增量',Math.abs(after.external-after.kinetic+before.kinetic),1e-11,'J')
   check(def.id+' 正向速度响应',Number(after.vz<=.05),0)
   check(def.id+' 命令保持参数',Math.abs(l.p.push-2.4),0,'N·s')
   check(def.id+' 动作重演',Math.abs(Lab.restore(def,l.recipe()).read().vz-after.vz),1e-13,'m/s')
  }
 })
 experiment(6,'浮动基座树 · 六虚关节 ABA / RNEA 独立交叉计算',check=>{
  let acceleration=0,force=0,roundtrip=0,count=0
  for(const model of [buildDog(),buildHuman(1.5)]){
   const t=model.tree
   for(const q of [expQ([1,0,0],Math.PI/2),expQ([.4,.85,-.16],3),expQ([0,0,1],Math.PI)]){
    const s=structuredClone(model.initial);s.q=q;s.p=[1,.03,-2]
    s.j=s.j.map((x,i)=>x+.13*Math.sin(i*1.5))
    s.u=s.u.map((_,i)=>.03+2*Math.sin(i))
    const v=virtualJoints(t,s,g),tau=s.u.map((_,i)=>.2*Math.cos(i))
    const a=t.forward(s,g,tau),b=v.forward(tau)
    const r=t.inverse(t.pose(s,a),g),r2=v.inverse(a)
    acceleration=Math.max(acceleration,error(a,b));force=Math.max(force,error(r,r2))
    roundtrip=Math.max(roundtrip,error(r,tau));count++
   }
  }
  check('加速度最大分量差',acceleration,1e-8,'SI')
  check('广义力最大差',force,1e-9,'SI')
  check('正逆动力学闭合差',roundtrip,1e-9,'SI')
  return {count}
 })
 experiment(6,'双平台 · 质量、逆运动学、广义冲量',check=>{
  const data=[]
  for(const m of [buildDog(.75),buildHuman(.75)]){
   const t=m.tree,d=new Articulated(m,ground()),s=d.s
   const points:V[]=[[.034,.02,.021],[-.072,.054,.037],[.1,.03,-.012],[-.08,.038,-.02]]
   let maxError=0
   for(const l of m.legs)for(const v of points){
    const p=add(l.stance,v)
    inverseLeg(l,p,s.j)
    maxError=Math.max(maxError,norm(sub(add(s.p,p),footPosition(l,t.pose(s)))))
   }
   check(m.kind+' 可达区足端误差',maxError,1e-10,'m')
   d.k=t.pose(s)
   const before=d.diagnostics(),J:V=[-.6,.53,1.7],link=m.legs[0].end,x=add(d.k[link].p,[.02,.012,-.008])
   d.kick(link,x,J)
   const after=d.diagnostics()
   check(m.kind+' 线冲量差',norm(sub(sub(after.linear,before.linear),J)),1e-10,'N·s')
   check(m.kind+' 角冲量差',norm(sub(sub(after.angular,before.angular),cross(x,J))),1e-10,'N·m·s')
   check(m.kind+' 外功差',Math.abs(after.ledger-before.ledger),1e-9,'J')
   check(m.kind+' 部件质量合计',Math.abs(m.assemblies.reduce((z,a)=>z+a.props.mass,0)-t.mass),1e-10,'kg')
   data.push({model:m.kind,joints:t.n-6,mass:t.mass,parts:m.assemblies.reduce((z,a)=>z+a.parts.length,0)})
  }
  return {data}
 })
 experiment(6,'支撑面 · 刚性台阶、单向柔性垫与步长收敛',check=>{
  const stairs={rise:.08,pitch:.3,count:4,first:1}
  const edge=stairSurface(stairs,[.987,.042,.7]),tread=stairSurface(stairs,[1.17,.076,-.44])
  check('立面法线与距离',Math.abs(edge.dist-.013)+norm(add(edge.n,[1,0,0])),1e-12)
  check('穿入踏面有符号距离',Math.abs(tread.dist+.004)+norm(sub(tread.n,Y)),1e-12)
  const tree=new FloatingTree([{name:'block',parent:-1,offset:zero(),axis:zero(),...part(box(.2,.2,.2),4)}])
  const pads=[-1,1].flatMap(x=>[-1,1].map(z=>({link:0,center:[x*.09,-.08,z*.09] as V,r:.02,k:26000,d:118,area:.0004,foot:x+1,chain:1})))
  const initial=configuration(1)
  initial.p[1]=.3;initial.u[0]=1
  const series=[480,960,1920,3840].map(hz=>{
   const d=new Articulated({tree,pads,initial,joints:[]},ground()),E0=d.diagnostics().ledger
   for(let i=0;i<hz;i++)d.step(1/hz,[])
   const r=d.diagnostics()
   check('滑动后静力合力 '+hz,relative(d.support.force[1],39.24),1e-6)
   check('静压缩 '+hz,Math.abs(d.s.p[1]-(.1-39.24/104000)),1e-8,'m')
   return {hz,x:d.s.p[0],friction:d.totalSlip,raw:r.ledger-E0,BE:r.numerical,adjusted:r.ledger-E0+r.numerical}
  })
  check('步长减半后原始差额绝对值比值上界',Math.max(...series.slice(1).map((r,i)=>Math.abs(r.raw/series[i].raw))),.7)
  check('最细步长离散项以外差额',Math.abs(series.at(-1)!.adjusted),.01,'J')
  return {series}
 })

 experiment(6,'减速驱动 · 反电势、扭转屈服与限位',check=>{
  const m=driveSmall,K=m.gear*m.kt
  const full=motor(m,100,0,24),zeroCurrent=motor(m,100,m.V/K,24)
  check('堵转力矩',Math.abs(full.torque-K*m.limit),1e-12,'N·m')
  check('基速处正向力矩',Math.abs(zeroCurrent.torque),1e-12,'N·m')
  check('反向电功率恒等式',Math.abs(motor(m,-5,2,24).power-motor(m,-5,2,24).amps*motor(m,-5,2,24).voltage),1e-12,'W')
  check('热保护电流',Math.abs(motor(m,9,0,141).amps),0,'A')
  const shaft=coupling(.004,.023),old={accumulated:0,plastic:0,broken:false}
  const twist=shaft.y/shaft.k+.32*shaft.cap
  const t=torsion(shaft,old,twist),unloaded=torsion(shaft,t,t.plastic)
  check('屈服面一致性',Math.abs(t.torque-(shaft.y+shaft.H*t.accumulated)),1e-10,'N·m')
  check('残余角卸载后扭矩',Math.abs(unloaded.torque),1e-10,'N·m')
  check('极限扭转后应脱开',Number(!torsion(shaft,t,twist+shaft.cap).broken),0)
  const a=new Actuator({lo:-.3,hi:.41,label:'key',drive:m,shaft})
  a.state=t;a.seatStop(.42)
  check('限位不得跨入占用空间',Math.abs(a.limit.hi-.41),0,'rad')
  a.seatStop(.25)
  check('变形后的可用行程减少',Number(a.limit.hi>=.41||a.limit.hi<.25),0)
  const index=new Actuator(a.spec)
  for(let i=0;i<800;i++){
   index.prepare(1/4800,i<500?5:0)
   index.linearize(0,index.theta)
   index.complete(0,0)
  }
  check('固定端功率积分',Math.abs(index.bus-index.heat-index.work),1e-10,'J')
  check('含后退欧拉离散项的能量差',Math.abs(index.work-index.loss-index.discrete-index.energy(0)),1e-10,'J')
  return {full,zeroCurrent,shaft,t,range:a.limit}
 })
 experiment(6,'反驱试验 · M-BLUE 公开量级对照（同源辨识）',check=>{
  // Drive an unpowered rotor through the link using a smooth harmonic input.
  // No measured trace is available. This only checks the published envelopes.
  const inertia=92.11e-4,dry=.37,m={...driveSmall,inertia,viscous:0,dry}
  const sweep=[1,2].map(f=>{
   let peak=0
   const w=2*Math.PI*f,q=Math.PI*35/180
   const a=new Actuator({lo:-1,hi:1,label:'reference',drive:m,shaft:coupling(.009,.024)})
   a.winding=false
   let angle=0
   a.speed=w*q
   for(let j=1;j<=4800;j++){
    const next=q*Math.sin(w*j/4800)
    a.prepare(1/4800,0);a.linearize(angle,a.theta-angle)
    a.complete(angle,(next-angle)*4800)
    if(j>200)peak=Math.max(peak,Math.abs(a.torque))
    angle=next
   }
   return {f,peak,envelope:inertia*q*w*w+dry}
  })
  check('库仑项低于公布静态上界',dry,.5,'N·m')
  check('动态峰值低于公布上界',Math.max(...sweep.map(x=>x.peak)),2,'N·m')
  check('峰值随频率增加',Number(sweep[0].peak>=sweep[1].peak),0)
  return {sweep,source:'https://pmc.ncbi.nlm.nih.gov/articles/PMC9427014/',inertia,dry,scope:'Envelope check with reported fit. Not validation of the robot drives.'}
 })
 experiment(6,'足底力 MPC · 离散伴随梯度、锥约束与代价下降',check=>{
  const m=buildDog(),d=new Articulated(m,ground()),a=combine(d.k.map((s,i)=>({center:s.p,mass:m.tree.links[i].mass,inertia:s.I})))
  const points=m.legs.map(l=>({p:d.feet[l.pads[0]].p,n:Y,friction:.62,maxLoad:180,active:true}))
  const p:Preview={steps:Array.from({length:10},()=>points),dt:.035,mass:d.tree.mass,inverseInertia:inverse(a.inertia),com:d.diagnostics().com,
   gravity:g,speed:zero(),error:zero(),angle:zero(),velocityError:zero(),omega:zero(),weights:[1,2,1,.01,.018,.017],rates:[6,17,9,17,15,17],regularization:.001}
  const planner=new ForcePlanner()
  const equilibrium=planner.solve(p,60).reduce(add,zero())
  check('对称支撑相对重量差',relative(equilibrium[1],p.mass*9.81),.0002)
  p.velocityError=[-.4,.02,-.19];p.angle=[.03,.04,-.01]
  const qp=new CentroidalQP(p),u=qp.nominal.map((x,i)=>x+.05*Math.sin(i)),grad=u.slice()
  qp.evaluate(u,grad)
  let max=0
  for(let i=0;i<u.length;i++){
   const h=1e-6;u[i]+=h;const a=qp.evaluate(u);u[i]-=2*h;const b=qp.evaluate(u);u[i]+=h
   max=Math.max(max,Math.abs((a-b)/(2*h)-grad[i]))
  }
  check('中心差分最大偏差',max,1e-7)
  const f=planner.solve(p,60)
  check('支撑力上界与锥违反',Math.max(0,...f.flatMap(([x,y,z])=>[-y,y-180,Math.hypot(x,z)-.62*y])),1e-10,'N')
  check('代价占初始值',planner.cost/planner.initialCost,.75)
  return {f,cost:planner.cost,initial:planner.initialCost,projected:planner.projected}
 })
 experiment(6,'双足换重 · 线性倒立摆有界预瞄',check=>{
  const b={period:.72,start:.43,finish:6.91,duty:.68,halfWidth:.08}
  const t=2.705,h=1/72,w=3.55
  const a=lateralPreview(t-h,b,w),x=lateralPreview(t,b,w),c=lateralPreview(t+h,b,w)
  check('捕获点恒等式',Math.abs(x.position+x.velocity/w-x.capture),1e-12,'m')
  check('支撑段位置导数差',Math.abs((c.position-a.position)/(2*h)-x.velocity),.001,'m/s')
  check('支撑段加速度差',Math.abs((c.velocity-a.velocity)/(2*h)-w*w*(x.position-x.zmp)),.004,'m/s²')
  return x
 })

 experiment(6,'K-12 与 H-24 · 站立、侧冲量和恢复',check=>{
  const runs=[false,true].map(human=>{
   const {v,data,sys}=run(human,{target:0},2,[[.3,'push']])
   const name=sys.model.kind
   check(name+' 平衡承重差',relative(v.load,v.mass*9.81),.002)
   check(name+' 最终倾斜',v.tilt,.12,'°')
   check(name+' 恢复后横向速率',Math.abs(v.vz),.002,'m/s')
   check(name+' 峰值应高于恢复值',Number(v.peakTilt<=v.tilt+.2),0)
   check(name+' 外功记账',Math.abs(v.unexplained),.01,'J')
   check(name+' ZMP 横向偏差',Math.abs(v.zmpZ),.004,'m')
   return data
  })
  return {runs}
 })
 experiment(6,'K-12 · 对角小跑、低附着慢走、12% 坡道与固定起伏',check=>{
  const runs=([{}, {target:.18,gait:1,grip:.18,mu:.15},{grade:12},{stones:22}] as Values[]).map((p,i)=>{
   const {v,data}=run(false,p,4)
   check('平均速率相对请求偏差 '+i,relative(v.distance/4,p.target??.52),.16)
   check('最大倾角 '+i,v.peakTilt,15,'°')
   check('无拉力 '+i,data.unilateral,1e-8,'N')
   check('支撑相位有变化 '+i,Number(data.minSupport>=data.maxSupport),0)
   check('侧偏 '+i,data.peakOffset,.05,'m')
   return data
  })
  return {runs}
 })
 experiment(6,'K-12 · 跳跃冲量与离地、冲击步长加密',check=>{
  const low=run(false,{target:0,refine:0},2,[[.5,'jump']])
  const fine=run(false,{target:0},2,[[.5,'jump']])
  const moving=run(false,{},3.5,[[1,'jump']])
  for(const {v} of [low,fine,moving]){
   check('连续无接触下限 0.1 s',Math.max(0,.1-v.longestAir),0,'s')
   check('落地次数差',Math.abs(1-v.flightCount),0)
   check('姿态峰值',v.peakTilt,12,'°')
   check('基座抬升超过 45 mm',Number(v.peakY<.43),0)
  }
  check('细化后原始误差比例',Math.abs(fine.v.residual/low.v.residual),.45)
  check('离地时长变化',Math.abs(fine.v.air-low.v.air),.006,'s')
  check('运动中跳跃后恢复前进',Number(moving.v.comV<.28),0)
  return {low:low.data,fine:fine.data,moving:moving.data}
 })
 experiment(6,'K-12 · 同高跌落的轴径敏感性与断电试验',check=>{
  const intact=run(false,{drop:.28,target:0},1.5)
  const weak=run(false,{drop:.28,target:0,shaft:.54},1.5)
  const power=run(false,{},2.5,[[.73,'fail']])
  const j=weak.sys.model.legs[0].knee-1
  check('原轴断裂数',intact.v.broken,0)
  check('减薄轴件断裂数差',Math.abs(weak.v.broken-1),0)
  check('累计塑性功至少 1 J',Number(weak.v.plasticWork<=1),0)
  check('断轴后输出力矩',Math.abs(weak.v['tau'+j]),1e-9,'N·m')
  check('结构损伤影响姿态',Number(weak.v.peakTilt<=intact.v.peakTilt+2),0)
  check('减薄轴计入离散项的平衡',Math.abs(weak.v.unexplained),.2,'J')
  check('切断绕组电流',Math.abs(power.v['wind'+j]),0,'A')
  check('孤立断电数差',Math.abs(power.v.offline-1),0)
  return {intact:intact.data,weak:weak.data,power:power.data}
 })
 experiment(6,'H-24 · 双手合计 2 kg 行走与快速步态离地',check=>{
  const carry=run(true,{payload:2},4)
  const fast=run(true,{target:.64,gait:2,lift:50},6)
  check('负载质量差',Math.abs(carry.v.mass-fast.v.mass-2),1e-10,'kg')
  check('承重步行全程支持',carry.v.air,.003,'s')
  check('承重步行速度偏差',relative(carry.v.distance/4,.26),.2)
  check('快速步态平均速度差',relative(fast.v.distance/6,.64),.18)
  check('短暂双足离地次数至少 6 次',Math.max(0,6-fast.v.flightCount),0)
  check('快速步态最大倾角',fast.v.peakTilt,15,'°')
  check('快速步态能量差额',Math.abs(fast.v.unexplained),1,'J')
  return {carry:carry.data,fast:fast.data}
 })
 experiment(6,'H-24 · 三级低阶双向通行及失稳边界',check=>{
  const series=[30,40,-40].map(rise=>{
   const {v,data}=run(true,{target:.34,rise},6)
   check('越过末阶 '+rise,Math.max(0,1.5-v.distance),0,'m')
   check('竖向位移误差 '+rise,Math.abs(v.y-.747-3*rise*.001),.014,'m')
   check('峰值倾角 '+rise,v.peakTilt,12,'°')
   check('瞬时最大侧偏 '+rise,data.peakOffset,.1,'m')
   return data
  })
  const high=run(true,{target:.34,rise:60},4)
  check('高阶失衡时保护生效',Number(high.v.peakTilt>52&&!high.v.tripped),0)
  check('失稳工况离散项外差额',Math.abs(high.v.unexplained),4,'J')
  return {series,challenge:high.data,tripped:high.v.tripped}
 })
 experiment(6,'H-24 · 跌落过载、断轴与支撑失效',check=>{
  const {v,data}=run(true,{shaft:.54,drop:.21},1.6)
  check('断轴检测',Math.abs(v.broken-1),0)
  check('跌倒检测与倾倒保护',Number(v.fall<=0||!v.tripped||v.active),0)
  check('断轴后的耗散',Number(v.plasticWork<=0),0)
  check('力矩迭代残差',v.driveResidual,1e-5,'N·m')
  return data
 })
 experiment(6,'延迟反馈、非基座施力与动作重放',check=>{
  const l=new Lab(quadruped,{noise:1,delay:2,dropout:1,seed:38})
  const f=l.frame(),b='link4',p:V=[0,-.05,0]
  const inv=l.rig.impulse!.inverseMass(f,b,p,Y)
  l.push({body:b,point:p,vector:Y})
  check('关节树等效质量预测冲量功',Math.abs(l.impulseWork-.5*inv),1e-10,'J')
  for(let j=0;j<140;j++){
   if(j===63)l.act('target',.24)
   l.step()
  }
  const archive=l.recipe(),r=Lab.restore(quadruped,archive)
  const values=l.read(),replayed=r.read()
  check('全通道重放最大差',Math.max(...Object.keys(values).map(k=>Math.abs(values[k]-replayed[k]))),1e-12)
  check('传感器有延迟且偏离真值',Number(values.probeAge<.002||values.encoder0===values.q0),0)
  return {actions:archive.actions,probeAge:values.probeAge,channels:Object.keys(values).length}
 })
}
