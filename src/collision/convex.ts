import {add,sub,scale,plus,norm2,norm,dot,cross,unit,tangent,zero,rotate,unrotate,axes,det,rows,type V} from '../math/linear.ts'
import {support,type Geometry} from '../geometry/shapes.ts'
type Vertex={a:V;b:V;x:V}
type Simplex={vertices:Vertex[];weights:number[];x:V}
export type Proximity={gap:number;n:V;a:V;b:V;iterations:number;converged:boolean}
function extreme(s:Geometry,d:V){
 if(s.shape.kind==='plane')throw Error('GJK requires bounded convex shapes')
 return add(s.p,rotate(s.q,support(s.shape,unrotate(s.q,d))))
}
function point(a:Geometry,b:Geometry,d:V):Vertex{
 const u=extreme(a,d),v=extreme(b,scale(d,-1))
 return {a:u,b:v,x:sub(u,v)}
}
// Closest point to zero in the affine subspace of a simplex face.
function barycentric(v:Vertex[],p:V=zero()):number[]|undefined{
 if(v.length===1)return [1]
 const a=v[0].x,b=sub(v[1].x,a),q=sub(p,a),bb=norm2(b)
 if(bb<1e-28)return
 if(v.length===2){const t=dot(b,q)/bb;return [1-t,t]}
 const c=sub(v[2].x,a),bc=cross(b,c),nn=norm2(bc)
 if(nn<1e-24*bb*norm2(c)||nn===0)return
 if(v.length===3){
  const t=dot(cross(q,c),bc)/nn,u=dot(cross(b,q),bc)/nn
  return [1-t-u,t,u]
 }
 const d=sub(v[3].x,a),den=dot(bc,d)
 if(Math.abs(den)<1e-14*Math.sqrt(nn*norm2(d))||!den)return
 const t=dot(cross(c,d),q)/den,u=dot(cross(d,b),q)/den,w=dot(bc,q)/den
 return [1-t-u-w,t,u,w]
}
function average(v:Vertex[],w:number[],key:keyof Vertex){return v.reduce((s,t,i)=>plus(s,t[key],w[i]),zero())}
/** Johnson subalgorithm by exhaustive Voronoi candidates (at most 15 faces). */
function closest(v:Vertex[]):Simplex{
 let best:Simplex={x:v[0].x,vertices:[v[0]],weights:[1]}
 for(let mask=2;mask<1<<v.length;mask++){
  const vertices=v.filter((_,j)=>mask&(1<<j)),weights=barycentric(vertices)
  if(!weights||weights.some(t=>t< -1e-12))continue
  const x=average(vertices,weights,'x')
  if(norm2(x)<norm2(best.x))best={vertices,weights,x}
 }
 return best
}
export function gjk(a:Geometry,b:Geometry,eps=1e-9){
 let s=closest([point(a,b,unit(sub(b.p,a.p)))])
 let converged=false,i=0
 for(;i<64;i++){
  const dist=norm(s.x)
  if(dist<=eps){converged=true;break}
  const z=point(a,b,scale(s.x,-1/dist))
  if(dist*dist-dot(z.x,s.x)<=eps*dist||s.vertices.some(v=>norm2(sub(v.x,z.x))<eps**2)){
   converged=true;break
  }
  if(s.vertices.length===4)break
  s=closest([...s.vertices,z])
 }
 const result:Proximity={a:average(s.vertices,s.weights,'a'),b:average(s.vertices,s.weights,'b'),gap:norm(s.x),n:unit(scale(s.x,-1)),iterations:i+1,converged}
 return {result,simplex:s.vertices,intersect:result.gap<=eps}
}
type Face={i:number;j:number;k:number;n:V;d:number}
function face(v:Vertex[],i:number,j:number,k:number,opposite?:number):Face|undefined{
 const p=v[i].x,c=cross(sub(v[j].x,p),sub(v[k].x,p))
 if(norm2(c)<1e-28)return
 const n=unit(c),d=dot(n,p)
 return (opposite!==undefined?dot(n,sub(v[opposite].x,p))>0:d<0)?{i,j:k,k:j,n:scale(n,-1),d:-d}:{i,j,k,n,d}
}
/** Degenerate GJK intersections may terminate on a segment/face. Grow a containing seed. */
function tetra(a:Geometry,b:Geometry,s:Vertex[]){
 const v=[...s]
 if(v.length===4)return v
 const ds=axes.slice()
 if(v.length>=2){
  const u=unit(sub(v[1].x,v[0].x)),t=tangent(u)
  ds.push(t,cross(u,t))
  if(v.length===3)ds.push(unit(cross(u,sub(v[2].x,v[0].x))))
 }
 for(const d of ds)for(const sign of [-1,1]){
  const p=point(a,b,scale(d,sign))
  if(!v.some(w=>norm2(sub(p.x,w.x))<1e-24))v.push(p)
 }
 let chosen:Vertex[]|undefined,score=-Infinity
 for(let i=0;i<v.length;i++)for(let j=i+1;j<v.length;j++)for(let k=j+1;k<v.length;k++)for(let l=k+1;l<v.length;l++){
  const q=[v[i],v[j],v[k],v[l]],w=barycentric(q)
  if(!w||Math.min(...w)< -1e-10)continue
  const vol=Math.abs(det(rows(sub(v[j].x,v[i].x),sub(v[k].x,v[i].x),sub(v[l].x,v[i].x))))
  const value=(1e-9+Math.min(...w))*vol
  if(value>score){score=value;chosen=q}
 }
 return chosen
}
export function epa(a:Geometry,b:Geometry,s:Vertex[],eps=1e-7,iterations=96):Proximity|undefined{
 const v=tetra(a,b,s)
 if(!v)return
 let fs=[face(v,0,1,2,3),face(v,0,2,3,1),face(v,0,3,1,2),face(v,1,3,2,0)].filter((x):x is Face=>!!x)
 for(let it=0;it<iterations&&fs.length;it++){
  const f=fs.reduce((a,b)=>a.d<b.d?a:b)
  const w=point(a,b,f.n),gain=dot(f.n,w.x)-f.d
  if(gain<=eps||it===iterations-1||v.some(x=>norm2(sub(w.x,x.x))<eps*eps)){
   const cp=closest([v[f.i],v[f.j],v[f.k]])
   return {gap:-Math.max(0,f.d),n:f.n,a:average(cp.vertices,cp.weights,'a'),b:average(cp.vertices,cp.weights,'b'),iterations:it+1,converged:gain<=eps}
  }
  const horizon=new Map<string,[number,number]>()
  function edge(i:number,j:number){
   if(!horizon.delete(j+'|'+i))horizon.set(i+'|'+j,[i,j])
  }
  fs=fs.filter(g=>{
   if(dot(g.n,w.x)-g.d<1e-12)return true
   edge(g.i,g.j);edge(g.j,g.k);edge(g.k,g.i);return false
  })
  v.push(w)
  for(const [i,j] of horizon.values()){const g=face(v,i,j,v.length-1);if(g)fs.push(g)}
 }
}
export function proximity(a:Geometry,b:Geometry):Proximity{
 const {result,simplex,intersect}=gjk(a,b)
 if(!intersect)return result
 const penetration=epa(a,b,simplex)
 if(penetration){penetration.iterations+=result.iterations;return penetration}
 return {...result,converged:false}
}
