import {LiquidSurface,type VolumeDisplay,type EdgeSensitivity} from './liquid-surface.ts'
import {SurfaceKernel} from '../native/surface.ts'
import {ParticleSupport} from './particle-support.ts'
import {solve} from '../math/integrate.ts'
import {type V,norm,zero} from '../math/linear.ts'

type ShapeMoments={volume:number;center:V;jacobian:number[][]}
export type FitStatus={volume:number;center:V;relative:number;centroidError:number;initialRelative:number;initialOffset:number;iterations:number;shift:number[];filterPasses:number;limiting:boolean}

/** Add b · (1,ξ,η,ζ) to the signed field. The last three coordinates
 * are scaled to the tank [-1,1]^3. Each derivative of a cell vertex is
 * the corresponding average of the edge-crossing derivatives. */
export class ContourGradient implements EdgeSensitivity{
 change:Float64Array
 slope:Uint8Array
 c:V
 g:V
 constructor(net:LiquidSurface){
  this.change=new Float64Array(net.xyz.length*4)
  this.slope=new Uint8Array(net.field.length)
  this.c=net.dims.map(n=>(n-1)*.5) as V
  this.g=net.spec.size.map(x=>2*net.spacing/x) as V
 }
 begin(v:number){
  if(12*v>=this.change.length){
   const old=this.change
   this.change=new Float64Array(old.length*2);this.change.set(old)
  }
  this.change.fill(0,12*v,12*v+12)
 }
 edge(v:number,d:number,i:number,j:number,k:number,scale:number,w:number,at:number,inc:number){
  const off=12*v+4*d,{change:x,c,g,slope}=this
  const upper=scale*w*slope[at+inc],both=scale*(1-w)*slope[at]+upper
  x[off]+=both
  x[off+1]+=both*(i-c[0])*g[0]
  x[off+2]+=both*(j-c[1])*g[1]
  x[off+3]+=both*(k-c[2])*g[2]
  x[off+d+1]+=upper*g[d]
 }
 end(v:number,count:number){
  if(count>1)for(let i=v*12;i<v*12+12;i++)this.change[i]/=count
 }
}

/** Integrate signed tetrahedra relative to the requested centroid.
 * Shape derivative of ∫Ω (1,x,y,z) dV uses only free triangles.
 * For local P1 velocity V, dM/dt = ∫∂Ω r(V·n) dA.
 * The diagonal and off-diagonal barycentric products integrate to
 * A/6 and A/12. At a topology change the one-sided derivative is used. */
export function contourMoments(net:LiquidSurface,origin:V,grad?:ContourGradient):ShapeMoments{
 const {xyz:p,indices:t,length,planes}=net
 let v=0,xx=0,yy=0,zz=0
 const J=Array.from({length:4},()=>Array<number>(4).fill(0))
 for(let i=0;i<length;i+=3){
  const a=3*t[i],b=3*t[i+1],c=3*t[i+2]
  const x=p[a]-origin[0],y=p[a+1]-origin[1],z=p[a+2]-origin[2]
  const bx=p[b]-origin[0],by=p[b+1]-origin[1],bz=p[b+2]-origin[2]
  const cx=p[c]-origin[0],cy=p[c+1]-origin[1],cz=p[c+2]-origin[2]
  const nx=(by-y)*(cz-z)-(bz-z)*(cy-y),ny=(bz-z)*(cx-x)-(bx-x)*(cz-z),nz=(bx-x)*(cy-y)-(by-y)*(cx-x)
  const h=x*nx+y*ny+z*nz
  const X=x+bx+cx,Y=y+by+cy,Z=z+bz+cz
  v+=h;xx+=h*X;yy+=h*Y;zz+=h*Z
  if(!grad||planes[Math.floor(i/6)])continue
  const d=grad.change
  for(let k=0;k<4;k++){
   const A=4*a+k,B=4*b+k,C=4*c+k
   const u=d[A]*nx+d[A+4]*ny+d[A+8]*nz
   const w=d[B]*nx+d[B+4]*ny+d[B+8]*nz
   const r=d[C]*nx+d[C+4]*ny+d[C+8]*nz,q=u+w+r
   J[0][k]+=q
   J[1][k]+=X*q+x*u+bx*w+cx*r
   J[2][k]+=Y*q+y*u+by*w+cy*r
   J[3][k]+=Z*q+z*u+bz*w+cz*r
  }
 }
 for(let i=0;i<4;i++)for(let k=0;k<4;k++)J[i][k]/=i?24:6
 const center:V=v?[xx/(4*v)+origin[0],yy/(4*v)+origin[1],zz/(4*v)+origin[2]]:zero()
 return {volume:v/6,center,jacobian:J}
}

/** Fit only the displayed envelope. Neither the filter nor the Newton
 * step has any access to the velocity field or to a previous frame. */
export class VolumeSurface extends LiquidSurface{
 readonly support:ParticleSupport
 readonly gradient:ContourGradient
 readonly density:Float32Array
 private aux:Float32Array
 passes:number
 fit=true
 stats?:FitStatus
 private native?:SurfaceKernel
 readonly accelerate:boolean
 fallback?:string
 get usingWasm(){return Boolean(this.fit&&this.native)}
 get wasmBytes(){return this.native?.exports.memory.buffer.byteLength??0}
 constructor(spec:VolumeDisplay,passes?:number,accelerate=false){
  super(spec)
  this.accelerate=accelerate
  this.support=new ParticleSupport(this)
  this.gradient=new ContourGradient(this)
  this.density=new Float32Array(this.field.length);this.aux=new Float32Array(this.field.length)
  this.passes=passes??Math.round(2*(1-(1.87/Math.sqrt(11))**2)*(spec.pitch/this.spacing)**2)
 }
 /** Symmetric compact binomial filter with zero normal flux. Fold the
  * wall extension before smoothing. Preserve the scalar sum in each
  * sweep. A weak lower envelope retains isolated particle support. */
 smooth(x:ArrayLike<number>){
  const separate=this.support.partition(x)
  this.splat(x,true,separate?this.support:undefined)
  if(separate)this.support.separate()
  const {dims:[nx,ny,nz],pad:p,field,drop}=this
  let f=this.density,g=this.aux
  f.set(field)
  const strides=[1,nx,nx*ny]
  for(let k=0;k<this.passes;k++)for(let d=0;d<3;d++){
   const h=strides[d]
   for(let z=p;z<nz-p;z++)for(let y=p;y<ny-p;y++){
    const row=nx*(y+z*ny)
    const m=d===1?y:z
    const l=d&&m===p?0:h,r=d&&m===this.dims[d]-p-1?0:h
    let a=p+row,end=row+nx-p-1
    g[a]=.25*((d?f[a-l]:f[a])+2*f[a]+f[a+r])
    for(a++;a<end;a++)g[a]=.25*(f[a-l]+2*f[a]+f[a+r])
    g[end]=.25*(f[end-l]+2*f[end]+(d?f[end+r]:f[end]))
   }
   const tmp=f;f=g;g=tmp
  }
  if(f!==this.density)this.density.set(f)
  field.fill(-.5)
  const a=this.density
  for(let z=p;z<nz-p;z++)for(let y=p;y<ny-p;y++){
   let i=p+nx*(y+z*ny)
   for(let j=p;j<nx-p;j++,i++)a[i]=Math.max(a[i]-.5,drop[i])
  }
 }
 /** Return the exact moments and the local linearization at a given offset. */
 evaluate(origin:V,b:number[],jacobian=true){
  const {density:a,field:f,dims:[nx,ny,nz],pad:p,gradient:grad}=this
  const {c,g,slope}=grad,cap=this.support.cap
  const dx=g[0]*b[1],dy=g[1]*b[2],dz=g[2]*b[3]
  for(let z=p;z<nz-p;z++)for(let y=p;y<ny-p;y++){
   const u=b[0]+dy*(y-c[1])+dz*(z-c[2])
   let i=p+nx*(y+z*ny)
   for(let j=p;j<nx-p;j++,i++){
    const t=u+dx*(j-c[0])
    const v=a[i]+Math.max(-.24,Math.min(.24,t))
    slope[i]=Math.abs(t)<.24&&v<cap[i]?1:0
    f[i]=Math.min(v,cap[i])
   }
  }
  const fit=jacobian?grad:undefined
  this.extract(fit)
  return contourMoments(this,origin,fit)
 }
 override update(x:ArrayLike<number>){
  const {spec:{pitch}}=this
  if(!x.length||x.length%3)throw Error('Invalid liquid quadrature')
  const center:V=[0,0,0]
  for(let i=0;i<x.length;i++)center[i%3]+=x[i]
  for(let i=0;i<3;i++)center[i]/=x.length/3
  if(!center.every(Number.isFinite))throw Error('Nonfinite particle coordinate')
  const target=(x.length/3)*pitch**3
  this.stats=undefined
  if(!this.fit){
   super.update(x)
   const {volume,center:c}=contourMoments(this,center)
   const relative=volume/target-1,centroidError=norm(c.map((v,j)=>v-center[j]) as V)
   this.stats={volume,center:c,relative,centroidError,initialOffset:centroidError,initialRelative:relative,
    iterations:0,shift:[0,0,0,0],filterPasses:0,limiting:false}
   return
  }
  if(this.accelerate&&!this.fallback){
   try{
    if(!this.native||this.native.points<x.length/3)this.native=new SurfaceKernel(this,x.length/3)
    this.native.prepare(x,this.passes,this.support)
    this.fitMoments(center,target,this.native)
    this.native.exports.finish()
    this.accept(this.native)
    this.density.set(this.native.density)
    this.support.cap.set(this.native.cap)
   }catch(error){
    this.native=undefined
    this.fallback=String(error)
   }
  }
  if(!this.native){
   this.smooth(x)
   this.fitMoments(center,target,this)
  }
  this.shade()
 }
 private fitMoments(center:V,target:number,net:Pick<VolumeSurface,'evaluate'>){
  const {pitch,size}=this.spec
  const b=[0,0,0,0],limit=.24
  const sum=(u:number[])=>u.reduce((q,v)=>q+Math.abs(v),0)
  let best=Infinity,bestB=b.slice(),initialRelative=0,initialOffset=0,steps=0,limiting=false
  let m=net.evaluate(center,b)
  let prior:number[]|undefined
  for(;;){
   const residual=[m.volume-target,...m.center.map((v,j)=>m.volume*(v-center[j]))]
   const offset=norm(m.center.map((v,j)=>v-center[j]) as V)
   const score=Math.abs(residual[0])/target+.05*offset/pitch
   if(steps===0){initialRelative=residual[0]/target;initialOffset=offset}
   if(score<best){best=score;bestB=b.slice()}
   if(steps>=10||Math.abs(residual[0])<=target*1e-5&&offset<1e-4*pitch||!m.volume)break
   const J=m.jacobian
   if(!(J[0][0]>0))break
   // Weak Tikhonov regularization on slopes only. A horizontal plane
   // alone cannot fix volume and the vertical first moment separately.
   let step:number[]=[],damping=2e-5
   for(let tries=0;tries<8;tries++){
    for(let i=1;i<4;i++)J[i][i]+=damping*J[0][0]*size[i-1]
    damping*=5
    step=solve(J,residual.map(v=>-v))
    if(sum(step)<1.25)break
   }
   let scale=Math.min(1,.7/Math.max(1e-30,sum(step)))
   if(prior){
    let sq=0,inner=0
    for(let j=0;j<4;j++){sq+=prior[j]*prior[j];inner-=prior[j]*step[j]}
    if(inner>.33*sq)scale=Math.min(scale,sq/(sq+inner))
   }
   prior=step.map(v=>scale*v)
   if(steps>=8||sum(step)>4){
    b[0]+=Math.max(-.06,Math.min(.06,-residual[0]/J[0][0]))
   }else{
    for(let i=0;i<4;i++)b[i]+=step[i]*scale
   }
   limiting||=sum(b)>limit
   steps++
   m=net.evaluate(center,b)
  }
  if(b.some((v,j)=>v!==bestB[j]))m=net.evaluate(center,bestB,false)
  this.stats={volume:m.volume,center:m.center,relative:m.volume/target-1,
   centroidError:norm(m.center.map((v,j)=>v-center[j]) as V),initialRelative,initialOffset,
   iterations:steps,shift:bestB,filterPasses:this.passes,limiting}
 }
}
