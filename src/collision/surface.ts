import {type V,add,sub,plus,cross,dot,norm2,norm,unit,rotate,unrotate,Y} from '../math/linear.ts'
import {type Geometry,closestTriangle} from '../geometry/shapes.ts'
import type {Skin} from '../geometry/loft.ts'
import {triangleTree,vertexFans} from '../geometry/triangle-tree.ts'
import type {Hit} from './narrow.ts'

const adjacency=new WeakMap<Skin,ReturnType<typeof vertexFans>>()
/** Check the local Voronoi region. An apparent closest point on an
 * internal triangulation edge is not a contact if moving into the
 * neighboring triangle decreases the distance to the sphere centre. */
export function isMinimum(s:Skin,tri:number,feature:number,x:V,p:V){
 if(feature===6)return true
 let fan=adjacency.get(s)
 if(!fan){fan=vertexFans(s);adjacency.set(s,fan)}
 const f=s.faces[tri],k=feature%3,u=f[k],v=feature>=3?f[(k+1)%3]:-1
 const d=sub(p,x),length=norm(d)
 for(let slot=fan.first[u];slot>=0;slot=fan.next[slot]){
  const t=Math.floor(slot/3)
  if(t===tri)continue
  const g=s.faces[t]
  if(v>=0&&!g.includes(v))continue
  for(const j of g)if(j!==u&&j!==v){
   const q=sub(s.vertices[j],x)
   if(dot(d,q)>length*(2e-12+1e-11*norm(q)))return false
  }
 }
 return true
}
/** Sphere first, normal from sphere into mesh, two-sided boundary. */
export function sphereSurface(a:Geometry,b:Geometry,margin:number):Hit[]{
 if(a.shape.kind!=='sphere'||!b.refinement)return []
 const s=b.refinement,t=triangleTree(s)
 const p=unrotate(b.q,sub(a.p,b.p)),r=a.shape.r,R=r+margin
 const hits:Hit[]=[],region={feature:6}
 t.query([p[0]-R,p[1]-R,p[2]-R],[p[0]+R,p[1]+R,p[2]+R],i=>{
  const f=s.faces[i],v=s.vertices,u=v[f[0]],y=v[f[1]],z=v[f[2]]
  const x=closestTriangle(p,u,y,z,region)
  const delta=sub(x,p),d2=norm2(delta)
  if(d2>R*R||!isMinimum(s,i,region.feature,x,p))return
  const depth=r-Math.sqrt(d2)
  const n=rotate(b.q,d2>1e-28?unit(delta):unit(cross(sub(z,u),sub(y,u))))
  const h={n,depth,x:plus(a.p,n,r-depth*.5)}
  for(let j=0;j<hits.length;j++)if(dot(n,hits[j].n)>1-1e-9){
   if(hits[j].depth<h.depth)hits[j]=h
   return
  }
  hits.push(h)
 })
 return hits
}
export function planeSurface(a:Geometry,b:Geometry,margin:number):Hit[]{
 const s=b.refinement!
 const n=rotate(a.q,Y),u=unrotate(b.q,n),offset=dot(n,sub(a.p,b.p))
 const hits:Hit[]=[],seen=new Set<number>()
 triangleTree(s).below(u,offset+margin,i=>{
  for(const k of s.faces[i]){
   if(seen.has(k))continue
   seen.add(k)
   const depth=offset-dot(u,s.vertices[k])
   if(depth>=-margin){
    const x=add(b.p,rotate(b.q,s.vertices[k]))
    hits.push({n,depth,x:plus(x,n,depth*.5)})
   }
  }
 })
 return hits
}
