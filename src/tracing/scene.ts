import {diag,inverse,mv,scale,type M,type V} from '../math/linear.ts'
import type {TraceMesh} from './mesh.ts'
import {Trees} from './bvh.ts'

export type Placement={
 mesh:TraceMesh
 material:number
 linear?:M
 translation?:V
 name?:string
 /** Dry pad bonded to the exterior of a glass window. */
 bonded?:boolean
}
export type Layout={
 origin:V
 span:number
 root:number
 nodes:Float32Array<ArrayBuffer>
 vertices:Float32Array<ArrayBuffer>
 faces:Uint32Array<ArrayBuffer>
 instances:Float32Array<ArrayBuffer>
 names:string[]
 stats:{primitives:number;drawn:number;shapes:number;instances:number;nodes:number;leaves:number;depth:number;bytes:number}
}

/** Normal octahedron encoding to two signed, normalized 16-bit values. */
export function encodeNormal(x:number,y:number,z:number){
 const len=Math.abs(x)+Math.abs(y)+Math.abs(z)
 if(!len)return 0
 x/=len;y/=len
 if(z<0){
  const t=(1-Math.abs(y))*(x<0?-1:1)
  y=(1-Math.abs(x))*(y<0?-1:1);x=t
 }
 return (Math.round(x*32767)&65535)|(Math.round(y*32767)<<16)
}
export function decodeNormal(u:number):V{
 let x=(u<<16>>16)/32767,y=(u>>16)/32767
 const z=1-Math.abs(x)-Math.abs(y),t=Math.max(0,-z)
 x+=x>=0?-t:t;y+=y>=0?-t:t
 const l=Math.hypot(x,y,z)
 return [x/l,y/l,z/l]
}
const byte=(x:number)=>Math.max(0,Math.min(255,Math.round(x*255)))

function geometryBounds(mesh:TraceMesh){
 const {position:p,index:idx}=mesh
 const box=new Float64Array(idx.length*2)
 for(let i=0;i<idx.length;i+=3){
  const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2]
  for(let d=0;d<3;d++){
   const u=p[a+d],v=p[b+d],w=p[c+d]
   box[2*i+d]=Math.min(u,v,w)
   box[2*i+3+d]=Math.max(u,v,w)
   if(!Number.isFinite(u+v+w))throw Error('Invalid triangle index or vertex')
  }
 }
 return box
}

/** Geometry is shared by identity. Single precision storage, double
 * precision construction. Work in coordinates relative to the view target
 * to preserve small clearances at large world positions. */
export function buildScene(objects:Placement[],span:number,origin:V=[0,0,0]):Layout{
 if(!(span>0&&Number.isFinite(span))||!origin.every(Number.isFinite)||!objects.length)
  throw Error('Invalid scene bounds or no visible faces')
 const meshes=new Map<TraceMesh,number>()
 let nt=0,nv=0,drawn=0
 for(const o of objects){
  const m=o.mesh
  const n=m.position.length/3
  if(!Number.isInteger(n)||!n||m.index.length%3||!m.index.length||
   m.normal&&m.normal.length!==n*3||m.uv&&m.uv.length!==n*2||m.color&&m.color.length!==n*3||
   m.tags&&m.tags.length!==m.index.length/3)throw Error('Invalid triangle buffers')
  if(!Number.isSafeInteger(o.material)||o.material<0)throw Error('Invalid material index')
  drawn+=m.index.length/3
  if(meshes.has(m))continue
  meshes.set(m,-1);nt+=m.index.length/3;nv+=n
 }
 const ni=objects.length
 if(Math.max(nt*16,nv*32,ni*64)>512*1024*1024||nt+ni>8_000_000)
  throw Error('光线场景过大。请隐藏部分装配后重试。')
 const trees=new Trees(nt+ni)
 const vertices=new Float32Array(nv*8),vi=new Uint32Array(vertices.buffer)
 const faces=new Uint32Array(nt*4)
 let offset=0,tri=0
 for(const mesh of meshes.keys()){
  const {position:p,normal,uv,color,index,tag,tags}=mesh
  for(let i=0;i<p.length/3;i++){
   const k=8*(offset+i)
   for(let d=0;d<3;d++)vertices[k+d]=p[3*i+d]
   vi[k+3]=normal?encodeNormal(normal[3*i],normal[3*i+1],normal[3*i+2]):0
   if(uv){vertices[k+4]=uv[2*i];vertices[k+5]=uv[2*i+1]}
   vi[k+6]=color?0xff000000|byte(color[3*i])|byte(color[3*i+1])<<8|byte(color[3*i+2])<<16:0xffffffff
   vi[k+7]=normal?1:0
  }
  const {root,order}=trees.add(geometryBounds(mesh),tri)
  meshes.set(mesh,root)
  for(let i=0;i<order.length;i++){
   const j=order[i],k=4*tri++
   for(let d=0;d<3;d++)faces[k+d]=offset+index[3*j+d]
   faces[k+3]=tags?.[j]??tag??0
  }
  offset+=p.length/3
 }
 const bounds=new Float64Array(6*ni)
 const transforms=new Float32Array(16*ni),ints=new Uint32Array(transforms.buffer)
 objects.forEach((o,i)=>{
  const a=o.linear??diag(1),b=o.translation??[0,0,0]
  const inv=inverse(a)
  const t=b.map((x,d)=>x-origin[d]) as V
  const shift=scale(mv(inv,t),-1)
  const root=meshes.get(o.mesh)!
  for(let d=0;d<3;d++){
   let x=t[d],y=t[d]
   for(let j=0;j<3;j++){
    const k=a[d*3+j],p=k*trees.f[8*root+j],q=k*trees.f[8*root+4+j]
    x+=Math.min(p,q);y+=Math.max(p,q)
    transforms[16*i+4*d+j]=inv[3*d+j]
   }
   if(!Number.isFinite(x+y+shift[d]))throw Error('Invalid instance transform')
   const pad=span*3e-7
   bounds[6*i+d]=x-pad;bounds[6*i+3+d]=y+pad
   transforms[16*i+4*d+3]=shift[d]
  }
  ints[16*i+12]=root;ints[16*i+13]=o.material;ints[16*i+14]=i;ints[16*i+15]=o.bonded?1:0
 })
 const {root,order}=trees.add(bounds,0,1)
 const nodes=trees.f.slice(0,8*trees.used)
 const instances=new Float32Array(16*ni),oi=new Uint32Array(instances.buffer)
 const names:string[]=[]
 order.forEach((j,i)=>{
  oi.set(ints.subarray(j*16,j*16+16),i*16)
  names.push(objects[j].name??'')
 })
 const bytes=vertices.byteLength+faces.byteLength+nodes.byteLength+instances.byteLength
 return {origin,span,nodes,instances,vertices,faces,root,names,
  stats:{primitives:nt,drawn,shapes:meshes.size,instances:ni,nodes:trees.used,leaves:trees.leaves,depth:trees.depth,bytes}}
}
