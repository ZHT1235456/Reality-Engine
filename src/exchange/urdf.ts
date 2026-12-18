import {type M,X,Y,Z,zero,transform,fromTo} from '../math/linear.ts'
import {type Motion,type Link,type Project,entity,body,pose,rpy,compose} from './model.ts'
import {type Tag,attr,branch,first,vector,num,requireText,RobotMeshes} from './xml.ts'
import {Assets,numbers,scalar,baseName} from './assets.ts'
import {srgbColor} from './triangles.ts'

function origin(n:Tag){
 const a=attr(n,'origin')
 return pose(vector(a?.xyz),rpy(vector(a?.rpy)))
}
function jointSpec(n:Tag):Motion{
 const a=n.a,kind=a.type,limits=attr(n,'limit'),drive=attr(n,'dynamics')
 if(first(n,'mimic'))throw Error('尚未处理 URDF mimic 联动关系')
 if(!['revolute','continuous','prismatic','fixed'].includes(kind))throw Error('尚未处理 URDF 关节 '+kind)
 const j:Motion={
  type:kind==='fixed'?'fixed':kind==='prismatic'?'slider':'hinge',
  name:requireText(a.name,'joint name'),anchor:zero(),axis:vector(attr(n,'axis')?.xyz,X),
  friction:num(drive?.friction),damping:num(drive?.damping),effort:num(limits?.effort),speed:num(limits?.velocity)
 }
 if(kind==='revolute'||kind==='prismatic')j.limits=[scalar(limits?.lower??'0'),scalar(limits?.upper??'0')]
 return j
}

export function urdf(assets:Assets,root:Tag):Project{
 const meshes=new RobotMeshes(assets),colors=new Map<string,number>()
 const tint=(n?:Tag)=>{
  if(!n)return undefined
  if(first(n,'texture'))assets.note('仅读取 URDF 材质颜色，不读取图像贴图')
  const text=attr(n,'color')?.rgba
  if(!text)return colors.get(n.a.name)
  const rgba=numbers(text,4)
  if(rgba[3]<1)assets.note('URDF 透明度按不透明件处理')
  const c=srgbColor(rgba)
  if(n.a.name)colors.set(n.a.name,c)
  return c
 }
 for(const node of branch(root,'material'))tint(node)
 function geometry(node:Tag,name:string){
  const p=origin(node),color=tint(first(node,'material')),list=first(node,'geometry')?.children
  if(list?.length!==1)throw Error('每个 URDF geometry 必须有一个形状')
  const {name:kind,a}=list[0]
  if(kind==='box')return entity(name,{kind,size:vector(a.size)},p,color)
  if(kind==='sphere')return entity(name,{kind,r:scalar(a.radius)},p,color)
  if(kind==='cylinder'||kind==='capsule')return entity(name,{kind,r:scalar(a.radius),length:scalar(a.length)},compose(p,pose(zero(),fromTo(Y,Z))),color)
  if(kind==='mesh')return entity(name,meshes.read(a.filename,vector(a.scale,[1,1,1])),p,color)
  throw Error('未知 URDF 几何体 '+kind)
 }
 const named=new Map<string,Tag>(),parents=new Map<string,Tag>(),children=new Map<string,string[]>(),ids=new Set<string>()
 for(const v of branch(root,'link')){
  const name=requireText(v.a.name,'link name')
  if(named.has(name))throw Error('URDF 重名连杆')
  named.set(name,v)
 }
 for(const v of branch(root,'joint')){
  const parent=attr(v,'parent')?.link,child=attr(v,'child')?.link
  if(ids.has(v.a.name))throw Error('URDF 重名关节')
  ids.add(v.a.name)
  if(!parent||!child||!named.has(parent)||!named.has(child)||parents.has(child))throw Error('URDF 关节的父子关系无效')
  parents.set(child,v)
  if(!children.has(parent))children.set(parent,[])
  children.get(parent)!.push(child)
  if(first(v,'safety_controller')||first(v,'calibration'))assets.note('未读取 URDF 安全控制和标定参数')
 }
 const links:Link[]=[]
 function visit(name:string,parent:number){
  if(links.length>=128)throw Error('URDF 连杆过多')
  const n=named.get(name)!,j=parents.get(name)
  const b=body(name,parent,j?origin(j):pose())
  if(j)b.joint=jointSpec(j)
  const inertial=first(n,'inertial')
  if(inertial){
   const mass=scalar(requireText(attr(inertial,'mass')?.value,'mass')),ii=attr(inertial,'inertia')
   if(!ii)throw Error('URDF 惯性矩阵缺失')
   const [a,d,f,u,v,w]=['ixx','iyy','izz','ixy','ixz','iyz'].map(key=>scalar(ii[key]))
   const tensor:M=[a,u,v,u,d,w,v,w,f],center=origin(inertial)
   b.inertia={mass,center:center.p,inertia:transform(tensor,center.q)}
  }
  const load=(key:string)=>branch(n,key).map((g,i)=>{
   const e=geometry(g,g.a.name||name+' · '+(i+1))
   e.material=attr(g,'material')?.name
   return e
  })
  b.visual=load('visual')
  b.collision=load('collision')
  const index=links.length;links.push(b)
  for(const child of children.get(name)??[])visit(child,index)
 }
 const roots=[...named.keys()].filter(k=>!parents.has(k))
 if(roots.length!==1)throw Error('URDF 须有唯一根节点')
 visit(roots[0],-1)
 if(links.length!==named.size)throw Error('URDF 包含循环或分离的子树')
 if(links.some(b=>!b.collision?.length))assets.note('缺少 collision 的连杆不产生接触，可显式改用外观代理')
 if(root.children.some(g=>!['link','joint','material'].includes(g.name)))assets.note('未加载传动、插件及扩展节点')
 assets.note('URDF 默认固定根体，可在实验中释放。缺少惯性的连杆按可用几何和选定密度估算')
 return {version:1,name:root.a.name||baseName(assets.entry.name),format:'URDF',basis:assets.options.up??'Z',defaultFixed:true,links,notes:[]}
}
