import {SymmetricBand} from '../math/band.ts'
import {vec,inner,length2,type Vec} from '../math/sparse.ts'
import {waterTension} from '../materials/water.ts'
import {moistAir} from '../environment/air.ts'
import {water} from '../environment/water.ts'

/** All dimensions in metres. Angles through the liquid, in degrees.
 * X and Z index coordinates in the horizontal plane, Y is height. */
export type CapillaryGrid={L:number;D:number;nx:number;nz:number;stretch?:number}
export type WetLoad={
 sigma:number;delta:number;g:number;ax:number;az:number
 angles:[number,number,number,number]
 bath?:boolean
}
export function capillaryWater(temperature:number,g=9.81){
 const liquid=water(temperature,0),air=moistAir(temperature,101325,.5)
 const delta=liquid.rho-air.density,sigma=waterTension(temperature)
 return {sigma,delta,rho:liquid.rho,gas:air.density,g,ax:0,az:0,scale:Math.sqrt(sigma/(delta*g))}
}
export const contactCos=(a:number)=>a===90?0:Math.cos(Math.PI*a/180)
export const farFieldRise=(p:Pick<WetLoad,'sigma'|'delta'|'g'>,angle:number)=>
 Math.sign(contactCos(angle))*Math.sqrt(2*p.sigma*(1-Math.sin(angle*Math.PI/180))/(p.delta*p.g))
export const plateMean=(p:WetLoad,L:number,D:number)=>{
 const [a,b,c,d]=p.angles.map(contactCos)
 return p.sigma*((a+b)/L+(c+d)/D)/(p.delta*p.g)
}
function line(length:number,n:number,bias:number){
 const den=Math.tanh(bias)
 return Float64Array.from({length:n+1},(_,i)=>length*(bias?.5+.5*Math.tanh(bias*(2*i/n-1))/den:i/n))
}

// Four P1 triangles per cell share an eliminated centre whose height
// equals the arithmetic mean of the corners. Integrate N_i N_j exactly.
// Unit square corner order (0,0), (1,0), (1,1), (0,1).
function mass(){
 const A=vec(16)
 for(let e=0;e<4;e++){
  const i=e,j=(e+1)%4
  const phi=Array.from({length:4},(_,a)=>[Number(a===i),Number(a===j),.25])
  for(let r=0;r<4;r++)for(let s=0;s<4;s++){
   const a=phi[r],b=phi[s]
   A[4*r+s]+=((a[0]+a[1]+a[2])*(b[0]+b[1]+b[2])+inner(a,b))/48
  }
 }
 return A
}
const M=mass()
const xmean=[-.5,.5,.5,-.5],zmean=[-.5,-.5,.5,.5]
const gradientX=[[-1,1,0,0],xmean,[0,0,1,-1],xmean]
const gradientZ=[zmean,[0,-1,1,0],zmean,[-1,0,0,1]]
type Patch={nodes:number[];area:number;gx:number[][];gz:number[][]}
const average=(i:number,x:Vec)=>(x[Math.min(x.length-1,i+1)]-x[Math.max(0,i-1)])*.5

/** Stationary capillary surface. Minimize the graph area, gravitational
 * and contact energies. A constant pressure multiplier is obtained by
 * testing with the rigid translation mode. In bath mode pressure is set
 * by the external reservoir instead and the volume can change. */
export class Meniscus{
 readonly spec:CapillaryGrid
 readonly xs:Vec
 readonly zs:Vec
 readonly n:number
 readonly y:Vec
 readonly weight:Vec
 readonly residual:Vec
 readonly hessian:SymmetricBand
 readonly triangles:number[]=[]
 private patches:Patch[]=[]
 private external:Vec
 private body:Vec
 private pressure=0
 private contact=0
 private gravity=0
 private sigma=0
 private forceScale=1
 private bound=0
 private surfaceArea=0
 private wallWork=0
 private available=0
 private probe=vec(16)
 private val=vec(4)
 private diff=vec(4)
 private gradient=vec(4)
 constructor(spec:CapillaryGrid){
  const {nx,nz,L,D,stretch=1.65}=this.spec=spec
  if(!Number.isInteger(nx)||nx<1||!Number.isInteger(nz)||nz<1||!(L>0&&D>0&&Number.isFinite(L+D))||
   !(stretch>=0&&stretch<=4)||nx*nz>50000||(nz+3)*(nx+1)*(nz+1)>4e6)throw RangeError('Invalid capillary grid')
  this.xs=line(L,nx,stretch);this.zs=line(D,nz,stretch)
  const n=this.n=(nx+1)*(nz+1)
  this.y=vec(n);this.weight=vec(n);this.external=vec(n);this.body=vec(n);this.residual=vec(n)
  this.hessian=new SymmetricBand(n,nz+2)
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
   const a=this.id(i,j),b=this.id(i+1,j),nodes=[a,b,b+1,a+1]
   const dx=this.xs[i+1]-this.xs[i],dz=this.zs[j+1]-this.zs[j],area=dx*dz
   const gx=gradientX.map(row=>row.map(q=>q/dx)),gz=gradientZ.map(row=>row.map(q=>q/dz))
   const center=n+this.patches.length
   this.patches.push({area,nodes,gx,gz})
   for(let k=0;k<4;k++){
    this.weight[nodes[k]]+=.25*area
    this.triangles.push(nodes[(k+1)%4],nodes[k],center)
   }
  }
 }
 id(i:number,j:number){return i*(this.spec.nz+1)+j}
 private configure(p:WetLoad){
  const {sigma,delta,g,angles,ax,az}=p,{nx,nz,L,D}=this.spec
  if(!(sigma>0&&delta>0&&g>0&&Number.isFinite(sigma+delta+g+Math.abs(ax)+Math.abs(az)))||
   angles.length!==4||angles.some(t=>!(t>0&&t<180)))throw RangeError('Invalid Young–Laplace parameters')
  const [a,b,c,d]=angles.map(contactCos)
  if(Math.max(a*a,b*b)+Math.max(c*c,d*d)>=1-1e-12)
   throw RangeError('角隅处不满足有限斜率条件，请增大较小的接触角或使用中性前后壁')
  this.sigma=sigma
  this.gravity=delta*g
  this.contact=sigma*(D*(a+b)+L*(c+d))
  this.forceScale=sigma*(L+D)
  this.pressure=p.bath?0:-this.contact/(L*D)
  this.bound=Number(!p.bath)
  const {xs:x,zs:z,body,external}=this
  for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
   const k=this.id(i,j)
   body[k]=delta*(ax*(x[i]-L*.5)+az*(z[j]-D*.5))+this.pressure
   external[k]=sigma*(average(j,z)*(i===0?a:i===nx?b:0)+average(i,x)*(j===0?c:j===nz?d:0))
  }
 }
 /** Differentiate the true graph metric. No small-slope assumption or
  * curvature inferred from the rendered mesh is used. */
 private assemble(h:Vec,origin?:Vec){
  // Line search compares potential differences directly. Subtracting
  // two totals loses the last Newton correction in narrow capillaries,
  // where the height of the column can exceed 300 plate spacings.
  const tangent=origin===undefined,diff=this.diff
  const {sigma,external,gravity,body,residual:R,hessian:K,val:u,gradient:r,probe:H}=this
  const wet=inner(external,h)
  let area=0,E=0
  if(origin){for(let a=0;a<this.n;a++)E-=external[a]*(h[a]-origin[a])}
  else E=-wet
  if(tangent){K.clear();for(let a=0;a<this.n;a++)R[a]=-external[a]}
  for(const {nodes,area:A,gx,gz} of this.patches){
   for(let i=0;i<4;i++){
    u[i]=h[nodes[i]]
    if(origin)diff[i]=u[i]-origin[nodes[i]]
   }
   const factor=A*.25
   for(let i=0;i<4;i++){
    let load=0,grav=0
    for(let j=0;j<4;j++){
     const v=A*M[4*i+j]
     load+=v*body[nodes[j]]
     grav+=v*(origin?u[j]+origin[nodes[j]]:u[j])
     if(tangent)H[4*i+j]=v*gravity
    }
    E+=(origin?diff[i]:u[i])*(.5*gravity*grav-load)
    r[i]=gravity*grav-load
   }
   for(let k=0;k<4;k++){
    const X=gx[k],Z=gz[k]
    const px=X[1]*(u[1]-u[0])+X[2]*(u[2]-u[0])+X[3]*(u[3]-u[0])
    const pz=Z[1]*(u[1]-u[0])+Z[2]*(u[2]-u[0])+Z[3]*(u[3]-u[0])
    const s2=px*px+pz*pz,W=Math.sqrt(1+s2)
    if(origin){
     const dx=X[1]*(diff[1]-diff[0])+X[2]*(diff[2]-diff[0])+X[3]*(diff[3]-diff[0])
     const dz=Z[1]*(diff[1]-diff[0])+Z[2]*(diff[2]-diff[0])+Z[3]*(diff[3]-diff[0])
     const before=Math.sqrt(1+(px-dx)**2+(pz-dz)**2)
     E+=factor*sigma*((2*px-dx)*dx+(2*pz-dz)*dz)/(W+before)
     continue
    }
    E+=factor*sigma*s2/(W+1)
    area+=factor*W
    // I/W - grad(h) grad(h)^T / W^3. This form avoids
    // catastrophic subtraction for steep, nearly wetting walls.
    const c=sigma*factor/W,d=c/(1+s2)
    const xx=d*(1+pz*pz),zz=d*(1+px*px),xz=-d*px*pz
    for(let i=0;i<4;i++){
     r[i]+=c*(px*X[i]+pz*Z[i])
     const tx=xx*X[i]+xz*Z[i],tz=xz*X[i]+zz*Z[i]
     for(let j=0;j<=i;j++)H[4*i+j]+=tx*X[j]+tz*Z[j]
    }
   }
   if(tangent)for(let i=0;i<4;i++){
    const a=nodes[i]
    R[a]+=r[i]
    for(let j=0;j<=i;j++){
     const b=nodes[j]
     K.addLower(Math.max(a,b),Math.min(a,b),H[i*4+j])
    }
   }
  }
  if(tangent){this.surfaceArea=area;this.wallWork=wet;this.available=E}
  return E
 }
 mean(h:Vec=this.y){return inner(this.weight,h)/(this.spec.L*this.spec.D)}
 /** Public fixed-state residual and tangent for independent tests. */
 linearize(load:WetLoad,h:Vec=this.y){
  if(h.length!==this.n)throw Error('Wrong meniscus DOF count')
  this.configure(load)
  return this.assemble(h)
 }
 solve(p:WetLoad,tol=2e-10){
  if(!(tol>=1e-14&&tol<.01))throw RangeError('Invalid equilibrium tolerance')
  this.configure(p)
  const {y,residual:R,hessian:K}=this
  const trial=vec(this.n),fixed=new Map<number,number>()
  const path:number[]=[]
  let reductions=0
  if(!p.bath){
   const m=this.mean()
   for(let i=0;i<this.n;i++)y[i]-=m
  }
  for(let it=0;it<=30;it++){
   const E=this.assemble(y),force=length2(R)
   path.push(E)
   if(force<=tol*this.forceScale){
    const mean=this.mean()
    return {mean,iterations:it,force,residual:force/this.forceScale,area:this.surfaceArea,contact:this.contact,
     wallWork:this.wallWork,pressure:this.pressure,energy:this.available,reductions,path,
     volumeError:this.bound*mean*this.spec.L*this.spec.D}
   }
   const step=K.solve(R,fixed).x
   const offset=p.bath?0:this.mean(step)
   for(let i=0;i<step.length;i++)step[i]-=offset
   const descend=inner(R,step)
   if(!(descend>0))throw Error('Nonpositive capillary search curvature')
   let scale=1
   for(;;){
    for(let i=0;i<this.n;i++)trial[i]=y[i]-scale*step[i]
    // Include an absolute machine-roundoff allowance in the line
    // search, but always decide convergence using the force residual.
    if(this.assemble(trial,y)<=-.0001*scale*descend+1e-14*this.sigma*this.spec.L*this.spec.D)break
    if(scale<1e-8)throw Error('Capillary energy line search failed')
    scale*=.5;reductions++
   }
   y.set(trial)
  }
  throw Error('Capillary force balance did not converge, relative residual '+length2(R)/this.forceScale)
 }
 /** Vertex arrays for the same piecewise linear surface used in the
  * energy. Origin is the centre of the horizontal base. */
 surface(base:number,p:WetLoad){
  const {spec:{nx,nz,L,D},y:h}=this
  const n=this.n+this.patches.length
  const x=vec(3*n),elevation=vec(n),pressure=vec(n)
  const add=(i:number,u:number,v:number,dy:number)=>{
   x[3*i]=u-L/2;x[3*i+1]=base+dy;x[3*i+2]=v-D/2
   elevation[i]=dy
   pressure[i]=this.pressure+p.delta*(p.ax*(u-L/2)+p.az*(v-D/2)-p.g*dy)
  }
  for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
   const k=this.id(i,j)
   add(k,this.xs[i],this.zs[j],h[k])
  }
  let k=this.n
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
   const a=this.id(i,j),b=this.id(i+1,j)
   add(k++,.5*(this.xs[i]+this.xs[i+1]),.5*(this.zs[j]+this.zs[j+1]),.25*(h[a]+h[a+1]+h[b]+h[b+1]))
  }
  return {x,scalars:{elevation,pressure}}
 }
}
