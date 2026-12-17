import {World} from '../dynamics/world.ts'
import {add,sub,norm,times,type V} from '../math/linear.ts'
import {box} from '../geometry/shapes.ts'
import {vec} from '../math/sparse.ts'
import {property} from '../materials/database.ts'
import {Beam,rectangle,beamDynamics} from '../fem/beam.ts'
import {FractureCoupon} from '../fem/tensile.ts'
import {Tetrahedra,regularBox,SolidDynamics,surface,flat} from '../fem/tetra.ts'
import {param,channel,gravity,type Rig,type Experiment} from './lab.ts'
import {scalar,type Grid,type FieldFrame} from './fields.ts'

export const structureGroup='结构与失效'
/** Surface positions live in world coordinates. The origin here is the stationary
 * laboratory frame. No rigid-body velocity or mass is assigned to deforming material. */
export function fieldRig(label:string,grid:Grid,field:()=>FieldFrame,fixtures:{p:V;size:V;label:string}[]=[]):Rig{
 const world=new World({gravity:[0,0,0]})
 const primary=world.add({id:'specimen',mass:0,colliders:[]})
 const visuals=[{id:primary.id,label,color:0xc1cad2}]
 for(const f of fixtures){
  const id='clamp'+visuals.length
  world.add({id,p:f.p,shape:box(...f.size),mass:0})
  visuals.push({id,label:f.label,color:0x586069})
 }
 return {world,primary,grid:{...grid,owner:primary.id},field,visuals}
}
const displacement=scalar('displacement','位移云图','mm',1000)
const vm=scalar('mises','等效应力','MPa',1e-6)
const strain=scalar('strain','应变范数','%',100)
const energy=scalar('energy','应变能密度','kJ/m³',.001)
export function solidGrid(s:Tetrahedra):Grid{
 return {count:s.mass.length,type:'surface',faces:surface(s.mesh).flatMap(f=>f.face),tets:s.elements.flatMap(e=>e.nodes),
  scalars:[vm,strain,displacement,energy,scalar('maxPrincipal','最大主应力','MPa',1e-6,undefined,true)],
  glyphs:[{key:'principal',label:'第一主应力方向',scale:Math.cbrt(s.volume/s.mass.length)*.32,axes:true}],defaultMode:'field:mises'}
}
export function solidData(s:Tetrahedra,r:ReturnType<Tetrahedra['response']>,weights?:ArrayLike<number>):FieldFrame{
 const results=weights?r.results.map((v,i)=>({...v,stress:times(v.stress,weights[i]),vm:v.vm*weights[i],energy:v.energy*weights[i]})):r.results
 const d=s.recover({...r,results}),u=r.x.map((p,i)=>sub(p,s.mesh.nodes[i]))
 const energy=vec(s.mass.length)
 s.elements.forEach((e,i)=>{for(const j of e.nodes)energy[j]+=results[i].energy*e.volume*s.rho/(4*s.mass[j])})
 return {x:flat(r.x),scalars:{
  mises:Float64Array.from(d,v=>v.vm),strain:Float64Array.from(d,v=>v.strain),displacement:Float64Array.from(u,norm),
  energy,maxPrincipal:Float64Array.from(d,v=>v.first)
 },vectors:{principal:flat(d.map(x=>x.direction)),u:flat(u)},cells:{
  mises:Float64Array.from(results,v=>v.vm),energy:Float64Array.from(results,v=>v.energy),
  equivalentPlastic:Float64Array.from(results,v=>v.state.p),volumeRatio:Float64Array.from(results,v=>v.J)
 }}
}
const fixture=(x:number,y:number,w:number,h:number)=>({p:[x-w/2,y/2+h/2,0] as V,size:[w,y+h,w*1.8] as V,label:'固支夹具'})

export const vibration:Experiment={
 id:'beam',stage:4,category:structureGroup,name:'悬臂梁振动',description:'6061-T6 · 一致质量 · Newmark 积分 · 实际变形比例',duration:3,hz:960,
 inputs:[param('length','悬臂长度','m',.55,.35,.8,.005),param('width','截面宽度','mm',38,20,70,1),param('height','截面高度','mm',6,4,12,.1),
  param('tip','端部附加质量','g',0,0,350,5),param('n','梁单元数','',16,4,32,1),
  param('mode','初始振型阶数','',1,1,3,1),param('amp','初始振幅','mm',14,0,24,.5),
  param('damping','一阶阻尼比','%',.8,0,10,.1),param('freq','激励频率','Hz',16,0,120,.1,true),param('drive','端力幅值','N',0,0,4,.05,true)],
 channels:[channel('tip','梁端挠度','mm',5),channel('slope','端部转角','°'),channel('freq','一阶固有频率','Hz'),channel('modeHz','初始振型频率','Hz'),channel('rootStress','根部上缘应力','MPa'),channel('elastic','机械能','J',6),channel('work','载荷功','J',6),channel('loss','阻尼耗能','J',6),channel('residual','功与能差额','J',10)],
 camera:p=>({eye:[.64*p.length,.85*p.length,1.37*p.length],look:[0,.34*p.length,0],span:p.length*1.45}),
 setup(p,h){
  const L=p.length,y=.34*L,H=p.height*.001,W=p.width*.001
  const s=rectangle(W,H,property('al6061','E'),property('al6061','rho')),b=new Beam(L,p.n,s,'cantilever',.001*p.tip)
  const modes=b.modes(3),m=modes[p.mode-1],omega=Math.sqrt(modes[0].value),damping=p.damping*.01
  const dyn=beamDynamics(b,h,omega*damping,damping/omega)
  let u=m.shape.map(v=>v*.001*p.amp/m.shape[2*p.n]),phase=0
  dyn.reset(b.reduce(u));const initial=dyn.energy()
  const n=p.n*3,count=4*(n+1),faces=[0,3,2,2,1,0,4*n,4*n+1,4*n+2,4*n,4*n+2,4*n+3]
  for(let i=0;i<n;i++)for(let j=0;j<4;j++){
   const a=4*i+j,c=4*i+(j+1)%4
   faces.push(a,c,a+4,c,c+4,a+4)
  }
  const grid:Grid={type:'surface',count,faces,scalars:[scalar('stress','弯曲应力','MPa',1e-6,undefined,true),
   scalar('fiber','轴向应变','με',1e6,undefined,true),displacement,energy],defaultMode:'field:stress'}
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
  const rig=fieldRig('梁与截面采样',grid,()=>{
   const x=vec(3*count),dev=vec(3*count),stress=vec(count),fiber=vec(count),magnitude=vec(count),energy=vec(count)
   for(let i=0;i<=n;i++){
    const xi=L*i/n,a=b.section(u,xi)
    for(let j=0;j<4;j++){
     const id=i*4+j,[sy,sz]=corners[j],off=sy*H*.5
     // Euler–Bernoulli section remains normal to the centerline. No displacement gain.
     const dx=-off*Math.sin(a.slope),dy=a.u+off*(Math.cos(a.slope)-1)
     x.set([xi-L/2+dx,y+off+dy,sz*W/2],3*id);dev.set([dx,dy,0],3*id)
     fiber[id]=sy*a.strain;stress[id]=s.E*fiber[id];magnitude[id]=Math.hypot(dx,dy);energy[id]=.5*stress[id]*fiber[id]
    }
   }
   return {x,scalars:{stress,fiber,displacement:magnitude,energy},vectors:{u:dev}}
  },[fixture(-L/2,y,.10*L,.065*L)])
  return {...rig,before(dt){
   phase+=2*Math.PI*p.freq*dt
   dyn.step(b.reduce(b.pointLoad(p.drive*Math.sin(phase))))
   u=b.expand(dyn.u)
  },read(){const end=b.section(u,L)
   return {tip:end.u*1e3,slope:end.slope*180/Math.PI,rootStress:b.section(u,0).stress*1e-6,
    freq:modes[0].hz!,modeHz:m.hz!,elastic:dyn.energy(),work:dyn.work,loss:dyn.dissipation,residual:dyn.energy()+dyn.dissipation-dyn.work-initial}
  }}
 }
}
export const compliant:Experiment={
 id:'solid',stage:4,category:structureGroup,name:'共旋转软体梁',description:'四面体实体 · 集中质量 · 重力与端力 · 等效软材料',duration:2,hz:120,
 inputs:[param('E','杨氏模量','MPa',1,.6,4,.05),param('nu','泊松比','',.32,.15,.44,.01),
  param('rho','试样密度','kg/m³',1050,600,1400,10),param('n','长度方向网格','',8,4,16,1),
  param('force','竖向端力','N',-3,-10,10,.1,true),param('side','横向端力','N',0,-6,6,.1,true),gravity],
 channels:[channel('tip','端面挠度','mm'),channel('stress','峰值等效应力','kPa'),channel('j','最小体积比','',5),channel('strainEnergy','应变能','J',5),channel('totalFE','结构动能与应变能','J',5),channel('steps','线性求解步数','',0),channel('mass','试样质量','kg',4)],
 camera:()=>({eye:[.27,.336,.49],look:[0,.137,0],span:.5}),
 setup(p){
  const mesh=regularBox([.3,.09,.09],[p.n,2,2],[-.15,.105,-.045]),s=new Tetrahedra(mesh,p.rho)
  const law={E:p.E*1e6,nu:p.nu},fixed:number[]=[],tip:number[]=[]
  mesh.nodes.forEach(([x],i)=>{if(x<-.149)fixed.push(3*i,3*i+1,3*i+2);if(x>.149)tip.push(i)})
  const d=new SolidDynamics(s,{...law,kind:'corotated'},law,fixed)
  let totalFE=0,steps=0
  const rig=fieldRig('四面体试样',solidGrid(s),()=>solidData(s,d.field),[fixture(-.15,.15,.065,.075)])
  return {...rig,before(h){
   const f=vec(s.size)
   s.mass.forEach((m,i)=>f[3*i+1]=-m*p.g)
   tip.forEach(i=>{f[3*i+1]+=p.force/tip.length;f[3*i+2]=p.side/tip.length})
   const status=d.step(h,f,.4,.00025);totalFE=status.energy;steps=status.iterations
  },read:()=>({tip:tip.reduce((z,i)=>z+d.u[3*i+1],0)*1000/tip.length,stress:Math.max(...d.field.results.map(x=>x.vm))*.001,
   j:d.field.minJ,strainEnergy:d.field.energy,totalFE,steps,mass:s.rho*s.volume})}
 }
}
export const fracture:Experiment={
 id:'fracture',stage:4,category:structureGroup,name:'相场裂纹扩展',description:'AT2 · 准静态位移控制 · 局部韧度变化 · 合成试件',duration:3,hz:30,
 inputs:[param('nx','轴向网格数','',16,12,32,1),param('gc','基体断裂能','J/m²',120,60,180,5),
  param('weak','局部断裂能','J/m²',40,20,120,5),param('location','局部中心位置','mm',26,10,50,1),
  param('length','相场长度','mm',6,4,9,.1),param('rate','夹具速度','μm/s',100,-150,160,5,true)],
 commands:[{id:'unload',name:'卸载',arg:-1},{id:'hold',name:'保持',arg:0},{id:'load',name:'加载',arg:1}],
 channels:[channel('force','轴向反力','N',5),channel('extension','端部伸长','μm',2),channel('peak','峰值反力','N',4),channel('damage','最大相场值','',5),channel('location','最弱节点坐标','mm'),channel('fracture','裂纹表面能','mJ',5),channel('elastic','弹性储能','mJ',5),channel('work','加载功','mJ',5),channel('steps','交替迭代','',0)],
 camera:()=>({eye:[.040,.038,.080],look:[0,.018,0],span:.09}),
 setup(p){
  const c=new FractureCoupon(p.nx,p.location*.001,p.weak,p.gc,p.length*.001)
  let direction=1
  const grid=solidGrid(c.solid)
  grid.scalars.unshift(scalar('damage','损伤相场','',1,[0,1]),scalar('toughness','局部断裂能','J/m²'))
  grid.defaultMode='field:damage'
  const gc=vec(c.solid.mass.length)
  c.solid.elements.forEach((e,i)=>{for(const j of e.nodes)gc[j]+=e.volume*c.solid.rho/(4*c.solid.mass[j])*c.model.gc[i]})
  const shift:V=[-.03,.016,-.002]
  const rig=fieldRig('拉伸试样',grid,()=>{
   const r=solidData(c.solid,c.result.material,c.model.weights())
   r.x=flat(c.result.material.x.map(x=>add(x,shift)))
   r.scalars.damage=c.model.d.slice();r.scalars.toughness=gc.slice();r.cells!.history=c.model.history.slice()
   r.cells!.toughness=c.model.gc.slice()
   return r
  },[fixture(-.03,.018,.007,.005)])
  return {...rig,before(h){
   const next=Math.min(.00034,Math.max(0,c.extension+h*p.rate*direction*1e-6))
   if(next!==c.extension)c.solve(next)
  },command:(_,arg)=>direction=arg,read:()=>({force:c.load,extension:c.extension*1e6,peak:c.peak,
   damage:c.critical.value,location:c.critical.location*1000,fracture:c.result.fracture*1e3,elastic:c.result.elastic*1e3,
   work:c.work*1e3,steps:c.result.iterations})}
 }
}
export const structural=[vibration,compliant,fracture]
