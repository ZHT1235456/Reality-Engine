import {type Assembly,type Component,type Marking,plate,filletRect} from '../geometry/assembly.ts'
import {type V,type Q,expQ,mul,X,Y,identity} from '../math/linear.ts'

/** Print frame is local +Y. The artwork reads along +X, with -Z up. */
export const outward=(side:number)=>mul(expQ(Y,side<0?Math.PI:0),expQ(X,Math.PI/2))
export const nose=(front=1)=>mul(expQ(Y,front*Math.PI/2),expQ(X,Math.PI/2))
export const label=(c:Component,m:Marking)=>{c.marking=m;return c}
export function plaque(a:Assembly,group:string,name:string,m:Marking,p:V,q:Q=identity(),thickness=.0005,round=.0015,mass=0){
 const w=m.width,h=m.height
 return a.add({name:group+' · '+name,group,stock:plate(filletRect(w,h,Math.min(round,Math.min(w,h)*.45),3),thickness),
  p,q,color:m.base??0x142130,material:'pom',finish:'matte',mass,marking:m,role:'cover'})
}
