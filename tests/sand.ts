import {strict as assert} from 'node:assert'
import {evaluate,bench,calibrate} from '../reference/dry-sand.ts'
import {experiment,relative} from './harness.ts'
import {vehicle,VehicleSystem} from '../src/experiments/vehicle.ts'
import {type Frame,Lab,parameters,type Values} from '../src/experiments/lab.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {SimulationStream} from '../src/experiments/stream.ts'
import {jsonParts} from '../src/experiments/io.ts'
import {World} from '../src/dynamics/world.ts'
import {PairBlock} from '../src/multibody/pair.ts'
import {box,collider,sphere,plane} from '../src/geometry/shapes.ts'
import {SandBed,SandMap,SandSampler,sinkageAt,sandCourse,restoreSand,tileSide,type SandTile} from '../src/environment/sand.ts'
import {Terrain,flatRoad,terrainHeight} from '../src/environment/terrain.ts'
import {sandVtk} from '../src/environment/sand-io.ts'
import {mobilized,soilShear,distributedContact} from '../src/vehicle/sand-contact.ts'
import {treadSamples,treadRadius,referenceFlat} from '../src/vehicle/tread.ts'
import {lugContact} from '../src/vehicle/lug-contact.ts'
import {type V,axes,expQ,mul,norm,plus,sub,add,rotate,scale,X,Y,Z,zero,dot,cross,unit} from '../src/math/linear.ts'

const sum=(x:number[])=>x.reduce((s,v)=>s+v,0)
const inputs=(values:Values={})=>({...entryParameters('ugv'),...values})
const rig=(values:Values={})=>new VehicleSystem(parameters(vehicle,inputs(values)),1/vehicle.hz)

function bedTest(){
 experiment(5,'砂床 · 跨块加载、转置功、切线刚度与压密体积',check=>{
  const s=sandCourse(),d=s.dx,bed=new SandBed(s)
  let work=0,adjoint=0,stiffness=0
  for(let i=0;i<22;i++){
   const x=-.408+i*.038,z=-.39-.02*Math.sin(i)
   const patch=()=>bed.footprint(x,z,[.88,0,.55],.085,.078)
   const {nodes,dz}=patch(),F=220-i*3,h=.0031,e=.0001
   const probe=(f:number)=>bed.response(nodes,f,h)
   const measured=(probe(F+e).dz-probe(F-e).dz)/(2*e)
   const out=bed.response(nodes,F,h,true)
   stiffness=Math.max(stiffness,Math.abs(measured-out.derivative))
   adjoint=Math.max(adjoint,Math.abs(out.dz-patch().dz+dz),Math.abs(sum(nodes.map(v=>v.w))-1))
   work+=F*out.dz
  }
  const read=(x:number,z:number)=>bed.footprint(x,z,[.93,0,.2],.086,.067)
  const x=-.411,z=-.374,h=1e-7,p=read(x,z)
  check('足迹梯度误差',Math.hypot(p.gx-(read(x+h,z).dz-read(x-h,z).dz)/(2*h),p.gz-(read(x,z+h).dz-read(x,z-h).dz)/(2*h)),1e-8)
  check('试算切线差',stiffness,1e-11,'m/N')
  check('离散功共轭误差与权重残差',adjoint,2e-14)
  check('压密功差',Math.abs(work-bed.work),1e-12,'J')
  const state=bed.snapshot(),seen=new SandMap(state)
  let depth=0,vol=0
  for(let i=-48;i<=48;i++)for(let j=-58;j<=-4;j++){
   depth=Math.max(depth,bed.depth(i*d/2,j*d/2))
   vol+=bed.depth(i*d/2,j*d/2)*d*d/4
  }
  check('半网格最大值差',Math.abs(depth-bed.maxRut),1e-14,'m')
  check('积分体积差',relative(vol,bed.volume),1e-12)
  check('卸载后误压密',bed.response(p.nodes,-20,.1,true).dz,0)
  const g=new SandSampler(19),field=new Float64Array(19**2)
  let err=0
  for(const a of [-40,-37,-19,-17])for(const b of [-49,-34])for(const step of [1,2,4,16,64]){
   g.sample(seen,a,b,step,field)
   for(let i=0;i<19;i++)for(let j=0;j<19;j++){
    err=Math.max(err,Math.abs(field[j*19+i]-sinkageAt(seen,1,(a+i*step)/2,(b+j*step)/2)))
   }
  }
  check('渲染、测点插值差',err,2e-17,'m')
  assert(depth>0&&depth<=bed.maxNode&&bed.maxNode<=s.limit)
  return {compressed_m3:bed.volume,work_J:work,touched:bed.touched,peak_m:bed.maxRut,tiles:state.length}
 })
 experiment(5,'砂床 · Janosi–Hanamoto 剪切积分与零速极限',check=>{
  let worst=0
  for(const u of [1e-11,1e-7,.000991,.00101,.17,1.55,34]){
   let sum=0
   for(let k=0;k<65536;k++)sum-=Math.expm1(-u*((k+.5)/65536))
   worst=Math.max(worst,Math.abs(mobilized(u)-sum/65536))
  }
  const p={spec:sandCourse(),width:.085,length:.062},f=soilShear(p,124,1,0,0,0,.12)
  check('中点积分差',worst,1e-9)
  check('静止时虚构剪力',f.limit*f.ratio,0,'N')
  check('零速割线残差',relative(f.cx,f.limit*p.length/(2*p.spec.K*.12)),1e-13)
  return {initial_secant_Nspm:f.cx}
 })
}

function contactTest(){
 experiment(5,'胎齿 · 六维广义力与弹性势能梯度',check=>{
  const spec={...sandCourse(),dx:.00625}
  const road=new Terrain({road:{...flatRoad(),grade:.043,bank:-.029},sand:spec,extent:10})
  const bed=road.sand!,mesh=treadSamples(),k=34500
  const x=.034,z=-.21
  bed.response(bed.footprint(.066,z+.014,X,.046,.035).nodes,113,.001,true)
  const hub:V=[x,terrainHeight(road.spec,x,z)+treadRadius-.005,z]
  const q=mul(expQ(Y,.111),expQ(Z,.226)),com=add(hub,[.002,-.003,.0055])
  const ref=lugContact(road,hub,q,com,mesh,k)!
  const pose=(dir:V,e:number,ang:boolean)=>{
   const rot=expQ(dir,e)
   const p=ang?add(com,rotate(rot,sub(hub,com))):plus(hub,dir,e)
   return lugContact(road,p,ang?mul(rot,q):q,ang?com:plus(com,dir,e),mesh,k)!.energy
  }
  const gradient=(ang:boolean,e:number)=>axes.map(d=>(pose(d,-e,ang)-pose(d,e,ang))/(2*e)) as V
  const force=scale(ref.n,ref.elasticForce),moment=scale(ref.moment,ref.elasticForce)
  check('合力误差',norm(sub(force,gradient(false,1e-8))),2e-5,'N')
  check('力矩误差',norm(sub(moment,gradient(true,1e-7))),3e-6,'N·m')
  const uniform=(v:V,e:number,ang:boolean)=>{
   const rot=expQ(v,e)
   const p=ang?add(com,rotate(rot,sub(hub,com))):plus(hub,v,e)
   const axle=rotate(ang?mul(rot,q):q,Z)
   return distributedContact(road,p,axle,ang?com:plus(com,v,e),treadRadius,.085,k)
  }
  const ref0=uniform(Y,0,true)
  const num=(ang:boolean,e:number)=>axes.map(v=>(uniform(v,-e,ang).energy-uniform(v,e,ang).energy)/(2*e)) as V
  assert(ref0.energy>0)
  check('连续胎印合力误差',norm(sub(scale(ref0.n,ref0.elasticForce),num(false,1e-8))),2e-5,'N')
  check('连续胎印力矩误差',norm(sub(scale(ref0.moment,ref0.elasticForce),num(true,1e-7))),3e-6,'N·m')
  check('连续轮胎绕轴转动的势能导数',Math.abs((uniform(rotate(q,Z),1e-5,true).energy-uniform(rotate(q,Z),-1e-5,true).energy)/2e-5
   +ref0.elasticForce*ref0.moment.reduce((s,f,i)=>s+f*rotate(q,Z)[i],0)),3e-7,'N·m')
  check('压缩模态能量差',Math.abs(ref.energy-.5*ref.gap**2*ref.stiffness),1e-13,'J')
  check('分配到地面的竖向载荷误差',Math.abs(sum(ref.nodes.map(v=>v.w))-1),1e-14)
  check('胎齿与网格平均沉陷差',Math.abs(sum(ref.nodes.map(v=>v.old*v.w))-ref.dz),1e-14,'m')
  assert(ref.loaded>12&&ref.loaded<mesh.p.length&&ref.energy>0)
  const flat=new Terrain({road:flatRoad(),sand:spec,extent:10}),h:V=[0,treadRadius-referenceFlat,0]
  let N=0,phase=0
  for(let i=0;i<24;i++){
   const f=lugContact(flat,h,expQ(Z,i*2*Math.PI/(24*28)),h,mesh,k)!
   N+=f.elasticForce/24
   phase=Math.max(phase,Math.abs(f.elasticForce-k*referenceFlat))
  }
  check('标称压缩处相位平均载荷差',Math.abs(k*referenceFlat-N),1e-10,'N')
  return {points:mesh.p.length,loaded:ref.loaded,force,moment,peakElastic_Pa:ref.topPressure,energy_J:ref.energy,
   nominal_load_N:N,phase_deviation_N:phase}
 })
}

function cullingTest(){
 experiment(5,'机组包围盒 · 高速扫掠、过滤变更、可替换几何与固定件移动',check=>{
  const w=new World({gravity:zero()}),floor=w.add({id:'floor',mass:0,shape:plane()})
  const wall=w.add({id:'wall',mass:0,shape:box(.002,1,1),p:[2,.1,0]})
  w.broad.registerFixture(wall)
  const b=w.add({id:'wheel',mass:3,shape:sphere(.1),p:[0,.1,0]})
  w.disablePair(b,floor);w.broad.registerMechanism(w.bodies,w.disabled)
  const clear=()=>w.broad.clearSweep!(w.bodies,w.disabled,new Map([[b,[0,0,0]]]),.005,w.options.skin)
  assert(clear())
  w.disabled.clear();assert(!clear());w.disablePair(b,floor)
  wall.p[0]=.002;assert(!clear());wall.p[0]=2
  const original=b.colliders
  b.colliders=[collider(sphere(.1),[1.9,0,0])];assert(!clear());b.colliders=original
  b.v=[650,0,0]
  check('高速薄壁错误剔除',+clear(),0)
  w.step(.005)
  const e=w.events.find(e=>e.jn>0)
  assert(e)
  check('高速碰撞时刻误差',Math.abs((2-.001-.1)/650-e.time),1e-8,'s')
  return {toi:e.time,impulse_Ns:e.jn}
 })
}
function replayTest(){
 experiment(5,'干砂 · 写时复制、跳帧恢复、工作线程和导出体积',check=>{
  const lab=new Lab(vehicle,inputs()),state=new SimulationStream(),frames:Frame[]=[]
  const run=(r:Parameters<SimulationStream['execute']>[0])=>{
   const {result}=state.execute(r)!
   if(result.error)throw Error(result.error)
   for(const f of structuredClone(result.frames)){
    const tracks=restoreSand(frames.at(-1)?.tracks,f.tracks??[])
    frames.push({...f,tracks})
   }
  }
  run({op:'init',recipe:lab.recipe(),epoch:13})
  run({op:'advance',n:19,epoch:13})
  const frozen=JSON.stringify(frames[12].tracks)
  run({op:'advance',n:29,epoch:13})
  assert.equal(frozen,JSON.stringify(frames[12].tracks))
  for(let i=1;i<frames.length;i++)lab.step()
  assert.deepEqual(lab.frame(),frames.at(-1))
  const json=JSON.parse([...jsonParts(lab.recipe(),frames,lab.rig.grid)].join(''))
  let restored:SandTile[]=[]
  for(const f of json.frames)restored=restoreSand(restored,f.trackUpdates.map((q:SandTile)=>({...q,d:Float32Array.from(q.d)})))
  assert.deepEqual(restored,lab.frame().tracks)
  const end=frames.at(-1)!,d=end.values.rutDx,spec=lab.rig.terrain!
  const rows=[...sandVtk(spec,restored,end.time)].join('').split('\n')
  const vertices=+rows[4].split(' ')[1]
  const start=rows.findIndex(line=>line.startsWith('SCALARS rut_m'))+2
  const scalar=rows.slice(start,start+vertices).map(Number)
  const integrated=sum(scalar)*d*d
  let error=0
  for(let i=0;i<vertices;i++){
   const [x,y,z]=rows[5+i].split(' ').map(Number)
   error=Math.max(error,Math.abs(y+scalar[i]-terrainHeight(spec,x,z)))
  }
  check('VTK 坐标一致性',error,1e-14,'m')
  check('积分压密体积相对差',relative(integrated,end.values.compaction*.001),1e-7)
  check('重演网格步长差',Math.abs(json.tracks.dx_m-d),0,'m')
  check('归档块边长差',Math.abs(json.tracks.tileSide-tileSide),0)
  assert.deepEqual(Lab.restore(vehicle,lab.recipe()).frame(),lab.frame())
  return {frames:frames.length,vertices,tiles:restored.length,litres:end.values.compaction,integrated_L:integrated*1000}
 })
}

function shockTest(){
 experiment(5,'非共轴冲击 · 约束投影与两条自由轴的虚功',check=>{
  let momentum=0,angular=0,normal=0,slide=0,spin=0,energy=0,resolved=0
  for(const powered of [false,true])for(const hinged of [false,true])for(const n of axes){
   const w=new World({gravity:zero()}),x:V=[.32,-.02,.105]
   const a=w.add({id:'body',mass:6,shape:box(.45,.24,.69),p:[-.03,.1,.2],q:expQ(Y,.62)})
   const b=w.add({id:'axle',mass:.83,shape:box(.24,.18,.08),p:[.32,-.07,.162],q:expQ(X,.3)})
   if(powered){a.v=[1,-3,2];b.v=[1.25,-2,1];b.angularImpulse([-.1,.01,.058])}
   const free=unit([.16,1,-.15]),axis=hinged?unit([.36,-.11,1]):undefined
   const d=()=>sub(b.velocityAt(x),a.velocityAt(x)),f=()=>sub(b.w,a.w)
   const v0=d(),w0=f(),j=new PairBlock(a,b,x,x).impact(free,axis)
   b.impulse(n,plus(x,Z,.08))
   const before=w.diagnostics(),v=b.v,l=b.L
   j.solve()
   const after=w.diagnostics()
   const impulse=scale(sub(b.v,v),b.mass),couple=sub(sub(b.L,l),cross(sub(x,b.p),impulse))
   slide=Math.max(slide,Math.abs(dot(free,impulse)))
   if(axis)spin=Math.max(spin,Math.abs(dot(axis,couple)))
   const dv=sub(d(),v0),dw=sub(f(),w0)
   normal=Math.max(normal,norm(cross(free,dv)),axis?norm(cross(axis,dw)):norm(dw))
   momentum=Math.max(momentum,norm(sub(before.linear,after.linear)))
   angular=Math.max(angular,norm(sub(before.angular,after.angular)))
   if(!powered)energy=Math.max(energy,after.kinetic-before.kinetic)
   resolved=Math.max(resolved,norm(impulse))
  }
  assert(resolved>.1)
  check('轴向约束冲量',slide,5e-13,'N s')
  check('轮轴约束力矩冲量',spin,5e-13,'N m s')
  check('非自由方向的速度变化',normal,5e-12)
  check('动量变化',momentum,1e-13,'kg m/s')
  check('角动量变化',angular,1e-13,'kg m²/s')
  check('静止机构额外获得动能',energy,1e-13,'J')
  return {cases:12,maxImpulse_Ns:resolved}
 })
}
function runTest(){
 experiment(5,'R-620 · 实际外场装配、四个独立转向节与标杆撞击',check=>{
  const r=rig({target:2.3,steer:18,course:0}),b=r.world
  const parts=Object.values(r.models).flatMap(m=>m.parts)
  const mass=sum(parts.map(p=>p.props.mass))
  const moving=b.bodies.filter(u=>u.invMass)
  check('装配到刚体质量差',Math.abs(mass-sum(moving.map(x=>x.mass))),1e-10,'kg')
  check('独立转向节数量差',Math.abs(4-r.bearings.length),0)
  assert(parts.length>=1000&&moving.length===10)
  const h=1/vehicle.hz
  let angle=0,drift=0,revs=0,first:typeof b.events[number]|undefined
  for(let i=0;i<2*vehicle.hz;i++){
   r.before(h);b.step(h,r.currentSteps);r.after()
   for(const u of r.bearings){
    drift=Math.max(drift,u.error)
    angle=Math.max(angle,norm(sub(rotate(u.a.q,Z),rotate(u.b.q,Z))))
   }
   revs+=r.guides[0].spin*h/(2*Math.PI)
   first??=b.events.find(e=>e.a==='survey'||e.b==='survey')
   if(first&&b.time>first.time+.06)break
  }
  assert(first&&first.jn>0&&revs>2)
  check('轮毂轴承最大漂移',drift*1000,.06,'mm')
  check('轴线最大弦长差',angle,.003)
  check('碰撞部件标签不符',+!(first.tagA+first.tagB).includes('测线标杆'),0)
  check('未加密瞬时碰撞',+(r.peakHz<3840),0)
  const {residual,driveWork}=r.read()
  check('碰杆后能量账差额 / (100 J + 驱动功)',Math.abs(residual)/(100+driveWork),.025)
  return {mass_kg:mass,designParts:parts.length,moving:moving.length,revs,first,remaining_J:residual}
 })
 experiment(5,'沙丘试跑 · 分支一致性、能量账、循迹与制动',check=>{
  const a=new Lab(vehicle,inputs()),ref=new Lab(vehicle,inputs())
  ref.w.broad.clearSweep=undefined;ref.w.options.fastMixed=false
  let maxLane=0,ratio=0,count=0,velocity=0
  for(let i=0;i<3*vehicle.hz;i++){
   a.step()
   if(i<60){
    ref.step()
    assert.deepEqual(ref.frame(),a.frame())
    count++
   }
   const z=a.read()
   maxLane=Math.max(maxLane,Math.abs(z.lane))
   ratio=Math.max(ratio,Math.abs(z.residual)/(100+z.driveWork))
   if(i===Math.floor(2.2*vehicle.hz)){velocity=z.vx;a.act('stop',1)}
  }
  const z=a.read()
  check('最大横向偏差',maxLane,.5,'m')
  check('能量账差额 / (100 J + 驱动功)',ratio,.025)
  check('制动未降低车速',+(velocity<3||z.vx>=velocity||z.brakeWork<=0),0)
  check('压密未发生或越界',+(z.rut<=0||z.rut>65||z.soilWork<=0),0)
  return {exactFrames:count,peakLane_m:maxLane,velocity_mps:velocity,afterBrake_mps:z.vx,brakeWork_J:z.brakeWork,
   peakRut_mm:z.rut,remaining_J:z.residual,compressed_L:z.compaction}
 })
}
function benchTest(){
 experiment(5,'CMU 单轮台架 · 校准隔离、单位与独立误差计算',check=>{
  const out=evaluate(),fit=out.pairs.filter(p=>p.sample.fit),hold=out.pairs.filter(p=>!p.sample.fit)
  assert.throws(()=>calibrate([...fit.slice(1),hold[0]].map(p=>p.sample)))
  assert.equal(new Set(out.pairs.map(p=>p.sample.id)).size,378)
  assert.equal(hold.length,369)
  assert.equal(fit.length,9)
  assert(hold.every(x=>!out.fit.includes(x.sample.id)))
  assert.equal(hold.filter(x=>x.sample.wheel==='grouser').length,189)
  const measured=hold[0].sample,noLabels={...measured,h:1.234,fx:-56,fz:7}
  assert.deepEqual(bench(noLabels,out.estimated),hold[0].estimated)
  check('轮载平衡求根残差',Math.max(...out.pairs.map(p=>Math.abs(p.estimated.normal-p.sample.N))),1e-10,'N')
  check('原协议滑移率偏差',Math.max(...out.pairs.map(({sample:s})=>Math.abs(s.slip-(s.rim-.010)/Math.max(s.rim,.010)))),1e-12)
  check('不可读误差项',+!out.groups.every(g=>Number.isFinite(g.estimated.depth_mm.rmse+g.prior.inPlane_normalized.mae)),0)
  return {note:'通过仅表示数据处理与求解检查通过。大侧滑与深陷下实测误差显著。',...out,pairs:undefined}
 })
}
export function testSand(){
 bedTest();contactTest();cullingTest();replayTest();shockTest();runTest();benchTest()
}
