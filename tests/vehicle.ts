import {readFileSync} from 'node:fs'
import {experiment,relative} from './harness.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {drop} from '../src/experiments/rigid.ts'
import {vehicle} from '../src/experiments/vehicle.ts'
import {stockProperties,lathe,tube} from '../src/geometry/assembly.ts'
import {World} from '../src/dynamics/world.ts'
import {box} from '../src/geometry/shapes.ts'
import {zero,norm,expQ,Y} from '../src/math/linear.ts'
import {ackermann,magic,roverTire,tireForces} from '../src/vehicle/tire.ts'
import {bracket,stroke} from '../src/vehicle/suspension.ts'
import {crushDesign,crushState} from '../src/vehicle/crash.ts'
import {Terrain,flatRoad,looseLayer} from '../src/environment/terrain.ts'
import {wheelbase} from '../src/models/rover.ts'
import {DriveAxle,brushless} from '../src/control/drive.ts'

function trial(p:Values,duration:number){
 const l=new Lab(vehicle,p)
 for(let i=0;i<Math.round(duration/l.dt);i++)l.step()
 const values=l.read()
 if(!Object.values(values).every(Number.isFinite))throw Error('Non-finite vehicle measurements')
 return values
}
export function testVehicle(){
 experiment(5,'偏心冲量、角动量与操作重演',check=>{
  const l=new Lab(drop,{g:0,mass:2,r:.2})
  l.push({body:'ball',point:[.2,0,0],vector:[0,3,0]})
  check('速度误差',Math.abs(l.read().vy-1.5),1e-14,'m/s')
  check('角动量误差',Math.abs(l.rig.primary.L[2]-.6),1e-14,'kg·m²/s')
  check('冲量功误差',Math.abs(l.impulseWork-(2.25+.6**2/(2*.4*2*.2**2))),1e-13,'J')
  for(let i=0;i<60;i++)l.step()
  l.act('g',9.81)
  l.push({body:'ball',point:[0,0,.2],vector:[-1,0,0]})
  for(let i=0;i<150;i++)l.step()
  const r=Lab.restore(drop,JSON.parse(JSON.stringify(l.recipe())))
  check('存读后差异帧',Number(JSON.stringify(r.frame())!==JSON.stringify(l.frame())),0)
  let bad=0
  for(const id of ['floor','missing'])try{l.push({body:id,point:zero(),vector:[1,0,0]});bad++}catch{/* Fixed or absent. */}
  check('接受非法目标',bad,0)
  return {archive:l.recipe(),energy:l.impulseWork}
 })
 experiment(5,'定向盒扫掠 · 固定姿态下 15 个 SAT 轴的首次接触',check=>{
  let miss=0,worst=0,count=0
  for(const yaw of [0,.06,.43,.9])for(const speed of [50,125,340,1000])for(const t of [.0005,.010]){
   const w=new World({gravity:zero(),sweepBoxes:true})
   w.add({id:'wall',mass:0,shape:box(t,2,2)})
   w.add({id:'a',mass:1,p:[-.65,0,0],v:[speed,0,0],q:expQ(Y,yaw),shape:box(.2,.04,.12)})
   const x=.65-t/2-.1*Math.cos(yaw)-.06*Math.sin(yaw)
   w.step((x+.002)/speed)
   const event=w.events.find(e=>e.impact)
   if(!event)miss++;else worst=Math.max(worst,Math.abs(event.time-x/speed))
   count++
  }
  check('漏检',miss,0);check('接触时刻最大误差',worst,1e-8,'s')
  return {count,worst}
 })
 experiment(5,'车轮回转截面与差速器的独立核对',check=>{
  const r=.165,b=.08,d=.11
  const actual=stockProperties(lathe([[b,-d/2],[r,-d/2],[r,d/2],[b,d/2]]))
  const exact=stockProperties(tube(r,d,b))
  check('体积相对误差',relative(actual.mass,exact.mass),1e-13)
  check('对称轴中心偏移',norm(actual.center),1e-13,'m')
  check('惯量误差',Math.max(...actual.inertia.map((x,i)=>Math.abs(x-exact.inertia[i]))),1e-14,'m⁵')
  const left=16,right=44,a=new DriveAxle()
  a.update(.8,left,right,34,.1)
  check('差速输入角速度',Math.abs(a.motorSpeed-30*brushless.gear),1e-14,'rad/s')
  check('电磁功率与输出功率平衡',Math.abs(brushless.ke*a.current*a.motorSpeed*brushless.efficiency-a.torque*(left+right)),1e-10,'W')
  check('从总线到差速器的能量差',Math.abs(.1*(a.power-a.torque*(left+right))-a.loss),1e-11,'J')
  return {actual,exact,axle:a}
 })
 experiment(5,'组合滑移、摩擦限幅与转向几何',check=>{
  const T=roverTire,q=T.long
  let symmetry=0,active=0,ellipse=0,count=0
  for(const u of [-7,0,2,11])for(let i=-30;i<=30;i++)for(let j=-30;j<=30;j++){
   const x=.12*i,y=.13*j,f=tireForces(T,150,.67,u,x,y),r=tireForces(T,150,.67,u,-x,-y)
   symmetry=Math.max(symmetry,Math.abs(f.fx+r.fx),Math.abs(f.fy+r.fy))
   active=Math.max(active,-f.loss)
   ellipse=Math.max(ellipse,Math.hypot(f.fx/q.D,f.fy/T.side.D)/(.67*150))
   count++
  }
  check('纵向曲线零点斜率误差',relative(magic(1e-7,q)/1e-7,q.B*q.C*q.D),1e-10)
  check('奇对称差',symmetry,1e-11,'N');check('正切向功率',active,1e-12,'W');check('摩擦椭圆利用率',ellipse,1+1e-12)
  const delta=.5,offset=.27
  const inner=ackermann(delta,wheelbase,-offset),outer=ackermann(delta,wheelbase,offset)
  check('内轮与外轮的瞬心差',Math.abs(wheelbase*(1/Math.tan(outer)-1/Math.tan(inner))-2*offset),1e-13,'m')
  return {count,inner,outer,ellipse}
 })
 experiment(5,'悬架支耳与吸能盒的弹塑性回程',check=>{
  const p=bracket(.0027,60),c=crushDesign()
  const r=stroke(.056,0,p),s=crushState(.044,0,c)
  check('支耳屈服方程',Math.abs(r.force-p.yield-r.offset*p.hardening),1e-8,'N')
  check('支耳卸载残差',Math.abs(stroke(r.offset,r.offset,p).force-p.preload),1e-8,'N')
  check('压溃屈服方程',Math.abs(s.force-c.yield-s.offset*c.hardening),1e-8,'N')
  check('压溃卸载残差',Math.abs(crushState(s.offset,s.offset,c).force),1e-8,'N')
  let work=0,err=0,init=stroke(0,0,p),old=init
  for(let i=1;i<=24000;i++){
   const step=i<=12000?.056/12000:-.056/12000
   const now=stroke(.056*(1-Math.abs(i/12000-1)),old.offset,p)
   work+=.5*(old.force+now.force)*step
   err=Math.max(err,Math.abs(work+init.energy-now.energy-now.loss))
   old=now
  }
  check('加载卸载路径的最大能量差',err,1e-5,'J')
  return {suspension:r,crush:s,work,lost:old.loss}
 })
 experiment(5,'静态配平、无阻力滚动及闭环爬坡',check=>{
  const rest=trial({auto:0,bump:0},1),pure=trial({auto:0,bump:0,rho:0,rolling:0,initial:3},1)
  const climb=trial({grade:15,target:2,bump:0},2.5),drive=trial({},2.5)
  check('四轮总反力误差',relative(rest.normal,rest.mass*9.81),1e-5)
  check('自由滚动车速变化',Math.abs(pure.vx-3),1e-5,'m/s')
  check('自由滚动能量差',Math.abs(pure.residual),1e-4,'J')
  check('15% 坡道巡航误差',Math.abs(climb.vx-2),.03,'m/s')
  check('过 44 mm 凸起后巡航误差',Math.abs(drive.vx-3),.05,'m/s')
  check('导轨偏离',drive.jointError,.1,'mm')
  check('小起伏塑性变形',drive.set,0,'mm')
  return {rest,pure,climb,drive}
 })
 experiment(5,'急刹、低速转向与附着变化',check=>{
  const stop={bump:0,initial:5,brake:100}
  const stopped=trial(stop,1.25),sliding=trial({...stop,grip:.3},1.25)
  const s={bump:0,initial:5,steer:22,auto:0}
  const high=trial(s,1.25),low=trial({...s,grip:.18},1.25)
  const steering=trial({bump:0,target:2,steer:16},2.5),analytic=steering.vx*Math.tan(16*Math.PI/180)/wheelbase*180/Math.PI
  check('常规附着制动后速度',Math.abs(stopped.vx),.01,'m/s')
  check('制动弧长比值，高附着 / 低附着',stopped.distance/sliding.distance,.5)
  check('制动能量差',Math.abs(stopped.residual),2,'J')
  check('横摆率比值，低附着 / 高附着',low.yawRate/high.yawRate,.45)
  check('低速横摆率相对单轨无滑移近似',relative(steering.yawRate,analytic),.05)
  return {analytic,steering,stopped,sliding,high,low}
 })
 experiment(5,'单侧越障与坑洼冲击后轮定位',check=>{
  const p={initial:5,bump:95,single:1,auto:0,tab:2.7}
  const thin=trial(p,1.1),thick=trial({...p,tab:6},1.1),hole=trial({...p,tab:3.5,initial:4,bump:-85},1.1)
  check('薄支耳残余位移区间偏差 [10,25] mm',Math.max(0,10-thin.set,thin.set-25),0,'mm')
  check('厚支耳残余位移',thick.set,1e-8,'mm')
  check('完整与变形后偏航率之比',Math.abs(thick.yawRate/thin.yawRate),.1)
  check('薄支耳全程能量差',Math.abs(thin.residual),6,'J')
  check('坑洼峰值载荷低于静载 4 倍时的缺额',Math.max(0,hole.mass*9.81-hole.peak),0,'N')
  check('坑洼最大约束误差',hole.jointError,.15,'mm')
  return {thin,thick,hole}
 })
 experiment(5,'压密路面的虚功一致性与步长收敛',check=>{
  const s=looseLayer(),t=new Terrain({road:flatRoad(),soil:s,extent:9})
  const x=1.432,z=.267,nodes=t.stencil(x,z),load=112,h=1/480
  const tangent=t.response(nodes,load,h),q=(t.response(nodes,load+.001,h).dz-t.response(nodes,load-.001,h).dz)/.002
  check('试算污染',t.work+t.maxDepth,0)
  check('载荷导数相对误差',relative(tangent.derivative,q),1e-7)
  t.response(nodes,load,h,true)
  check('负载虚功与离散压密功差',Math.abs(t.work+load*t.height(x,z)),1e-13,'J')
  t.response(nodes,0,h,true)
  check('卸载后的不可逆压密误差',Math.abs(tangent.dz+t.height(x,z)),1e-13,'m')
  const rows=[480,960,1920].map(rate=>trial({initial:3,bump:0,soil:850,auto:0,rate},.9))
  const [a,b,c]=rows
  check('能量残差比 960 / 480',Math.abs(b.residual/a.residual),.7)
  check('能量残差比 1920 / 960',Math.abs(c.residual/b.residual),.7)
  check('压密功相对差 480 与 1920',relative(a.soilWork,c.soilWork),.015)
  check('表面车辙与控制点关系',c.rut/c.maxCell,1)
  check('车辙深度收敛差',Math.abs(c.rut-a.rut),.2,'mm')
  return {rows}
 })
 experiment(5,'侧翻工况与自适应加密',check=>{
  const p={initial:7,steer:32,grip:1.6,payload:22,bank:22,bump:0}
  const fixed=trial({...p,refine:0},1.25),refined=trial(p,1.25)
  check('最大倾角低于 90° 的差值',Math.max(0,90-refined.peakTilt),0,'°')
  check('峰值倾角差',Math.abs(fixed.peakTilt-refined.peakTilt),5,'°')
  check('加密能量差 / 基准能量差',Math.abs(refined.residual/fixed.residual),.35)
  check('加密导轨最大偏离',refined.jointError,.5,'mm')
  return {fixed,refined}
 })
 experiment(5,'正碰与吸能盒缩短的步长敏感性',check=>{
  const p={initial:3,auto:0,wall:1.2,bump:0}
  const rows=[480,960,1920,3840].map(rate=>trial({...p,refine:0,rate},.45))
  const [a,b,c,d]=rows,adaptive=trial(p,.45)
  check('接触时刻与无阻力近似差',Math.abs(adaptive.first-(p.wall-.5255)/3),.005,'s')
  check('步长减半后的差值比',Math.abs((d.crush-c.crush)/(c.crush-b.crush)),.8)
  check('局部加密与高频值之差',Math.abs(adaptive.crush-d.crush),.25,'mm')
  check('加密能量差相对固定低频',Math.abs(adaptive.residual/a.residual),.4)
  check('压溃耗能超出初始动能',Math.max(0,adaptive.crushWork-new Lab(vehicle,p).read().kinetic),0,'J')
  return {rows,adaptive}
 })
 experiment(5,'KIT 轮胎台架 · 公开复测记录的独立性与拟合误差',check=>{
  type Snapshot={training:number[];holdout:number[];rows:{kind:string;relativeDirection:number}[]}
  const r:Snapshot=JSON.parse(readFileSync('reports/kit-tires.json','utf8'))
  const ids=[...r.training,...r.holdout]
  check('试次重叠或重复',ids.length-new Set(ids).size,0)
  check('与 15 组留出试次的差',Math.abs(r.holdout.length-15),0)
  for(const kind of ['LONG','SIDE','COMB']){
   const values=r.rows.filter(x=>x.kind===kind).map(x=>x.relativeDirection)
   check(kind+' 方向加权曲线 最大 RMSE / Fz',Math.max(...values),kind==='COMB'?.12:.04)
  }
  return {source:'reports/kit-tires.json',diagnostic:true,vehicleCalibrated:false}
 })
}
