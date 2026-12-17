import {experiment} from './harness.ts'
import {ElevationMap,WalkingMap} from '../src/sensors/elevation.ts'
import {HeadHistory,TerrainNavigator} from '../src/sensors/terrain-nav.ts'
import {WalkingGround} from '../src/environment/walking-ground.ts'
import {flatRoad} from '../src/environment/terrain.ts'
import {type V,expQ,norm,rotate,sub,Y,zero} from '../src/math/linear.ts'
import {frameOf} from '../src/sensors/optics.ts'
import {laserRay,sampleTime} from '../src/sensors/lidar.ts'
import {sensorSpecs} from '../src/sensors/rig.ts'
import {sample} from '../src/sensors/trace.ts'
import {Trail,stair,trail} from '../src/experiments/trail.ts'
import {Lab,parameters,type Values,type Frame} from '../src/experiments/lab.ts'
import {lastElevation,elevationPLY} from '../src/sensors/export.ts'
import {json} from '../src/experiments/io.ts'

export function testMap(){
 experiment(8,'局部高程格 · 相关噪声、测量门限、环形置换、过期和缺测掩码',check=>{
  const g=new ElevationMap({nx:8,nz:6,spacing:.01,diffusion:0,floor:.0001,retention:1})
  g.begin(0,0,0)
  for(let i=0;i<4;i++)g.add(-.01,0,-.01,.0001)
  check('拒绝范围外与无效方差',+(g.add(1,0,0)||g.add(0,1,0,-1)),0)
  g.end(.000009)
  const k=g.at(-.01,-.01)
  check('公共方差不除以测量次数',Math.abs(g.uncertainty(k)-.000034),1e-16)
  const a=g.snapshot(0,0,.02,.01,.02)
  check('零高程也应有置信度',+!(a.sigma[6]>0&&a.mean[6]===0),0)
  g.begin(.1,0,0);g.add(-.01,.01,-.01,.000034);g.end(0)
  check('等方差两帧均值',Math.abs(g.mean[k]-.005),1e-13)
  g.begin(.15,0,0);g.add(-.01,.12,-.01,.0001);g.end(0)
  check('孤立异常不写入',Math.abs(g.mean[k]-.005)+Math.abs(1-g.gated),1e-13)
  g.begin(.2,.07,0);g.add(.07,.23,-.01,.0001);g.end(0)
  check('同一物理槽不返回过期坐标',+(g.slot(-1,-1)!==-1||g.slot(7,-1)!==k||g.mean[k]!==.23),0)
  g.time=1.21
  check('过期样本不可见',+(g.sample(.07,-.01)!==undefined),0)
  const f={time:0,tick:0,values:{mapAge:-1,mapN:0,mapMAE:0,planError:0}}
  const c=trail.channels.find(q=>q.key==='mapMAE')!
  check('缺测误差隐藏',+Number.isFinite(sample(c,f)),0)
  f.values.mapN=50
  check('有观测时保留零误差',sample(c,f),0)
 })
 experiment(8,'阶梯光学面 · 立面、窄边、遮挡与横向等高先验',check=>{
  const map=new WalkingMap(.016,true),g=map.grid
  const world=new WalkingGround({stairs:{count:3,rise:.036,first:.494,pitch:.3},extent:5,style:'range',road:flatRoad()})
  const cast=(o:V,d:V)=>world.scene.query(o,d,5)
  const a=cast([.7,1,.2],[0,-1,0]),b=cast([0,.018,0],[1,0,0])
  check('第一踏面落差',Math.abs(a.t-.964),2e-8)
  check('垂直立面命中',Math.abs(b.t-.494),2e-6)
  world.scene.limbs.push({p:[.7,.46,.2],r:.038})
  const c=cast([.7,1,.2],[0,-1,0])
  check('连杆自遮挡',Math.abs(c.t-.502)+ +(c.id!==world.scene.selfId),2e-8)
  g.begin(.1,0,0)
  for(let i=0;i<95;i++)if(i!==24&&i!==41)for(let k=-8;k<=8;k++){
   const y=i>=31?.036:0
   g.add(i*.016,y+(k===7?.073:0),k*.016)
  }
  g.end(1e-6)
  const p=map.treads!;p.update(g,0,0)
  check('单列空洞与离群值',Math.abs(map.height(.656,.04)-.036)+Math.abs(map.height(.384,.07)),1e-12)
  check('台阶没有平滑成斜坡',Math.abs(map.height(.496,0)-map.height(.48,0)-.036),1e-12)
  check('预瞄段识别',+(!p.transition(0)||p.transition(.9)),0)
  map.enabled=false
  check('禁用反馈后不泄露真值',Math.abs(map.height(.65,.09)),0)
  map.enabled=true;g.time=10
  check('静态踏面推断也需过期',+(map.sample(.6,.1)!==undefined),0)
 })
 experiment(8,'姿态缓存与逐列运动校正 · 竖直运动下重建平面',check=>{
  const h=new HeadHistory()
  h.append(0,frameOf(zero()));h.append(.02,frameOf([.04,.03,0],expQ([0,0,.4])))
  const g=h.at(.01)!
  check('位置插值',norm(sub(g.p,[.02,.015,0])),1e-14)
  check('旋转插值',norm(sub(rotate(g.q,Y),rotate(expQ([0,0,.2]),Y))),1e-14)
  h.append(.06,frameOf(zero()))
  check('丢弃跨间断和超时回放',+(!!h.at(.04)||!!h.at(-.015)||!!h.at(.075)),0)
  const mount=frameOf(zero())
  const spec=sensorSpecs(mount,mount,.075,{mode:0,noise:0,rate:10,latency:50,loss:0,columns:80,resolution:0,seed:1,exposure:1})
  const l=spec.laser
  l.sector=1.5;l.angles=[-.71,-.82,-1,-1.2]
  const n=l.columns*l.angles.length,f={id:1,start:0,end:.1,available:.15,range:new Float32Array(n),intensity:new Float32Array(n)}
  const y=(t:number)=>.64+.65*t
  for(let i=0;i<n;i++)f.range[i]=-y(sampleTime(f,l,i))/laserRay(l,i)[1]
  const score=(deskew:boolean)=>{
   const nav=new TerrainNavigator({...spec,host:'base',objects:[]},{feedback:true,deskew,stairs:false,source:2,noise:0,spacing:.016})
   for(let i=0;i<=20;i++)nav.history.append(.005*i,frameOf([0,y(i*.005),0]))
   const a=nav.receive(.15,[0,.7,0],undefined,f)!
   let peak=0,count=0
   for(let i=0;i<a.mean.length;i++)if(a.sigma[i]){peak=Math.max(peak,Math.abs(a.mean[i]));count++}
   return {peak,count}
  }
  const corrected=score(true),plain=score(false)
  check('逐列校正最大误差',corrected.peak,8e-8,'m')
  check('未校正时可辨识偏差',+(plain.peak<.061),0)
  check('有效网格足够',+(corrected.count<140),0)
  return {corrected,plain}
 })
}

const h=1/240
function run(human:boolean,p:Values,seconds:number){
 const d=new Trail(human,parameters(human?stair:trail,p),h)
 if(p.odometry)d.robot.sense.tracker.sample=()=>{throw Error('Optical tracker requested')}
 let count=0,mae=0,covered=0
 for(let i=0;i<seconds/h;i++){
  d.step(h)
  if(i>.5/h&&d.latest?.elevation){count++;mae+=d.error.planError;covered+=d.error.known}
 }
 const v=d.values()
 return {count,mae:mae/count,known:covered/count,tilt:v.peakTilt,fall:v.fall,trip:v.tripped,dx:v.distance,error:v.odoError,actual:v.x,
  velocity:v.speedError,traced:d.robot.sense.tracker.last!==undefined,loaded:v.loadedPads}
}
export function testTrail(){
 experiment(8,'测距回放 · 传输延迟、可用时间、导出高程点、冰冻后恢复',check=>{
  const l=new Lab(trail,{scanRate:8,latency:100,columns:80})
  const frames:Frame[]=[l.frame()]
  for(let i=0;i<336;i++){
   if(i===75||i===285)l.act('feed',+(i===285))
   l.step();frames.push(l.frame())
  }
  check('延迟前没有高程',+!!lastElevation(frames,23),0)
  const initial=lastElevation(frames,24)!,held=lastElevation(frames,75)!,last=lastElevation(frames)!
  check('首次可用时刻',Math.abs(initial.available-.1),2e-14,'s')
  check('冰冻状态保留已有数据',+(lastElevation(frames,280)!==held||frames[280].values.allowed!==0),0)
  check('持续传输并恢复控制',+(last===held||l.read().allowed===0||!l.read().skipped),0)
  const ply=elevationPLY(last),n=last.sigma.filter(x=>x>0).length
  check('PLY 不含未知地面',Math.abs(+ply.match(/element vertex (\d+)/)![1]-n),0)
  const e=frames.findLast(f=>f.sensors?.elevation)!
  const archive=JSON.parse(json(l.recipe(),[e],undefined,l.rig.sensors!.config))
  const a=archive.frames[0].sensors.elevation.mean
  check('高程二进制往返',+!Buffer.from(a.base64,'base64').equals(Buffer.from(last.mean.buffer)),0)
  const replay=Lab.restore(trail,l.recipe())
  check('重放后所有测量量一致',+(JSON.stringify(l.read())!==JSON.stringify(replay.read())),0)
  return {n,last:last.start,skip:l.read().skipped}
 })
 experiment(8,'K-12 · 独立里程计过 38 mm 凸起，不请求光学跟踪',check=>{
  const rolling=run(false,{odometry:1},8),point=run(false,{odometry:2},8)
  check('外部跟踪包',+rolling.traced,0)
  check('通行无保护',+(rolling.dx<3||rolling.fall>=0||rolling.trip>0),0)
  check('峰值倾角',rolling.tilt,20,'°')
  check('短程末端漂移',rolling.error,60,'mm')
  check('滚动补偿与点接触漂移比',rolling.error/point.error,.4)
  return {rolling,point}
 })
 experiment(8,'H-24 · 离散图像和扫描建图、独立里程计及 3 级踏步',check=>{
  const a=run(true,{guarded:1,odometry:1},8)
  check('带机载测量通过',+(a.dx<1.65||a.fall>=0||a.trip>0||a.traced),0)
  check('机载里程计漂移',a.error,50,'mm')
  check('预瞄平均高差误差',a.mae,12,'mm')
  check('峰值倾角',a.tilt,14,'°')
  check('有效区域占比',100-a.known,3,'%')
  return a
 })
}
