import {ParticleKernel} from '../native/particles.ts'
import {PairRemap} from './remap.ts'
import {pointState} from './state.ts'
import {SurfaceStress} from './capillary.ts'
import {midpoint} from './advection.ts'
import {MAC,AIR,WET,WALL,faces,type Faces,type Region,type Projection} from './mac.ts'
import {vec,type Vec} from '../math/sparse.ts'
import {clamp,zero,type V} from '../math/linear.ts'

export type Transfer='pic'|'flip'|'apic'
export type ParticleLiquid={rho:number;nu:number;method:Transfer;blend:number;subdivision:number;tolerance:number;iterations:number;cfl:number;thickness?:number;linear?:boolean;extendAir?:boolean;sigma?:number;spacing?:number;backend?:'ts'|'simd'}
export const freshwater:ParticleLiquid={rho:998.2,nu:1.004e-6,method:'apic',blend:.95,subdivision:2,tolerance:5e-7,iterations:120,cfl:.48}
export type Seed=(x:number,y:number,z:number)=>boolean
export type InitVelocity=(x:number,y:number,z:number)=>V
/** Marker positions and velocities are interleaved by component. The affine
 * coefficient G (units 1/s) is the gradient of staggered linear interpolation. */
export class Liquid{
 grid:MAC;spec:ParticleLiquid;count:number;particleMass:number;volume:number;thickness:number
 x:Vec;v:Vec;G:Vec;pressure:Vec;curl:Vec;speed:Vec;weights:Faces;old:Faces;air?:MAC;extra?:Projection
 occupied:Uint8Array;fraction:Vec;mask:Uint8Array;h:number;time=0;steps=0;maxSpeed=0
 kernel?:ParticleKernel
 remap?:PairRemap;capillary?:SurfaceStress;projection?:Projection;pressureWork=0;viscousLoss=0;wallLoss=0;volumeEstimate=0
 bodyWork=0;failed=0;maxDivergence=0;maxResidual=0;hits=0
 constructor(region:Region,spec:ParticleLiquid,liquid:Seed,velocity:InitVelocity=zero){
  const m=this.grid=new MAC(region),d=m.dim,{dx,lo}=region
  this.h=dx
  const q=spec.subdivision
  this.spec={...spec}
  if(!(Number.isInteger(q)&&q>=1&&q<=4&&spec.rho>0&&spec.nu>=0&&spec.blend>=0&&spec.blend<=1&&spec.cfl>0&&spec.cfl<=.85))throw Error('Invalid liquid parameters')
  this.thickness=d===3?1:spec.thickness??dx
  const pv=(dx/q)**d*this.thickness
  this.particleMass=pv*spec.rho
  const pos:number[]=[],vel:number[]=[]
  const a=dx/q
  for(let k=0;k<(d===2?1:m.nz*q);k++)for(let j=0;j<m.ny*q;j++)for(let i=0;i<m.nx*q;i++){
   const x=lo[0]+(i+.5)*a,y=lo[1]+(j+.5)*a,z=lo[2]+(d===2?dx*.5:(k+.5)*a)
   if(!liquid(x,y,z))continue
   pos.push(x,y,z)
   const u=velocity(x,y,z)
   vel.push(u[0],u[1],d===2?0:u[2]);this.maxSpeed=Math.max(this.maxSpeed,Math.hypot(...u))
  }
  const count=this.count=pos.length/3
  if(!count)throw Error('Empty liquid region')
  this.advect=vec(3*count)
  this.volume=count*pv
  this.x=Float64Array.from(pos);this.v=Float64Array.from(vel)
  this.G=vec(9*count);this.pressure=vec(count);this.curl=vec(count);this.speed=vec(count)
  this.weights=faces(m.n);this.old=faces(m.n)
  if(spec.extendAir!==false){this.air=new MAC(region);this.air.v=m.v}
  this.occupied=new Uint8Array(m.n);this.fraction=vec(m.n);this.mask=new Uint8Array(m.n)
  if(spec.spacing){
   if(!(spec.spacing>0&&spec.spacing<=1))throw Error('Invalid resampling distance')
   this.remap=new PairRemap(region,count,a)
  }
  if(spec.backend==='simd')this.kernel=new ParticleKernel(this)
  this.mark()
  for(let p=0;p<count;p++)this.speed[p]=Math.hypot(this.v[3*p],this.v[3*p+1],this.v[3*p+2])
 }
 /** Conservative center splat. Mirror at walls and use the occupied cell
  * as a fallback to keep thin sheets in the pressure problem. */
 mark(){
  const {grid:m,x,fraction:f,occupied:occ,count}=this
  const {kind,cells,dim,first,nx,ny,nz,dx,spec:{lo},pitch:[,a,b]}=m
  const weight=1/(this.spec.subdivision**dim),depth=dim===3?2:1
  f.fill(0);occ.fill(0)
  for(let p=0;p<3*count;p+=3){
   const X=(x[p]-lo[0])/dx,Y=(x[p+1]-lo[1])/dx,Z=dim===2?.5:(x[p+2]-lo[2])/dx
   const key=first+Math.floor(X)+a*Math.floor(Y)+b*Math.floor(Z)
   occ[key]=1
   const i=Math.floor(X-.5),j=Math.floor(Y-.5),k=Math.floor(Z-.5)
   const fx=X-.5-i,fy=Y-.5-j,fz=Z-.5-k
   for(let z=0;z<depth;z++){
    const base=first+clamp(k+z,0,nz-1)*b,rz=weight*(z?fz:1-fz)
    for(let y=0;y<2;y++){
     const row=base+clamp(j+y,0,ny-1)*a,w=rz*(y?fy:1-fy)
     f[row+Math.max(i,0)]+=w*(1-fx);f[row+Math.min(i+1,nx-1)]+=w*fx
    }
   }
  }
  let volume=0
  for(let j=0;j<cells.length;j++){
   const i=cells[j]
   if(kind[i]===WALL)continue
   const c=Math.min(1,f[i])
   volume+=c
   kind[i]=occ[i]?WET:AIR
   m.phi[i]=occ[i]?Math.min(-.12,.5-c):Math.max(.12,.5-c)
  }
  this.volumeEstimate=volume*dx**dim*this.thickness
  m.prepare()
 }
 /** Linear hat transfer, staggered by component. A single kernel defines the
  * interpolation, its derivatives and the mass-weighted transpose. */
 transfer(scatter:boolean){
  const {x,v,G,grid:m,count,weights,old,spec}=this
  const {dim,dx,pitch:[,a,b],first,spec:{lo}}=m
  const affine=spec.method==='apic',blend=spec.method==='flip'?spec.blend:0
  if(this.kernel)return this.kernel.wasm.transfer(Number(scatter),Number(affine),blend)
  const depth=dim===3?2:1
  for(let d=0;d<dim;d++){
   const W=weights[d],u=m.v[d],before=old[d]
   if(scatter){u.fill(0);W.fill(0)}
   const sx=d===0?0:.5,sy=d===1?0:.5,sz=d===2?0:.5
   for(let p=0;p<count;p++){
    const r=3*p,f=3*(r+d)
    const X=(x[r]-lo[0])/dx-sx,Y=(x[r+1]-lo[1])/dx-sy,Z=dim===2?0:(x[r+2]-lo[2])/dx-sz
    const i=Math.floor(X),j=Math.floor(Y),k=Math.floor(Z)
    const fx=X-i,fy=Y-j,fz=Z-k,key=first+i+j*a+k*b
    const vp=v[r+d],gx=affine?G[f]*dx:0,gy=affine?G[f+1]*dx:0,gz=affine?G[f+2]*dx:0
    let pic=0,origin=0,ux=0,uy=0,uz=0
    for(let z=0;z<depth;z++){
     const wz=z?fz:1-fz
     for(let y=0;y<2;y++){
      const wy=y?fy:1-fy,t=key+z*b+y*a
      const w=wy*wz,L=(1-fx)*w,R=fx*w
      if(scatter){
       const h=vp-fx*gx+(y-fy)*gy+(z-fz)*gz
       W[t]+=L;W[t+1]+=R
       u[t]+=h*L;u[t+1]+=(h+gx)*R
      }else{
       const mid=u[t]*(1-fx)+u[t+1]*fx
       pic+=mid*w
       origin+=L*before[t]+R*before[t+1]
       ux+=w*(u[t+1]-u[t]);uy+=(y?1:-1)*wz*mid;uz+=(z?1:-1)*wy*mid
      }
     }
    }
    if(!scatter){
     v[r+d]=pic+blend*(vp-origin)
     G[f]=ux/dx;G[f+1]=uy/dx;G[f+2]=dim===3?uz/dx:0
     // Store grid velocity separately for marker advection.
     this.advect[r+d]=pic
    }
   }
   if(scatter){
    for(let j=0;j<m.n;j++)if(W[j]>1e-15)u[j]/=W[j]
    before.set(u)
   }
  }
 }
 advect:Vec
 /** Fill air-side interpolation samples solely from projected adjacent
  * fluid faces. Reflect tangential velocity into a one-layer wall ghost. */
 extend(){
  const {grid:m,mask}=this
  const {pitch,dim,wet,count,spec:{cells:size},cells,first}=m
  for(let d=0;d<dim;d++){
   const a=pitch[d],u=m.v[d]
   mask.fill(0)
   for(let j=0;j<count;j++){
    const i=wet[j]
    mask[i]=mask[i+a]=1
   }
   const end=first+size[d]*a
   // Explicitly set both walls on every row before extrapolating fluid
   // velocities into air. Stencils are restricted to physical faces.
   const A=d===0?1:0,B=d===2?1:2
   for(let k=0;k<size[B];k++)for(let j=0;j<size[A];j++){
    const off=k*pitch[B]+j*pitch[A]
    mask[first+off]=mask[end+off]=1;u[first+off]=u[end+off]=0
   }
   for(let layer=1;layer<=dim;layer++){
    for(let j=0;j<cells.length;j++){
     const i=cells[j]
     if(mask[i])continue
     let sum=0,n=0
     for(let t=0;t<dim;t++){
      const inc=pitch[t]
      if(mask[i-inc]&&mask[i-inc]<=layer){sum+=u[i-inc];n++}
      if(mask[i+inc]&&mask[i+inc]<=layer){sum+=u[i+inc];n++}
     }
     if(n){mask[i]=layer+1;u[i]=sum/n}
    }
   }
  }
  if(this.air){
   // A one-cell band around liquid needs a compatible velocity extension.
   // Only faces with two air neighbors may move. A small screening term
   // regularizes the net flux of enclosed air pockets.
   const band=this.air,{kind}=band
   for(let j=0;j<cells.length;j++){
    const i=cells[j]
    kind[i]=m.kind[i]===AIR?AIR:WALL
   }
   const A=pitch[1],B=pitch[2]
   for(let j=0;j<count;j++){
    const i=wet[j]
    for(let z=dim===3?-1:0;z<=(dim===3?1:0);z++)for(let y=-1;y<=1;y++){
     const t=i+z*B+y*A
     for(let u=t-1;u<=t+1;u++)if(kind[u]===AIR)kind[u]=WET
    }
   }
   band.prepare(.002)
   this.extra=band.project(1,1,1e-4,20,true)
  }
  for(let d=0;d<dim;d++){
   const u=m.v[d]
   // At a slip wall the normal component is odd, tangential components
   // are even. Fill edges and corners by extending one axis at a time.
   for(let q=0;q<dim;q++){
    const A=q===0?1:0,B=q===2?1:2,s=pitch[q]
    const i0=first-s,i1=first+s*(size[q]+Number(q===d)),r=s*(1+Number(q===d)),sign=q===d?-1:1
    for(let k=B<q?-1:0;k<size[B]+Number(B===d)+Number(B<q);k++)
     for(let j=A<q?-1:0;j<size[A]+Number(A===d)+Number(A<q);j++){
      const off=k*pitch[B]+j*pitch[A]
      u[i0+off]=sign*u[i0+off+r];u[i1+off]=sign*u[i1+off-r]
     }
   }
  }
 }
 diffuse(dt:number){
  const {grid:m,spec:{nu,rho}}=this
  if(!nu)return
  const {pitch,kind,dim,dx}=m
  const q=nu*dt/(dx*dx)
  if(q*2*dim>1+1e-10)throw Error('Viscous step exceeds stability range')
  const copy=this.weights
  for(let d=0;d<dim;d++)copy[d].set(m.v[d])
  m.forFaces((d,i)=>{
   const u=copy[d],a=pitch[d]
   let lap=0
   for(let t=0;t<dim;t++)for(let j=-1;j<=1;j+=2){
    const k=i+j*pitch[t]
    if(kind[k]===WALL||kind[k-a]===WALL){if(t===d)lap-=u[i];continue}
    if(kind[k]===WET||kind[k-a]===WET)lap+=u[k]-u[i]
   }
   const delta=q*lap
   m.v[d][i]+=delta
   this.viscousLoss-=delta*(u[i]+delta*.5)*rho*dx**dim*this.thickness
  })
 }
 samplePressure(){
  if(this.kernel)return this.kernel.wasm.sample()
  const {grid:m,count,x,pressure}=this
  const {pressure:P,kind,dx,pitch:[,a,b],first,spec:{lo},dim}=m
  for(let p=0;p<count;p++){
   const r=3*p
   const X=(x[r]-lo[0])/dx-.5,Y=(x[r+1]-lo[1])/dx-.5,Z=dim===2?0:(x[r+2]-lo[2])/dx-.5
   const i=Math.floor(X),j=Math.floor(Y),k=Math.floor(Z)
   const fx=X-i,fy=Y-j,fz=Z-k,key=first+i+j*a+k*b
   let sum=0,w=0
   for(let z=0;z<(dim===3?2:1);z++)for(let y=0;y<2;y++){
    const t=key+z*b+y*a,s=(z?fz:1-fz)*(y?fy:1-fy)
    if(kind[t]===WET){sum+=s*(1-fx)*P[t];w+=s*(1-fx)}
    if(kind[t+1]===WET){sum+=s*fx*P[t+1];w+=s*fx}
   }
   pressure[p]=w>0?sum/w:0
  }
 }
 move(h:number,g:V){
  const {grid:m,x,v,G,advect:u,count,particleMass:mass,speed,curl}=this
  const {cells,lo,dx}=m.spec
  this.maxSpeed=0
  for(let p=0;p<count;p++){
   const r=3*p,b=3*r
   for(let j=0;j<m.dim;j++){
    const i=r+j,a=x[i],b=a+h*u[i]
    const l=lo[j]+dx*1e-6,q=lo[j]+dx*(cells[j]-1e-6)
    // Exact inelastic normal response for a segment reaching a tank wall.
    // The tangential coordinates advance by the full step.
    x[i]=clamp(b,l,q)
    if((b<l&&v[i]<0)||(b>q&&v[i]>0)){
     this.wallLoss+=.5*mass*v[i]*v[i];v[i]=0;this.hits++
    }
    this.bodyWork+=mass*g[j]*(x[i]-a)
   }
   curl[p]=Math.hypot(G[b+7]-G[b+5],G[b+2]-G[b+6],G[b+3]-G[b+1])
   speed[p]=Math.hypot(v[r],v[r+1],v[r+2])
   this.maxSpeed=Math.max(this.maxSpeed,speed[p],Math.hypot(u[r],u[r+1],u[r+2]))
  }
 }
 step(dt:number,g:V){
  const {grid:m,spec}=this
  this.mark();this.transfer(true);m.boundaries()
  this.diffuse(dt)
  if(spec.sigma){
   const stress=this.capillary??=new SurfaceStress(m)
   stress.setBoundary(spec.sigma,stress.curvature(this.fraction))
  }else m.jump=undefined
  m.force(dt,g)
  const p=this.projection=m.project(dt,spec.rho,spec.tolerance,spec.iterations)
  this.maxDivergence=Math.max(this.maxDivergence,p.max)
  this.maxResidual=Math.max(this.maxResidual,p.relative)
  if(p.relative>spec.tolerance*1.001)this.failed++
  this.pressureWork+=p.work*this.thickness
  this.extend();this.transfer(false);this.samplePressure()
  if(!spec.linear){
   if(this.kernel)this.kernel.wasm.midpoint(dt)
   else midpoint(m,this.x,dt,this.advect)
  }
  this.move(dt,g)
  if(this.remap){
   const relax=Math.min(.95,130*dt)
   if(this.kernel)this.kernel.remap(this.remap,this.particleMass,spec.spacing!,relax)
   else this.remap.run(this.x,this.v,this.particleMass,spec.spacing!,relax)
   for(let p=0;p<this.count;p++){
    const i=3*p
    this.speed[p]=Math.hypot(this.v[i],this.v[i+1],this.v[i+2]);this.maxSpeed=Math.max(this.maxSpeed,this.speed[p])
   }
  }
  this.time+=dt;this.steps++
  if(!Number.isFinite(this.maxSpeed))throw Error('Liquid solution is nonfinite')
 }
 advance(dt:number,acceleration:V){
  let count=0
  const {spec,h,grid}=this,g=Math.hypot(...acceleration)
  for(let t=dt;t>1e-14;){
   const stable=2*spec.cfl*h/Math.max(1e-10,this.maxSpeed+Math.sqrt(this.maxSpeed**2+4*g*spec.cfl*h))
   const capillary=spec.sigma?.65*Math.sqrt(spec.rho*h**3/(Math.PI*spec.sigma)):Infinity
   const tau=Math.min(t,stable,.49*h*h/(grid.dim*spec.nu),capillary)
   if(++count>1000||!(tau>0))throw Error('Fluid CFL substep budget exceeded')
   this.step(tau,acceleration)
   t-=tau
  }
  return count
 }
 state(gravity:V){
  const {grid,spec}=this
  return pointState(this,gravity,spec.rho,grid.dx/spec.subdivision,grid.spec.lo[0]+grid.dx*grid.nx)
 }
}
