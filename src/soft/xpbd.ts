import {add,cross,dot,norm,norm2,plus,scale,sub,unit,Y,zero,type V} from '../math/linear.ts'
import {closestTriangle} from '../geometry/shapes.ts'

export type Gradient={value:number;g:V[]}
export type Constraint={ids:number[];get:(x:V[])=>Gradient;compliance:number;lambda:number;unilateral:boolean;cull?:(x:V[])=>boolean}
export function rule(ids:number[],get:(x:V[])=>Gradient,compliance=0,unilateral=false):Constraint{
 if(!(compliance>=0&&Number.isFinite(compliance))||new Set(ids).size!==ids.length)throw Error('Invalid constraint')
 return {ids,get,compliance,lambda:0,unilateral}
}
export function distance(a:number,b:number,L:number,k:number){
 if(!(k>0&&L>0))throw Error('Invalid spring')
 return rule([a,b],x=>{
  const d=sub(x[a],x[b]),u=unit(d)
  return {value:norm(d)-L,g:[u,scale(u,-1)]}
 },1/k)
}
export function volume(x:V[],i:number,j:number,k:number,l:number){
 const a=x[i],b=sub(x[j],a),c=sub(x[k],a),d=sub(x[l],a)
 const u=scale(cross(c,d),1/6),v=scale(cross(d,b),1/6),w=scale(cross(b,c),1/6)
 return {value:dot(b,u),g:[scale(add(add(u,v),w),-1),u,v,w]}
}
export function bulkConstraint(rest:V[],i:number,j:number,k:number,l:number,bulk:number){
 const v=volume(rest,i,j,k,l).value
 if(!(bulk>0&&Math.abs(v)>0))throw Error('Degenerate volume or invalid modulus')
 return rule([i,j,k,l],x=>{const r=volume(x,i,j,k,l);r.value-=v;return r},Math.abs(v)/bulk)
}
export const planeRule=(id:number,h=0)=>rule([id],x=>({value:x[id][1]-h,g:[Y]}),0,true)
export function bary(p:V,a:V,b:V,c:V):V{
 const u=sub(b,a),v=sub(c,a),w=sub(p,a),A=norm2(u),B=dot(u,v),C=norm2(v),D=dot(u,w),E=dot(v,w),denom=A*C-B*B
 if(!(denom>1e-15*A*C))throw Error('Degenerate contact triangle')
 const s=(C*D-B*E)/denom,t=(A*E-B*D)/denom
 return [1-s-t,s,t]
}
/** Smooth sphere on a piecewise planar surface. Envelope theorem for the closest point:
 * the contact normal contributes equal and opposite barycentric impulses on the vertices. */
export function sphereTriangle(id:number,radius:number,ids:[number,number,number],compliance=0){
 const [a,b,c]=ids
 const contact=rule([id,...ids],x=>{
  const p=closestTriangle(x[id],x[a],x[b],x[c]),r=sub(x[id],p)
  const dist=norm(r),normal=unit(r,unit(cross(sub(x[b],x[a]),sub(x[c],x[a]))))
  const bcs=bary(p,x[a],x[b],x[c])
  return {value:dist-radius,g:[normal,...bcs.map(w=>scale(normal,-w))]}
 },compliance,true)
 contact.cull=x=>{
  const p=x[id],u=x[a],v=x[b],w=x[c]
  for(let i=0;i<3;i++){
   if(p[i]-radius>Math.max(u[i],v[i],w[i])||p[i]+radius<Math.min(u[i],v[i],w[i]))return true
  }
  return false
 }
 return contact
}
export class Particles{
 x:V[];v:V[];m:number[];inv:number[];rest:V[];rules:Constraint[]=[];lastH=0
 constructor(points:V[],masses:number[],pins:number[]=[]){
  if(points.length!==masses.length||masses.some(m=>!(m>0&&Number.isFinite(m))))throw Error('Invalid particle masses')
  this.rest=points.map(p=>[...p]);this.x=points.map(p=>[...p]);this.v=points.map(zero);this.m=masses.slice()
  this.inv=masses.map((m,i)=>pins.includes(i)?0:1/m)
 }
 impulse(i:number,j:V){this.v[i]=plus(this.v[i],j,this.inv[i])}
 solve(c:Constraint,h:number){
  if(c.lambda===0&&c.cull?.(this.x))return
  const {value,g}=c.get(this.x)
  if(c.unilateral&&value>=0&&c.lambda===0)return
  let w=0
  for(let j=0;j<c.ids.length;j++)w+=this.inv[c.ids[j]]*norm2(g[j])
  if(!w)return
  const alpha=c.compliance/(h*h)
  const dl=-(value+alpha*c.lambda)/(w+alpha)
  const change=c.unilateral?Math.max(-c.lambda,dl):dl
  c.lambda+=change
  for(let j=0;j<c.ids.length;j++){
   const id=c.ids[j],s=this.inv[id]*change
   if(s)this.x[id]=plus(this.x[id],g[j],s)
  }
 }
 /** Backward-Euler constraint impulse via the compliant primal update. Iterations
  * share multipliers inside one step. No precomputed trajectory is applied. */
 step(h:number,gravity:V,iterations:number,forces?:V[],drag=0){
  if(!(h>0&&Number.isInteger(iterations)&&iterations>0&&drag>=0))throw Error('Invalid XPBD step')
  this.lastH=h
  const old=this.x,damping=Math.exp(-drag*h)
  this.x=old.map((p,i)=>{
   if(!this.inv[i])return p
   const a=forces?plus(gravity,forces[i],this.inv[i]):gravity
   return plus(plus(p,this.v[i],h*damping),a,h*h)
  })
  for(const r of this.rules)r.lambda=0
  for(let k=0;k<iterations;k++){
   const backwards=(iterations-k)%2===0
   for(let i=0;i<this.rules.length;i++){
    const c=this.rules[backwards?this.rules.length-1-i:i]
    if(!c.unilateral)this.solve(c,h)
   }
   for(let i=0;i<this.rules.length;i++)if(this.rules[i].unilateral)this.solve(this.rules[i],h)
  }
  for(let i=0;i<old.length;i++){
   this.v[i]=scale(sub(this.x[i],old[i]),1/h)
   if(!Number.isFinite(norm2(this.v[i])))throw Error('XPBD diverged')
  }
 }
 energy(gravity:V){
  let kinetic=0,potential=0,elastic=0
  this.x.forEach((p,i)=>{kinetic+=this.m[i]*norm2(this.v[i])/2;potential-=this.m[i]*dot(gravity,p)})
  for(const c of this.rules)if(c.compliance){
   const r=c.get(this.x).value
   if(!c.unilateral||r<0)elastic+=.5*r*r/c.compliance
  }
  return {kinetic,potential,elastic,total:kinetic+potential+elastic}
 }
}
