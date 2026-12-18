/** CPU radiance reference. Vectors are in a right-handed tangent frame
 * with +Z above the surface. Directions point away from the surface. */
import {dot,scale,add,cross,plus,unit,clamp,type V} from '../math/linear.ts'
import {luminance,type Finish} from './stage.ts'

export const powerWeight=(x:number,y:number)=>x*x/(x*x+y*y||1)
const white:V=[1,1,1]
const mix=(a:V,b:V,w:number)=>plus(scale(a,1-w),b,w)
export function lobe(m:Finish){
 const f0=((m.ior-1)/(m.ior+1))**2
 const spec=mix([f0,f0,f0],m.base,m.metal)
 const aspect=Math.sqrt(1-.9*clamp(m.anisotropy,0,1))
 const alpha=Math.max(.002,m.rough**2)
 const ax=clamp(alpha/aspect,.002,1),ay=clamp(alpha*aspect,.002,1)
 return {ax,ay,ac:clamp(m.coatRough**2,.002,1),base:m.base,metal:m.metal,coat:m.coat,spec,f0}
}
type Lobe=ReturnType<typeof lobe>

function choice(b:Lobe,v:V){
 const d=(1-b.metal)*luminance(b.base)
 const s=b.f0===0&&b.metal===0?0:Math.max(.025,luminance(mix(b.spec,white,(1-v[2])**5)))
 const c=b.coat*(.04+.96*(1-v[2])**5)
 const x=d+s+c||1
 return {base:d/x,spec:s/x,coat:c/x}
}
const fresnel=(f:number,c:number)=>f===0?0:f+(1-f)*(1-c)**5

export function ggx(h:V,v:V,l:V,ax:number,ay:number){
 const D=1/(Math.PI*ax*ay*((h[0]/ax)**2+(h[1]/ay)**2+h[2]**2)**2)
 const root=(q:V)=>Math.hypot(q[0]*ax,q[1]*ay,q[2])
 const view=root(v),light=root(l)
 return {D,pdf:.5*D/(v[2]+view),value:.5*D/(l[2]*view+v[2]*light)}
}
export function evaluate(b:Lobe,v:V,l:V){
 if(v[2]<=0||l[2]<=0)return {f:[0,0,0] as V,pdf:0}
 // For unit inputs |v+l|/2 is the same cosine from either direction.
 const sum=add(l,v),h=unit(sum),vdh=Math.min(1,.5*Math.sqrt(dot(sum,sum)))
 const p=choice(b,v),primary=ggx(h,v,l,b.ax,b.ay)
 const diffuse=(1-b.metal)*(1-fresnel(b.f0,v[2]))*(1-fresnel(b.f0,l[2]))/Math.PI
 const F=b.f0===0&&b.metal===0?[0,0,0] as V:mix(b.spec,white,(1-vdh)**5)
 let f=plus(scale(b.base,diffuse),F,primary.value)
 let pdf=p.base*l[2]/Math.PI+p.spec*primary.pdf
 if(b.coat>0){
  const coat=ggx(h,v,l,b.ac,b.ac)
  const through=(1-b.coat*fresnel(.04,l[2]))*(1-b.coat*fresnel(.04,v[2]))
  f=plus(scale(f,through),white,b.coat*fresnel(.04,vdh)*coat.value)
  pdf+=p.coat*coat.pdf
 }
 return {f,pdf}
}

/** Heitz (2018), sampling the distribution of visible microfacet normals. */
export function visibleNormal(v:V,ax:number,ay:number,u:number,w:number){
 const n=unit([ax*v[0],ay*v[1],v[2]])
 const t=unit([-n[1],n[0],0],[1,0,0])
 const B=cross(n,t),r=Math.sqrt(u),a=2*Math.PI*w
 const x=r*Math.cos(a),z=.5*(1+n[2])
 const y=(1-z)*Math.sqrt(Math.max(0,1-x*x))+z*r*Math.sin(a)
 const p=plus(plus(scale(t,x),B,y),n,Math.sqrt(Math.max(0,1-x*x-y*y)))
 return unit([p[0]*ax,p[1]*ay,Math.max(0,p[2])])
}
export function scatter(b:Lobe,v:V,select:number,u:number,w:number):V{
 const p=choice(b,v)
 if(select<p.base){
  const a=2*Math.PI*w
  return [Math.sqrt(u)*Math.cos(a),Math.sqrt(u)*Math.sin(a),Math.sqrt(1-u)]
 }
 const top=select>=p.base+p.spec
 const h=visibleNormal(v,top?b.ac:b.ax,top?b.ac:b.ay,u,w)
 return plus(scale(v,-1),h,2*dot(v,h))
}
