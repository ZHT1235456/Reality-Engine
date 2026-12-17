import {experiment} from './harness.ts'
import {FeedMonitor} from '../src/sensors/marine.ts'
import {Random} from '../src/sensors/sample.ts'
import {type V,identity,sub,norm,zero,plus,scale,expQ,Z,unit,dot,rotate,Y} from '../src/math/linear.ts'
import {collider,plane,box} from '../src/geometry/shapes.ts'
import {RayScene} from '../src/geometry/rays.ts'
import {outbound,travel,Sounder,type EchoSpec} from '../src/sensors/sonar.ts'
import {echoPLY,binaryFrame} from '../src/sensors/export.ts'
import {bedFit,bedPatches,bottomGap,thrustDuty} from '../src/control/bathymetry.ts'
import {bollard} from '../src/hydro/propulsion.ts'
import {keelClearance} from '../reference/keel.ts'
import {Lab} from '../src/experiments/lab.ts'
import {shoal} from '../src/experiments/shoal.ts'

const spec:EchoSpec={mount:zero(),rows:15,columns:13,aft:-Math.PI/15,front:Math.PI*2/5,halfBeam:Math.PI/6,
 minimum:.026,maximum:8,c:1500,estimate:1500,flow:zero(),flowEstimate:zero(),noise:0,latency:.058,drop:0,hz:12}

export function testSonar(){
 experiment(8,'双程传播 · 运动接收器与均匀流的波前闭合',check=>{
  const rng=new Random(682),vector=():V=>[rng.gaussian(),rng.gaussian(),rng.gaussian()]
  let worst=0,back=0,naive=0
  for(let i=0;i<4096;i++){
   const c=1402+161*rng.uniform(),n=unit(vector()),u=scale(vector(),2),v=scale(vector(),3),t1=.00002+.004*rng.uniform()
   const time=travel(t1,c,n,u,v)
   const x=scale(plus(u,n,c),t1),end=scale(v,time)
   worst=Math.max(worst,Math.abs(norm(sub(end,plus(x,u,time-t1)))-c*(time-t1)))
   back=Math.max(back,Math.abs(outbound(time,c,n,u,v)-t1));naive=Math.max(naive,c*Math.abs(time/2-t1))
  }
  check('接收端距返回波前',worst,2e-14,'m')
  check('由双程时间反算去程',back,6e-18,'s')
  check('静水静止极限',Math.abs(travel(.003,1500,Y,zero(),zero())-.006),1e-16,'s')
  return {cases:4096,naiveHalfTimeMaxRangeBias:naive}
 })
 experiment(8,'声学测深 · 斜平面解析交点、扇面输运与拟合',check=>{
  const angle=.236,scene=new RayScene(),q=expQ(Z,angle),normal=rotate(q,Y),origin:V=[0,-1.1,0]
  scene.add(1,{p:origin,...collider(plane()),q})
  scene.finish()
  const flow:V=[1.9,0,-.91]
  const s=new Sounder({...spec,flow,flowEstimate:flow},457)
  const pose={p:[.087,-.14,-.1] as V,q:identity(),v:[2.16,-.97,-1.63] as V}
  s.advance(scene,0,pose,pose)
  s.stream.update(spec.latency)
  check('未等到最后一束返回就提前交付',s.stream.delivered,0)
  s.stream.update(.08)
  const f=s.stream.latest!,fit=bedFit(f)!
  check('有效束数量差',Math.abs(f.valid-195),0)
  check('拟合斜率误差',Math.abs(Math.tan(angle)-fit.gradient[0]),2e-7)
  check('错误横向梯度',Math.abs(fit.gradient[2]),2e-7)
  let peak=0
  for(let i=0;i<f.time.length;i++){
   const v:V=[f.point[3*i],f.point[3*i+1],f.point[3*i+2]]
   peak=Math.max(peak,Math.abs(dot(normal,sub(v,origin))))
  }
  check('斜面法向残差 · Float32',peak,1.5e-7,'m')
  check('回波到达后再传输',Math.abs(f.available-f.end-spec.latency),2e-16,'s')
  const blind=s.ping(scene,1,pose,pose,false)
  check('露出水面时仍有量测',blind.valid,0)
  check('未观测时返回拟合值',Number(!!bedFit(blind)),0)
  check('ASCII 点集行数',Math.abs(echoPLY(spec,f).split('end_header\n')[1].trim().split('\n').length-f.valid),0)
  check('记录编码丢失时间',Number(!JSON.stringify(binaryFrame({echo:f})).includes('"time":{"dtype":"Float32Array"')),0)
  const gap=bottomGap(fit,pose,[collider(box(.62,.49,.52))])
  check('长方体最低支点',Math.abs(gap-(1.1+pose.p[1]-.245-(.31+pose.p[0])*Math.tan(angle))),2e-7,'m')
  return {valid:f.valid,delivery:f.available,fit}
 })
 experiment(8,'坡脚分区 · 波束部分遮挡、离群值与推进器逆分配',check=>{
  const scene=new RayScene()
  scene.add(1,{...collider(plane()),p:[0,-1.2,0]})
  scene.add(2,{...collider(plane()),p:[.86,-1.2,0],q:expQ(Z,Math.atan(.27))})
  scene.finish()
  const pose={p:[0,-.1,0] as V,q:identity(),v:zero()},sonar=new Sounder(spec,721)
  const f=sonar.ping(scene,0,pose,pose)
  for(let i=0;i<f.time.length;i++){
   if(i%13===3){f.time[i]=0;f.valid--}
   if(i%38===0)f.point[3*i+1]+=.34
  }
  f.truth.fill(NaN);f.errors.fill(NaN)
  const pieces=bedPatches(f)
  check('平坦区斜率',Math.min(...pieces.map(p=>Math.abs(p.gradient[0]))),.003)
  check('爬坡区斜率',Math.min(...pieces.map(p=>Math.abs(p.gradient[0]-.27))),.004)
  let e=0
  for(const u of [10,13,16,18])for(const h of [-.95,-.5,-.21,.25,.5,.91]){
   const x=bollard(u,h).thrust
   e=Math.max(e,Math.abs(bollard(u,thrustDuty(x,u)).thrust-x))
  }
  check('静推曲线正逆残差',e,.005,'N')
  return {slopes:pieces.map(x=>x.gradient[0]),scatter:pieces.map(x=>x.scatter)}
 })
 experiment(8,'电调失压 · 采样延迟、滞回与单桨减速',check=>{
  const m=new FeedMonitor(0,550)
  for(let i=0;i<=240;i++){
   const t=i/240
   m.observe(t,t>=.4&&t<.6||t>=.1&&t<.13?0:16,16)
   if(t===.3)check('两次低压读数误触发',+m.out[0],0)
   if(t===.5)check('持续失压漏报',+!m.out[0],0)
  }
  const sampledTick=Math.ceil((.4+2/50)*240)
  const receiptTick=sampledTick+Math.ceil(.021*240)
  check('50 Hz · 三次失压和 21 ms 时延',Math.abs(m.first-receiptTick/240),1e-10,'s')
  check('恢复后仍为故障',Number(m.out[0]||m.out[1]),0)
  check('检测和恢复次数误差',Math.abs(m.changes-2),0)
  const l=new Lab(shoal,{policy:4,initial:1,noise:0})
  for(let i=0;i<48;i++){
   if(i===18)l.act('blackout',1)
   l.step()
   if(i===21)check('指令直接泄漏给控制器',l.read().emergency,0)
  }
  const r=l.read()
  check('未自动减速',Math.abs(1-r.emergency)+Math.abs(r.targetV),0)
  check('物理失压后的回报不足 60 ms',Math.max(0,.06-r.lossTime+18/120),1e-12,'s')
  check('余量超限',Math.max(0,r.adaptive-125,12-r.adaptive),0,'mm')
  return {stamp:m.first,trip:r.lossTime,adaptive:r.adaptive}
 })
 experiment(8,'M-140S · 传感器安装、跨传输丢包与时钟回放',check=>{
  const l=new Lab(shoal)
  const b=l.rig.primary
  const k=l.rig.assemblies!.ship
  check('声呐阵列未加入惯量',Number(!(k.props.mass>35.9&&k.parts.some(q=>q.name.endsWith('收发阵面')))),0)
  const initial=keelClearance(b,l.p.depth,l.p.shoal)
  check('错误的初始净空',Math.max(0,1.1-initial),0,'m')
  let fresh=0,neg=0,last=-1,valid=0
  for(let i=0;i<146;i++){
   if(i===38||i===122)l.act('mute',i===38?1:0)
   l.step()
   const p=l.rig.sensors!.read()?.echo
   if(p){fresh++;valid+=p.valid;neg+=Number(p.available>l.w.time+1e-12||p.start<=last);last=p.start}
   if(i===100)check('回波中断时制动指令残余',Math.abs(l.read().targetV),0,'m/s')
  }
  const v=l.read()
  check('回波乱序或提前',neg,0)
  check('传输快照与控制读数',Math.abs(fresh-v.pings),0)
  check('重启后仍为过期',v.stale,0)
  check('有效点计数',Math.abs(valid-v.soundings),0)
  const r=Lab.restore(shoal,l.recipe())
  check('重放差异',Math.max(...Object.entries(r.read()).map(([k,a])=>Math.abs(a-v[k]))),1e-11)
  return {initial,fresh,valid,trigger:v.stopTime,parts:k.parts.length,mass:b.mass}
 })
}
