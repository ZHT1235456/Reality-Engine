import {zero,add,plus,scale,norm,cross,dot,mm,diag,madd,times,transpose,det,type V,type M} from '../math/linear.ts'
import {isotropic} from '../materials/database.ts'
import {neoHookean,cauchy,mises,type Elastic} from '../materials/constitutive.ts'
import {vec,type Vec} from '../math/sparse.ts'

export function weights(a:number):V{
 return [.5*(1.5-a)**2,.75-(a-1)**2,.5*(a-.5)**2]
}
export type Point={x:V;v:V;C:M;F:M;volume:number;mass:number}
export function block(origin:V,extent:V,dims:V,rho:number,v:V=zero()){
 if(!dims.every(n=>Number.isInteger(n)&&n>0)||!extent.every(n=>n>0)||!(rho>0))throw Error('Invalid material block')
 const h=extent.map((a,i)=>a/dims[i]),volume=h[0]*h[1]*h[2],out:Point[]=[]
 for(let i=0;i<dims[0];i++)for(let j=0;j<dims[1];j++)for(let k=0;k<dims[2];k++){
  const x=add(origin,[(i+.5)*h[0],(j+.5)*h[1],(k+.5)*h[2]])
  out.push({x,v:[...v],F:diag(1),C:diag(0),volume,mass:volume*rho})
 }
 return out
}
/** Compact active grid, integer coordinates in [-65536, 65536). Float64 keys
 * use exactly 51 bits. Data persist across substeps but only active nodes are read. */
export class ActiveGrid{
 id=new Map<number,number>();m:Vec;u:Vec;v:Vec;w:Vec;y:Vec;jx:Vec;jy:Vec;jz:Vec
 constructor(n:number){
  this.m=vec(n);this.u=vec(n);this.v=vec(n);this.w=vec(n);this.y=vec(n);this.jx=vec(n);this.jy=vec(n);this.jz=vec(n)
 }
 reset(){this.id.clear()}
 at(i:number,j:number,k:number){
  if(Math.max(Math.abs(i),Math.abs(j),Math.abs(k))>=65536)throw Error('Point left the sparse grid domain')
  const key=((i+65536)*131072+(j+65536))*131072+k+65536
  let a=this.id.get(key)
  if(a===undefined){
   a=this.id.size
   if(a>=this.m.length)throw Error('Grid arena exhausted')
   this.id.set(key,a);this.m[a]=this.u[a]=this.v[a]=this.w[a]=this.jx[a]=this.jy[a]=this.jz[a]=0;this.y[a]=j
  }
  return a
 }
}
type Ground={level:number;mu:number}
export class MLS{
 points:Point[];grid:ActiveGrid;h:number;material:Elastic;wave:number
 node:Int32Array;coeff:Vec;dx:Vec;dy:Vec;dz:Vec
 impulse=zero();wallWork=0;maxCourant=0;stressWork=0;bodyWork=0;transferLoss=0
 gridChange=0;beforeK=0;lastBalance=0
 constructor(points:Point[],spacing:number,material:Elastic){
  this.points=points;this.h=spacing;this.material=material
  if(!points.length||!(spacing>0)||points.some(p=>!(p.mass>0&&p.volume>0)))throw Error('Invalid MLS body')
  const n=27*points.length
  this.grid=new ActiveGrid(n)
  this.node=new Int32Array(n);this.coeff=vec(n);this.dx=vec(n);this.dy=vec(n);this.dz=vec(n)
  const {lambda,G}=isotropic(material.E,material.nu)
  this.wave=Math.sqrt((lambda+2*G)*Math.max(...points.map(p=>p.volume/p.mass)))
 }
 kinetic(){
  const m=this.h*this.h/4
  let k=0
  for(const p of this.points)k+=.5*p.mass*(dot(p.v,p.v)+m*p.C.reduce((s,x)=>s+x*x,0))
  return k
 }
 p2g(dt:number){
  const g=this.grid,h=this.h
  g.reset()
  let entry=0
  for(const p of this.points){
   const X=p.x[0]/h,Y=p.x[1]/h,Z=p.x[2]/h
   const x=Math.floor(X-.5),y=Math.floor(Y-.5),z=Math.floor(Z-.5)
   const u=weights(X-x),v=weights(Y-y),w=weights(Z-z)
   const P=neoHookean(p.F,this.material).P
   const affine=times(p.C,p.mass),stress=times(mm(P,transpose(p.F)),-4*dt*p.volume/(h*h))
   const velocity=scale(p.v,p.mass)
   for(let i=0;i<3;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++,entry++){
    const s=g.at(x+i,y+j,z+k),q=u[i]*v[j]*w[k]
    const a=(x+i-X)*h,b=(y+j-Y)*h,c=(z+k-Z)*h
    this.node[entry]=s;this.coeff[entry]=q;this.dx[entry]=a;this.dy[entry]=b;this.dz[entry]=c
    g.m[s]+=q*p.mass
    g.u[s]+=q*(velocity[0]+affine[0]*a+affine[1]*b+affine[2]*c)
    g.v[s]+=q*(velocity[1]+affine[3]*a+affine[4]*b+affine[5]*c)
    g.w[s]+=q*(velocity[2]+affine[6]*a+affine[7]*b+affine[8]*c)
    g.jx[s]+=q*(stress[0]*a+stress[1]*b+stress[2]*c)
    g.jy[s]+=q*(stress[3]*a+stress[4]*b+stress[5]*c)
    g.jz[s]+=q*(stress[6]*a+stress[7]*b+stress[8]*c)
   }
  }
 }
 updateGrid(dt:number,accel:V,ground?:Ground){
  const g=this.grid
  let work=0,x=0,y=0,z=0,stress=0,gravity=0,dK=0
  for(let i=0;i<g.id.size;i++){
   const m=g.m[i]
   if(!(m>0))continue
   const u=g.u[i]/m,v=g.v[i]/m,w=g.w[i]/m
   g.u[i]=u+g.jx[i]/m+dt*accel[0]
   g.v[i]=v+g.jy[i]/m+dt*accel[1]
   g.w[i]=w+g.jz[i]/m+dt*accel[2]
   let jx=0,jy=0,jz=0
   if(ground&&g.y[i]*this.h<=ground.level+1e-12&&g.v[i]<0){
    const slip=Math.hypot(g.u[i],g.w[i])
    const factor=Math.max(0,1+ground.mu*g.v[i]/Math.max(slip,1e-24))
    jx=m*g.u[i]*(factor-1);jy=-m*g.v[i];jz=m*g.w[i]*(factor-1)
    x+=jx;y+=jy;z+=jz
    g.u[i]*=factor;g.w[i]*=factor;g.v[i]=0
   }
   // All impulses during this grid step use the SAME mean velocity.
   const a=.5*(u+g.u[i]),b=.5*(v+g.v[i]),c=.5*(w+g.w[i])
   work+=a*jx+b*jy+c*jz
   gravity+=m*dt*(a*accel[0]+b*accel[1]+c*accel[2])
   stress+=a*g.jx[i]+b*g.jy[i]+c*g.jz[i]
   dK+=m*(a*(g.u[i]-u)+b*(g.v[i]-v)+c*(g.w[i]-w))
  }
  this.impulse=[x,y,z];this.wallWork+=work;this.stressWork+=stress;this.bodyWork+=gravity
  this.gridChange=dK;this.lastBalance=dK-work-stress-gravity
 }
 g2p(dt:number){
  const g=this.grid,factor=4/(this.h*this.h)
  let j=0
  for(const p of this.points){
   const C=diag(0),vel=zero()
   for(let a=0;a<27;a++,j++){
    const i=this.node[j],q=this.coeff[j],x=this.dx[j],y=this.dy[j],z=this.dz[j]
    const u=q*g.u[i],v=q*g.v[i],w=q*g.w[i]
    vel[0]+=u;vel[1]+=v;vel[2]+=w
    C[0]+=u*x;C[1]+=u*y;C[2]+=u*z
    C[3]+=v*x;C[4]+=v*y;C[5]+=v*z
    C[6]+=w*x;C[7]+=w*y;C[8]+=w*z
   }
   p.C=times(C,factor);p.v=vel
   p.F=mm(madd(diag(1),p.C,dt),p.F)
   if(!(det(p.F)>1e-5))throw Error('Inverted material point, reduce CFL or change material')
   p.x=plus(p.x,p.v,dt)
  }
 }
 step(dt:number,acceleration:V,ground?:Ground){
  const ratio=dt*(this.wave+this.topSpeed())/this.h
  if(!(dt>0&&ratio<=.65&&(ground?.mu??0)>=0))throw Error('Invalid explicit material-point step or Courant number')
  this.maxCourant=Math.max(this.maxCourant,ratio)
  this.beforeK=this.kinetic()
  this.p2g(dt);this.updateGrid(dt,acceleration,ground);this.g2p(dt)
  this.transferLoss+=this.beforeK+this.gridChange-this.kinetic()
 }
 topSpeed(){
  let peak=0
  for(const p of this.points)peak=Math.max(peak,dot(p.v,p.v))
  return Math.sqrt(peak)
 }
 /** APIC angular momentum and kinetic energy include the local affine mode. */
 state(a:V=zero()){
  let mass=0,kinetic=0,elastic=0,potential=0,P=zero(),L=zero(),center=zero()
  const moment=this.h*this.h/4
  for(const p of this.points){
   const C=p.C,spin:V=[C[7]-C[5],C[2]-C[6],C[3]-C[1]]
   mass+=p.mass;P=plus(P,p.v,p.mass);center=plus(center,p.x,p.mass)
   L=plus(L,plus(cross(p.x,p.v),spin,moment),p.mass)
   kinetic+=.5*p.mass*(dot(p.v,p.v)+moment*C.reduce((s,x)=>s+x*x,0))
   elastic+=p.volume*neoHookean(p.F,this.material).energy
   potential-=p.mass*dot(p.x,a)
  }
  return {mass,P,L,center:scale(center,1/mass),kinetic,elastic,potential,total:kinetic+elastic+potential}
 }
 data(){
  const n=this.points.length,vm=vec(n),J=vec(n),speed=vec(n),energy=vec(n)
  this.points.forEach((p,i)=>{
   const e=neoHookean(p.F,this.material)
   vm[i]=mises(cauchy(p.F,e.P));J[i]=e.J;speed[i]=norm(p.v);energy[i]=e.energy
  })
  return {vm,J,speed,energy}
 }
}
