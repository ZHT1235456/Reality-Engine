import {writeFileSync} from 'node:fs'
import {World} from '../src/dynamics/world.ts'
import {sphere} from '../src/geometry/shapes.ts'
import {GroundPad} from '../src/constraints/pad.ts'
import {bending,freshHinge,aluminumFlexure} from '../src/damage/hinge.ts'
import {separation,cohesiveVector,crackBand,stressIntensity,fractureEnergy,crackDirection,paris} from '../src/damage/fracture.ts'
import {positiveEnergy} from '../src/damage/phasefield.ts'
import {diag,norm,sub} from '../src/math/linear.ts'
import {rainflow,fatigueLife,miner} from '../src/damage/fatigue.ts'
import {FractureCoupon} from '../src/fem/tensile.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {landing} from '../src/experiments/landing.ts'
import {systemState} from '../src/dynamics/system.ts'
import {relative,experiment} from './harness.ts'
export function testDamage(){
 experiment(4,'内聚区、混合型开裂及尺度正则化',check=>{
  const law={k:1e12,peak:10e6,work:300}
  let area=0,last=0,d=0,history=0,error=0,decrease=0
  for(let i=0;i<=600;i++){
   const x=i*1e-7,r=separation(x,history,law)
   if(i>0)area+=(r.traction+last)*5e-8
   decrease=Math.max(decrease,d-r.d);d=r.d;history=r.history
   error=Math.max(error,Math.abs(area-r.energy-r.spent));last=r.traction
  }
  check('分离功与曲线面积之差',error,1e-9,'J/m²')
  check('损伤回退',decrease,0)
  check('总断裂功相对误差',relative(area,law.work),1e-11)
  const unload=cohesiveVector([1e-5,-2e-5,0],[0,1,0],history,law)
  check('完全开裂后法向压缩与自由滑移',norm(sub(unload.traction,[0,-2e7,0])),1e-7,'Pa')
  const mesh=[.0005,.001,.002,.004].map(h=>crackBand(.2,0,2e9,law.peak,law.work,h).releasePerVolume*h)
  check('裂带特征长度变化的耗能差',Math.max(...mesh.map(v=>Math.abs(v-law.work))),1e-10,'J/m²')
  const k=stressIntensity(30e6,.01)
  check('平面应力 Irwin 关系',relative(fractureEnergy(k,70e9,.3,false),Math.PI*.01*9e14/70e9),1e-13)
  check('纯 II 型起裂角误差',Math.abs(crackDirection(0,1)+Math.acos(1/3)),1e-12,'rad')
  return {area,mesh,k}
 })
 experiment(4,'弯曲连接局部屈服、反向加载与脱开',check=>{
  const b=.014,t=.0022,m=aluminumFlexure(b*t**3/12,t/2,b*t,.003,.003,.035)
  const load=bending(.18,freshHinge(),m),residual=bending(load.state.permanent,load.state,m)
  check('残余转角卸载弯矩',Math.abs(residual.moment),1e-12,'N·m')
  check('发生不可恢复的塑性转角',+(load.state.permanent<=.1),0)
  const reversed=bending(-.04,residual.state,m)
  check('反向加载累积塑性不下降',+(reversed.state.accumulated<=load.state.accumulated),0)
  let old=freshHinge(),work=0,previous=0,peak=0
  for(let i=1;i<=7000;i++){
   const r=bending(i*.0001,old,m)
   work+=.00005*(r.moment+previous);old=r.state;previous=r.moment
   peak=Math.max(peak,r.moment)
  }
  check('端弯矩积分能量平衡',relative(work,old.plasticDissipation+old.crackDissipation),2e-6)
  check('峰值与极限应力换算',relative(peak,m.ultimateMoment),5e-4)
  check('失效后再次加载无拉弯刚度',Math.abs(bending(.4,old,m).stiffness),1e-12)
  return {m,old,work,peak}
 })
 experiment(4,'疲劳雨流计数、寿命累积与亚临界裂纹',check=>{
  const cycles=rainflow([-2,1,-3,5,-1,3,-4,4,-2])
  const ref=[3,4,4,8,9,8,6]
  check('公开雨流算例范围与计数不符',+(cycles.length!==ref.length||cycles.some((r,i)=>r.count!==(i===2?1:.5)||r.range!==ref[i])),0)
  const sn:[number,number][]=[[1000,200e6],[1e5,100e6],[1e7,50e6]]
  check('双对数寿命插值',relative(fatigueLife(Math.sqrt(2)*1e8,sn),1e4),1e-13)
  const reversal=rainflow([1,-1,1].map(x=>x*1e8))
  check('等幅 Miner 累积',relative(miner(reversal,sn).damage,1e-5),1e-13)
  const a0=.00015,C=1e-19,S=100e6,n=350
  const r=paris(a0,n,0,S,C,2,0,30e6)
  check('Paris 指数为 2 时闭式解',relative(r.a,a0*Math.exp(n*C*S*S*Math.PI)),1e-13)
  const arrested=paris(a0,n,0,S,C,2,3e6,30e6)
  check('阈值以下裂纹增量',Math.abs(arrested.a-a0),0,'m')
  const critical=paris(a0,2e6,0,S,1e-24,3,0,30e6)
  check('达到韧度时截断积分',relative(stressIntensity(S,critical.a),30e6),1e-13)
  return {cycles,critical,calibration:'S-N and Paris coefficients are synthetic'}
 })
 experiment(4,'三维四面体 AT2 · 均匀解、局部化与不可逆性',check=>{
  const coupon=new FractureCoupon(16,.026,120)
  const r=coupon.solve(.00003),H=.5*coupon.model.law.E*(coupon.extension/coupon.length)**2
  const q=2*(1-coupon.model.residual)*H
  check('常系数相场解析解',Math.max(...r.d.map(d=>Math.abs(d-q/(q+120/.006)))),1e-7)
  check('纯压缩拉伸驱动能',Math.abs(positiveEnergy(diag(-.02),coupon.model.law)),0,'J/m³')
  const c=new FractureCoupon(),trace=[]
  let healing=0
  for(let i=1;i<=16;i++){
   const prev=c.model.d
   const r=c.solve(i*.00001)
   healing=Math.max(healing,...prev.map((d,j)=>d-r.d[j]))
   trace.push({x:c.extension,y:c.load,d:c.critical.value,crackEnergy:r.fracture,iterations:r.iterations})
  }
  const peakLocation=c.critical.location,ratio=c.load/c.peak,before=c.model.d
  c.solve(0)
  check('最弱区附近局部化',Math.abs(peakLocation-.026),.004,'m')
  check('峰后载荷比',ratio,.12)
  check('损伤回退含卸载',Math.max(healing,...before.map((d,i)=>d-c.model.d[i])),0)
  check('卸载零反力',Math.abs(c.load),1e-8,'N')
  return {trace,peakLocation,ratio,peak:c.peak}
 })
 experiment(4,'可压缩脚垫离散功与接触峰值收敛',check=>{
  const tests=[1200,2400,4800,9600,19200].map(hz=>{
   const w=new World({gravity:[0,0,0],iterations:8,midpointConstraints:true})
   const b=w.add({id:'test',mass:.35,p:[0,.011,0],v:[0,-3,0],shape:sphere(.009)})
   const p=new GroundPad(b,b.p,.009,Math.PI*.011**2,4e6,.24,.2)
   w.constraints.push(p)
   for(let i=0;i<hz*.02;i++)w.step(1/hz)
   return {hz,peak:p.peak,first:p.first,maximum:p.maximum,damping:p.viscous,energy:b.energy()+p.viscous,rebound:b.v[1]}
  })
  check('法向功平衡',Math.max(...tests.map(t=>Math.abs(t.energy-1.575))),1e-11,'J')
  check('触地插值',Math.max(...tests.map(t=>Math.abs(t.first-.002/3))),5e-6,'s')
  check('2400 对 19200 Hz 峰值差',relative(tests[1].peak,tests.at(-1)!.peak),.012)
  return {tests}
 })
 testLanding()
}
function testLanding(){
 const run=(p:Values,t=.75,restart=false)=>{
  const l=new Lab(landing,p),mass=systemState(l.w.bodies).mass
  let before:Values={},height=-Infinity,peakSpeed=0
  for(let i=0;i<480*t;i++){
   if(restart&&i===384){before=l.read();l.act('restart',1)}
   l.step()
   if(restart&&i>384){
    height=Math.max(height,l.rig.primary.p[1])
    peakSpeed=Math.max(peakSpeed,norm(l.rig.primary.v))
   }
  }
  const v=l.read(),after=systemState(l.w.bodies)
  return {p,...(restart?{before,height,peakSpeed}:{}),v,mass,totalMass:after.mass,activeJoints:l.w.constraints.length-4}
 }
 experiment(4,'Q-470 硬着陆 · 子步加密、力峰值与残余转角',check=>{
  const convergence=[2400,4800,9600].map(rate=>run({rate})),a=convergence[0].v,b=convergence[2].v
  check('接触时间差',Math.abs(a.first-b.first),4e-5,'s')
  check('脚垫合力峰值相对差',relative(a.peak,b.peak),.015)
  check('机臂残余角相对差',relative(a.armSet,b.armSet),.01)
  check('峰值连接点距离',a.maxJointGap,.1,'mm')
  check('默认能量账差额',Math.abs(a.energyResidual),.04,'J')
  check('细化后账差收敛',+(Math.abs(b.energyResidual)>=Math.abs(a.energyResidual)),0)
  check('细化后账差',Math.abs(b.energyResidual),.01,'J')
  return {convergence}
 })
 experiment(4,'Q-470 冲击后的结构拓扑、质量守恒与闭环复飞',check=>{
  const cases=[run({height:.005,tilt:0},2.8,true),run({},2.8,true),run({height:1.3,tilt:15},2.8,true)]
  const gear=run({height:.85,tilt:20,hinge:4,mu:0,tab:4})
  for(const k of ['releaseMassError','releaseMomentumError','releaseAngularError','releaseKineticError']){
   check(k,Math.max(...[...cases,gear].map(c=>c.v[k])),1e-12)
  }
  check('脱开前后系统总质量',Math.max(...[...cases,gear].map(r=>Math.abs(r.mass-r.totalMass))),1e-12,'kg')
  const [low,medium,severe]=cases
  check('轻触地结构塑性功',low.before!.plasticWork,1e-11,'J')
  check('常规轻触地复飞目标误差',Math.abs(low.v.altError),.025,'m')
  check('中度永久转角与带损起飞',+(medium.before!.armSet<1||medium.v.y<.4||medium.v.fractures!==0),0)
  check('重度断臂、推力下降与脱开质量分离',+(severe.before!.armsLost<1||severe.v.mass>=severe.mass||severe.v.lift>medium.v.lift*.75),0)
  check('故障组复飞上升高度低于轻触地组',+(severe.height!>=low.height!),0)
  check('起落架失效可独立发生',+(gear.v.fractures===0||gear.v.armsLost!==0),0)
  check('连接释放与约束数一致',Math.max(...[...cases,gear].map(r=>Math.abs(8-r.v.fractures-r.activeJoints))),0)
  const rows=['# Q-470 接地与复飞数值实验','','全部工况由起始净高自由跌落，在 0.8 s 下达相同的 0.55 m 高度指令。下表报告复飞前及 2.8 s 的实际计算结果。连接为估计的铝合金等效截面，未做实物辨识。','','| 净高 m | 初始倾角 ° | 脚垫峰值 N | 最大臂残余角 ° | 复飞前脱臂 | 终态脱臂 | 连接质量 kg | 终态高度 m | 终态倾角 ° | 竖直推力 N | 数值账差 J |','|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
  for(const r of cases)rows.push('| '+[r.p.height??.35,r.p.tilt??6,r.before!.peak,r.before!.armSet,r.before!.armsLost,r.v.armsLost,r.v.mass,r.v.y,r.v.tilt,r.v.lift,r.v.energyResidual].map(x=>+x.toFixed(5)).join(' | ')+' |')
  rows.push('','能量账采用九个刚体的机械能变化、结构与脚垫储能、塑性与内聚耗能、阻尼、滑动摩擦、刚性接触冲量做功、外力与外力矩做功。旋翼对机身做功作为外部输入。大变形与多点冲击时偏差包含转动离散、位置投影、铰链迭代及接触算子分裂误差。','','使用 `npm run sim -- batch file=data/landing-batch.json` 再生三个实验的逐帧 CSV、JSON 与 VTK。')
  writeFileSync('reports/landing.md',rows.join('\n')+'\n')
  return {cases,gear}
 })
}
