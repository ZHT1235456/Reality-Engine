import type {V} from '../math/linear.ts'
import type {VolumeDisplay,WaterSurface} from '../geometry/liquid-surface.ts'
import {surface,type Surface} from './interface.ts'

/** Local positions with outward winding. Optional tag per triangle, not
 * per vertex. Coplanar wet and dry faces are resolved at ray query time. */
export type TraceMesh={
 position:Float32Array
 index:Uint32Array|Uint16Array
 tags?:Uint8Array
 tag?:Surface
 normal?:Float32Array
 uv?:Float32Array
 color?:Float32Array
}

export function plateDimensions(s:VolumeDisplay){
 const small=!!s.capillary
 const wall=small?.00072:.009
 const top=small?s.capillary!.column?wall:0:.008
 const overX=small?wall:.01,overZ=small?wall:.0115
 return {wall,top,overX,overZ,slot:s.gate?.004:0}
}

/** Construct a single solid glass shell, excluding internal seams between
 * panes. Its inside walls are exactly the numerical domain. The chamber
 * has an opaque floor flush with the fluid. The large gate has a lid slot. */
export function glassMesh(s:VolumeDisplay,segments=1):TraceMesh{
 if(!Number.isInteger(segments)||segments<1||segments>96)throw RangeError('Invalid glass resolution')
 const {lo,size}=s
 const hi=lo.map((x,i)=>x+size[i]) as V
 const {wall,top,overX,overZ,slot}=plateDimensions(s)
 const cuts=(d:0|2,over:number)=>{
  const h=hi[d],l=lo[d],x=[l-wall,l,h,h+wall]
  if(top&&over>wall)x.push(l-over,h+over)
  if(d===0&&s.gate)x.push(l+s.gate.x-slot,l+s.gate.x+slot)
  return [...new Set(x)].sort((a,b)=>a-b)
 }
 const plane=[cuts(0,overX),top?[lo[1],hi[1],hi[1]+top]:[lo[1],hi[1]],cuts(2,overZ)]
 // Splitting long planes limits cancellation of secondary ray origins
 // near a water contact line. Subdivide every interval independently,
 // retaining all inner and outer corners, seams and lid openings.
 if(segments>1)for(const axis of plane){
  const edges=axis.slice(),step=Math.max(...size)/segments
  axis.length=0
  for(let i=1;i<edges.length;i++){
   const a=edges[i-1],len=edges[i]-a,n=Math.ceil(len/step)
   for(let j=0;j<n;j++)axis.push(a+len*(j/n))
  }
  axis.push(edges.at(-1)!)
 }
 const solid=(p:V)=>{
  if(p.some((j,d)=>j<0||j>=plane[d].length-1))return false
  const [x,y,z]=p.map((j,d)=>(plane[d][j]+plane[d][j+1])/2)
  if(y>hi[1])return !s.gate||Math.abs(x-lo[0]-s.gate.x)>slot
  return x>lo[0]-wall&&x<hi[0]+wall&&z>lo[2]-wall&&z<hi[2]+wall&&
   (x<lo[0]||x>hi[0]||z<lo[2]||z>hi[2])
 }
 const verts:number[]=[],ids:number[]=[],map=new Map<number,number>()
 const vertex=(p:V)=>{
  const key=(p[0]*plane[1].length+p[1])*plane[2].length+p[2]
  const existing=map.get(key)
  if(existing!==undefined)return existing
  const k=verts.length/3
  for(let d=0;d<3;d++)verts.push(plane[d][p[d]])
  map.set(key,k)
  return k
 }
 for(let i=0;i<plane[0].length-1;i++)for(let j=0;j<plane[1].length-1;j++)
  for(let k=0;k<plane[2].length-1;k++){
   const p:V=[i,j,k]
   if(!solid(p))continue
   for(let d=0;d<3;d++)for(const sign of [-1,1]){
    const q:V=[...p];q[d]+=sign
    if(solid(q))continue
    const a=(d+(sign>0?1:2))%3,b=3-d-a
    const v:V=[...p]
    if(sign>0)v[d]++
    const A=vertex(v)
    v[a]++;const B=vertex(v)
    v[b]++;const C=vertex(v)
    v[a]--;const D=vertex(v)
    ids.push(A,B,C,A,C,D)
   }
  }
 return {position:Float32Array.from(verts),index:Uint32Array.from(ids),tag:surface.glass}
}

/** Keep the original fluid triangle vertices, including dry holes.
 * Remove only the impermeable floor covered by the opaque measuring plate. */
export function liquidMesh(net:Pick<WaterSurface,'spec'|'drawIndices'|'drawVertices'|'length'|'wall'|'xyz'>):TraceMesh{
 const {xyz,drawIndices,drawVertices,length,spec:s}=net
 const position=xyz.slice(0,drawVertices*3)
 const index=new Uint32Array(length),tags=new Uint8Array(length/3)
 let n=0
 for(let i=0;i<length;i+=3){
  const wall=net.wall(i)
  if(wall===-2)continue
  tags[n/3]=wall&&(wall!==2||!s.capillary||s.capillary.column)?surface.wet:surface.free
  for(let j=0;j<3;j++){
   const k=index[n++]=drawIndices[i+j]
   if(wall){
    // The reconstruction can differ from the wall by a float roundoff.
    // Recast the known wall coordinate once, just as the shell does.
    const d=Math.abs(wall)-1
    position[3*k+d]=s.lo[d]+(wall>0?s.size[d]:0)
   }
  }
 }
 return {position,index:index.subarray(0,n),tags:tags.subarray(0,n/3)}
}

export function bedMesh(s:VolumeDisplay):TraceMesh{
 const [x,y,z]=s.lo,[w,,d]=s.size
 return {position:new Float32Array([x,y,z,x+w,y,z,x+w,y,z+d,x,y,z+d]),
  index:new Uint32Array([0,2,1,0,3,2]),tag:surface.bed,
  uv:new Float32Array([0,1,1,1,1,0,0,0])}
}
