import {type V,diag,scale,add,times,sub,rotate,transform,zero,norm} from '../math/linear.ts'
import {type Stock,type Component,type AssemblyModel,stockProperties,skin,tube,lathe,ball,block} from '../geometry/assembly.ts'
import {type MassPart,type Bounds,type Pose,type Convex,type Hull,type Collider,box,boxInertia,sphere,collider,combine} from '../geometry/shapes.ts'
import {type Analyzed,type MeshChecks,analyzeSkin,extent,noInertia,dop26} from './topology.ts'
import {type Project,type Entity,type Geometry,type Link,frameAtRoot,inertiaAt,compose,offset,finite} from './model.ts'

import {shareSurface} from '../geometry/triangle-tree.ts'
export type Mapping={
 density?:number;envelope?:boolean;proxy?:'dop'|'bounds'|'none'|'facets';visualCollision?:boolean
}
type Local={
 stock:Stock;center:V;bounds:Bounds;props?:MassPart;mesh?:Analyzed;area:number;volume:number
}
export type PartReport={
 name:string;source:'visual'|'collision';basis:Component['basis'];mass?:number;volume:number;area:number
 warning?:string;checks?:MeshChecks;proxy?:string
}
export type LinkReport={
 name:string;origin:'declared'|'collision'|'visual'|'missing'|'envelope';parts:PartReport[];props:MassPart;contacts:number
}
export type Inspection={links:LinkReport[];warnings:string[];bounds:Bounds;span:number;mass:number;points:number;triangles:number;parts:number;contacts:number;dynamic:boolean;release:boolean}
export type Compiled={models:AssemblyModel[];frames:Pose[];report:Inspection}
const mid=({hi,lo}:Bounds)=>scale(add(hi,lo),.5)
const cache=new WeakMap<Geometry,Local>()
const units=(half:V):Bounds=>({lo:scale(half,-1),hi:half})

function local(g:Geometry):Local{
 const prev=cache.get(g)
 if(prev)return prev
 const pi=Math.PI
 let stock:Stock,center=zero(),bounds:Bounds,props:MassPart|undefined,mesh:Analyzed|undefined,area:number
 switch(g.kind){
  case 'box':{
   const [a,b,c]=g.size
   bounds=units(scale(g.size,.5));stock=block(a,b,c)
   props=stockProperties(stock);area=2*(a*b+b*c+a*c);break
  }
  case 'sphere':{
   const r=g.r
   bounds=units([r,r,r]);stock=ball(r);props=stockProperties(stock);area=4*pi*r*r;break
  }
  case 'cylinder':{
   const {r,length:h}=g
   bounds=units([r,h/2,r]);stock=tube(r,h);props=stockProperties(stock);area=2*pi*r*(h+r);break
  }
  case 'capsule':{
   const {r,length:h}=g
   bounds=units([r,h/2+r,r])
   const a=pi*r*r*h,b=4*pi*r*r*r/3
   // Two hemispheres. Each centroid lies 3r/8 from its equatorial plane.
   const x=a*(h*h+3*r*r)/12+b*(.4*r*r+h*h/4+3*h*r/8)
   props={mass:a+b,center:zero(),inertia:diag(x,r*r*(.5*a+.4*b),x)}
   const run=(sign:number)=>Array.from({length:13},(_,i):[number,number]=>{
    const angle=(i/12-(sign<0?1:0))*pi*.5
    return [Math.cos(angle)*r,Math.sin(angle)*r+sign*h/2]
   })
   stock=lathe([...run(-1),...run(1)],40)
   area=2*pi*r*(h+2*r);break
  }
  case 'mesh':{
   mesh=analyzeSkin(g.skin)
   bounds=mesh.bounds;props=mesh.properties;center=mid(bounds);area=mesh.report.area
   // Keep the GPU's FP32 vertices near zero even for survey coordinates.
   stock=skin({vertices:mesh.skin.vertices.map(x=>sub(x,center)),faces:mesh.skin.faces})
   break
  }
 }
 const data={stock,center,bounds,props,area,mesh,volume:props?.mass??0}
 cache.set(g,data)
 return data
}
/** The recentered geometry and translation used by the view and file writers. */
export function displayStock(g:Geometry){
 const {stock,center}=local(g)
 return {stock,center}
}
function envelope(bounds:Bounds){
 const size=sub(bounds.hi,bounds.lo)
 const mass=size[0]*size[1]*size[2]
 if(!(mass>0))return undefined
 return {mass,center:mid(bounds),inertia:boxInertia(mass,scale(size,.5))}
}
export const placeMass=(s:MassPart,p:Pose,mass=s.mass):MassPart=>({mass,center:offset(p,s.center),inertia:times(transform(s.inertia,p.q),mass/s.mass)})
function estimate(e:Entity,mapping:Required<Mapping>,use:boolean){
 const l=local(e.geometry),props=l.props??(mapping.envelope?envelope(l.bounds):undefined)
 const basis:Component['basis']=!use?'aggregate':e.mass===0?'visual':!props?'unknown':
  !l.props?'envelope':e.mass!==undefined?'design':'density'
 const mass=e.mass??(props?.mass??0)*(e.density??mapping.density)
 const moments=props&&use&&mass?placeMass(props,e,mass):noInertia(offset(e,l.center))
 const comp:Component={name:e.name,role:e.role,group:e.group||'外观',p:offset(e,l.center),q:e.q,color:e.color,stock:l.stock,material:e.material||
  (!use?'整体惯量':e.mass!==undefined?'给定质量':(e.density??mapping.density)+' kg/m³'),props:moments,
  volume:l.volume,finish:'metal',pbr:{metal:e.metal??.48,roughness:e.roughness??.34,twoSided:!!l.mesh?.warning},basis}
 return comp
}
function ring(r:number,h:number,n=16):Hull{
 const s=r/Math.cos(Math.PI/n)
 const vertices:V[]=[],faces:number[][]=[]
 for(const y of [-h/2,h/2])for(let i=0;i<n;i++){
  const t=2*Math.PI*(i+.5)/n
  vertices.push([Math.cos(t)*s,y,Math.sin(t)*s])
 }
 const ids=Array.from({length:n},(_,i)=>i)
 for(const i of ids){const j=(i+1)%n;faces.push([i,i+n,j+n,j])}
 faces.push(ids,ids.map(i=>i+n).reverse())
 return {kind:'hull',vertices,faces}
}
type Proxy={shape:Convex;at:V}[]
const covers=new WeakMap<Geometry,Hull|false>()
function proxies(g:Geometry,mode:Mapping['proxy'],report:PartReport):Proxy{
 const shapes:Proxy=[]
 if(mode==='none')return shapes
 const add=(shape:Convex,at:V=zero())=>{shapes.push({shape,at})}
 switch(g.kind){
  case 'box':report.proxy='原箱体';add(box(...g.size));break
  case 'sphere':report.proxy='原球体';add(sphere(g.r));break
  case 'cylinder':case 'capsule':{
   report.proxy='外切 16 棱柱'
   add(ring(g.r,g.length))
   if(g.kind==='capsule'){
    report.proxy+='与球端'
    for(const k of [-1,1])add(sphere(g.r),[0,k*g.length/2,0])
   }
   break
  }
  case 'mesh':{
   const l=local(g),size=sub(l.bounds.hi,l.bounds.lo)
   if((mode==='dop'||mode==='facets')&&l.stock.kind==='skin'&&Math.min(...size)>1e-10){
    let cover=covers.get(g)
    if(cover===undefined){
     try{cover=dop26(l.stock.skin.vertices)}catch{cover=false}
     covers.set(g,cover)
    }
    if(cover){report.proxy=mode==='facets'?'三角面与 26 向外包':'26 向外包';add(cover,l.center);break}
   }
   if(mode==='facets'){
    report.proxy='三角面与局部包围盒'
    add(box(...size.map(x=>Math.max(x,1e-9)) as V),l.center)
    break
   }
   if(Math.min(...size)<=1e-10){report.proxy='零厚度，未生成接触面';break}
   report.proxy=mode==='dop'?'外包失败，改用包围盒':'局部包围盒'
   add(box(...size),l.center)
   break
  }
 }
 return shapes
}

function worldBox(e:Entity,frame:Pose){
 const p=compose(frame,e)
 const {lo,hi}=local(e.geometry).bounds
 if(e.geometry.kind==='mesh'){
  const skin=local(e.geometry).mesh!.skin
  return extent((function*(){for(const v of skin.vertices)yield offset(p,v)})())
 }
 const g=e.geometry
 if(g.kind==='box'){
  const pts:V[]=[]
  for(const x of [lo[0],hi[0]])for(const y of [lo[1],hi[1]])for(const z of [lo[2],hi[2]])pts.push(offset(p,[x,y,z]))
  return extent(pts)
 }
 const axis=rotate(p.q,[0,1,0])
 const half=axis.map((u)=>g.kind==='sphere'?g.r:Math.abs(u)*g.length/2+
  g.r*(g.kind==='capsule'?1:Math.sqrt(Math.max(0,1-u*u)))) as V
 return {lo:sub(p.p,half),hi:add(p.p,half)}
}
function unique(name:string,names:Set<string>){
 let key=name
 for(let k=2;names.has(key);k++)key=name+' · '+k
 names.add(key)
 return key
}
export function compile(d:Project,options:Mapping={}):Compiled{
 const mapping:Required<Mapping>={density:d.density??2700,envelope:false,visualCollision:false,proxy:'dop',...options}
 finite(mapping.density,true,1e7)
 const frames=frameAtRoot(d),entries:LinkReport[]=[],limits:V[]=[],warnings=new Set<string>(),names=new Set<string>()
 let mass=0,points=0,triangles=0,contacts=0,parts=0,dynamic=true,release=true
 const models=d.links.map((b:Link,index)=>{
  const display=b.visual.length?b.visual:b.collision??[]
  const source=b.inertia?'declared':d.format!=='MJCF'&&d.format!=='RE'&&b.collision?.length?'collision':'visual'
  const reports:PartReport[]=[],masses:MassPart[]=[],components:Component[]=[],missing:string[]=[]
  const colliders:Collider[]=[],todo:{shape:Convex;p:V;e:Entity}[]=[]
  const collision=mapping.visualCollision?display:b.collision??display
  const drawn=display===b.visual?'visual':'collision'
  const included=new Set([...display,...(b.collision??[])])
  for(const e of included){
   const visible=display.includes(e),isCollision=b.collision?.includes(e)??false
   const selected=source==='visual'?b.visual.includes(e):source==='collision'&&isCollision
   const l=local(e.geometry),bounds=worldBox(e,frames[index])
   limits.push(bounds.hi,bounds.lo)
   const comp=estimate(e,mapping,selected)
   if(visible){
    comp.name=unique(comp.name,names)
    comp.group=e.group||b.name
    components.push(comp);parts++
    if(l.mesh){points+=l.mesh.skin.vertices.length;triangles+=l.mesh.skin.faces.length}
   }
   if(selected){
    if(comp.props.mass)masses.push(comp.props)
    if(comp.basis==='unknown')missing.push(e.name)
   }
   const info:PartReport={name:e.name,source:visible?drawn:'collision',basis:comp.basis,
    mass:selected&&comp.basis!=='unknown'?comp.props.mass:undefined,
    volume:l.volume,area:l.area,warning:l.mesh?.warning,checks:l.mesh?.report}
   if(collision.includes(e)){
    for(const proxy of proxies(e.geometry,mapping.proxy,info))todo.push({shape:proxy.shape,p:offset(e,proxy.at),e})
    if(info.proxy?.includes('失败')||info.proxy?.includes('零厚度'))warnings.add(e.name+' · '+info.proxy)
   }
   if(info.warning)warnings.add(e.name+' · '+info.warning)
   reports.push(info)
  }
  const sum=b.inertia??(!missing.length&&masses.length?inertiaAt(combine(masses)):undefined)
  const props=sum??noInertia()
  if(!sum){
   if(b.parent>=0)dynamic=false
   release=false
   warnings.add(b.name+' · 无完整质量分布，'+(b.parent<0?'根体需固定':'仅支持静态检查'))
  }else mass+=sum.mass
  for(const c of todo){
   const result=collider(c.shape,sub(c.p,props.center),c.e.name,c.e.q)
   if(mapping.proxy==='facets'&&c.e.geometry.kind==='mesh'){
    const {stock}=local(c.e.geometry)
    if(stock.kind==='skin')result.refinement=shareSurface(stock.skin)
   }
   colliders.push(result)
  }
  contacts+=colliders.length
  entries.push({name:b.name,origin:!sum?'missing':reports.some(s=>s.basis==='envelope')?'envelope':source,props,parts:reports,contacts:colliders.length})
  return {parts:components,groups:[...new Set(components.map(c=>c.group))],props,colliders}
 })
 const bounds=extent(limits),span=norm(sub(bounds.hi,bounds.lo))
 if(span<1e-8||span>1e6)throw Error('尺寸超出实验范围，请检查输入单位')
 if(!contacts)warnings.add('当前模型没有可用接触面')
 if(entries.some(e=>e.origin==='envelope'))warnings.add('未闭合件使用了显式授权的包围盒估算，包含空腔及孔隙体积')
 if(entries.some(e=>e.parts.some(p=>p.checks&&p.proxy)))warnings.add(mapping.proxy==='facets'?'球和地面按离散三角面接触。其他形状使用外包体，不能识别孔隙。':'三角面接触采用保守凸包围体。凹槽、孔和内腔不参与接触')
 return {models,frames,report:{links:entries,warnings:[...warnings],bounds,span,mass,points,triangles,parts,contacts,dynamic,release}}
}
