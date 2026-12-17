import {World} from '../dynamics/world.ts'
import {BranchedBeam,BranchMotion,steelRig} from '../fem/branch.ts'
import {X,Z,mul,add,sub,zero,expQ,type V} from '../math/linear.ts'
import {inner} from '../math/sparse.ts'
import {buildAbsorber,arms,twinNames,trunkName,rigNames,thicknessGap} from '../models/absorber.ts'
import {type Values,type Rig,type Experiment,param,channel} from './lab.ts'
import {scalar,type Grid} from './fields.ts'
type Span={part:string;name:'side'|'trunk';x0:V;sign:number;beam:BranchedBeam['main'];start:number}
function surfaces(b:BranchedBeam,a:ReturnType<typeof buildAbsorber>){
 const panels:NonNullable<Grid['panels']>=[],faces:number[]=[],spans:Span[]=[]
 let count=0
 const center=a.model.props.center
 const add=(part:string,name:Span['name'],x0:V,sign:number,beam:Span['beam'])=>{
  const start=faces.length
  spans.push({part,name,x0:sub(x0,center),sign,beam,start:count})
  const quad=(a:number,b:number,c:number,d:number)=>faces.push(a,b,c,a,c,d)
  quad(count,count+3,count+2,count+1)
  for(let i=0;i<beam.n;i++){
   for(let j=0;j<4;j++){
    const a=count+j,b=count+(j+1)%4
    quad(a,b,b+4,a+4)
   }
   count+=4
  }
  quad(count,count+1,count+2,count+3)
  count+=4
  panels.push({part,start,count:faces.length-start})
 }
 add(trunkName,'trunk',a.root,1,b.main)
 if(b.pair)for(const k of [-1,1])add(arms[(k+1)/2],'side',a.joint,k,b.pair)
 const grid:Grid={type:'surface',owner:'fixture',panels,faces,count,
  scalars:[scalar('stress','弯曲正应力','MPa',1e-6,undefined,true),scalar('strain','纤维应变','με',1e6,undefined,true),
   scalar('dynamic','动态挠度','mm',1e3,undefined,true),scalar('displacement','总挠度','mm',1e3,undefined,true),
   scalar('firstMode','第一振型 · 归一化','',1,[-1,1],true),scalar('secondMode','第二振型 · 归一化','',1,[-1,1],true)]}
 return {spans,grid}
}
const active=(p:Values)=>!!p.twin
export class AbsorberBench{
 rig:Rig;body:ReturnType<typeof buildAbsorber>;structure:BranchedBeam;dyn:BranchMotion;views:ReturnType<typeof surfaces>
 params:Values
 modes:ReturnType<BranchedBeam['modes']>;staticShapes:Float32Array[]
 h:number;substeps:number;phase=0;time=0;tap=0;peak=0;slope=0;loaded=true
 constructor(p:Values,dt:number){
  this.params=p
  const spec=steelRig(!!p.twin,p.modulus*1e9,p.mesh)
  spec.primary.mass=p.payload
  if(spec.twin){
   spec.junction=spec.primary.length-p.inset*.001
   spec.twin.mass=p.weight;spec.twin.mount=p.arm*.001
   if(p.stiffness>0)spec.mountK=p.stiffness*1000
  }
  const b=this.structure=new BranchedBeam(spec)
  const a=this.body=buildAbsorber(spec)
  this.substeps=Math.max(1,Math.ceil(1920*dt-1e-8));this.h=dt/this.substeps
  const dyn=this.dyn=new BranchMotion(b,this.h,p.damping*.01,p.pull)
  this.peak=Math.abs(dyn.displacement)
  const view=this.views=surfaces(b,a)
  this.modes=b.modes(2)
  this.staticShapes=this.modes.map(mode=>{
   const x=b.expand(mode.shape),samples=new Float32Array(view.grid.count)
   for(const s of view.spans)for(let i=0;i<=s.beam.n;i++)samples.fill(x[s.name][2*i],s.start+4*i,s.start+4*i+4)
   const r=Math.max(...samples.map(Math.abs))*(Math.sign(mode.shape[b.hub])||1)
   return samples.map(v=>v/r)
  })
  const world=new World({gravity:zero()})
  const primary=world.add({id:'fixture',mass:0,colliders:[],p:[...a.model.props.center]})
  this.rig={world,primary,visuals:[{id:'fixture',label:'悬臂与吸振器台架',color:0x354357}],assemblies:{fixture:a.model},
   grid:view.grid,field:()=>this.field(),read:()=>this.values(),extra:()=>this.extra(),
   before:()=>{for(let i=0;i<this.substeps;i++)this.step()},
   command:(id,arg)=>{if(id==='tap')this.tap=.03;else if(id==='driver')this.loaded=!!arg},
   motion:(_,x)=>{
    const m:ReturnType<NonNullable<Rig['motion']>>={
     [rigNames.payload]:{pivot:a.tip,offset:[0,x.main,0],q:expQ(Z,x.rotation)}
    }
    if(spec.twin){
     const junction=add(a.root,[b.joint,0,0])
     m[rigNames.side]={pivot:junction,offset:[0,x.connection,0],q:expQ(Z,x.atJoint)}
     const height=.0055-x.slip
     if(height>0)m[rigNames.side+' · 弹性垫块']={pivot:junction,offset:[0,x.connection-x.slip/2,0],q:expQ(Z,x.atJoint),stretch:[1,height/.0055,1]}
     else m[rigNames.side+' · 弹性垫块']={pivot:junction,q:expQ(Z,x.atJoint),visible:false}
     for(const [i,end] of a.ends.entries())m[twinNames[i]]={pivot:end,offset:[thicknessGap*x.atJoint,x.end,0],q:mul(expQ(Z,x.atJoint),expQ(X,(1-2*i)*x.endSlope))}
    }
    return m
   }}
 }
 step(){
  const h=this.h,p=this.params
  this.phase=(this.phase+2*Math.PI*h*p.frequency)%(2*Math.PI)
  const pulse=this.tap>0?18*Math.sin(Math.PI*Math.max(0,this.tap-h)/.03):0
  this.tap=Math.max(0,this.tap-h)
  this.dyn.step(pulse+(this.loaded?p.amplitude*Math.sin(this.phase):0))
  this.time+=h
  this.peak=Math.max(this.peak,Math.abs(this.dyn.displacement))
  this.checkSlope()
 }
 checkSlope(){
  const u=this.dyn.linear.u,eq=this.dyn.equilibrium
  for(let i=1;i<this.structure.main.size-2;i+=2)this.slope=Math.max(Math.abs(u[i]+eq[i]),this.slope)
  for(const j of this.structure.side)if(j>=0&&j%2===1)this.slope=Math.max(Math.abs(u[j]+eq[j]),this.slope)
 }
 extra(){
  const b=this.structure,d=this.dyn,raw=d.total
  const {trunk,side}=b.expand(raw),a=b.main.section(trunk,b.joint)
  const end=b.pair?.section(side,this.params.arm*.001)
  return {main:raw[b.hub],rotation:raw[b.hub+1],connection:side[0]??0,atJoint:a.slope,
   slip:(side[0]??a.u)-a.u,end:end?.u??0,endSlope:end?.slope??0}
 }
 values(){
  const b=this.structure,d=this.dyn
  const meta=this.extra(),raw=d.total,{trunk,side}=b.expand(raw),f=d.linear
  const end=b.pair?.section(b.expand(f.u).side,this.params.arm*.001)
  const k=b.main.section(trunk,0).stress
  const l=b.pair?.section(side,0).stress
  return {dynamic:d.displacement*1e3,absorber:(end?.u??0)*1e3,peak:this.peak*1e3,
   sag:d.equilibrium[b.hub]*1e3,tip:meta.main*1e3,slip:1e3*meta.slip,root:k*1e-6,secondary:(l??0)*1e-6,
   force:d.force,f1:this.modes[0].hz,f2:this.modes[1].hz,
   speed:f.v[b.hub],accY:f.a[b.hub],stored:f.energy(),energyBalance:d.residual,loss:f.dissipation,excitation:f.work,
   translational:.5*inner(f.v,b.M.mul(f.v)),strainEnergy:.5*inner(f.u,b.K.mul(f.u)),
   connection:meta.connection,loadOn:Number(this.loaded),slopeMax:this.slope,invalid:Number(this.slope>.1||Math.abs(meta.slip)>.0055)}
 }
 field(){
  const {structure:b,dyn,views:{grid,spans},staticShapes}=this
  const total=b.expand(dyn.total),dynamic=b.expand(dyn.linear.u)
  const pitch=b.main.section(total.trunk,b.joint).slope
  const x=new Float32Array(grid.count*3),a=()=>new Float32Array(grid.count)
  const disp=a(),strain=a(),stress=a(),osc=a()
  for(const {name,beam,sign,start,x0} of spans){
   const s=beam.sections[0],width=s.area/(2*s.fiber)
   for(let i=0;i<=beam.n;i++){
    const xi=i*beam.h,section=beam.section(total[name],xi)
    for(let j=0;j<4;j++){
     const k=start+4*i+j
     const y=s.fiber*(j===0||j===3?1:-1),z=width*.5*(j<2?1:-1)
     const r=xi-y*section.slope
     x[3*k]=x0[0]+(name==='trunk'?r:-sign*z+pitch*(thicknessGap-y));x[3*k+1]=x0[1]+section.u+y+(name==='trunk'?0:-sign*z*pitch);x[3*k+2]=x0[2]+(name==='trunk'?z:sign*r)
     const eps=-section.curvature*y
     strain[k]=eps;stress[k]=s.E*eps;disp[k]=section.u;osc[k]=dynamic[name][i*2]
    }
   }
  }
  return {x,scalars:{stress,strain,dynamic:osc,displacement:disp,firstMode:staticShapes[0].slice(),secondMode:staticShapes[1].slice()}}
 }
}

export const absorber:Experiment={
 id:'absorber',stage:8,name:'双臂吸振',category:'结构与失效',description:'T-380  /  对称支臂 · 受迫振动与自由衰减',
 hz:240,rates:[240,480,960],duration:12,
 inputs:[param('twin','横向吸振器','',1,0,1,1),param('frequency','激励频率','Hz',8,.5,24,.05,true),
  param('amplitude','激励力幅值','N',.16,0,2,.01,true),param('pull','释放前载荷','N',0,-22,22,.1),
  {...param('weight','单侧配重','kg',.34,.08,.56,.005),active},
  {...param('inset','接头内移','mm',0,0,160,1),active},
  {...param('arm','配重中心位置','mm',250,130,250,1),active},
  {...param('stiffness','接头刚度 · 0 为刚接','kN/m',0,0,500,1),active},
  param('payload','端部质量','kg',2.19,1,3,.01),param('modulus','弹性模量','GPa',210,165,225,1),
  param('damping','8 Hz 阻尼比','%',.26,.05,8,.01),param('mesh','每跨单元数','',12,6,24,1)],
 channels:[channel('dynamic','主梁动态挠度','mm',4),channel('absorber','配重动态挠度','mm',4),channel('f1','第一阶频率','Hz',3),channel('f2','第二阶频率','Hz',3),
  channel('peak','主梁最大振幅','mm',4),channel('tip','主梁总挠度','mm',4),channel('sag','静挠度','mm',4),channel('slip','接头相对位移','mm',5),
  channel('force','激励力','N',3),channel('root','主梁根部上表面','MPa',3),channel('secondary','横臂根部上表面','MPa',3),
  channel('speed','端点竖向速度','m/s',5),channel('accY','端点加速度','m/s²',3),
  channel('stored','振动能','J',7),channel('excitation','激励功','J',6),channel('loss','耗散','J',7),channel('energyBalance','能量残差','J',10)],
 commands:[{id:'tap',arg:1,name:'施加半正弦脉冲'},{id:'driver',arg:0,name:'停止激励'},{id:'driver',arg:1,name:'恢复激励'}],
 camera:()=>({eye:[.68,.61,.93],look:[-.006,.18,0],span:.77}),
 setup:(p,h)=>{const a=new AbsorberBench(p,h);a.checkSlope();return a.rig}
}
