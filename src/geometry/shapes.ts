import {add,axes,clamp,cross,diag,dot,identity,madd,mul,mv,norm,norm2,outer,plus,rotate,scale,sub,times,transform,unit,zero,type M,type Q,type V} from '../math/linear.ts'

export type Sphere={kind:'sphere',r:number}
export type Box={kind:'box',half:V}
export type Hull={kind:'hull',vertices:V[],faces:number[][]}
export type Convex=Sphere|Box|Hull
export type Plane={kind:'plane'}
export type Shape=Convex|Plane
export type Collider={shape:Shape,offset:V,q:Q,tag:string;refinement?:import('./loft.ts').Skin}
export type Pose={p:V,q:Q}
export type Geometry=Pose & Collider
export type MassPart={mass:number,center:V,inertia:M}
export type Bounds={lo:V,hi:V}

function positive(...v:number[]){if(v.some(x=>!Number.isFinite(x)||x<=0))throw Error('Expected positive finite dimensions')}
export const sphere=(r:number):Sphere=>{positive(r);return {kind:'sphere',r}}
/** Full extents. */
export const box=(x:number,y:number,z:number):Box=>{positive(x,y,z);return {kind:'box',half:[x/2,y/2,z/2]}}
export const plane=():Plane=>({kind:'plane'})
export const collider=(shape:Shape,offset:V=zero(),tag='',q:Q=identity()):Collider=>({shape,offset,tag,q})
export const worldShape=(body:Pose,c:Collider):Geometry=>({...c,p:add(body.p,rotate(body.q,c.offset)),q:mul(body.q,c.q)})
export function vertices(s:Box|Hull):V[]{
 if(s.kind==='hull')return s.vertices
 const [x,y,z]=s.half
 return [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]]
}
export const boxFaces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[1,2,6,5],[0,4,7,3]]
export const faces=(s:Box|Hull)=>s.kind==='box'?boxFaces:s.faces
export function pointInBox(x:V,h:V):V{return [clamp(x[0],-h[0],h[0]),clamp(x[1],-h[1],h[1]),clamp(x[2],-h[2],h[2])]}
/** Optional feature in local triangle order. 0..2 vertices, 3..5 edges
 * AB, BC, CA, and 6 for an interior projection. */
export function closestTriangle(p:V,a:V,b:V,c:V,region?:{feature:number}):V{
 const ab=sub(b,a),ac=sub(c,a),ap=sub(p,a),d1=dot(ab,ap),d2=dot(ac,ap)
 if(d1<=0&&d2<=0){if(region)region.feature=0;return a}
 const bp=sub(p,b),d3=dot(ab,bp),d4=dot(ac,bp)
 if(d3>=0&&d4<=d3){if(region)region.feature=1;return b}
 const vc=d1*d4-d3*d2
 if(vc<=0&&d1>=0&&d3<=0){if(region)region.feature=3;return plus(a,ab,d1/(d1-d3))}
 const cp=sub(p,c),d5=dot(ab,cp),d6=dot(ac,cp)
 if(d6>=0&&d5<=d6){if(region)region.feature=2;return c}
 const vb=d5*d2-d1*d6
 if(vb<=0&&d2>=0&&d6<=0){if(region)region.feature=5;return plus(a,ac,d2/(d2-d6))}
 const va=d3*d6-d5*d4
 if(va<=0&&d4>=d3&&d5>=d6){if(region)region.feature=4;return plus(b,sub(c,b),(d4-d3)/(d4-d3+d5-d6))}
 if(region)region.feature=6
 const inv=1/(va+vb+vc)
 return plus(plus(a,ab,vb*inv),ac,vc*inv)
}
export const support=(s:Convex,d:V):V=>{
 if(s.kind==='sphere')return scale(unit(d),s.r)
 if(s.kind==='box')return s.half.map((v,i)=>d[i]<0?-v:v) as V
 return s.vertices.reduce((best,v)=>dot(v,d)>dot(best,d)?v:best)
}
export function radius(s:Shape):number{
 switch(s.kind){
 case 'sphere':return s.r
 case 'box':return norm(s.half)
 case 'plane':return Infinity
 case 'hull':return Math.max(...s.vertices.map(norm))
 }
}
export function bounds(g:Geometry):Bounds{
 let half:V=zero()
 const s=g.shape
 switch(s.kind){
 case 'plane': half=[Infinity,Infinity,Infinity];break
 case 'sphere':half=[s.r,s.r,s.r];break
 case 'box':{
   const dirs=axes.map(a=>rotate(g.q,a))
   half=axes.map((_,j)=>dirs.reduce((sum,d,i)=>sum+Math.abs(d[j])*s.half[i],0)) as V
   break
 }
 case 'hull':{
   const lo:V=[Infinity,Infinity,Infinity],hi:V=scale(lo,-1)
   for(const v of s.vertices){
     const x=add(g.p,rotate(g.q,v))
     for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],x[i]);hi[i]=Math.max(hi[i],x[i])}
   }
   return {lo,hi}
 }
 }
 return {lo:sub(g.p,half),hi:add(g.p,half)}
}
export function boxInertia(m:number,half:V):M{
 const [x,y,z]=half
 return diag(m*(y*y+z*z)/3,m*(x*x+z*z)/3,m*(x*x+y*y)/3)
}
export const parallelAxis=(m:number,r:V)=>times(madd(diag(norm2(r)),outer(r,r),-1),m)
export function combine(parts:MassPart[]):MassPart{
 const mass=parts.reduce((s,p)=>s+p.mass,0)
 positive(mass)
 const center=scale(parts.reduce((s,p)=>plus(s,p.center,p.mass),zero()),1/mass)
 const inertia=parts.reduce((s,p)=>madd(madd(s,p.inertia),parallelAxis(p.mass,sub(p.center,center))),diag(0))
 return {mass,center,inertia}
}
/** Exact integration by signed tetrahedra. Faces must be planar, convex and oriented outwards. */
export function polyMass(shape:Hull,density:number):MassPart{
 positive(density)
 let vol=0,first=zero(),second=diag(0)
 for(const f of shape.faces)for(let i=1;i+1<f.length;i++){
  const a=shape.vertices[f[0]],b=shape.vertices[f[i]],c=shape.vertices[f[i+1]]
  const dv=dot(a,cross(b,c))/6,s=add(add(a,b),c)
  vol+=dv;first=plus(first,s,dv/4)
  for(const v of [a,b,c,s])second=madd(second,outer(v,v),dv/20)
 }
 positive(vol)
 const center=scale(first,1/vol),mass=density*vol
 const raw=times(madd(diag(second[0]+second[4]+second[8]),second,-1),density)
 return {mass,center,inertia:madd(raw,parallelAxis(mass,center),-1)}
}
export function part(s:Convex,m:number,p:V=zero(),q:Q=identity()):MassPart{
 positive(m)
 if(s.kind==='sphere')return {mass:m,center:p,inertia:diag(0.4*m*s.r*s.r)}
 if(s.kind==='box')return {mass:m,center:p,inertia:transform(boxInertia(m,s.half),q)}
 const props=polyMass(s,1)
 return {mass:m,center:add(p,rotate(q,props.center)),inertia:transform(times(props.inertia,m/props.mass),q)}
}
export function kinetic(m:number,v:V,invI:M,L:V){return 0.5*(m*norm2(v)+dot(L,mv(invI,L)))}
