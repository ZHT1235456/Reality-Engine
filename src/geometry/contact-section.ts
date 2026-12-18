import {type V,dot,sub,unit,norm,rotate,unrotate,plus,cross,scale,tangent,Y} from '../math/linear.ts'
import type {ContactEvent,ImpactShape} from '../constraints/contact.ts'
import {type Skin} from './loft.ts'
import {triangleTree} from './triangle-tree.ts'
import {convexBoundary} from '../collision/surface-sweep.ts'

export type Pair=[number,number]
export type CutPlane={origin:V;u:V;n:V;w:V}
export type Section=
 |{kind:'circle';center:Pair;r:number}
 |{kind:'plane';side:Pair;limit:number}
 |{kind:'edges';paths:Pair[][];closed:boolean}
 |{kind:'empty'}
export type Sections={plane:CutPlane;parts:[Section,Section];length:number}
export type Facets=(id:string,index:number,triangles:number)=>Skin|undefined

/** Choose +u in the direction of incident tangential slip. The user can
 * turn the section around +n. The velocity components out of plane remain
 * recorded and can be inspected alongside the projection. */
export function impactPlane(e:ContactEvent,angle=0):CutPlane{
 if(!e.sample)throw Error('当前记录没有冲击瞬时位姿')
 const n=e.n
 const v=e.sample.before,slip=plus(v,n,-dot(v,n))
 const x=norm(slip)>1e-10*Math.max(1,norm(v))?unit(slip):tangent(n)
 const u=plus(scale(x,Math.cos(angle)),cross(n,x),Math.sin(angle))
 return {origin:e.x,u,n,w:cross(u,n)}
}
export const projectToPlane=(p:CutPlane,x:V):Pair=>[dot(p.u,x),dot(p.n,x)]
export function meshSlice(s:Skin,n:V,origin:V,u:V,w:V):Section{
 const tree=triangleTree(s),limit=dot(n,origin),bb=tree.boxes,vertices=s.vertices
 const eps=Math.max(1e-13,Math.hypot(bb[0]-bb[3],bb[1]-bb[4],bb[2]-bb[5])*1e-11)
 const distance=new Float64Array(vertices.length).fill(NaN)
 function gap(i:number){
  if(!Number.isNaN(distance[i]))return distance[i]
  const d=dot(n,vertices[i])-limit
  return distance[i]=Math.abs(d)<=eps?0:d
 }
 const seen=new Map<number,number>(),points:Pair[]=[],edges:Pair[]=[]
 // Use a half-open partition at exact vertices. Index intersections
 // by the source edge, not by rounded screen coordinates.
 function point(i:number,j:number){
  const a=gap(i),b=gap(j),p=a===0?i:b===0?j:-1
  const k=p>=0?-1-p:Math.min(i,j)*vertices.length+Math.max(i,j)
  const known=seen.get(k)
  if(known!==undefined)return known
  const at=p>=0?vertices[p]:plus(vertices[i],sub(vertices[j],vertices[i]),a/(a-b))
  const x=sub(at,origin),index=points.length
  points.push([dot(x,u),dot(x,w)]);seen.set(k,index)
  return index
 }
 const coplanar=new Map<number,[number,number]>()
 function parity(i:number,j:number){
  const k=Math.min(i,j)*vertices.length+Math.max(i,j)
  if(!coplanar.delete(k))coplanar.set(k,[i,j])
 }
 const flat=new Map<number,[number,number]>()
 function onPlane(i:number,j:number){
  const k=Math.min(i,j)*vertices.length+Math.max(i,j)
  if(!flat.delete(k))flat.set(k,[i,j])
 }
 const a=n[0]<0?3:0,b=n[1]<0?3:0,c=n[2]<0?3:0
 function cuts(box:Float64Array,i:number){
  return box[i+a]*n[0]+box[i+1+b]*n[1]+box[i+2+c]*n[2]<=limit+eps&&
   box[i+3-a]*n[0]+box[i+4-b]*n[1]+box[i+5-c]*n[2]>=limit-eps
 }
 for(let node=0;node<tree.nodes;){
  if(!cuts(tree.boxes,node*6)){node=tree.escape[node];continue}
  for(let j=tree.start[node];j<tree.end[node];j++){
   const i=tree.order[j]
   if(!cuts(tree.bounds,6*i))continue
   const f=s.faces[i],x=gap(f[0]),y=gap(f[1]),z=gap(f[2])
   if(x===0&&y===0&&z===0){
    for(let k=0;k<3;k++)parity(f[k],f[(k+1)%3])
    continue
   }
   if((x<=0&&y<=0&&z<=0)||(x>0&&y>0&&z>0))continue
   let hit=-1
   for(let k=0;k<3;k++){
    const p=f[k],q=f[(k+1)%3]
    if((gap(p)>0)===(gap(q)>0))continue
    const t=point(p,q)
    if(hit<0)hit=t
    else if(hit!==t){
     if(+(x===0)+ +(y===0)+ +(z===0)===2){
      const ids=f.filter(id=>!gap(id))
      onPlane(ids[0],ids[1])
     }else edges.push([hit,t])
    }
   }
  }
  node++
 }
 for(const [k,e] of coplanar)flat.set(k,e)
 for(const [i,j] of flat.values())edges.push([point(i,i),point(j,j)])
 if(!edges.length)return {kind:'empty'}
 const adj=points.map(()=>[] as number[])
 for(const [i,[a,b]] of edges.entries()){
  adj[a].push(i);adj[b].push(i)
 }
 const used=new Uint8Array(edges.length),paths:Pair[][]=[]
 let closed=true
 function trace(i:number){
  let j=i
  const path=[points[j]]
  for(;;){
   const e=adj[j].find(k=>!used[k])
   if(e===undefined)break
   used[e]=1
   const [a,b]=edges[e]
   j=a===j?b:a
   path.push(points[j])
   if(i===j)break
  }
  if(path.length>1){paths.push(path);if(j!==i)closed=false}
 }
 for(let j=0;j<adj.length;j++)if(adj[j].length%2)trace(j)
 for(let j=0;j<edges.length;j++)if(!used[j])trace(edges[j][0])
 return {kind:'edges',paths,closed}
}
function cut(plane:CutPlane,item:ImpactShape,id:string,facets:Facets):[Section,number]{
 const {p,q,shape}=item,x=sub(p,plane.origin)
 if(shape.kind==='sphere'){
  const d=dot(x,plane.w),r=Math.sqrt(Math.max(0,shape.r**2-d*d))
  return [r?{kind:'circle',center:projectToPlane(plane,x),r}:{kind:'empty'},shape.r]
 }
 if(shape.kind==='plane'){
  const n=rotate(q,Y),side=projectToPlane(plane,n),limit=dot(n,x)
  return [{kind:'plane',side,limit},Infinity]
 }
 const mesh=shape.kind==='facets'?facets(id,item.index,shape.triangles):convexBoundary(shape)
 if(!mesh)throw Error('原装配三角面和记录不一致')
 const box=triangleTree(mesh).boxes
 return [meshSlice(mesh,unrotate(q,plane.w),unrotate(q,scale(x,-1)),unrotate(q,plane.u),unrotate(q,plane.n)),.5*Math.hypot(box[0]-box[3],box[1]-box[4],box[2]-box[5])]
}
export function contactSection(e:ContactEvent,facets:Facets,angle=0):Sections{
 const plane=impactPlane(e,angle)
 const [a,sa]=cut(plane,e.sample!.a,e.a,facets)
 const [b,sb]=cut(plane,e.sample!.b,e.b,facets)
 return {plane,parts:[a,b],length:Math.min(sa,sb)}
}
