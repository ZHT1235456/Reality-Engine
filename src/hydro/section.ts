import {type M,type V,add,sub,scale,dot,diag,zero,plus,cross,norm,clamp,
 madd,mm,times,outer,trace,mv} from '../math/linear.ts'
import type {Skin} from '../geometry/loft.ts'
import {type MassPart,polyMass} from '../geometry/shapes.ts'

export type Cut={volume:number;center:V;inertia:M;area:number;flotation:V;second:M;wetted:number}
type WetTriangle=(a:V,b:V,c:V,d1:number,d2:number,d3:number)=>void
/** Clip one triangle to a positive interpolated depth. Preserve exterior winding. */
export function clip(a:V,b:V,c:V,A:number,B:number,C:number,out:WetTriangle){
 const i=A>0,j=B>0,k=C>0
 if(i&&j&&k){out(a,b,c,A,B,C);return}
 if(!(i||j||k))return
 // Place the single odd vertex first by a cyclic permutation.
 if(i===j){
  const p=a;a=c;c=b;b=p
  const q=A;A=C;C=B;B=q
 }else if(i===k){
  const p=a;a=b;b=c;c=p
  const q=A;A=B;B=C;C=q
 }
 const x=plus(a,sub(b,a),A/(A-B)),y=plus(a,sub(c,a),A/(A-C))
 if(A>0)out(a,x,y,A,0,0)
 else{out(x,b,c,0,B,C);out(x,c,y,0,C,0)}
}
export function wetTriangles(s:Skin,depth:ArrayLike<number>,callback:WetTriangle){
 const v=s.vertices
 for(const f of s.faces){
  const a=f[0]
  for(let j=1;j+1<f.length;j++){
   const b=f[j],c=f[j+1]
   clip(v[a],v[b],v[c],depth[a],depth[b],depth[c],callback)
  }
 }
}
function moment(sum:M,a:V,r:number){
 const x=a[0]*r,y=a[1]*r,z=a[2]*r
 sum[0]+=a[0]*x;sum[1]+=a[1]*x;sum[2]+=a[2]*x
 sum[4]+=a[1]*y;sum[5]+=a[2]*y;sum[8]+=a[2]*z
}
function sym(a:M){a[3]=a[1];a[6]=a[2];a[7]=a[5];return a}
export function depthLimits(s:Skin,n:V){
 let low=Infinity,high=-Infinity
 for(const v of s.vertices){const l=dot(v,n);low=Math.min(low,l);high=Math.max(high,l)}
 return {low,high}
}
const empty=():Cut=>({volume:0,center:zero(),inertia:diag(0),area:0,flotation:zero(),second:diag(0),wetted:0})
/** Intersect a closed oriented skin with n·x < level. n is unit up in
 * design coordinates. Use a point on the cutting plane as tetrahedral apex.
 * Closing triangles on that plane have zero signed volume. Projection of
 * each wet face onto the plane supplies the cap's area moments by flux. */
export function immersed(s:Skin,n:V,level:number,order:0|2=2):Cut{
 if(!Number.isFinite(level)||Math.abs(dot(n,n)-1)>1e-8)throw Error('Invalid water plane')
 const {low,high}=depthLimits(s,n)
 if(level<=low)return empty()
 const ref=scale(n,Math.min(level,high)),depth=s.vertices.map(v=>level-dot(n,v))
 let vol=0,area=0,wet=0
 let first=zero(),f=zero()
 const second=diag(0),t=diag(0)
 wetTriangles(s,depth,(a,b,c)=>{
  const normal=cross(sub(b,a),sub(c,a)),dv=dot(sub(a,ref),normal)/6
  const da=-.5*dot(normal,n)
  vol+=dv;area+=da
  if(!order)return
  wet+=.5*norm(normal)
  const sum=add(add(a,b),c),z=add(sum,ref)
  first=plus(first,z,dv*.25)
  f=plus(f,sum,da/3)
  for(const u of [a,b,c]){moment(second,u,dv/20);moment(t,u,da/12)}
  moment(second,ref,dv/20);moment(second,z,dv/20);moment(t,sum,da/12)
 })
 if(vol<-1e-10)throw Error('Inward or inconsistent mesh')
 if(vol<1e-17)return empty()
 const o=empty()
 o.volume=vol;o.area=area>1e-12?area:0
 if(!order)return o
 o.wetted=wet
 o.center=scale(first,1/vol)
 const C=madd(sym(second),outer(o.center,o.center),-vol)
 o.inertia=madd(diag(trace(C)),C,-1)
 if(o.area>0){
  const y=scale(f,1/area),P=madd(diag(1),outer(n,n),-1)
  o.flotation=plus(y,n,level-dot(y,n))
  o.second=mm(mm(P,madd(sym(t),outer(y,y),-area)),P)
 }
 return o
}
/** Enclosed static liquid in a vented compartment. Safeguarded Newton
 * inversion uses dV/dlevel = A, including near a chine or a dry corner. */
export class Compartment{
 mesh:Skin;capacity:number;full:MassPart;last=NaN
 constructor(mesh:Skin){
  this.mesh=mesh
  this.full=polyMass({kind:'hull',...mesh},1)
  this.capacity=this.full.mass
 }
 fill(n:V,volume:number,guess=this.last){
  const mesh=this.mesh,{low,high}=depthLimits(mesh,n)
  if(volume<=0)return {...empty(),level:low,iterations:0}
  if(volume>=this.capacity)return {...empty(),volume:this.capacity,center:this.full.center,inertia:this.full.inertia,level:high,iterations:0}
  let a=low,b=high,d=Number.isFinite(guess)?clamp(guess,a,b):a+volume/this.capacity*(b-a)
  let iterations=0
  while(iterations++<50){
   const s=immersed(mesh,n,d,0),e=s.volume-volume
   if(Math.abs(e)<2e-12*this.capacity||b-a<1e-13)break
   if(e>0)b=d
   else a=d
   const next=d-e/s.area
   d=s.area>0&&next>a&&next<b?next:.5*(a+b)
  }
  this.last=d
  const result=immersed(mesh,n,d)
  if(Math.abs(result.volume-volume)>1e-9*this.capacity)throw Error('Volume inversion failed')
  return {...result,level:d,iterations}
 }
}
export function liquidMass(s:Cut,rho:number):MassPart{
 return {mass:rho*s.volume,center:s.center,inertia:times(s.inertia,rho)}
}
/** Waterplane moment about an in-plane unit axis through the flotation center. */
export function waterMoment(s:Pick<Cut,'second'>,axis:V){return trace(s.second)-dot(axis,mv(s.second,axis))}
/** Integrate linear pressure on a triangle. The total force and moment are
 * computed directly, independently of the signed-volume buoyancy formula. */
export function pressureLoad(mesh:Skin,depth:number[],rhoG:number,origin=zero()){
 let F=zero(),M=zero()
 wetTriangles(mesh,depth,(a,b,c,A,B,C)=>{
  const sum=A+B+C
  if(sum<=1e-15)return
  const force=scale(cross(sub(b,a),sub(c,a)),-rhoG*sum/6)
  const center=scale(add(add(a,b),add(c,scale(add(plus(scale(a,A),b,B),scale(c,C)),1/sum))),.25)
  F=add(F,force);M=add(M,cross(sub(center,origin),force))
 })
 return {force:F,torque:M}
}
