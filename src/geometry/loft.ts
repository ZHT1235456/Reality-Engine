import {type V,cross,sub,norm,dot,zero} from '../math/linear.ts'
import {boxFaces,vertices,box,type Hull} from './shapes.ts'

/** An oriented skin can be concave. It is not a collision hull. */
export type Skin={vertices:V[],faces:number[][];smooth?:boolean}
export const boxSkin=(size:V,center:V=zero()):Skin=>({
 vertices:vertices(box(...size)).map(p=>[p[0]+center[0],p[1]+center[1],p[2]+center[2]]),
 faces:boxFaces.map(f=>f.slice())
})
/** Sections have monotonically increasing X. Their yz polygons have
 * counter-clockwise orientation looking at the bow from outside (+X). */
export function loft(rings:V[][],reverseDiagonal=false):Skin{
 const m=rings[0]?.length??0
 if(m<3||rings.length<2||rings.some(r=>r.length!==m))throw Error('Mismatched transverse sections')
 const faces:number[][]=[]
 const points=rings.flat()
 for(let i=0;i<rings.length;i++){
  const ring=rings[i],x=ring[0][0]
  if(!ring.every(p=>p[0]===x&&p.every(Number.isFinite))||i&&x<=rings[i-1][0][0])throw Error('Invalid section stations')
  let area=0
  for(let j=0;j<m;j++){
   const a=i*m+j,b=i*m+(j+1)%m
   area+=points[a][1]*points[b][2]-points[a][2]*points[b][1]
   if(i&&reverseDiagonal)faces.push([a-m,b-m,a],[b-m,b,a])
   else if(i)faces.push([a-m,b-m,b],[a-m,b,a])
  }
  if(!(area>0))throw Error('Cross-section must have positive area')
 }
 const ring=Array.from({length:m},(_,j)=>j)
 faces.push(ring.slice().reverse(),ring.map(i=>i+(rings.length-1)*m))
 return {vertices:points,faces}
}
/** Enclosed shell material between two consistently oriented skins. */
export function shell(outer:Skin,inside:Skin):Skin{
 const n=outer.vertices.length
 return {vertices:[...outer.vertices,...inside.vertices],
  faces:[...outer.faces,...inside.faces.map(f=>f.map(i=>n+i).reverse())]}
}
export function requireClosed(mesh:Skin){
 const edges=new Set<number>(),N=mesh.vertices.length
 for(const f of mesh.faces){
  if(f.length<3)throw Error('Degenerate face')
  for(let j=0;j<f.length;j++){
   const a=f[j],b=f[(j+1)%f.length],key=a*N+b
   if(!mesh.vertices[a]||!mesh.vertices[b]||a===b||edges.has(key))throw Error('Invalid edge orientation')
   edges.add(key)
  }
 }
 for(const key of edges)if(!edges.has((key%N)*N+Math.floor(key/N)))throw Error('Open boundary')
}
export function triangles(s:Skin,apply:(a:V,b:V,c:V)=>void){
 for(const f of s.faces)for(let j=1;j+1<f.length;j++)apply(s.vertices[f[0]],s.vertices[f[j]],s.vertices[f[j+1]])
}
export function area(s:Skin){
 let sum=0
 triangles(s,(a,b,c)=>sum+=.5*norm(cross(sub(b,a),sub(c,a))))
 return sum
}
/** Assert global half-space consistency before use as a convex collider. */
export function asConvex(s:Skin):Hull{
 for(const f of s.faces){
  const a=s.vertices[f[0]],n=cross(sub(s.vertices[f[1]],a),sub(s.vertices[f[2]],a))
  const u=norm(n)
  if(u<1e-14||s.vertices.some(p=>dot(n,sub(p,a))>1e-9*u))throw Error('Non-convex proxy')
 }
 return {...s,kind:'hull'}
}
