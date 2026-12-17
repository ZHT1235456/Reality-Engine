import {add,sub,scale,plus,unit,cross,dot,norm,norm2,zero,type V} from '../math/linear.ts'
import type {Triangle} from '../fem/tetra.ts'
import {rule,type Gradient,type Constraint} from './xpbd.ts'

export type Sheet={E:number;nu:number;rho:number;t:number}
export function dihedral(x:V[],a:number,b:number,i:number,j:number):Gradient{
 const edge=sub(x[b],x[a]),u=sub(x[i],x[a]),v=sub(x[j],x[a])
 const l=norm(edge),n=cross(edge,u),m=cross(v,edge)
 if(!(l>0&&norm2(n)>1e-20&&norm2(m)>1e-20))throw Error('Collapsed shell hinge')
 const gi=scale(n,-l/norm2(n)),gj=scale(m,-l/norm2(m))
 const gb=scale(plus(scale(gi,dot(u,edge)),gj,dot(v,edge)),-1/(l*l))
 const ga=scale(add(add(gi,gj),gb),-1)
 return {value:Math.atan2(dot(edge,cross(n,m))/l,dot(n,m)),g:[ga,gb,gi,gj]}
}
export function fold(rest:V[],a:number,b:number,i:number,j:number,law:Sheet){
 const base=dihedral(rest,a,b,i,j).value
 const e=sub(rest[b],rest[a]),A=(norm(cross(e,sub(rest[i],rest[a])))+norm(cross(e,sub(rest[j],rest[a]))))/2
 const D=law.E*law.t**3/(12*(1-law.nu**2)),k=3*D*norm2(e)/(2*A)
 return rule([a,b,i,j],x=>{
  const r=dihedral(x,a,b,i,j),d=r.value-base
  r.value=Math.atan2(Math.sin(d),Math.cos(d))
  return r
 },1/k)
}
/** P1 triangular St Venant–Kirchhoff membrane in its local rest metric.
 * The two principal strain combinations and shear diagonalize plane stress. */
export function membrane(rest:V[],ids:Triangle,law:Sheet){
 const [i,j,k]=ids,ab=sub(rest[j],rest[i]),ac=sub(rest[k],rest[i])
 const l=norm(ab),s=dot(unit(ab),ac),h=norm(cross(ab,ac))/l
 if(!(l*h>0&&law.E>0&&law.rho>0&&law.nu>-1&&law.nu<.5&&law.t>0))throw Error('Invalid shell element')
 const du=[-1/l,1/l,0],dv=[(s/l-1)/h,-s/(l*h),1/h],area=l*h/2
 const coef=area*law.t*law.E,nu=law.nu
 const strain=(x:V[])=>{
  const a=sub(x[j],x[i]),b=sub(x[k],x[i])
  const u=scale(a,1/l),v=plus(scale(b,1/h),a,-s/(l*h))
  const xx=.5*(norm2(u)-1),yy=.5*(norm2(v)-1),xy=.5*dot(u,v)
  return {xx,yy,xy,u,v}
 }
 const rules=[1,-1,0].map(mode=>rule(ids,x=>{
  const {xx,yy,xy,u,v}=strain(x)
  const g=mode?du.map((d,a)=>plus(scale(u,d),v,dv[a]*mode)):du.map((d,a)=>plus(scale(u,.5*dv[a]),v,.5*d))
  return {value:mode?xx+mode*yy:xy,g}
 },mode?2*(1-mode*nu)/coef:(1+nu)/(2*coef)))
 function state(x:V[]){
  const {xx,yy,xy}=strain(x)
  const sx=law.E*(xx+nu*yy)/(1-nu*nu),sy=law.E*(yy+nu*xx)/(1-nu*nu),tau=law.E*xy/(1+nu)
  const vm=Math.sqrt(sx*sx-sx*sy+sy*sy+3*tau*tau)
  return {sx,sy,tau,vm,density:.5*(sx*xx+sy*yy+2*tau*xy),strain:Math.hypot(xx,yy,Math.SQRT2*xy)}
 }
 return {rules,strain,state,area,ids}
}
export function sheet(nodes:V[],faces:Triangle[],law:Sheet){
 const mass=nodes.map(()=>0),area=mass.slice(),edges=new Map<string,{i:number;j:number;k:number;count:number}>()
 const rules:Constraint[]=[],folds:Constraint[]=[]
 const elements=faces.map(face=>{
  const el=membrane(nodes,face,law)
  for(let r=0;r<3;r++){
   const i=face[r],j=face[(r+1)%3],k=face[(r+2)%3]
   area[i]+=el.area/3;mass[i]+=law.rho*law.t*el.area/3
   const key=Math.min(i,j)+'/'+Math.max(i,j),match=edges.get(key)
   if(!match)edges.set(key,{i,j,k,count:1})
   else{
    if(match.count>1||i!==match.j)throw Error('Nonmanifold or inconsistent shell')
    match.count++;folds.push(fold(nodes,i,j,k,match.k,law))
   }
  }
  rules.push(...el.rules);return el
 })
 function recover(x:V[]){
  const vm=new Float64Array(nodes.length),strain=vm.slice(),density=vm.slice(),normals=nodes.map(zero)
  for(const el of elements){
   const [i,j,k]=el.ids,n=cross(sub(x[j],x[i]),sub(x[k],x[i])),r=el.state(x)
   for(const a of el.ids){
    const w=el.area/(3*area[a])
    vm[a]+=w*r.vm;strain[a]+=w*r.strain;density[a]+=w*r.density;normals[a]=add(normals[a],n)
   }
  }
  return {vm,strain,density,normals:normals.map(x=>unit(x))}
 }
 return {elements,area,mass,rules,folds,recover}
}
export function regularSheet(length:number,width:number,nx:number,nz:number,y:number){
 const nodes:V[]=[],faces:Triangle[]=[],rim:number[]=[] 
 for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
  const a=nodes.length,b=a+nz+1
  if(i===0||j===0||i===nx||j===nz)rim.push(a)
  nodes.push([(i/nx-.5)*length,y,(j/nz-.5)*width])
  if(i<nx&&j<nz){
   if((i+j)%2)faces.push([a,a+1,b],[b,a+1,b+1])
   else faces.push([a,a+1,b+1],[a,b+1,b])
  }
 }
 return {nodes,faces,rim}
}
