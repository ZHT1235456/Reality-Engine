/** Explicit MJCF subset. This reads geometry and mechanics into our own
 * constraints, never invokes a simulator or user-provided plugin. */
import {type V,type M,X,Y,Z,identity,zero,add,scale,sub,norm,unit,fromTo,expQ,mul,transform} from '../math/linear.ts'
import {type Pose} from '../geometry/shapes.ts'
import {type Motion,type Geometry,type Link,type Project,entity,body,pose,compose,attitude} from './model.ts'
import {type Tag,type Attr,attr,branch,first,vector,num,requireText,positiveAxis,RobotMeshes} from './xml.ts'
import {Assets,numbers,scalar,baseName} from './assets.ts'
import {srgbColor} from './triangles.ts'

function classes(root:Tag){
 const table=new Map<string,Map<string,Attr>>([['main',new Map()]])
 function visit(node:Tag,parent:Map<string,Attr>,top=false){
  const name=node.a.class||'main'
  if((!top||name!=='main')&&table.has(name))throw Error('MJCF default class 重复')
  const data=new Map(parent)
  for(const child of node.children){
   if(child.name!=='default')data.set(child.name,{...data.get(child.name),...child.a})
  }
  table.set(name,data)
  for(const child of branch(node,'default'))visit(child,data)
 }
 const roots=branch(root,'default')
 for(const node of roots)visit(node,table.get('main')!,true)
 return (n:Tag,parent='main')=>{
  const c=table.get(n.a.class||parent)
  if(!c)throw Error('找不到 MJCF 默认类 '+(n.a.class||parent))
  return {...c.get(n.name),...n.a} as Attr
 }
}
export function mjcf(assets:Assets,root:Tag):Project{
 const compile=attr(root,'compiler')??{},deg=compile.angle==='radian'?1:Math.PI/180
 if(compile.coordinate&&compile.coordinate!=='local')throw Error('MJCF 仅支持局部坐标')
 if(compile.angle&&!['degree','radian'].includes(compile.angle))throw Error('MJCF 角度单位无效')
 if(compile.inertiafromgeom==='true'||compile.settotalmass)throw Error('请先展开 MJCF 的整体惯性重算选项')
 const seq=compile.eulerseq||'xyz'
 if(!/^[xyzXYZ]{3}$/.test(seq))throw Error('MJCF 欧拉角顺序无效')
 const world=first(root,'worldbody')
 if(!world)throw Error('MJCF 缺少 worldbody')
 if(root.children.some(s=>!['worldbody','asset','compiler','default','statistic','visual','size'].includes(s.name)))assets.note('仅解析几何、惯量与关节，环境、接触对、控制器、约束扩展及传感器由实验室设置')
 const merge=classes(root),meshes=new RobotMeshes(assets)
 const links:Link[]=[],library=new Map<string,Geometry>(),color=new Map<string,number>(),jointNames=new Set<string>()
 const rgb=(a:Attr)=>{
  if(a.rgba){
   const rgba=numbers(a.rgba,4)
   if(rgba[3]<1)assets.note('透明度未映射，几何体按不透明件处理')
   return srgbColor(rgba)
  }
  return color.get(a.material)
 }
 function local(a:Attr):Pose{
  let q=identity()
  if(['quat','axisangle','euler','zaxis','xyaxes'].filter(k=>a[k]).length>1)throw Error('MJCF 姿态定义冲突')
  if(a.quat){const [w,x,y,z]=numbers(a.quat,4);q=attitude([x,y,z,w])}
  if(a.euler)vector(a.euler).forEach((angle,i)=>{
   const s=seq[i],axis=[X,Y,Z]['xyz'.indexOf(s.toLowerCase())]
   const e=expQ(axis,angle*deg)
   q=s===s.toLowerCase()?mul(q,e):mul(e,q)
  })
  if(a.axisangle){
   const [x,y,z,u]=numbers(a.axisangle,4)
   q=expQ(unit(positiveAxis([x,y,z])),u*deg)
  }
  if(a.zaxis)q=fromTo(Z,positiveAxis(vector(a.zaxis)))
  if(a.xyaxes)throw Error('请将 xyaxes 姿态转换为 quat')
  return pose(vector(a.pos),q)
 }
 for(const lib of branch(root,'asset')){
  for(const node of branch(lib,'mesh')){
   const a=merge(node),file=requireText(a.file,'mesh file')
   if(a.refpos||a.refquat)throw Error('MJCF 网格 refpos/refquat 须先烘焙')
   const name=a.name||baseName(file).replace(/\.[^.]+$/,'')
   if(library.has(name))throw Error('重复的 MJCF 网格名称')
   const dir=compile.meshdir||compile.assetdir
   library.set(name,meshes.read(dir?dir+'/'+file:file,vector(a.scale,[1,1,1])))
  }
  for(const node of branch(lib,'material')){
   const a=merge(node),c=rgb(a)
   if(c!==undefined)color.set(a.name,c)
   if(a.texture)assets.note('忽略 MJCF 图像纹理')
  }
 }
 function addShape(link:Link,n:Tag,cls:string){
  const a=merge(n,cls),type=a.type||(a.mesh?'mesh':'sphere')
  const values=a.size?a.size.trim().split(/\s+/).map(scalar):[]
  let at=local(a),g:Geometry
  if(type==='plane'&&world!.children.includes(n)){
   assets.note('世界平面由实验室水平地面替代，初始间隙和摩擦由实验参数决定')
   return
  }
  if(a.fromto&&type!=='capsule'&&type!=='cylinder')throw Error('仅为胶囊和圆柱支持 fromto')
  if(type==='sphere')g={kind:type,r:values[0]}
  else if(type==='box')g={kind:type,size:scale(vector(a.size),2)}
  else if(type==='capsule'||type==='cylinder'){
   let length=2*values[1]
   if(a.fromto){
    const ends=numbers(a.fromto,6),p=ends.slice(0,3) as V,q=ends.slice(3) as V
    length=norm(sub(q,p));at=pose(scale(add(p,q),.5),fromTo(Y,positiveAxis(sub(q,p))))
   }else at=compose(at,pose(zero(),fromTo(Y,Z)))
   g={kind:type,r:values[0],length}
  }else if(type==='mesh'){
   const def=library.get(a.mesh)
   if(!def)throw Error('找不到 MJCF 网格 '+a.mesh)
   g=def
  }else throw Error('尚未处理 MJCF 几何类型 '+type)
  const item=entity(a.name||link.name+' · '+(link.visual.length+1),g,at,rgb(a))
  item.material=a.material
  if(a.shellinertia==='true')throw Error('暂未支持 MJCF 薄壳自动惯量')
  if(a.mass!==undefined)item.mass=scalar(a.mass)
  else item.density=num(a.density)??1000
  const collide=a.contype!=='0'||a.conaffinity!=='0'
  if(collide&&((a.contype??'1')!=='1'||(a.conaffinity??'1')!=='1'))assets.note('非零碰撞掩码对按标准非相邻自碰撞处理')
  if(a.friction||a.solref||a.solimp||a.condim)assets.note('局部接触材料与柔性参数由本引擎接触模型替代')
  link.visual.push(item)
  if(collide)link.collision!.push(item)
 }
 function joint(n:Tag,cls:string,index:number):Motion{
  const a=merge(n,cls),kind=a.type||'hinge'
  if(!['hinge','slide','ball'].includes(kind))throw Error('不支持 MJCF 关节 '+kind)
  if(a.armature&&scalar(a.armature))assets.note('未导入执行器反射惯量')
  const k=kind==='slide'?1:deg,ref=(num(a.ref)??0)*k
  const j:Motion={name:a.name||'joint_'+index,type:kind==='slide'?'slider':kind==='ball'?'ball':'hinge',
   axis:vector(a.axis,Z),anchor:vector(a.pos),friction:num(a.frictionloss),damping:num(a.damping),stiffness:num(a.stiffness),rest:(num(a.springref)??0)*k-ref}
  if(jointNames.has(j.name))throw Error('重复的 MJCF 关节名')
  jointNames.add(j.name)
  if(a.range&&a.limited!=='false')j.limits=numbers(a.range,2).map(x=>x*k-ref) as [number,number]
  if(j.type==='ball'&&(j.limits||j.damping||j.stiffness||j.friction))throw Error('暂不支持带球锥限位、摩擦和弹性的球铰')
  return j
 }
 function inertia(n:Tag,b:Link){
  const a=attr(n,'inertial')
  if(!a)return
  if(a.fullinertia&&a.diaginertia)throw Error('MJCF 惯量指定重复')
  const at=local(a)
  const [x,y,z,xy=0,xz=0,yz=0]=a.fullinertia?numbers(a.fullinertia,6):numbers(a.diaginertia,3)
  const matrix:M=[x,xy,xz,xy,y,yz,xz,yz,z]
  b.inertia={mass:scalar(a.mass),center:at.p,inertia:transform(matrix,at.q)}
 }
 function joints(n:Tag){return n.children.filter(c=>['joint','freejoint'].includes(c.name))}
 const isFree=(j:Tag)=>j.name==='freejoint'||j.a.type==='free'
 const top=branch(world,'body'),floating=top.filter(b=>joints(b).some(isFree))
 const ground=branch(world,'geom').some(g=>merge(g).type!=='plane')
 const needBase=ground||top.some(b=>joints(b).some(j=>!isFree(j)))
 if(floating.length&&(needBase||floating.length!==top.length))throw Error('请拆分自由根体和固连在地面的机器人')
 let base=-1
 const mount=body('world')
 mount.collision=[]
 for(const n of branch(world,'geom'))addShape(mount,n,'main')
 if(needBase){base=0;links.push(mount)}
 function visit(n:Tag,parent:number,parentClass:string){
  if(links.length>=128)throw Error('MJCF 连杆超过 128 个')
  if(n.a.mocap==='true'||n.children.some(c=>['composite','flexcomp','replicate','frame','attach'].includes(c.name)))throw Error('请先展开 MJCF 高级结构')
  const i=links.length,cls=n.a.childclass||parentClass
  const b=body(n.a.name||'body_'+i,parent,local(n.a))
  const j=joints(n)
  if(j.length>1)throw Error('每个 MJCF 刚体目前至多一个关节，请拆分多自由度关节链')
  if(j.length&&isFree(j[0])&&parent>=0)throw Error('仅支持顶层 freejoint')
  if(parent>=0)b.joint=j.length?joint(j[0],cls,i):{type:'fixed',anchor:zero(),axis:X,name:'weld_'+i}
  b.collision=[]
  for(const g of branch(n,'geom'))addShape(b,g,cls)
  inertia(n,b)
  links.push(b)
  for(const c of branch(n,'body'))visit(c,i,cls)
 }
 if(world.children.some(c=>!['body','geom','light','camera','site'].includes(c.name)))throw Error('请先展开 MJCF 的世界坐标分组')
 for(const n of top)visit(n,base,'main')
 if(links.some(b=>!b.inertia&&b.visual.length))assets.note('缺少惯量时采用全部 geom 的质量或密度，默认 1000 kg/m³。忽略惯量组筛选')
 return {name:root.a.model||baseName(assets.entry.name),format:'MJCF',basis:assets.options.up??'Z',version:1,defaultFixed:!floating.length,links,notes:[]}
}
