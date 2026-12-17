import {type V,clamp,unit} from '../math/linear.ts'
import type {Timed} from './optics.ts'

export type ElevationFrame=Timed&{
 x0:number;z0:number;nx:number;nz:number;spacing:number
 /** In metres. A zero sigma denotes an unobserved cell, independent of mean. */
 mean:Float32Array;sigma:Float32Array;age:Float32Array
}
export type IndexOptions={nx:number;nz:number;spacing:number;retention:number;diffusion:number;floor:number}
const defaults:IndexOptions={nx:256,nz:128,spacing:.016,retention:6,diffusion:.001,floor:.00045}
/** World-aligned ring buffer. Separate the uncertainty shared within a
 * scan from the variance of single range samples. Coordinates label every
 * slot, so evicted columns cannot wrap into a target pose. */
export class ElevationMap{
 config:IndexOptions
 x:Int32Array;z:Int32Array;mean:Float64Array;variance:Float64Array;last:Float64Array
 private sum:Float64Array;private sq:Float64Array;private varSum:Float64Array;private accum:Uint32Array;private touched:number[]=[]
 private origin=[0,0];private frameTime=0
 time=0;updates=0;insertions=0;rejected=0;gated=0
 constructor(options:Partial<IndexOptions>={}){
  const p=this.config={...defaults,...options}
  if(!(p.nx>1&&p.nz>1&&Number.isSafeInteger(p.nx)&&Number.isSafeInteger(p.nz)&&p.nx*p.nz<=16777216&&p.spacing>0&&p.retention>0&&p.floor>0&&p.diffusion>=0))
   throw Error('Invalid elevation grid settings')
  const n=p.nx*p.nz
  this.x=new Int32Array(n);this.z=new Int32Array(n)
  this.mean=new Float64Array(n);this.variance=new Float64Array(n)
  this.last=new Float64Array(n).fill(-Infinity)
  this.sum=new Float64Array(n);this.sq=new Float64Array(n);this.varSum=new Float64Array(n)
  this.accum=new Uint32Array(n)
 }
 index(i:number,j:number){
  const {nx,nz}=this.config
  return ((i%nx+nx)%nx)*nz+((j%nz+nz)%nz)
 }
 slot(i:number,j:number){
  const k=this.index(i,j)
  return i===this.x[k]&&j===this.z[k]&&this.time-this.last[k]<=this.config.retention?k:-1
 }
 at(x:number,z:number){
  return this.slot(Math.round(x/this.config.spacing),Math.round(z/this.config.spacing))
 }
 uncertainty(k:number){return this.variance[k]+Math.max(0,this.time-this.last[k])*this.config.diffusion**2}
 begin(t:number,x:number,z:number){
  if(this.touched.length||!(t>=this.time&&Number.isFinite(t+x+z)))throw Error('Invalid elevation scan time')
  const {spacing:d,nx,nz}=this.config
  this.frameTime=this.time=t
  this.origin=[Math.round(x/d)-Math.floor(nx/2),Math.round(z/d)-Math.floor(nz/2)]
 }
 add(x:number,y:number,z:number,variance=0){
  const {spacing:d,nx,nz}=this.config
  const i=Math.round(x/d),j=Math.round(z/d),u=i-this.origin[0],v=j-this.origin[1]
  if(!(u>=0&&u<nx&&v>=0&&v<nz&&variance>=0&&Number.isFinite(x+y+z+variance))){
   this.rejected++;return false
  }
  const k=this.index(i,j)
  if(!this.accum[k]){
   this.touched.push(k)
   if(this.x[k]!==i||this.z[k]!==j){
    this.last[k]=-Infinity;this.x[k]=i;this.z[k]=j
   }
  }
  this.accum[k]++;this.sum[k]+=y;this.sq[k]+=y*y;this.varSum[k]+=variance;this.insertions++
  return true
 }
 end(sharedVariance:number){
  if(!(sharedVariance>=0&&Number.isFinite(sharedVariance)))throw Error('Invalid pose uncertainty')
  const {floor,retention}=this.config
  for(const k of this.touched){
   const n=this.accum[k],a=this.sum[k]/n
   const spread=Math.max(0,this.sq[k]/n-a*a)
   // Preserve sub-cell roughness at ledges. It is not independent noise.
   const r=Math.max(floor**2,sharedVariance+this.varSum[k]/(n*n)+spread)
   this.accum[k]=this.sum[k]=this.sq[k]=this.varSum[k]=0
   if(this.frameTime-this.last[k]>retention){
    this.mean[k]=a;this.variance[k]=r
   }else{
    const e=a-this.mean[k],p=this.uncertainty(k)
    if(Math.abs(e)>Math.max(.012,4*Math.sqrt(p+r))){
     // A foreground edge can replace an older mixed pixel. Otherwise
     // retain the better-supported static surface and let old data age.
     if(r>=p*.75){this.gated++;continue}
     this.mean[k]=a;this.variance[k]=r
    }else{
     this.mean[k]+=e*p/(p+r);this.variance[k]=Math.max(floor**2,p*r/(p+r))
    }
   }
   this.last[k]=this.frameTime
  }
  const n=this.touched.length
  this.touched.length=0;this.updates++
  return n
 }
 /** Compact support with a hard boundary for unknown space. */
 sample(x:number,z:number,search=2){
  const d=this.config.spacing,u=x/d,v=z/d,i=Math.round(u),j=Math.round(v)
  let w=0,y=0
  for(let a=i-search;a<=i+search;a++)for(let b=j-search;b<=j+search;b++){
   const k=this.slot(a,b)
   if(k<0)continue
   const r2=(u-a)**2+(v-b)**2
   if(r2>(search+.5)**2)continue
   const q=1/((.43+r2)**2*(1+this.uncertainty(k)*45000))
   w+=q;y+=this.mean[k]*q
  }
  return w?y/w:undefined
 }
 snapshot(x:number,z:number,rear:number,front:number,side:number):ElevationFrame{
  const d=this.config.spacing,i=Math.round((x-rear)/d),j=Math.round((z-side)/d)
  const nx=1+Math.round((rear+front)/d),nz=1+Math.round(side*2/d)
  if(!(nx<=this.config.nx&&nz<=this.config.nz&&rear>=0&&front>=0&&side>=0))throw Error('Snapshot larger than grid')
  const n=nx*nz,mean=new Float32Array(n),sigma=new Float32Array(n),age=new Float32Array(n)
  for(let u=0;u<nx;u++)for(let v=0;v<nz;v++){
   const k=this.slot(i+u,j+v),index=u*nz+v
   if(k<0)continue
   mean[index]=this.mean[k];sigma[index]=Math.sqrt(this.uncertainty(k));age[index]=this.time-this.last[k]
  }
  return {nx,nz,x0:i*d,z0:j*d,spacing:d,mean,sigma,age,id:this.updates,start:this.time,end:this.time,available:this.time}
 }
}

/** An optional 1D tread estimator for a straight, full-width staircase.
 * Riser locations, tread spacing and step height are not inputs. It pools
 * the visible 46 cm wide corridor and preserves large changes in level. */
export class TreadProfile{
 start=0;last=0;spacing=0;updated=-Infinity
 heights=new Float64Array(0);support=new Uint8Array(0)
 update(g:ElevationMap,x:number,z:number){
  this.updated=g.time
  const d=this.spacing=g.config.spacing
  this.start=Math.round((x-.61)/d)
  const n=Math.ceil(2.35/d)+1
  this.last=this.start+n-1
  const h=this.heights=new Float64Array(n).fill(NaN)
  const coverage=this.support=new Uint8Array(n)
  for(let k=0;k<n;k++){
   const span:number[]=[]
   for(let j=Math.ceil((z-.23)/d);j<=Math.floor((z+.23)/d);j++){
    const s=g.slot(this.start+k,j)
    if(s>=0&&g.uncertainty(s)<.018**2)span.push(g.mean[s])
   }
   if(span.length<2)continue
   span.sort((a,b)=>a-b)
   const a=span.length>>1
   coverage[k]=Math.min(255,span.length)
   h[k]=.5*(span[a]+span[(span.length-1)>>1])
  }
  // Interpolate small holes by proximity, never by inventing a ramp
  // between two treads. Original cell support is kept separately.
  let left=-1
  for(let k=0;k<n;k++)if(coverage[k]){
   if(left!==-1)for(let i=left+1;i<k;i++){
    if(d*Math.min(i-left,k-i)>.07)continue
    h[i]=i-left<=k-i?h[left]:h[k]
   }
   left=k
  }
  // Cluster adjacent samples at a common level; a lone noisy edge
  // cell is not allowed to pull an entire plateau toward a vertical face.
  for(let k=0;k<n;){
   if(!Number.isFinite(h[k])){k++;continue}
   let j=k+1,s=h[k]
   for(;j<n&&Math.abs(h[j]-s/(j-k))<.007;j++)s+=h[j]
   h.fill(s/(j-k),k,j);k=j
  }
 }
 /** A lead/trail band in the estimated profile only. Require support
  * on both sides of a change so unknown cells do not create phantom stairs. */
 transition(x:number,rear=.20,front=1.08){
  if(!this.spacing)return false
  const k=Math.round(x/this.spacing)-this.start,n=this.heights.length
  const a=Math.max(0,k-Math.round(rear/this.spacing)),b=Math.min(n,k+Math.round(front/this.spacing))
  let lo=Infinity,hi=-Infinity
  for(let i=a;i<b;i++)if(this.support[i]){
   const v=this.heights[i]
   lo=Math.min(lo,v);hi=Math.max(hi,v)
   if(hi-lo>.010)return true
  }
  return false
 }
 sample(x:number){
  if(!this.spacing)return undefined
  const v=this.heights[Math.round(x/this.spacing)-this.start]
  return Number.isFinite(v)?v:undefined
 }
}

export class WalkingMap{
 grid:ElevationMap;treads?:TreadProfile
 pitchPrior=0;enabled=true
 constructor(d:number,stairs:boolean){
  this.grid=new ElevationMap({spacing:d,nx:Math.ceil(4/d),nz:Math.ceil(1.9/d)})
  if(stairs)this.treads=new TreadProfile()
 }
 sample(x:number,z:number){
  return this.treads?(this.grid.time-this.treads.updated<=this.grid.config.retention?this.treads.sample(x):undefined):this.grid.sample(x,z)
 }
 height(x:number,z:number){
  if(!this.enabled)return 0
  return this.sample(x,z)??clamp(this.pitchPrior*x,-.36,.36)
 }
 normal(x:number,z:number):V{
  if(!this.enabled||this.treads)return [0,1,0]
  const h=.053
  return unit([this.height(x-h,z)-this.height(x+h,z),2*h,this.height(x,z-h)-this.height(x,z+h)])
 }
}
