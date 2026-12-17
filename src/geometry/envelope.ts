import {type V,scale,norm2,sub,cross,dot,add} from '../math/linear.ts'
import {type Hull} from './shapes.ts'
import {requireClosed} from './loft.ts'

/** Incremental convex hull of a small point cloud. The seed tetrahedron
 * center remains strictly inside. Interior points are removed at the end. */
export function envelope(points:V[],tolerance=1e-9):Hull{
 const n=points.length
 if(n<4||!points.every(x=>x.every(Number.isFinite)))throw Error('Invalid vertex cloud')
 const far=(value:(p:V)=>number)=>{
  let best=-Infinity,i=-1
  for(let j=0;j<n;j++){
   const a=value(points[j])
   if(a>best){best=a;i=j}
  }
  return i
 }
 const i=far(p=>p[0]),o=points[i],j=far(p=>norm2(sub(o,p))),d=sub(points[j],o)
 const k=far(p=>norm2(cross(d,sub(p,o)))),a=cross(d,sub(points[k],o))
 const l=far(p=>Math.abs(dot(a,sub(p,o))))
 if(Math.abs(dot(a,sub(points[l],o)))<=tolerance*Math.sqrt(norm2(a)))throw Error('Degenerate hull')
 const center=scale(add(add(o,points[j]),add(points[k],points[l])),.25)
 const face=(u:number,v:number,w:number)=>{
  const y=points[u]
  let normal=cross(sub(points[v],y),sub(points[w],y))
  if(dot(normal,sub(center,y))>0){normal=scale(normal,-1);const z=v;v=w;w=z}
  return {ids:[u,v,w],normal,eps:tolerance*Math.sqrt(norm2(normal)),anchor:y}
 }
 let faces=[face(i,j,k),face(i,k,l),face(i,j,l),face(j,k,l)]
 for(let p=0;p<n;p++){
  if(p===i||p===j||p===k||p===l)continue
  const boundary=new Set<number>()
  faces=faces.filter(f=>{
   if(dot(f.normal,sub(points[p],f.anchor))<=f.eps)return true
   for(let t=0;t<3;t++){
    const x=f.ids[t],y=f.ids[(t+1)%3]
    if(!boundary.delete(y*n+x))boundary.add(x*n+y)
   }
   return false
  })
  for(const edge of boundary)faces.push(face(Math.floor(edge/n),edge%n,p))
 }
 const vertices:V[]=[],map=new Map<number,number>()
 const hull:Hull={kind:'hull',vertices,faces:faces.map(f=>f.ids.map(i=>{
  if(!map.has(i)){map.set(i,vertices.length);vertices.push(points[i])}
  return map.get(i)!
 }))}
 requireClosed(hull)
 return hull
}
