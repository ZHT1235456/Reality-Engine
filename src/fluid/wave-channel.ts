import {vec,type Vec} from '../math/sparse.ts'
import {clamp,type V} from '../math/linear.ts'
import type {Faces} from './mac.ts'
import {TwoPhase,type InterfacialLoad} from './mixture.ts'
import {contactCos} from './meniscus.ts'
import {cubeFraction} from './plic.ts'

/** Plane, two-fluid standing waves in a closed chamber. The dynamic
 * interface must remain a graph over the entire horizontal interval.
 * Dimensions, temperature-independent properties and loads in SI. */
export type WaveCase={
 length:number; height:number; depth:number; nx:number
 liquid:number; gas:number; nu:number; airNu:number
 sigma:number; g:number; left:number; right:number
 friction:number; amplitude:number; mode:number; relaxed:boolean
 safety?:number
 advection?:'youngs'|'height'|'edge'
}

export function standingFrequency(p:WaveCase){
 const k=Math.PI*p.mode/p.length
 const inertia=p.liquid/Math.tanh(k*p.depth)+p.gas/Math.tanh(k*(p.height-p.depth))
 return Math.sqrt(((p.liquid-p.gas)*p.g+p.sigma*k*k)*k/inertia)/(2*Math.PI)
}
const slopeFlux=(t:number)=>t/Math.sqrt(1+t*t)
const derivative=(t:number)=>1/((1+t*t)**1.5)
const cot=(c:number)=>c/Math.sqrt(1-c*c)
const radians=Math.PI/180

/** Finite-volume gradient of the graph area. At the end cells the
 * exterior flux is prescribed by the cosine of the contact angle. */
export function fluxCurvature(h:Vec,dx:number,leftCos:number,rightCos:number,kappa:Vec=vec(h.length)){
 let previous=-leftCos
 for(let i=0;i<h.length;i++){
  const next=i+1<h.length?slopeFlux((h[i+1]-h[i])/dx):rightCos
  kappa[i]=(previous-next)/dx
  previous=next
 }
 return kappa
}

/** Solve a strictly diagonally dominant tridiagonal system in place. */
function tri(d:Vec,e:Vec,b:Vec){
 for(let i=1;i<d.length;i++){
  const a=e[i-1]/d[i-1]
  d[i]-=a*e[i-1];b[i]-=a*b[i-1]
 }
 b[b.length-1]/=d[d.length-1]
 for(let i=b.length-2;i>=0;i--)b[i]=(b[i]-e[i]*b[i+1])/d[i]
 return b
}

/** Newton equilibrium of the discrete potential at prescribed volume.
 * This initializes an optional rested fluid state, never time steps it. */
export function restingColumns(p:WaveCase,ax=0){
 const {nx:n,sigma,g,length:L,depth}=p,dx=L/n,delta=p.liquid-p.gas
 const h=vec(n).fill(depth),c0=contactCos(p.left),cn=contactCos(p.right)
 const d=vec(n),e=vec(n-1),k=vec(n),b=vec(n)
 for(let it=0;it<24;it++){
  fluxCurvature(h,dx,c0,cn,k)
  let err=0
  for(let i=0;i<n;i++){
   d[i]=delta*g
   b[i]=sigma*(k[i]+(c0+cn)/L)+delta*(g*(h[i]-depth)-ax*((i+.5)*dx-.5*L))
   err=Math.max(err,Math.abs(b[i]))
  }
  if(err<1e-9)return h
  for(let i=0;i<n-1;i++){
   const w=sigma*derivative((h[i+1]-h[i])/dx)/(dx*dx)
   d[i]+=w;d[i+1]+=w;e[i]=-w
  }
  tri(d,e,b)
  for(let i=0;i<n;i++)h[i]-=b[i]
 }
 throw Error('Unable to initialize capillary equilibrium')
}

/** Recover an unbroken height graph from column integrals. A quadratic
 * sampled at m uniform intervals has normalized mean correction
 * 6 t (1-t)/(1-1/m²). Its first and last segment slopes contribute
 * ±6m/(m+1). Match these actual secants across faces and at both
 * contact lines, while integrating each column exactly. */
export function columnProfile(h:Vec,dx:number,leftCos:number,rightCos:number,samples=4){
 const n=h.length
 if(!(Number.isInteger(samples)&&samples>=2&&samples<=32&&n>1&&dx>0&&Math.max(Math.abs(leftCos),Math.abs(rightCos))<1))
  throw RangeError('Invalid capillary interpolation')
 const a=6*samples/(samples+1)
 const d=vec(n+1).fill(a+2),e=vec(n).fill(.5*a-1),x=vec(n+1)
 d[0]=d[n]=.5*a+1
 x[0]=a*h[0]+dx*cot(leftCos)
 x[n]=a*h[n-1]+dx*cot(rightCos)
 for(let i=1;i<n;i++)x[i]=a*(h[i]+h[i-1])
 tri(d,e,x)
 const y=vec(n*samples+1)
 for(let i=0;i<n;i++){
  const a=x[i],b=x[i+1],diff=6*(h[i]-.5*(a+b))/(1-1/samples**2)
  for(let k=0;k<samples;k++){
   const t=k/samples
   y[i*samples+k]=a+t*(b-a)+t*(1-t)*diff
  }
 }
 y[y.length-1]=x[n]
 return y
}

export class WaveChannel implements InterfacialLoad{
 readonly flow:TwoPhase
 readonly p:WaveCase
 readonly h:Vec
 readonly curvature:Vec
 readonly load:Vec
 readonly dx:number
 readonly equilibrium:[number,number]
 readonly current:[number,number]
 readonly velocity:[number,number]=[0,0]
 private basis:Vec
 private previous:[number,number]=[0,0]
 private waveFactor:number
 private readonly dtLimit:number
 private first=true
 maxInversion=0
 maxSlope=0
 contactLoss=0
 limited=0
 constructor(p:WaveCase){
  const {nx:n,length:L,height:H,depth,sigma,liquid,gas,mode,friction,safety=.48}=p
  const dx=this.dx=L/n,ny=Math.round(H/dx)
  if(!(Object.entries(p).every(([k,v])=>k==='advection'?['youngs','height','edge'].includes(String(v)):k==='relaxed'?typeof v==='boolean':Number.isFinite(v))&&n>=10&&Number.isInteger(n)&&
   ny>=8&&Math.abs(ny*dx-H)<1e-10*H&&depth>2*dx&&H-depth>2*dx&&liquid>gas&&gas>0&&sigma>0&&p.g>0&&
   friction>=0&&safety>0&&safety<=.85&&mode>0&&Number.isInteger(mode)&&mode*4<=n&&
   p.left>=30&&p.left<=150&&p.right>=30&&p.right<=150))
   throw RangeError('Invalid wave parameters or insufficient column resolution')
  this.p={...p}
  const h=this.h=p.relaxed?restingColumns(p):vec(n).fill(depth)
  const k=mode*Math.PI/L
  this.basis=Float64Array.from(h,(_,i)=>Math.cos(k*(i+.5)*dx))
  const cellAverage=Math.sin(.5*k*dx)/(.5*k*dx)
  this.waveFactor=2/(n*cellAverage)
  this.equilibrium=[contactCos(p.left),contactCos(p.right)]
  this.current=[...this.equilibrium]
  for(let i=0;i<n;i++){
   h[i]+=p.amplitude*cellAverage*this.basis[i]
   if(!(h[i]>dx&&h[i]<H-dx))throw RangeError('Initial wave runs dry or touches the ceiling')
  }
  this.curvature=vec(n);this.load=vec(n)
  // In graph mode, integrate the same piecewise linear profile used
  // by the renderer into the rectangular finite volumes exactly.
  const initial=p.advection&&p.advection!=='youngs'?columnProfile(h,dx,...this.current,3):undefined
  this.flow=new TwoPhase({cells:[n,ny,1],lo:[0,0,-dx/2],dx},([x,y])=>{
   const i=Math.floor(x/dx)
   if(initial){
    let value=0
    for(let j=3*i;j<3*i+3;j++){
     const a=initial[j],b=initial[j+1],slope=Math.abs(b-a)/dx
     value+=cubeFraction(slope,1,0,(.5*(a+b)-y)/dx+.5*(1+slope))
    }
    return value/3
   }
   const slope=Math.abs((h[Math.min(n-1,i+1)]-h[Math.max(i-1,0)])/(2*dx))
   return cubeFraction(slope,1,0,(h[i]-y)/dx+.5*(1+slope))
  },{water:liquid,air:gas,nu:p.nu,airNu:p.airNu,iterations:Math.max(200,4*n),tolerance:3e-10,cfl:.28})
  this.flow.boundary=this
  if(p.advection&&p.advection!=='youngs'){
   const work=vec(n)
   this.flow.transport.interface.heightNormals=(f,normals)=>this.normals(f,normals,work)
  }
  this.dtLimit=Math.min(safety*Math.sqrt((liquid+gas)*dx**3/(2*Math.PI*sigma)),friction>0?.2*liquid*dx*dx/friction:Infinity)
  const s=this.flow
  const g:V=[0,-p.g,0]
  // Initial pressure comes from an acceleration projection. Do not
  // integrate velocity until the first time step.
  this.accelerate(s,this.dtLimit,g)
  s.solver.project(this.dtLimit,s.rho,s.spec.tolerance,s.spec.iterations)
  this.recover(s,g)
  for(const u of s.m.v)u.fill(0)
 }
 private normals(f:Vec,normal:Faces,h:Vec){
  // Cell means in grid units at this split stage. The wall faces use
  // the contact angles from the start of the transport step.
  const {m}=this.flow,n=m.nx
  h.fill(0)
  for(let j=0;j<m.ny;j++){
   let a=m.first+m.pitch[1]*j
   for(let i=0;i<n;i++,a++)h[i]+=f[a]
  }
  let left=-cot(this.current[0])
  for(let i=0;i<n;i++){
   const right=i===n-1?cot(this.current[1]):h[i+1]-h[i]
   const slope=this.p.advection==='edge'&&(i===0||i===n-1)?(i===0?left:right):.5*(left+right)
   const l=1/(1+Math.abs(slope))
   let a=m.first+i
   for(let j=0;j<m.ny;j++,a+=m.pitch[1]){
    normal[0][a]=-slope*l;normal[1][a]=l
   }
   left=right
  }
 }
 limit(){return this.dtLimit}
 private heights(s:TwoPhase){
  const {m,f}=s,{nx,ny,first,pitch:[,a],dx}=m
  const h=this.h
  h.fill(0)
  for(let j=0;j<ny;j++){
   let at=first+a*j
   for(let x=0;x<nx;x++,at++){
    const v=f[at]
    h[x]+=v
    if(j&&v>f[at-a])this.maxInversion=Math.max(this.maxInversion,v-f[at-a])
   }
  }
  if(this.maxInversion>.05)throw Error('液面出现分层或翻卷，超出单一水柱曲率模型范围')
  for(let i=0;i<nx;i++){
   h[i]*=dx
   if(!(h[i]>0&&h[i]<ny*dx))throw Error('液面触及底板或顶盖，超出小振幅量槽范围')
   if(i)this.maxSlope=Math.max(this.maxSlope,Math.abs(h[i]-h[i-1])/dx)
  }
 }
 accelerate(s:TwoPhase,dt:number,body:V){
  const {m,f,rho}=s
  const {liquid,gas,sigma,friction,length:L,nx:n}=this.p
  const {h,curvature:k,current,load:q,dx}=this
  if(body[2]!==0)throw Error('Plane interfacial flow cannot carry transverse loads')
  this.heights(s)
  for(let wall=0;wall<2;wall++){
   const pos=h[wall?n-1:0]
   const v=this.velocity[wall]=this.first?0:(pos-this.previous[wall])/dt
   this.previous[wall]=pos
   const eq=this.equilibrium[wall],target=eq-friction*v/sigma
   current[wall]=clamp(target,-.94,.94)
   if(target!==current[wall])this.limited++
   this.contactLoss+=sigma*(eq-current[wall])*v*dt
  }
  this.first=false
  fluxCurvature(h,dx,current[0],current[1],k)
  for(let i=0;i<n;i++)q[i]=sigma*k[i]-(liquid-gas)*(body[0]*((i+.5)*dx-L*.5)+body[1]*h[i])
  // Balanced potential force. In a graph, evaluate gravity potential
  // on the interface. q grad(F) = grad(q F) - F grad(q). Move the first
  // term into the pressure, using precisely the projection face density.
  const u=m.v[0],ratio=dt/dx
  for(let j=0;j<m.ny;j++){
   let a=m.first+m.pitch[1]*j+1
   for(let i=1;i<n;i++,a++)u[a]-=ratio*(f[a]+f[a-1])/(rho[a]+rho[a-1])*(q[i]-q[i-1])
  }
 }
 recover(s:TwoPhase,body:V){
  const {m,f,rho}=s,{dx,load:q}=this,{length:L,gas}=this.p
  const reference=gas*body[1]*(m.ny-.5)*dx
  for(let j=0;j<m.ny;j++){
   let a=m.first+m.pitch[1]*j
   for(let i=0;i<m.nx;i++,a++){
    const potential=body[0]*((i+.5)*dx-.5*L)+body[1]*(j+.5)*dx
    m.pressure[a]+=rho[a]*potential+f[a]*q[i]-reference
   }
  }
 }
 profile(samples=4){
  const h=columnProfile(this.h,this.dx,...this.current,samples)
  if(h.some(v=>!(v>0&&v<this.p.height)))throw Error('连续界面超出小量槽范围')
  return h
 }
 step(dt:number,ax=0){
  return this.flow.advance(dt,[ax,-this.p.g,0])
 }
 mode(){
  let sum=0
  for(let i=0;i<this.h.length;i++)sum+=(this.h[i]-this.p.depth)*this.basis[i]
  return this.waveFactor*sum
 }
 energy(){
  const {liquid,gas,g,depth,sigma,nx:n}=this.p,{h,dx}=this
  let gravity=0,surface=0
  for(let i=0;i<n;i++){
   gravity+=.5*(liquid-gas)*g*dx*(h[i]-depth)**2
   if(i){
    const r=(h[i]-h[i-1])/dx
    surface+=sigma*dx*r*r/(Math.sqrt(1+r*r)+1)
   }
  }
  const wetting=-sigma*((h[0]-depth)*this.equilibrium[0]+(h[n-1]-depth)*this.equilibrium[1])
  const kinetic=this.flow.kinetic()
  return {kinetic,surface,gravity,wetting,total:gravity+surface+wetting+kinetic}
 }
 angles(){return this.current.map(c=>Math.acos(c)/radians)}
}
