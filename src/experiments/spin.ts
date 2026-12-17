import {World} from '../dynamics/world.ts'
import {Rotor,motor920,windingCurrent} from '../dynamics/power.ts'
import {buildSpin,rotorLabel,bladeLabel,mountLabel,tubeName} from '../models/spin.ts'
import {Y,Z,zero,sub,add,mul,expQ,clamp,type V} from '../math/linear.ts'
import {inner} from '../math/sparse.ts'
import {VibrationPickup} from '../sensors/vibration.ts'
import {propeller,radToRPM} from '../aero/propeller.ts'
import {thermalStep} from '../thermal/lumped.ts'
import {type Values,param,channel,type Experiment,type Rig} from './lab.ts'
import {scalar,type Grid} from './fields.ts'

const ke=radToRPM/motor920.kv
const rings=14,sides=20,index=(i:number,j:number)=>i*(sides+1)+j,count=index(rings+1,0)
const faces:number[]=[],uv:number[]=[]
for(let i=0;i<=rings;i++)for(let j=0;j<=sides;j++){
 uv.push(5*i/rings,j/sides)
 if(i<rings&&j<sides){
  const a=index(i,j),b=index(i+1,j)
  faces.push(a,a+1,b,b,a+1,b+1)
 }
}
const grid:Grid={type:'surface',owner:'stand',count,faces,skin:{part:tubeName,uv,clampLength:.03},
 scalars:[scalar('stress','管壁弯曲应力','MPa',1e-6,undefined,true),scalar('strain','管壁轴向应变','με',1e6,undefined,true),
  scalar('bend','弯曲位移','mm',1e3),scalar('acceleration','横向加速度','m/s²',1,undefined,true)]}

export class SpinBench{
 design:ReturnType<typeof buildSpin>
 shaft:Rotor;pickup:VibrationPickup;rig:Rig;params:Values
 steps:number;target=0;thrust=0;shaftTorque=0;drag=0;electric=0;relative=0
 cutoff=false;unbalance=0;signal=0;maxSlope=0;peak=0;maxStress=0
 constructor(p:Values,h:number){
  const L=p.length*.001
  const a=this.design=buildSpin(L,p.offset*1e-6,p.modulus*1e9,p.damping/100,p.modes)
  const s=a.solver
  this.params=p
  const rotor=this.shaft=new Rotor(s.spec.inertia)
  rotor.temperature=p.ambient
  this.steps=Math.max(1,Math.ceil(h*p.internal-1e-9))
  this.pickup=new VibrationPickup(this.steps/h,1000,p.filter,p.range,p.noise)
  this.pickup.sample(0)
  const world=new World({gravity:zero()}),primary=world.add({id:'stand',mass:0,colliders:[],p:[...a.model.props.center]})
  this.rig={world,primary,grid,visuals:[{id:'stand',label:'电机与悬臂台架',color:0x30353e}],assemblies:{stand:a.model},
   before:t=>{for(let j=0;j<this.steps;j++)this.step(t/this.steps);this.pickup.sample(s.time)},
   read:()=>this.values(),field:()=>this.field(),extra:()=>this.extra(),
   motion:(_,e)=>{
    const q=mul(expQ(Z,e.pitch),expQ(Y,-e.slope))
    const end={q,pivot:a.tip,offset:[0,e.y,e.z] as V}
    const spin={...end,q:mul(expQ(Z,e.pitch),expQ(Y,e.angle))}
    const m:ReturnType<NonNullable<Rig['motion']>>={[mountLabel]:end,[rotorLabel]:spin,[bladeLabel]:spin}
    a.deflecting.forEach(({x,name},j)=>{
     m[name]={q:mul(expQ(Z,e['pitch'+j]),expQ(Y,-e['slope'+j])),pivot:add(a.root,[x,0,0]),
      offset:[0,e['y'+j],e['z'+j]]}
    })
    return m
   },command:(_,arg)=>{this.cutoff=!!arg}}
 }
 step(h:number){
  const {design:a,params:p,shaft:rotor}=this,s=a.solver
  // Only the speed reference is ramped. All motion follows from torque.
  this.target=clamp(this.target+clamp(p.rpm-this.target,-p.rate*h,p.rate*h),0,6500)
  rotor.omega=Math.max(0,s.relative)
  const drive=rotor.drive(this.cutoff?0:this.target,p.rho)
  const current=windingCurrent(drive,p.voltage)
  rotor.current=current
  const dragIdle=motor920.idle*clamp(s.relative/110,-1,1)
  const torque=this.shaftTorque=ke*(current-dragIdle)
  const lift=propeller(Math.max(s.omega,0),p.rho,inner(s.tip,s.y.v),a.origin[1]+s.bendY)
  const Q=this.drag=lift.torque
  this.thrust=lift.thrust
  const motorLoss=current*current*drive.resistance+ke*dragIdle*s.relative
  this.electric=(drive.emf+current*drive.resistance)*current/.97
  rotor.temperature=thermalStep(rotor.temperature,p.ambient,motorLoss,24,.65+.035*lift.induced,h)
  s.step(h,{shaft:torque,drag:Q,thrust:this.thrust})
  this.relative=s.relative
  this.unbalance=-s.spec.eccentricity*(Math.sin(s.angle)*s.omega**2-Math.cos(s.angle)*s.alpha)
  // Nominal pickup center is 5 mm inboard, 15 mm to the +Z side.
  const yawRate=inner(s.slope,s.z.v)
  this.signal=s.tipA-.005*inner(s.slope,s.z.a)-.015*yawRate*yawRate
  this.pickup.filter(this.signal)
  this.maxSlope=Math.max(this.maxSlope,Math.hypot(inner(s.slope,s.y.q),inner(s.slope,s.z.q)))
  this.peak=Math.max(this.peak,Math.abs(s.bendZ))
  this.maxStress=Math.max(this.maxStress,s.fiberStress)
 }
 values(){
  const s=this.design.solver,p=this.pickup
  return {rpm:s.omega*radToRPM,rateHz:s.omega/(2*Math.PI),relativeRPM:s.relative*radToRPM,target:this.target,modeHz:s.fundamental,
   secondHz:s.modes[1]?.hz??0,ratio:s.omega/(2*Math.PI*s.fundamental),tipY:s.bendY*1e3,tipZ:s.bendZ*1e3,amplitude:this.peak*1e3,
   az:s.tipA,signal:this.signal,filtered:p.filtered,measured:p.value,sample:Number(p.valid),clips:p.clipped,signalAge:p.age,
   samples:p.count,spectrum:p.count>=2048?p.peakHz:-1,rms:p.count>=2048?p.rms:-1,centroid:p.count>=2048?p.centroid:-1,volts:this.params.voltage,stress:s.fiberStress*1e-6,maxStress:this.maxStress*1e-6,
   slopeMax:this.maxSlope,invalid:Number(this.maxSlope>.08||this.peak>.05*s.beam.L),
   imbalance:this.unbalance,thrust:this.thrust,current:this.shaft.current,temperature:this.shaft.temperature,
   electrical:this.electric,driveTorque:this.shaftTorque,dragTorque:this.drag,kineticElastic:s.energy(),
   motorWork:s.motorWork,fluidWork:s.airWork,loss:s.dampingLoss,balance:s.residual,spinResidual:s.spinResidual,cutoff:Number(this.cutoff)}
 }
 extra(){
  const {solver:s,deflecting}=this.design
  const d:Values={angle:s.angle,y:s.bendY,z:s.bendZ,pitch:inner(s.slope,s.y.q),slope:inner(s.slope,s.z.q)}
  const y=s.expanded(s.y),z=s.expanded(s.z)
  deflecting.forEach(({x},j)=>{
   const y0=s.beam.section(y,x),z0=s.beam.section(z,x)
   d['y'+j]=y0.u;d['z'+j]=z0.u;d['pitch'+j]=y0.slope;d['slope'+j]=z0.slope
  })
  return d
 }
 field(){
  const {solver:s,model,root}=this.design,b=s.beam
  const uy=s.expanded(s.y),uz=s.expanded(s.z),az=s.expanded(s.z,'a')
  const x=new Float32Array(3*count),scalar=()=>new Float32Array(count)
  const stress=scalar(),strain=scalar(),bend=scalar(),acceleration=scalar()
  const base=sub(root,model.props.center),{fiber:r,E}=s.spec.section
  for(let i=0;i<=rings;i++){
   const xi=b.L*i/rings,y=b.section(uy,xi),z=b.section(uz,xi),a=b.section(az,xi).u
   for(let j=0;j<=sides;j++){
    const angle=2*Math.PI*j/sides,k=index(i,j),p=r*Math.cos(angle),q=r*Math.sin(angle)
    // Linear Bernoulli section rotation, no display magnification.
    const axial=-p*y.slope-q*z.slope
    x[3*k]=base[0]+xi+axial;x[3*k+1]=base[1]+p+y.u;x[3*k+2]=base[2]+q+z.u
    const eps=-p*y.curvature-q*z.curvature
    strain[k]=eps;stress[k]=E*eps;bend[k]=Math.hypot(axial,y.u,z.u);acceleration[k]=a
   }
  }
  return {x,scalars:{stress,strain,bend,acceleration}}
 }
}
export const spin:Experiment={
 id:'spin',category:'四旋翼飞行',name:'转子共振',description:'Q-470  /  延长臂台架 · 转子与弯曲耦合',
 stage:8,hz:1000,rates:[1000,2000],duration:8,
 inputs:[param('rpm','目标转速','rpm',5100,0,6500,10,true),param('offset','不平衡量','g·mm',4,0,36,.1),
  param('length','夹具外臂长','mm',250,145,310,1),param('rate','设定值斜率','rpm/s',2700,600,30000,100,true),
  param('damping','模态阻尼比','%',2,.5,8,.1),param('modulus','轴向有效模量','GPa',65,38,110,1),
  param('voltage','直流电源','V',14.8,7,17,.1,true),param('ambient','环境温度','°C',24,-10,40,1,true),param('rho','空气密度','kg/m³',1.225,.8,1.5,.005,true),
  param('range','仪表量程','g',100,2,250,1),param('filter','低通截止频率','Hz',310,40,470,5),param('noise','测量噪声','m/s²',.1,0,4,.01),
  param('modes','每向振型数','阶',3,1,4,1),
  param('internal','机械积分频率','Hz',16000,8000,32000,8000)],
 channels:[channel('rpm','转子转速','rpm',0),channel('tipZ','端部横向位移','mm',4),channel('modeHz','一阶频率','Hz',2),channel('rms','带内有效值','m/s²',2),channel('spectrum','测量主峰','Hz',2),
  channel('target','调速指令','rpm',0),channel('rateHz','转频','Hz',3),channel('ratio','转频比','',4),channel('thrust','轴向推力','N'),
  channel('imbalance','不平衡横力','N'),channel('stress','根部峰值应力','MPa',2),channel('amplitude','最大横移','mm',4),channel('tipY','端部竖向位移','mm',4),
  channel('signal','测点真值','m/s²',2),channel('measured','加速度计','m/s²',2),channel('filtered','低通输出','m/s²',2),
  channel('samples','已采样','点',0),channel('clips','累计削顶','次',0),channel('centroid','谱质心','Hz',2),channel('current','绕组电流','A'),channel('electrical','直流功耗','W',1),channel('temperature','电机温度','°C',1),
  channel('motorWork','电机轴功','J',4),channel('fluidWork','气动作功','J',4),channel('loss','结构耗散','J',6),channel('kineticElastic','机械能','J',6),channel('balance','机械能残差','J',11)],
 commands:[{id:'cutoff',arg:1,name:'切断驱动'},{id:'cutoff',arg:0,name:'恢复驱动'}],
 camera:p=>{const L=p.length*.001,d=.34+L;return {eye:[.37*d,.128+.62*d,1.05*d],look:[.018,.14,0],span:d}},
 setup:(p,h)=>new SpinBench(p,h).rig
}
