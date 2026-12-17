/** Cell-centered finite volumes for orthotropic solids. Temperatures are in
 * °C, heat rates in W, face flux in W/m², and all dimensions are in m. */
import {type V} from '../math/linear.ts'
import {type Vec,vec,pcg,CSR,SparseBuilder,length2,inner} from '../math/sparse.ts'

export type Cell={volumetric:number;k:V;temperature:number}
export type Wall={
 ambient?:number;h?:number;emissivity?:number;radiant?:number;inward?:number
 /** Area-specific external resistance between material and skin (m² K/W). */
 resistance?:number
 /** Alternatively specify the outer skin temperature directly. */
 prescribed?:number
}
export type Face={i:number;axis:number;sign:1|-1;p:V;area:number;half:number}
type Surface=Face&{wall:Wall;skin:number;flux:number}
type Link={i:number;j:number;axis:number;G:number}
const sigma=5.670374419e-8
const kelvin=273.15

/** Eliminate the zero-capacity outside skin and differentiate the resulting
 * power with respect to cell temperature. Flux is positive when leaving. */
export function exchange(t:number,half:number,bc:Wall){
 const {ambient=20,h=0,emissivity=0,radiant=ambient,inward=0,resistance=0,prescribed}=bc
 const R=half+resistance
 if(!(Number.isFinite(t+R+h+inward+ambient+radiant+emissivity)&&half>0&&resistance>=0&&h>=0&&
   t> -kelvin&&ambient> -kelvin&&radiant> -kelvin&&emissivity>=0&&emissivity<=1))throw Error('Invalid heat boundary')
 if(prescribed!==undefined){
  if(!Number.isFinite(prescribed)||prescribed<=-kelvin||h||emissivity||inward)throw Error('Conflicting prescribed temperature')
  return {surface:prescribed,flux:(t-prescribed)/R,slope:1/R}
 }
 const factor=emissivity*sigma,sky=radiant+kelvin
 const unheated=(t+R*(h*ambient+inward))/(1+R*h)
 if(!factor){
  if(unheated<=-kelvin)throw Error('Skin below absolute zero')
  return {surface:unheated,flux:h*(unheated-ambient)-inward,slope:h/(1+R*h)}
 }
 let surface=Math.max(unheated,radiant)
 for(let i=0;i<32;i++){
  const T=surface+kelvin,g=h+4*factor*T*T*T
  const flux=h*(surface-ambient)+factor*(T-sky)*(T+sky)*(T*T+sky*sky)-inward
  const d=(t-surface-R*flux)/(1+R*g)
  if(Math.abs(d)<2e-12)return {surface,flux,slope:g/(1+R*g)}
  surface+=d
  if(surface<=-kelvin)break
 }
 throw Error('Radiative wall solve failed')
}
export class HeatGrid{
 readonly size:V;readonly dims:V;readonly dx:V;readonly area:V;readonly n:number;readonly volume:number
 readonly capacity:Vec;readonly xyz:Vec;readonly t:Vec;readonly links:Link[]=[];readonly faces:Surface[]=[]
 private A:CSR
 private index:Int32Array
 private base:Vec;private conductivityNorm:number;private capacityNorm:number
 private old:Vec;private k:Vec;private residual:Vec;private slope:Vec;private surface:Vec;private flux:Vec
 time=0;generated=0;exported=0;energy0:number;iterations=0;nonlinear=0;balance=0
 constructor(size:V,dims:V,cell:Cell|((x:V,i:number,ijk:V)=>Cell),contact?:(i:number,j:number,axis:number)=>number){
  if(size.some(v=>!Number.isFinite(v)||v<=0)||dims.some(v=>!Number.isInteger(v)||v<1))throw RangeError('Invalid heat grid')
  this.size=[...size];this.dims=[...dims]
  const dx=this.dx=size.map((v,i)=>v/dims[i]) as V
  const n=this.n=dims[0]*dims[1]*dims[2],V0=this.volume=dx[0]*dx[1]*dx[2]
  if(n>2e6||!Number.isFinite(V0)||V0<=0)throw RangeError('Heat grid outside range')
  const area=this.area=dx.map(s=>V0/s) as V
  this.t=vec(n);this.capacity=vec(n);this.xyz=vec(3*n)
  const k=vec(n*3),builder=new SparseBuilder(n),stride=[1,dims[0],dims[0]*dims[1]]
  for(let i=0;i<n;i++){
   const ijk=stride.map((r,a)=>Math.floor(i/r)%dims[a]) as V
   const x=ijk.map((j,a)=>(j+.5)*dx[a]-size[a]/2) as V
   this.xyz.set(x,3*i)
   const c=typeof cell==='function'?cell(x,i,ijk):cell
   if(!(Number.isFinite(c.temperature+c.volumetric)&&c.temperature> -kelvin&&c.volumetric>0&&c.k.every(q=>q>0&&Number.isFinite(q))))throw Error('Invalid thermal properties')
   this.t[i]=c.temperature;this.capacity[i]=c.volumetric*V0;k.set(c.k,i*3)
   // Include a placeholder for even an isolated cell's transient diagonal.
   builder.add(i,i,1)
   for(let a=0;a<3;a++)for(const s of [-1,1] as const){
    const half=.5*dx[a]/c.k[a]
    if(ijk[a]+s<0||ijk[a]+s>=dims[a]){
     const p:V=[...x];p[a]=s*size[a]/2
     this.faces.push({i,axis:a,sign:s,p,area:area[a],half,wall:{},flux:0,skin:c.temperature})
    }else if(s<0){
     const j=i-stride[a],r=contact?.(j,i,a)??0
     if(r<0||!Number.isFinite(r))throw Error('Invalid thermal contact resistance')
     const G=area[a]/(half+.5*dx[a]/k[3*j+a]+r)
     this.links.push({i:j,j:i,axis:a,G})
     builder.add(i,i,G);builder.add(j,j,G);builder.add(i,j,-G);builder.add(j,i,-G)
    }
   }
  }
  const A=this.A=builder.build()
  this.index=new Int32Array(n)
  for(let i=0;i<n;i++){
   const j=A.col.indexOf(i,A.start[i])
   if(j<0||j>=A.start[i+1])throw Error('Missing diagonal')
   this.index[i]=j
  }
  this.base=A.val.slice()
  for(const j of this.index)this.base[j]=0
  this.k=vec(n)
  for(const {i,j,G} of this.links){this.k[i]+=G;this.k[j]+=G}
  this.conductivityNorm=length2(this.k);this.capacityNorm=length2(this.capacity)
  this.old=vec(n);this.residual=vec(n);this.slope=vec(n);this.flux=vec(this.faces.length);this.surface=vec(this.faces.length)
  this.energy0=this.energy()
 }
 boundary(law:(face:Face)=>Wall|undefined){
  const next=this.faces.map(f=>{
   const bc=law(f)??{}
   const data=exchange(this.t[f.i],f.half,bc)
   return {bc,data}
  })
  for(let j=0;j<next.length;j++){
   const {bc,data}=next[j],f=this.faces[j]
   f.wall=bc;f.skin=data.surface;f.flux=data.flux
  }
 }
 energy(){return inner(this.t,this.capacity)}
 temperature(){return this.energy()/this.capacity.reduce((s,v)=>s+v,0)}
 private outgoing(temp:Vec,p:Vec){
  p.fill(0);this.slope.fill(0)
  for(const {i,j,G} of this.links){
   const q=G*(temp[i]-temp[j])
   p[i]+=q;p[j]-=q
  }
  let lost=0
  for(let m=0;m<this.faces.length;m++){
   const f=this.faces[m],{flux,surface,slope}=exchange(temp[f.i],f.half,f.wall)
   this.flux[m]=flux;this.surface[m]=surface
   const q=f.area*flux
   lost+=q;p[f.i]+=q;this.slope[f.i]+=f.area*slope
  }
  return lost
 }
 /** P is a cell-wise rate averaged over this step. Theta=1 for backward
  * Euler, 1/2 for trapezoidal time integration with time-fixed boundaries. */
 advance(h:number,P:ArrayLike<number>,theta=1){
  const {n,t,capacity:C,residual:r,A}=this
  if(!(h>0&&Number.isFinite(h)&&theta>=.5&&theta<=1&&P.length===n))throw RangeError('Invalid heat step')
  let input=0
  for(let i=0;i<n;i++)input+=P[i]
  if(!Number.isFinite(input))throw RangeError('Nonfinite heat input')
  const old=theta===1?0:this.outgoing(t,this.old)
  const next=t.slice()
  for(let j=0;j<this.base.length;j++)A.val[j]=theta*this.base[j]
  this.iterations=0
  let norm0=0
  for(let step=0;step<12;step++){
   const out=this.outgoing(next,r)
   let upper=1
   for(let i=0;i<n;i++){
    r[i]=P[i]-(1-theta)*this.old[i]-theta*r[i]-C[i]*(next[i]-t[i])/h
    upper=Math.max(upper,Math.abs(next[i]))
   }
   const norm=length2(r)
   if(!step)norm0=norm
   const roundoff=16*Number.EPSILON*(this.capacityNorm/h+2*this.conductivityNorm)*upper
   if(norm<=Math.max(roundoff,1e-10*norm0,1e-14)){
    for(let j=0;j<this.faces.length;j++){this.faces[j].flux=this.flux[j];this.faces[j].skin=this.surface[j]}
    t.set(next);this.time+=h;this.generated+=h*input;this.exported+=h*(theta*out+(1-theta)*old)
    this.nonlinear=step
    this.balance=this.energy()-this.energy0-this.generated+this.exported
    return {iterations:this.iterations,nonlinear:step,residual:norm,outward:theta*out+(1-theta)*old,balance:this.balance}
   }
   for(let i=0;i<n;i++)A.val[this.index[i]]=A.diagonal[i]=C[i]/h+theta*(this.k[i]+this.slope[i])
   const solved=pcg(A,r,1e-11)
   this.iterations+=solved.iterations
   for(let i=0;i<n;i++){
    next[i]+=solved.x[i]
    if(next[i]<=-kelvin||!Number.isFinite(next[i]))throw Error('Invalid absolute temperature')
   }
  }
  throw Error('Implicit heat solve did not converge')
 }
 /** Average the two face fluxes for each cell-centered vector. */
 heatFlux(){
  const q=vec(3*this.n)
  for(const {i,j,G,axis} of this.links){
   const value=.5*G*(this.t[i]-this.t[j])/this.area[axis]
   q[i*3+axis]+=value;q[j*3+axis]+=value
  }
  for(const f of this.faces)q[3*f.i+f.axis]+=.5*f.sign*f.flux
  return q
 }
}
