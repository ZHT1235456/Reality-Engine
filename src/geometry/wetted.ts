import type {WaterSurface} from './liquid-surface.ts'
import type {V} from '../math/linear.ts'

/** Measurements of the geometric reconstruction only. Area is attributed
 * to a wall if all three triangle vertices are coplanar with its inside. */
export function wetGeometry(net:WaterSurface){
 const {xyz:p,indices:idx,spec:{lo,size}}=net
 const high=size.map((v,i)=>lo[i]+v) as V
 const eps=2e-7
 let volume=0,free=0,area=0,outside=0,zero=0
 const wall=[0,0,0,0,0,0]
 const corner=[Infinity,Infinity,Infinity,Infinity]
 const edge=[Infinity,Infinity,Infinity,Infinity]
 for(let k=0;k<net.vertices;k++){
  const x=p[3*k],y=p[3*k+1],z=p[3*k+2]
  const dy=(y-lo[1])**2
  outside=Math.max(outside,lo[0]-x,lo[1]-y,lo[2]-z,x-high[0],y-high[1],z-high[2])
  for(let j=0;j<2;j++){
   const dx=(x-(j?high:lo)[0])**2
   edge[j]=Math.min(edge[j],dy+dx)
   for(let i=0;i<2;i++){
    const dz=(z-(i?high:lo)[2])**2
    edge[2+i]=Math.min(edge[2+i],dy+dz)
    corner[2*i+j]=Math.min(corner[2*i+j],dx+dy+dz)
   }
  }
 }
 for(let k=0;k<net.length;k+=3){
  const a=3*idx[k],b=3*idx[k+1],c=3*idx[k+2]
  const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2]
  const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2]
  const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx
  const face=.5*Math.sqrt(x*x+y*y+z*z)
  if(face<1e-16)zero++
  area+=face
  volume+=((p[a]-lo[0])*x+(p[a+1]-lo[1])*y+(p[a+2]-lo[2])*z)/6
  let side=-1
  for(let i=0;i<3;i++){
   const v=p[a+i]
   if(Math.abs(p[b+i]-v)>eps||Math.abs(p[c+i]-v)>eps)continue
   if(Math.abs(v-lo[i])<=eps)side=2*i
   if(Math.abs(v-high[i])<=eps)side=2*i+1
  }
  if(side<0)free+=face
  else wall[side]+=face
 }
 return {area,free,volume,wall,wet:wall.reduce((a,b)=>a+b,0),outside,zero,edge:edge.map(Math.sqrt),corner:corner.map(Math.sqrt)}
}

export const wallNames=['全部内壁','左端 · −X','右端 · +X','底板 · −Y','顶盖 · +Y','后壁 · −Z','前壁 · +Z']
export function tankArea(size:V,face:number){
 const area=(d:number)=>size[(d+1)%3]*size[(d+2)%3]
 return face?area((face-1)>>1):2*(area(0)+area(1)+area(2))
}
/** Reuse original triangles and cancel the internal edges of a patch.
 * Different walls have distinct render IDs at the common fold. */
export class WettedPatch{
 indices=new Uint32Array(0)
 boundary=new Uint32Array(0)
 count=0
 ends=0
 area=0
 total=0
 volume=0
 update(net:WaterSurface,face:number){
  if(!Number.isInteger(face)||face<0||face>=wallNames.length)throw RangeError('Invalid tank wall')
  const {drawIndices:ids,length,drawVertices:n,xyz:p}=net
  if(length>this.indices.length){
   this.indices=new Uint32Array(ids.length)
   this.boundary=new Uint32Array(2*ids.length)
  }
  const edges=new Set<number>()
  function toggle(a:number,b:number){
   const key=a<b?a*n+b:b*n+a
   if(!edges.delete(key))edges.add(key)
  }
  let k=0,b=0
  for(let i=0;i<length;i+=3){
   const axis=net.wall(i)
   if(!axis||face&&2*Math.abs(axis)-Number(axis<0)!==face)continue
   const a=ids[i],x=ids[i+1],y=ids[i+2]
   this.indices[k++]=a;this.indices[k++]=x;this.indices[k++]=y
   toggle(a,x);toggle(x,y);toggle(y,a)
  }
  // A PLIC patch may have a hanging vertex at a grid edge. Cancel
  // overlapping intervals by parity, separately on each wall plane.
  const intervals=new Map<string,number[]>()
  for(const key of edges){
   const i=Math.floor(key/n),j=key%n
   if(net.spec.plic){
    let varying=-1
    for(let d=0;d<3;d++)if(p[3*i+d]!==p[3*j+d]){
     if(varying<0)varying=d
     else{varying=-1;break}
    }
    if(varying>=0){
     const a=(varying+1)%3,c=(varying+2)%3
     const code=[varying,p[3*i+a],p[3*i+c],net.normals[3*i+a],net.normals[3*i+c]].join(',')
     let list=intervals.get(code)
     if(!list)intervals.set(code,list=[])
     list.push(i,j)
     continue
    }
   }
   this.boundary[b++]=i;this.boundary[b++]=j
  }
  for(const [key,list] of intervals){
   const d=Number(key[0])
   list.sort((i,j)=>p[3*i+d]-p[3*j+d])
   for(let j=0;j<list.length;j+=2)if(p[3*list[j]+d]!==p[3*list[j+1]+d]){
    this.boundary[b++]=list[j];this.boundary[b++]=list[j+1]
   }
  }
  const g=wetGeometry(net)
  this.area=face?g.wall[face-1]:g.wet
  this.total=tankArea(net.spec.size,face)
  if(net.spec.capillary&&!net.spec.capillary.column&&(face===0||face===4))this.total=face===4?0:this.total-net.spec.size[0]*net.spec.size[2]
  this.volume=g.volume
  this.count=k;this.ends=b
 }
}
