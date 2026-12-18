/** Neutral, serialisable SI document. Rotation order is always xyzw.
 * Body frames are relative to their parent's design frame at zero motion.
 * Each root includes a single basis change, never a component reflection. */
import {type V,type Q,type M,add,scale,rotate,mul,expQ,X,Y,Z,zero,identity,qnorm,norm,unit,principal} from '../math/linear.ts'
import {type Pose,type MassPart} from '../geometry/shapes.ts'
import {type Skin} from '../geometry/loft.ts'
import {checkInertia} from '../dynamics/body.ts'

export type Geometry={kind:'box';size:V}|{kind:'sphere';r:number}|{kind:'cylinder';r:number;length:number}|
 {kind:'capsule';r:number;length:number}|{kind:'mesh';skin:Skin}
export type Entity=Pose&{
 name:string;group?:string;geometry:Geometry;color:number;metal?:number;roughness?:number
 material?:string;mass?:number;density?:number;role?:'cover'|'inner'|'fastener'|'actuator'|'sensor'|'load'
}
export type Motion={type:'hinge'|'slider'|'fixed'|'ball';name:string;anchor:V;axis:V;limits?:[number,number];effort?:number;speed?:number;
 damping?:number;friction?:number;stiffness?:number;rest?:number}
export type Link=Pose&{
 name:string;parent:number;visual:Entity[];collision?:Entity[];inertia?:MassPart;joint?:Motion
}
export const formats=['STL','OBJ','glTF','GLB','STEP','IGES','BREP','URDF','MJCF','RE'] as const
export type ExchangeFormat=typeof formats[number]
export type Project={
 version:1;name:string;format:ExchangeFormat;links:Link[];basis:'Y'|'Z';defaultFixed:boolean;notes:string[]
 density?:number;tool?:{link:number;point:V};provenance?:{file:string;bytes:number;sha256?:string}[]
}
export type Source={name:string;bytes:Uint8Array}
export type ReadOptions={unit?:'mm'|'m'|'cm'|'inch';up?:'Y'|'Z';entry?:string;deflection?:number}
export const budgets={total:96*1024**2,faces:480000,vertices:1600000,parts:4096,bodies:128,length:1e6,files:512}
export const pose=(p:V=zero(),q:Q=identity()):Pose=>({p,q})
export const compose=(a:Pose,b:Pose):Pose=>({p:add(a.p,rotate(a.q,b.p)),q:qnorm(mul(a.q,b.q))})
export const basis=(axis:'Y'|'Z')=>axis==='Z'?expQ(X,-.5*Math.PI):identity()
export const offset=(a:Pose,p:V)=>add(a.p,rotate(a.q,p))
export const rpy=([roll,pitch,yaw]:V)=>mul(expQ(Z,yaw),mul(expQ(Y,pitch),expQ(X,roll)))
export const toMeter=(unit:ReadOptions['unit'])=>({mm:.001,m:1,cm:.01,inch:.0254}[unit??'m'])
export const materialColor=0xb2c1cf
export const entity=(name:string,geometry:Geometry,at=pose(),color=materialColor):Entity=>({name,...at,geometry,color})
export const body=(name:string,parent=-1,at=pose()):Link=>({name,parent,...at,visual:[]})
export function label(v:string,fallback='未命名'){
 if(typeof v!=='string')throw Error('名称必须是文本')
 return v.normalize('NFC').replace(/[<>"'&`\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_').trim().slice(0,120)||fallback
}
export function frameAtRoot(d:Project){
 return d.links.reduce<Pose[]>((all,b)=>{
  all.push(compose(b.parent<0?pose(zero(),basis(d.basis)):all[b.parent],b))
  return all
 },[])
}
export function project(name:string,format:ExchangeFormat,up:'Y'|'Z',items:Entity[],notes:string[]=[]):Project{
 return {name,version:1,format,links:[{...body(name),visual:items}],basis:up,defaultFixed:false,notes}
}

export function finite(x:number,positive=false,limit=1e15){
 if(!Number.isFinite(x)||Math.abs(x)>limit||positive&&x<=0)throw RangeError('缺失、非有限或越界的工程参数')
 return x
}
function vector<T extends number[]>(x:T,n:number,limit=budgets.length){
 if(!Array.isArray(x)||x.length!==n)throw Error('向量分量数错误')
 return x.map(v=>finite(v,false,limit)) as T
}
export function attitude(q:Q):Q{
 const a=vector(q,4,2)
 if(Math.abs(Math.hypot(...a)-1)>1e-3)throw Error('四元数必须是单位姿态')
 return qnorm(a)
}
export function inertiaAt(p:MassPart):MassPart{
 const mass=finite(p.mass,true,1e11),center=vector(p.center,3),inertia=vector(p.inertia,9,1e21) as M
 checkInertia(inertia)
 const m=principal(inertia).values.sort((a,b)=>a-b)
 if(m[2]>(m[0]+m[1])*(1+1e-8))throw Error('惯性主矩不满足三角不等式')
 return {mass,center,inertia}
}
function motion(m:Motion):Motion{
 if(!['fixed','hinge','slider','ball'].includes(m.type))throw Error('不支持该关节类型')
 const axis=vector(m.axis,3),anchor=vector(m.anchor,3)
 if(norm(axis)<1e-9)throw Error('关节轴不能为零')
 const result:Motion={name:label(m.name),type:m.type,anchor,axis:unit(axis)}
 if(m.limits){
  result.limits=vector(m.limits,2)
  if(m.limits[0]>m.limits[1])throw Error('关节限位顺序错误')
  if(m.type==='hinge'&&(m.limits[0]<-Math.PI-1e-6||m.limits[1]>Math.PI+1e-6))throw Error('当前转动限位只支持 ±π 以内的零位角')
 }
 for(const key of ['damping','friction','effort','speed','stiffness','rest'] as const){
  const val=m[key]
  if(val!==undefined){
   if(key!=='rest'&&val<0)throw Error('关节阻尼、摩擦和额定值不能为负')
   result[key]=finite(val,false,1e12)
  }
 }
 return result
}

/** All replay, import and editing paths pass this boundary. No strings
 * from the file become property names, DOM fragments or resource URLs. */
export function validateProject(d:Project,unchanged?:Project):Project{
 const guard=(ok:unknown)=>{if(!ok)throw Error('工程模型结构或规模不符合约束')}
 guard(d.version===1&&formats.includes(d.format)&&(d.basis==='Y'||d.basis==='Z')&&typeof d.defaultFixed==='boolean')
 guard(Array.isArray(d.links)&&d.links.length>0&&d.links.length<=budgets.bodies&&Array.isArray(d.notes)&&d.notes.length<=512)
 let parts=0,verts=0,tris=0
 const ready=new Map<Geometry,Geometry>()
 // The editor passes its own previously validated document for structural sharing.
 for(const node of unchanged?.links??[])for(const o of [...node.visual,...node.collision??[]])ready.set(o.geometry,o.geometry)
 function read(g:Geometry):Geometry{
  const found=ready.get(g)
  if(found){
   if(found.kind==='mesh'){
    verts+=found.skin.vertices.length;tris+=found.skin.faces.length
    guard(verts<=budgets.vertices&&tris<=budgets.faces)
   }
   return found
  }
  switch(g.kind){
   case 'box':return {kind:g.kind,size:vector(g.size,3).map(v=>finite(v,true)) as V}
   case 'sphere':return {kind:g.kind,r:finite(g.r,true,budgets.length)}
   case 'cylinder':case 'capsule':return {kind:g.kind,r:finite(g.r,true,budgets.length),length:finite(g.length,true,budgets.length)}
   case 'mesh':{
    const {vertices,faces}=g.skin
    guard(Array.isArray(vertices)&&Array.isArray(faces)&&vertices.length>=3&&faces.length>0)
    verts+=vertices.length;tris+=faces.length
    guard(verts<=budgets.vertices&&tris<=budgets.faces)
    const vs=vertices.map(x=>vector(x,3))
    const fs=faces.map(f=>{
     guard(Array.isArray(f)&&f.length===3&&f.every(i=>Number.isSafeInteger(i)&&i>=0&&i<vs.length))
     return [...f]
    })
    const result:Geometry={kind:g.kind,skin:{vertices:vs,faces:fs}}
    ready.set(g,result)
    return result
   }
   default:throw Error('无效几何类型')
  }
 }
 const readPose=(e:Pose)=>pose(vector(e.p,3),attitude(e.q))
 function readAll(group:Entity[]){
  guard(Array.isArray(group)&&(parts+=group.length)<=budgets.parts)
  return group.map(m=>{
   guard(Number.isInteger(m.color)&&m.color>=0&&m.color<=0xffffff)
   const a=entity(label(m.name),read(m.geometry),readPose(m),m.color)
   if(m.group)a.group=label(m.group)
   if(m.material)a.material=label(m.material)
   if(m.role){guard(['cover','inner','fastener','actuator','sensor','load'].includes(m.role));a.role=m.role}
   if(m.density!==undefined)a.density=finite(m.density,true,1e7)
   if(m.mass!==undefined){guard(m.mass>=0);a.mass=finite(m.mass,false,1e11)}
   for(const key of ['metal','roughness'] as const)if(m[key]!==undefined){
    const u=finite(m[key]!,false,1)
    guard(u>=0);a[key]=u
   }
   return a
  })
 }
 const names=new Set<string>()
 const links=d.links.map((link,i)=>{
  guard(Number.isInteger(link.parent)&&link.parent>=-1&&link.parent<i)
  if(i===0&&link.joint||link.parent<0&&link.joint)throw Error('根体关节须连接显式基座')
  const b=body(label(link.name),link.parent,readPose(link))
  if(names.has(b.name))throw Error('连杆名称重复 '+b.name)
  names.add(b.name);b.visual=readAll(link.visual)
  if(link.collision)b.collision=readAll(link.collision)
  if(link.inertia)b.inertia=inertiaAt(link.inertia)
  if(link.joint)b.joint=motion(link.joint)
  return b
 })
 guard(parts>0)
 const out:Project={version:1,name:label(d.name),basis:d.basis,format:d.format,defaultFixed:d.defaultFixed,notes:d.notes.map(v=>label(v)),links}
 if(d.density!==undefined){
  out.density=finite(d.density,true,30000)
  guard(d.density>=.001)
 }
 if(d.tool){
  guard(Number.isSafeInteger(d.tool.link)&&d.tool.link>=0&&d.tool.link<links.length)
  out.tool={link:d.tool.link,point:vector(d.tool.point,3)}
 }
 if(d.provenance){
  guard(Array.isArray(d.provenance)&&d.provenance.length<=budgets.files)
  out.provenance=d.provenance.map(v=>({file:label(v.file),bytes:finite(v.bytes,false,budgets.total),sha256:v.sha256&&/^[a-f\d]{64}$/.test(v.sha256)?v.sha256:undefined}))
 }
 return out
}
export const scaledPose=(at:Pose,k:number):Pose=>pose(scale(at.p,k),at.q)
