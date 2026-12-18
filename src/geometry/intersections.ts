/** Triangle self-intersections, using adaptive orientation signs on the
 * welded input. No metric tolerance is added to these predicates. Shared
 * topological vertices and edges are allowed, overlapping interiors are not. */
import {orient2d,orient3d} from 'robust-predicates'
import {type V,cross,sub} from '../math/linear.ts'
import type {Skin} from './loft.ts'
import {triangleTree} from './triangle-tree.ts'

const side=(a:V,b:V,c:V,d:V)=>Math.sign(orient3d(a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2],d[0],d[1],d[2]))
const same=(x:number,y:number,z:number)=>(x>=0&&y>=0&&z>=0)||(x<=0&&y<=0&&z<=0)
function flat(a:V,b:V,c:V){
 const n=cross(sub(b,a),sub(c,a))
 let k=Math.abs(n[0])>Math.abs(n[1])?0:1
 if(Math.abs(n[2])>Math.abs(n[k]))k=2
 const x=(k+1)%3,y=(k+2)%3
 const s=(p:V,q:V,r:V)=>Math.sign(orient2d(p[x],p[y],q[x],q[y],r[x],r[y]))
 const within=(p:V)=>same(s(a,b,p),s(b,c,p),s(c,a,p))
 function edge(p:V,q:V,u:V,v:V){
  if(Math.max(p[x],q[x])<Math.min(u[x],v[x])||Math.min(p[x],q[x])>Math.max(u[x],v[x])||
     Math.max(p[y],q[y])<Math.min(u[y],v[y])||Math.min(p[y],q[y])>Math.max(u[y],v[y]))return false
  return s(p,q,u)*s(p,q,v)<=0&&s(u,v,p)*s(u,v,q)<=0
 }
 const segment=(p:V,q:V)=>within(p)||within(q)||edge(p,q,a,b)||edge(p,q,b,c)||edge(p,q,c,a)
 return {s,segment}
}
function pierces(a:V,b:V,c:V,p:V,q:V,dp:number,dq:number){
 if(dp*dq>0)return false
 if(!dp&&!dq)return flat(a,b,c).segment(p,q)
 return same(side(p,q,a,b),side(p,q,b,c),side(p,q,c,a))
}
function overlap(a:V,b:V,c:V,p:V,q:V,r:V){
 const x=side(a,b,c,p),y=side(a,b,c,q),z=side(a,b,c,r)
 if(x&&x===y&&x===z)return false
 const u=side(p,q,r,a),v=side(p,q,r,b),w=side(p,q,r,c)
 if(u&&u===v&&u===w)return false
 return pierces(a,b,c,p,q,x,y)||pierces(a,b,c,q,r,y,z)||pierces(a,b,c,r,p,z,x)||
  pierces(p,q,r,a,b,u,v)||pierces(p,q,r,b,c,v,w)||pierces(p,q,r,c,a,w,u)
}
export function crossedFaces(mesh:Skin,i:number,j:number){
 const f=mesh.faces[i],g=mesh.faces[j],v=mesh.vertices
 const a=g.indexOf(f[0]),b=g.indexOf(f[1]),c=g.indexOf(f[2]),hits=+(a>=0)+ +(b>=0)+ +(c>=0)
 if(!hits)return overlap(v[f[0]],v[f[1]],v[f[2]],v[g[0]],v[g[1]],v[g[2]])
 if(hits===1){
  const k=a>=0?0:b>=0?1:2,m=g.indexOf(f[k])
  const u=v[f[k]],x=v[f[(k+1)%3]],y=v[f[(k+2)%3]],p=v[g[(m+1)%3]],q=v[g[(m+2)%3]]
  const dp=side(u,x,y,p),dq=side(u,x,y,q)
  if(dp*dq>0)return false
  if(pierces(u,x,y,p,q,dp,dq))return true
  return pierces(u,p,q,x,y,side(u,p,q,x),side(u,p,q,y))
 }
 if(hits===3)return true
 const k=a<0?0:b<0?1:2
 const u=v[f[(k+1)%3]],w=v[f[(k+2)%3]],x=v[f[k]],y=v[g[2-a-b-c]]
 if(side(u,w,x,y))return false
 const {s}=flat(u,w,x)
 return s(u,w,x)*s(u,w,y)>=0
}

export function findIntersection(skin:Skin,maxPairs=Math.max(800000,150*skin.faces.length)){
 const t=triangleTree(skin),bb=t.bounds
 let count=0,pair:[number,number]|undefined
 for(let i=0;i<t.count&&!pair;i++){
  const k=i*6
  t.query([bb[k],bb[k+1],bb[k+2]],[bb[k+3],bb[k+4],bb[k+5]],j=>{
   if(j<=i)return
   if(++count>maxPairs)return true
   if(crossedFaces(skin,i,j)){pair=[i,j];return true}
  })
  if(count>maxPairs)break
 }
 return {count,pair,over:count>maxPairs}
}

/** Each edge has exactly two neighbors at this stage. Check that every
 * vertex has a single fan. Edge valence alone misses pinched surfaces. */
export function pinchedVertex(skin:Skin,opposite:Int32Array){
 const seen=new Uint8Array(opposite.length),has=new Uint8Array(skin.vertices.length)
 for(let e=0;e<seen.length;e++){
  if(seen[e])continue
  const target=skin.faces[Math.floor(e/3)][e%3]
  if(has[target])return target
  has[target]=1
  let face=Math.floor(e/3),edge=e
  do{
   const k=skin.faces[face].indexOf(target)
   seen[3*face+k]=1
   const neighbor=Math.abs(opposite[edge])-1
   face=Math.floor(neighbor/3)
   const idx=skin.faces[face].indexOf(target)
   edge=3*face+(neighbor%3===idx?(idx+2)%3:idx)
  }while(face!==Math.floor(e/3))
 }
 return -1
}
