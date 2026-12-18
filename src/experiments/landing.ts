import {add,sub,rotate,unrotate,identity,scale,unit,norm,cross,dot,logQ,mul,conj,Y,expQ,fromTo,type V,type Q} from '../math/linear.ts'
import {box,sphere,collider} from '../geometry/shapes.ts'
import {bodyFromAssembly,type AssemblyModel} from '../geometry/assembly.ts'
import {armGroups} from '../models/quad.ts'
import type {Body} from '../dynamics/body.ts'
import {DuctileJoint,aluminumFlexure} from '../damage/hinge.ts'
import {systemState,releaseError} from '../dynamics/system.ts'
import {GroundPad} from '../constraints/pad.ts'
import {drag} from '../aero/propeller.ts'
import {scalar} from './fields.ts'
import {FlightSystem,air} from './flight.ts'
import {param,gravity,channel,type Values,type Visual,type Experiment,type Rig} from './lab.ts'

type Member={model:AssemblyModel;b:Body;j:DuctileJoint}
type Strut=Member&{pad:GroundPad;name:string}
const RAD=180/Math.PI

/** Nine bodies, eight recoverable/plastic root connections. No component is spawned at failure. */
export class LandingTest{
 s:FlightSystem;arms:Member[]=[];legs:Strut[]=[];members:Member[]=[]
 models:Record<string,AssemblyModel>={};visuals:Visual[]=[];dt:number;multiplier:number
 peak=0;first=-1;firstSpeed=0;breakTime=-1;lastSpeed=0;initialEnergy=0;initialMass=0;wallHits=0;contactWork=0;externalWork=0;peakTime=-1;release={mass:0,linear:0,angular:0,kinetic:0}
 applied:{b:Body;p:V;q:Q;F:V;torque:V}[]=[]
 constructor(p:Values,dt:number){
  this.dt=dt
  this.multiplier=Math.max(1,Math.ceil(dt*p.rate-1e-10))
  const s=this.s=new FlightSystem(p,'drop'),w=s.world,design=s.design
  w.options.midpointConstraints=true;w.options.iterations=p.iter;w.options.slop=1e-5
  const q=s.primary.q,origin=s.primary.world(scale(design.model.props.center,-1))
  this.initialMass=s.primary.mass
  const moving=[...design.feet.map(f=>f.group),...[0,1,2,3].flatMap(armGroups)]
  w.remove(s.primary)
  this.visuals.push({id:'floor',label:'刚性地面',style:'ground',color:0})
  const addBody=(id:string,label:string,model:AssemblyModel)=>{
   const b=w.add({...bodyFromAssembly(model,id,origin,q),v:[p.lateral,-p.v0,0],surface:{restitution:.08,staticFriction:.5,friction:.35},ccd:false})
   this.models[id]=model;this.visuals.push({id,label,color:0xccd0d4});return b
  }
  const base=design.assembly.build(c=>!moving.includes(c.group))
  const core=s.primary=addBody('quad','机身与电池',base)
  s.baseGoal=[core.p[0],p.altitude,core.p[2]]
  const flexure=p.tab*.001,width=.014,lever=.003
  const armFuse=aluminumFlexure(width*flexure**3/12,flexure/2,width*flexure,lever,lever,.035)
  design.rotors.forEach((geo,i)=>{
   const groups=armGroups(i),model=design.assembly.build(c=>groups.includes(c.group))
   const tube=model.colliders[0],len=design.R-.101
   // Trim only the overlap inside the central carrier. Keep the same shape upon release.
   tube.shape=box(.017,len,.017);tube.offset=sub(scale(geo.axis,design.R-len/2),model.props.center)
   const b=addBody('boom'+i,'机臂总成 '+(i+1),model),axis=unit(cross(geo.axis,Y))
   const j=new DuctileJoint(core,b,add(origin,rotate(q,geo.root)),rotate(q,axis),armFuse)
   this.arms.push({model,b,j})
  })
  design.feet.forEach(({group,p:foot,anchor,tag},i)=>{
   const model=design.assembly.build(c=>c.group===group),d=sub(foot,anchor)
   const length=norm(d),dir=unit(d),axis=unit(cross([d[0],0,d[2]],Y))
   const r=.0045,inner=.00375
   const law=aluminumFlexure(Math.PI*(r**4-inner**4)/4,r,Math.PI*(r*r-inner*inner),length/3,p.hinge*.001,.011)
   // Contact pressure acts on the pad itself. The smaller hard core stops extreme bottoming.
   model.colliders[0].shape=sphere(.001)
   model.colliders.push(collider(box(2*r,length-.034,2*r),sub(add(anchor,scale(dir,.5*length+.001)),model.props.center),group+' · 支柱',fromTo(Y,dir)))
   const b=addBody('strut'+i,group,model)
   const j=new DuctileJoint(core,b,add(origin,rotate(q,anchor)),rotate(q,axis),law)
   const pad=new GroundPad(b,add(origin,rotate(q,foot)),.009,Math.PI*.011**2,p.padE*1e6,p.padD,p.mu)
   this.legs.push({model,b,j,pad,name:tag})
  })
  this.members=[...this.arms,...this.legs]
  for(const m of this.members){
   w.disablePair(core,m.b)
   w.constraints.push(m.j)
  }
  w.constraints.push(...this.legs.map(l=>l.pad))
  s.mount=i=>{
   const {b,model}=this.arms[i]
   const point=b.world(sub(design.rotors[i].pivot,model.props.center))
   return {body:b,point,axis:rotate(b.q,Y)}
  }
  this.initialEnergy=w.diagnostics().total
  w.afterSubstep=(_,t)=>this.record(t)
 }
 before(h:number){
  const s=this.s
  s.step(h)
  for(const {b,j} of this.members){
   if(j.result.failed)b.applyForce(drag(sub(b.v,[s.wind,0,0]),s.params.rho,b.id.startsWith('boom')?.007:.0013))
  }
  this.applied=s.world.bodies.filter(b=>b.mass).map(b=>({b,p:b.p,q:b.q,F:b.force,torque:b.torque}))
 }
 record(t:number){
  const s=this.s,w=s.world
  const force=this.legs.reduce((sum,l)=>sum+l.pad.normal,0)
  if(force>this.peak){this.peak=force;this.peakTime=t}
  const times=this.legs.filter(l=>l.pad.first>=0).map(l=>l.pad.first)
  if(this.first<0&&(times.length||w.events.length)){
   this.first=times.length?Math.min(...times):w.events[0].time;this.firstSpeed=this.lastSpeed
  }
  this.lastSpeed=-s.primary.v[1]
  for(const {j,b} of this.members)if(j.result.failed&&w.constraints.includes(j)){
   const before=systemState(w.bodies)
   w.constraints.splice(w.constraints.indexOf(j),1)
   w.disabled.delete(s.primary.id+'|'+b.id)
   const delta=releaseError(before,systemState(w.bodies))
   for(const key of Object.keys(delta) as (keyof typeof delta)[])this.release[key]=Math.max(this.release[key],delta[key])
   if(this.breakTime<0||j.failedAt<this.breakTime)this.breakTime=j.failedAt
  }
  this.arms.forEach(({j},i)=>s.arms[i].detached=j.result.failed)
 }
 after(){
  const s=this.s
  s.after()
  this.wallHits+=s.world.events.filter(e=>e.impact).length
  this.contactWork+=s.world.events.reduce((sum,e)=>sum+e.work,0)
  for(const {b,p,q,F,torque} of this.applied)this.externalWork+=dot(F,sub(b.p,p))+dot(torque,logQ(mul(b.q,conj(q))))
 }
 get mass(){return this.members.reduce((sum,m)=>sum+(m.j.result.failed?0:m.b.mass),this.s.primary.mass)}
 coupled(){
  const bodies=[this.s.primary,...this.members.filter(m=>!m.j.result.failed).map(m=>m.b)]
  return systemState(bodies)
 }
 read(){
  const s=this.s,d=this.coupled(),v=s.values()
  const z:Values={...v,mass:d.mass,connectedY:d.center[1],support:Math.min(...this.legs.map(({pad})=>pad.b.world(pad.local)[1]-.009)),
   force:this.legs.reduce((sum,l)=>sum+l.pad.normal,0),peak:this.peak,first:this.first,firstSpeed:this.firstSpeed,
   timeBreak:this.breakTime,fractures:this.members.filter(m=>m.j.result.failed).length,armsLost:this.arms.filter(m=>m.j.result.failed).length,
   armSet:RAD*Math.max(...this.arms.map(m=>Math.abs(m.j.state.permanent))),legSet:RAD*Math.max(...this.legs.map(m=>Math.abs(m.j.state.permanent))),
   peakStress:Math.max(...this.members.map(m=>m.j.peakStress))*1e-6,
   stored:this.members.reduce((sum,m)=>sum+m.j.result.energy,0)+this.legs.reduce((sum,l)=>sum+l.pad.stored,0),
   plasticWork:this.members.reduce((sum,m)=>sum+m.j.state.plasticDissipation,0),
   fractureWork:this.members.reduce((sum,m)=>sum+m.j.state.crackDissipation,0),
   dampingWork:this.members.reduce((sum,m)=>sum+m.j.dampingLoss,0)+this.legs.reduce((sum,l)=>sum+l.pad.viscous+l.pad.sliding,0),
   compression:Math.max(...this.legs.map(l=>l.pad.indentation))*1000,maxCompression:Math.max(...this.legs.map(l=>l.pad.maximum))*1000,
   remaining:100*this.arms.reduce((sum,m)=>sum+m.j.result.capacity,0)/this.arms.reduce((sum,m)=>sum+m.j.law.ultimateMoment,0),
   maxJointGap:Math.max(...this.members.map(m=>m.j.peakError))*1000,hardImpacts:this.wallHits,contactWork:this.contactWork,
   substeps:this.multiplier,peakTime:this.peakTime,externalWork:this.externalWork,
   releaseMassError:this.release.mass,releaseMomentumError:this.release.linear,releaseAngularError:this.release.angular,releaseKineticError:this.release.kinetic}
  z.energyResidual=s.world.diagnostics().total+z.stored+z.plasticWork+z.fractureWork+z.dampingWork-this.externalWork-this.contactWork-this.initialEnergy
  d.inertia.forEach((n,i)=>z['connectedI'+i]=n)
  d.center.forEach((n,i)=>z['connectedP'+i]=n)
  for(const m of this.members){
   const prefix=m.b.id+'_'
   z[prefix+'angle']=m.j.angle();z[prefix+'permanent']=m.j.state.permanent;z[prefix+'damage']=m.j.result.damage
   z[prefix+'stress']=m.j.result.stress;z[prefix+'stiffness']=m.j.result.stiffness;z[prefix+'capacity']=m.j.result.capacity
   z[prefix+'breakTime']=m.j.failedAt
  }
  this.legs.forEach(({pad},i)=>{
   z['pressure'+i]=pad.pressure;z['normal'+i]=pad.normal;z['peak'+i]=pad.peak;z['indent'+i]=pad.indentation
  })
  return z
 }
 rig():Rig{
  const s=this.s
  return {world:s.world,primary:s.primary,visuals:this.visuals,assemblies:this.models,substeps:this.multiplier,
   shafts:s.design.rotors.map((r,i)=>({hand:r.hand,rpm:'rpm'+i,angle:'spin'+i})),
   grid:{type:'probes',count:12,radius:.011,scalars:[scalar('damage','连接损伤','',1,[0,1]),scalar('stress','连接弯曲应力','MPa',1e-6,[-310,310],true),
    scalar('set','连接残余转角','°',RAD,[-.35,.35],true),scalar('pressure','脚垫平均压力','MPa',1e-6)]},
   field:()=>{
    const nodes=this.members.map(m=>m.j.anchors()[0]).concat(this.legs.map(m=>m.b.world(m.pad.local)))
    const joints=(f:(m:Member)=>number)=>Float64Array.from([...this.members.map(f),0,0,0,0])
    return {x:Float64Array.from(nodes.flat()),scalars:{
     damage:joints(m=>m.j.result.damage),stress:joints(m=>m.j.result.stress),set:joints(m=>m.j.state.permanent),
     pressure:Float64Array.from([...Array(8).fill(0),...this.legs.map(l=>l.pad.pressure)])}}
   },
   impulseWork:value=>this.externalWork+=value,
   before:h=>this.before(h),after:()=>this.after(),command:(id,arg)=>s.command(id,arg),
   read:()=>this.read(),
   extra:()=>{
    const out:Values={}
    this.arms.forEach((_,i)=>out['spin'+i]=s.design.rotors[i].hand*s.rotors[i].angle)
    this.legs.forEach(({b,pad},i)=>{
     const d=Math.min(.016,pad.indentation)
     const v=unrotate(b.q,[0,d*.5,0])
     out['pad'+i]=d
     v.forEach((x,j)=>out['d'+i+j]=x)
    })
    return out
   },
   motion:(id,e)=>{
    const out:ReturnType<NonNullable<Rig['motion']>>={}
    if(id.startsWith('boom')){
     const i=Number(id.slice(4)),groups=armGroups(i)
     out[groups[2]]=out[groups[3]]={pivot:s.design.rotors[i].pivot,q:expQ(Y,e['spin'+i])}
    }
    if(id.startsWith('strut')){
     const i=Number(id.slice(5)),offset=[0,1,2].map(j=>e['d'+i+j]) as V
     out[this.legs[i].name]={q:identity(),pivot:s.design.feet[i].p,offset,stretch:[1,1-e['pad'+i]/.018,1]}
    }
    return out
   }}
 }
}
export const landing:Experiment={
 id:'landing',stage:4,category:'结构与失效',name:'四旋翼硬着陆',description:'Q-470 · 8 处弹塑性连接 · 可压缩脚垫 · 断后动力学',duration:3,hz:480,
 inputs:[param('height','起落架净高度','m',.35,0,3,.01),param('v0','初始下沉速度','m/s',0,0,6,.1),param('tilt','初始倾角','°',6,-45,45,1),param('lateral','初始横速','m/s',0,-3,3,.1),
  param('mu','脚垫摩擦系数','',.18,0,1,.01),param('padE','脚垫等效模量','MPa',4,1,12,.1),param('padD','接触阻尼','s/m',.24,0,.6,.01),
  param('tab','机臂安装片厚','mm',2.2,1.2,4,.1),param('hinge','支柱塑性区长','mm',9,4,20,.5),
  param('altitude','离地目标高度','m',.55,.2,2,.01,true),param('wind','侧风速度','m/s',0,-8,8,.2,true),
  param('rate','内部频率下限','Hz',2400,1920,19200,480),param('iter','约束迭代','',12,6,64,1),air,gravity],
 channels:[channel('force','脚垫总法向力','N',2),channel('peak','子步峰值','N',2),channel('first','首次触地','s',6),channel('firstSpeed','触地前下沉速率','m/s'),channel('y','机身高度','m'),channel('tilt','机身倾角','°',2),channel('peakStress','峰值弯曲应力','MPa',2),channel('compression','最大当前压缩','mm'),channel('legSet','支柱残余转角','°'),channel('armSet','机臂残余转角','°'),channel('fractures','断开连接数','',0),channel('armsLost','脱落机臂数','',0),channel('mass','连接总质量','kg',4),channel('remaining','机臂剩余承矩比','%',2),channel('plasticWork','塑性功','J',4),channel('fractureWork','开裂耗能','J',4),channel('dampingWork','阻尼与摩擦耗能','J',4),channel('rpm','平均桨速','rpm',0),channel('lift','机身连接桨推力','N'),channel('maxJointGap','最大约束偏差','mm',4),channel('contactWork','刚性接触做功','J',4),channel('energyResidual','能量账差额','J',5)],
 commands:[{id:'restart',name:'尝试起飞',arg:1},{id:'stop',name:'切断动力',arg:1}],
 camera:p=>{const scale=Math.max(1,p.height+.8);return {eye:[1.02*scale,.69*scale,.41*scale],look:[0,.16+p.height*.45,0],span:1.15*scale}},
 setup:(p,h)=>new LandingTest(p,h).rig()
}
