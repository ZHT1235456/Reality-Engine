import {fieldAngles,fieldCamera} from '../src/view/field-camera.ts'
import {deckCast,LedgeScanner} from '../src/sensors/ledge.ts'
import {LedgeGuard} from '../src/control/ledge.ts'
import {RobotSystem} from '../src/experiments/legged.ts'
import {experiment} from './harness.ts'
import {Lab,parameters} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {fieldTrials,entryParameters} from '../src/experiments/trials.ts'
import {checkpoints,parkX} from '../src/environment/apron.ts'
import {Terrain,flatRoad} from '../src/environment/terrain.ts'
import {platform} from '../src/environment/catwalk.ts'
import {settling,hop,apparentGravity,type Air} from '../src/fluid/grain.ts'
import {type V,norm2} from '../src/math/linear.ts'
import {particleVtk} from '../src/vehicle/saltation-io.ts'
import {parcelStride,grains,airViscosity} from '../src/vehicle/saltation.ts'

const setup=(id:string,p={})=>new Lab(getExperiment(id),{...entryParameters(id),...p})
const run=(l:Lab,t:number)=>{
 const n=Math.round(t/l.dt)
 for(let i=0;i<n;i++)l.step()
 return l.read()
}
export function testApron(){
 experiment(3,'Q-470 · 导航闭环穿门、横向偏置接触与留空',check=>{
  const l=setup('uav'),end=run(l,14),hit=run(setup('uav',{trim:.94}),4),held=run(setup('uav',{cruise:0}),2)
  check('未通过的航门',checkpoints.length-end.gates,0)
  check('通过时碰撞冲量',end.impulse,0,'N s')
  check('扫掠投影余量低于 0.15 m',+(end.margin<.15),0)
  check('终点位置偏差',Math.hypot(end.x-parkX,end.y-l.p.altitude,end.z),.13,'m')
  check('偏置试验未撞门或误记通过',+(!(hit.impulse>0)||hit.gates>0),0)
  check('保持时平动位移',Math.hypot(held.x,held.z),.08,'m')
  return {x:end.x,y:end.y,z:end.z,mass:end.mass,parts:l.rig.assemblies!.quad.parts.length,passed:end.gates,margin:end.margin,offsetImpact:hit.impulse}
 })
}
export function testSalt(){
 experiment(5,'扬砂 · 终端沉降、真空抛体与中点功',check=>{
  const a:Air={density:1.225,viscosity:airViscosity,g:9.81,wind:[0,0,-2.6]}
  const speeds=[]
  for(const {diameter} of grains.bins){
   const d={rho:grains.rho,diameter},v=settling(d,a)
   speeds.push(v)
   const x:V=[0,1,0],r=hop({x,v:[0,-v,-2.6]},d,a,.004)
   check(diameter+' 沉速稳态',Math.abs(r.v[1]+v),1e-11,'m/s')
   const u:V=[3.5,1,1],w=hop({x,v:u},d,a,.004)
   check(diameter+' 比功残差',Math.abs(.5*(norm2(w.v)-norm2(u))+apparentGravity(d,a)*(w.x[1]-1)+w.loss-w.wind),1e-10,'J/kg')
   const s=hop({x,v:u},d,{...a,density:0},.1)
   check(diameter+' 真空轨迹',Math.hypot(s.x[0]-.35,s.x[1]-1.1+.005*a.g,s.x[2]-.1),1e-12,'m')
  }
  return {settling_m_s:speeds}
 })
 experiment(5,'R-620 · 车辙释放、首次颗粒飞行守恒与独立导出',check=>{
  const l=setup('ugv',{wind:-2.6,dust:5}),z=run(l,1)
  const p=l.frame().grains!,n=p.length/parcelStride
  let m=0
  for(let i=0;i<n;i++)m+=p[i*parcelStride+6]
  check('释放无效',+(n===0||!(z.sandFall>0)),0)
  check('越过质量或能量上限',+(z.sandLaunch>z.sandBudget+1e-10||z.sandEjected>z.sandReserve+1e-10),0)
  check('质量残差',Math.abs(z.sandMassError),1e-10,'kg')
  check('动量残差',z.sandMomentumError,1e-9,'kg m/s')
  check('能量残差',Math.abs(z.sandEnergyError),1e-9,'J')
  check('质量单精度传输',Math.abs(m*1e3-z.sandAir),1e-5,'g')
  check('VTK 点计数',+![...particleVtk(p,l.w.time)].join('').includes('POINTS '+n+' float'),0)
  return {time:l.w.time,packets:n,air_g:z.sandAir,deposited_g:z.sandFall,energy_J:z.sandLaunch,cap_J:z.sandBudget}
 })
}
export function testDecks(){
 experiment(6,'临边感知 · 回波、错时采样、保护停步和人工解除',check=>{
  const deck=platform(false,1.12)
  deck.end=1.20
  const t=new Terrain({road:flatRoad(),deck,extent:20})
  check('正下方测距',Math.abs(deckCast(t,[.2,.48,0],[0,-1,0])-.48),1e-5,'m')
  check('平台外触及下层',Math.abs(deckCast(t,[1.21,.48,0],[0,-1,0])-2.93),1e-5,'m')
  check('量程外虚假回波',+(deckCast(t,[1.21,.48,0],[0,-1,0],2)!==-1),0)
  const d=getExperiment('quadruped'),p=parameters(d,{...entryParameters(d.id),edgeAt:1.2,noise:0,delay:0})
  const sys=new RobotSystem(false,p,1/d.hz),scan=new LedgeScanner(false,t,23,0,0,0),g=new LedgeGuard(false)
  const head=sys.plant.k[0],s=sys.sense.estimate
  s.ready=true
  const missing=scan.read(head,0)
  check('未考虑仪器延迟',+(missing!==undefined),0)
  check('无帧时仍行进',g.step(missing,s,0,.5,true,.14),0,'m/s')
  g.step(scan.read(head,.025),s,.025,.5,true,.14)
  check('单帧误停',+g.stop,0)
  scan.read(head,.04)
  s.state.u[0]=1.2
  const v=g.step(scan.read(head,.065),s,.065,.5,true,.14)
  check('连续帧未检出前缘',+!g.observed,0)
  check('制动距离内仍请求前进',v,0,'m/s')
  check('取消保护未生效',Math.abs(g.step(undefined,s,.066,.5,false,.14)-.5),0,'m/s')
  check('数据超龄时仍允许行进',g.step(undefined,s,.4,.5,true,.14),0,'m/s')
  return {measured:g.distance,expected:deck.end,valid:g.valid,age:.4-g.last}
 })
 experiment(6,'工业作业面 · 上缘、立面、底面与下一层支承',check=>{
  const deck=platform(true,1),t=new Terrain({road:flatRoad(),deck,extent:30})
  const corner=t.near([0,.04,.53],.05)
  check('边缘距离',Math.abs(corner.dist-.05),1e-12,'m')
  check('边缘法向',Math.hypot(corner.n[0],corner.n[1]-.8,corner.n[2]-.6),1e-12)
  check('临空后虚假支承',Math.abs(t.height(.3,.51)-deck.pit),0,'m')
  check('侧面距离',Math.abs(t.near([0,-.12,.54],.05).dist-.04),1e-12,'m')
  check('下层碰撞',Math.abs(t.near([0,-9.2,.64],.1).dist-.1),1e-12,'m')
  check('底面法线',Math.abs(t.near([1,-.31,0],.1).n[1]+1),1e-12)
 })
 experiment(6,'四足巡检机器人 · 山谷越野、绕行、跨越和落地',check=>{
  // The ground course replaced the elevated deck for the quadruped.
  // Exercise the full obstacle sequence used by scripts/valley-test.ts.
  const l=setup('quadruped'),t=l.rig.terrain!
  check('地形不匹配',+(!t.trail||!!t.deck),0)
  let actions=0,lo=0,hi=0,air=0
  for(let i=0;i<Math.round(16/l.dt);i++){
   l.step()
   const v=l.read()
   actions|=1<<v.maneuver
   lo=Math.min(lo,v.z);hi=Math.max(hi,v.z)
   if(v.maneuver===3&&v.support===0)air+=l.dt
  }
  const z=l.read()
  check('跌倒或断轴',+(z.fall>=0||z.broken>0||z.tripped>0),0)
  check('前进距离过短',+(z.distance<.74*l.p.target*16),0)
  check('未完成绕行和跨越',+(actions!==15||lo>=-.15||hi<=.15),0)
  check('缺少腾空、落地或继续行进',+(air<=.05||!z.jumpClear||z.speed<=.3),0)
  check('最大倾角',z.peakTilt,17,'deg')
  return {actions,lo,hi,air,distance:z.distance,mass:z.mass,maxTilt:z.peakTilt,fall:z.fall}
 })
 experiment(6,fieldTrials.humanoid.title+' · 负载、连续步态和临边余量',check=>{
  const l=setup('humanoid'),z=run(l,8)
  check('跌倒或断轴',+(z.fall>=0||z.broken>0),0)
  check('前进距离过短',+(z.distance<.74*l.p.target*8),0)
  check('质心越界',+(z.edge<=0),0)
  check('最大倾角',z.peakTilt,17,'deg')
  return {parts:Object.values(l.rig.assemblies!).reduce((s,a)=>s+a.parts.length,0),mass:z.mass,distance:z.distance,edge:z.edge,maxTilt:z.peakTilt,fall:z.fall}
 })
}
export function testFieldEntries(){
 experiment(9,'五个外场 · 工况参数解析与入口一致性',check=>{
  const details:Record<string,number>={}
  for(const [id,t] of Object.entries(fieldTrials)){
   const d=getExperiment(id)
   for(const [,p] of conditions[id])parameters(d,p)
   const l=setup(id),v=run(l,.05)
   check(id+' 场地不匹配',+(l.rig.site!==t.site),0)
   check(id+' 输出无效',+!Object.values(v).every(Number.isFinite),0)
   const f=l.frame(),p=JSON.stringify(f.bodies)
   for(const view of fieldAngles){
    const a=fieldCamera(l,f,view),b=fieldCamera(l,f,view)
    check(id+' '+view+' 相机非有限或重播跳变',+(![...a.look,...a.eye,...a.up,a.fov].every(Number.isFinite)||JSON.stringify(a)!==JSON.stringify(b)),0)
   }
   check(id+' 镜头修改动力学状态',+(p!==JSON.stringify(f.bodies)),0)
   details[id]=conditions[id].length
  }
  check('平台缺失',Math.abs(5-Object.keys(details).length),0)
  return details
 })
}
