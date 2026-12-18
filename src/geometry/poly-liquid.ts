import {cutDistance} from '../fluid/plic.ts'
import {type V} from '../math/linear.ts'
import type {VolumeDisplay,WaterSurface} from './liquid-surface.ts'

/** Extract the actual PLIC polyhedra. On each interior face, subtract
 * the neighbour's fluid polygon. This closes the discontinuities between
 * adjacent interface planes without filling gas pockets or smoothing. */
export class PolyLiquid implements WaterSurface{
 readonly spec:VolumeDisplay
 readonly dims:V
 private alpha:Float64Array
 private sign:Uint8Array
 private tag:Int8Array
 private a=new Float64Array(30)
 private b=new Float64Array(30)
 xyz:Float32Array
 normals:Float32Array
 indices:Uint32Array
 vertices=0
 length=0
 get drawVertices(){return this.vertices}
 get drawIndices(){return this.indices}
 wall(index:number){return this.tag[Math.floor(index/3)]}
 constructor(display:VolumeDisplay){
  this.spec=display
  if(!display.plic)throw Error('Missing PLIC dimensions')
  const [x,y,z]=this.dims=display.plic
  const size=x*y*z,limit=8*(x*y+y*z+x*z)
  this.alpha=new Float64Array(size);this.sign=new Uint8Array(size)
  this.xyz=new Float32Array(3*limit);this.normals=new Float32Array(3*limit)
  this.indices=new Uint32Array(3*limit);this.tag=new Int8Array(limit)
 }
 /** Local cube [0,1]^3. Order has positive normal on the chosen axis.
  * For an interface lift the transverse square to a plane and clip it. */
 private square(d:number,side:number,n:V,alpha:number){
  const a=(d+1)%3,b=(d+2)%3
  for(let j=0;j<4;j++){
   const v=this.a,i=3*j
   v[i+a]=j===1||j===2?1:0;v[i+b]=j>=2?1:0
   v[i+d]=side>=0?side:(alpha-n[a]*v[i+a]-n[b]*v[i+b])/n[d]
  }
 }
 private clip(count:number,x:number,y:number,z:number,c:number){
  if(!count)return 0
  const a=this.a,b=this.b
  let out=0,i=count*3-3
  let s=x*a[i]+y*a[i+1]+z*a[i+2]-c
  for(let j=0;j<count*3;j+=3){
   const t=x*a[j]+y*a[j+1]+z*a[j+2]-c
   if((s<0&&t>0)||(s>0&&t<0)){
    const f=s/(s-t)
    b[out++]=a[i]+(a[j]-a[i])*f
    b[out++]=a[i+1]+(a[j+1]-a[i+1])*f
    b[out++]=a[i+2]+(a[j+2]-a[i+2])*f
   }
   if(t<=0){b[out++]=a[j];b[out++]=a[j+1];b[out++]=a[j+2]}
   i=j;s=t
  }
  this.a=b;this.b=a
  return out/3
 }
 private emit(count:number,base:V,n:V,d:number,plane=0){
  if(count<3)return
  const start=this.vertices
  if(3*(start+count)>this.xyz.length){
   const x=new Float32Array(this.xyz.length*2),v=new Float32Array(x.length)
   x.set(this.xyz);v.set(this.normals);this.xyz=x;this.normals=v
  }
  if(this.length+3*(count-2)>this.indices.length){
   const v=new Uint32Array(this.indices.length*2),t=new Int8Array(this.tag.length*2)
   v.set(this.indices);t.set(this.tag);this.indices=v;this.tag=t
  }
  const r=1/Math.hypot(...n),{pitch,lo}=this.spec
  for(let j=0;j<count;j++){
   const a=3*this.vertices++
   for(let k=0;k<3;k++){
    const f=Math.max(0,Math.min(1,this.a[3*j+k]))
    // A single plane may be extruded through the physical flume width.
    const h=k===2&&this.dims[2]===1?this.spec.size[2]:pitch
    this.xyz[a+k]=lo[k]+(base[k]+f)*h
    this.normals[a+k]=n[k]*r
   }
  }
  // Independent planes can agree to within Float32 precision along a
  // shared face. Discard only zero-area or sub-roundoff draw triangles.
  const before=this.length,p=this.xyz,o=3*start
  for(let i=1;i<count-1;i++){
   const a=start+i,b=a+1
   const x=p[a*3]-p[o],y=p[a*3+1]-p[o+1],z=p[a*3+2]-p[o+2]
   const X=p[b*3]-p[o],Y=p[b*3+1]-p[o+1],Z=p[b*3+2]-p[o+2]
   if((y*Z-z*Y)**2+(z*X-x*Z)**2+(x*Y-y*X)**2<4e-32)continue
   this.tag[this.length/3]=plane
   this.indices[this.length++]=start
   this.indices[this.length++]=n[d]>0?a:b
   this.indices[this.length++]=n[d]>0?b:a
  }
  if(this.length===before)this.vertices=start
 }
 update(f:ArrayLike<number>,normal:ArrayLike<number>){
  const {dims:[nx,ny],alpha,sign}=this
  if(f.length!==sign.length||normal.length!==3*f.length)throw Error('Inconsistent PLIC field')
  this.vertices=0;this.length=0
  for(let i=0;i<f.length;i++){
   // Suppress sub-roundoff faces in single-precision rendering only.
   sign[i]=f[i]<1e-10?0:f[i]>1-1e-10?2:1
   if(sign[i]!==1)continue
   const a=normal[3*i],b=normal[3*i+1],c=normal[3*i+2]
   alpha[i]=cutDistance(Math.abs(a),Math.abs(b),Math.abs(c),f[i])+Math.min(0,a)+Math.min(0,b)+Math.min(0,c)
  }
  const stride=[1,nx,nx*ny]
  const axis:V[]=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
  const n:V=[0,0,0],base:V=[0,0,0]
  for(let i=0;i<sign.length;i++){
   if(!sign[i])continue
   base[0]=i%nx;base[1]=Math.floor(i/nx)%ny;base[2]=Math.floor(i/stride[2])
   if(sign[i]===1){
    n[0]=normal[3*i];n[1]=normal[3*i+1];n[2]=normal[3*i+2]
    let d=Math.abs(n[0])>Math.abs(n[1])?0:1
    if(Math.abs(n[2])>Math.abs(n[d]))d=2
    if(!(Math.abs(n[d])>0))throw Error('Invalid interface normal')
    this.square(d,-1,n,alpha[i])
    const a=axis[2*d],b=axis[2*d+1]
    const count=this.clip(4,a[0],a[1],a[2],0)
    this.emit(this.clip(count,b[0],b[1],b[2],1),base,n,d)
   }
   for(let k=0;k<6;k++){
    const d=k>>1,side=k&1,dir=side*2-1,j=i+dir*stride[d]
    const wall=base[d]===(side?this.dims[d]-1:0)
    if(!wall&&sign[j]===2)continue
    this.square(d,side,n,0)
    let count=4
    if(sign[i]===1)count=this.clip(count,n[0],n[1],n[2],alpha[i])
    if(!wall&&sign[j]===1)count=this.clip(count,-normal[3*j],-normal[3*j+1],-normal[3*j+2],-alpha[j]-dir*normal[3*j+d])
    this.emit(count,base,axis[k],d,wall?dir*(d+1):0)
   }
  }
 }
}
