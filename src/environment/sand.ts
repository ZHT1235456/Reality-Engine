import {type V,clamp} from '../math/linear.ts'
import {relief,ease} from './relief.ts'

// SI dry-sand coefficients. NASA/TM-20250006958 table 1 (pressure-sinkage
// and shear strength). Shear displacement scale from Krebs et al. 2001.
// Values are literature priors, not a calibration of the R-620 course.
export const drySand={
 n:1.1,kc:990,kPhi:1528430,c:1040,phi:28*Math.PI/180,K:.025
}
export function effectiveModulus(width:number){
 if(!(width>0))throw Error('轮胎接地宽度无效')
 return drySand.kc/width+drySand.kPhi
}
export type SandSpec={
 dx:number;modulus:number;exponent:number;tau:number;limit:number
 relief:number;K:number;cohesion:number;friction:number
}
export function sandCourse(width=.085):SandSpec{
 return {dx:.025,modulus:effectiveModulus(width),exponent:drySand.n,tau:.016,limit:.065,relief:1,
  K:drySand.K,cohesion:drySand.c,friction:Math.tan(drySand.phi)}
}
// Broken sandstone benches on the perimeter of the dry basin. Raised
// ground and the contact model share a continuous, single-valued graph.
function bench(x:number,z:number,r:number){
 const f=relief(x*.052,z*.065,123)
 const fracture=f+.30*relief(x*.19,z*.12,57)+.105*relief(x*.44,z*.37,95)
 const ledges=.22+.52*ease(-.48,.32,fracture)+.18*ease(-.02,.11,fracture)+
  .82*ease(.21,.36,fracture)+.42*ease(.44,.53,fracture)
 const shale=.076*relief(x*.81,z*.98,12)+.12*relief(x*.48,z*.36,71)
 // Resistant cap rock above the softer slope. Two broad erosion fronts
 // share the same ridges so the ledges remain attached to the mesa.
 const band=relief(x*.024,z*.029,173)
 const face=band+.42*f+.17*relief(.112*x,.164*z,31)
 const cap=1.24+2.2*band+1.4*f+3.1*ease(-.12,.2,face)+
  3.35*ease(.08,.165,face)+1.66*ease(.2,.28,face)
 return ease(0,29,r)*(ledges+shale)+ease(22,65,r)*cap
}
/** The starting area is planar at all four hubs. Wind ripples, hollows and
 * the rising shoulders are a deterministic test surface in metres. */
export function sandRelief(x:number,z:number,strength:number){
 const a=Math.abs(z),gate=ease(.52,1.48,Math.abs(x))
 if(a<=.88&&(!strength||!gate)&&x>=-5.5&&x<=70)return 0
 const hummock=.052*Math.sin(.707*x+.16*z)+.038*relief(x*.62,z*.9,31)
 const ribs=.0046*Math.sin(x*8.3+.96*Math.sin(x*1.04+z)+z*3.9)
 const crinkle=.004*relief(x*3.65,z*5.32,67)
 let height=strength*gate*(hummock+ribs+crinkle)
 if(a>.88){
  const dune=ease(.88,3.4,a)
  const h=.23+.145*Math.sin(.68*x+.56*z)+.206*relief(x*.3,z*.47,347)
  const wave=.0024*Math.sin(47*x+26*z+2*Math.cos(z*2.6+.3*x)+.72*Math.sin(x*4.1+z*2.7))
  height+=dune*h+ease(.88,1.6,a)*wave
  if(a>2.5)height+=ease(2.5,17,a)*(.39+.56*relief(.123*x,.153*z,43)+.17*Math.sin(.66*z+.17*x))
 }
 // Weathered outcrops outside the survey strip. The same elevation is
 // used for terrain contact should a machine leave the corridor.
 if(a>8||x< -5.5||x>70){
  const r=Math.hypot(Math.max(0,a-8),Math.max(0,-5.5-x,x-70))
  height+=bench(x,z,r)
 }
 return height
}

export const tileSide=16
const tileArea=tileSide*tileSide
// Tile ids remain compatible with snapshots. Cell ids cover all 16×16
// entries per tile without aliasing at the finest pressure grid.
export const cellLimit=32767*tileSide-4
export const cellKey=(i:number,j:number)=>i*(65536*tileSide)+j
export const tileKey=(i:number,j:number)=>(i>>4)*65536+(j>>4)
const local=(i:number,j:number)=>(i&15)*tileSide+(j&15)
export type SandTile={id:number;i:number;j:number;stamp:number;d:Float32Array}
type Tile={i:number;j:number;id:number;stamp:number;d:Float64Array;last?:SandTile}
export type SandNode={i:number;j:number;id:number;w:number;old:number;k:number}
type Reader={get:(i:number,j:number)=>number}
export function hat(t:number){
 const a=Math.abs(t)
 return a<.5?.75-a*a:a<1.5?.5*(1.5-a)**2:0
}
export const hatD=(t:number)=>Math.abs(t)<.5?-2*t:Math.abs(t)<1.5?t-1.5*Math.sign(t):0

/** Interpolant over physical (float64) or recorded (float32) nodal values. */
export function sinkageAt(src:Reader,dx:number,x:number,z:number){
 const a=x/dx,b=z/dx,u=Math.round(a),v=Math.round(b)
 let y=0
 for(let i=u-1;i<=u+1;i++){
  const w=hat(a-i)
  for(let j=v-1;j<=v+1;j++)y+=w*hat(b-j)*src.get(i,j)
 }
 return y
}
/** Exact tensor product at integer or half-integer grid nodes. At phase
 * 0 the weights are [1,6,1]/8, at phase 1/2 [1,1]/2. Three rolling
 * rows suffice. x,z and step are integers in half cells (not metres).
 * The scratch buffers belong to each reader, never to the solver state. */
export class SandSampler{
 private rows:Float64Array
 private size:number
 constructor(side:number){
  this.size=side;this.rows=new Float64Array(side*3)
 }
 sample(src:Reader,x:number,z:number,step:number,out:Float32Array|Float64Array){
  const n=this.size,rows=this.rows
  let last=-Infinity,peak=0
  for(let j=0,k=0;j<n;j++){
   const v=z+step*j,b=v>>1,odd=v&1
   for(let m=Math.max(b-1+odd,last+1);m<=b+1;m++){
    let idx=((m+65538)%3)*n
    if(step===1){
     let a=x>>1,left=src.get(a-1,m),mid=src.get(a,m),right=src.get(a+1,m)
     for(let i=0;i<n;i++){
      if((x+i)&1){
       rows[idx++]=.5*(mid+right)
       left=mid;mid=right;right=src.get(++a+1,m)
      }else rows[idx++]=.125*(left+6*mid+right)
     }
    }else{
     for(let i=0;i<n;i++){
      const u=x+step*i,a=u>>1
      rows[idx++]=u&1?.5*(src.get(a,m)+src.get(a+1,m)):
       .125*(src.get(a-1,m)+6*src.get(a,m)+src.get(a+1,m))
     }
    }
   }
   last=b+1
   const a=((b+65537)%3)*n,c=((b+65538)%3)*n,d=((b+65539)%3)*n
   for(let i=0;i<n;i++){
    const y=odd?.5*(rows[c+i]+rows[d+i]):.125*(rows[a+i]+6*rows[c+i]+rows[d+i])
    out[k++]=y;peak=Math.max(peak,y)
   }
  }
  return peak
 }
}
export class SandMap{
 tiles=new Map<number,SandTile>()
 constructor(tiles:SandTile[]=[]){this.load(tiles)}
 load(tiles:SandTile[]){
  this.tiles.clear()
  for(const t of tiles)this.tiles.set(t.id,t)
 }
 get(i:number,j:number){return this.tiles.get(tileKey(i,j))?.d[local(i,j)]??0}
}

/** Copy-on-write tiles. No dense domain allocation and no interpolation
 * across different times. Every snapshot is independently addressable. */
export class SandBed{
 readonly spec:SandSpec
 private tiles=new Map<number,Tile>()
 private serial=0
 maxNode=0
 private peak=0
 private dirty=new Set<Tile>()
 private sampler=new SandSampler(2*tileSide+3)
 private field=new Float64Array((2*tileSide+3)**2)
 /** Maximum of the surface sampled at half-cell spacing. Irreversible
  * compaction is monotone. Include the full nonzero basis support of
  * every changed node, including neighbours across tile boundaries. */
 get maxRut(){
  for(const t of this.dirty){
   const x=2*tileSide*t.i-2,z=2*tileSide*t.j-2
   this.peak=Math.max(this.peak,this.sampler.sample(this,x,z,1,this.field))
  }
  this.dirty.clear()
  return this.peak
 }
 work=0
 volume=0
 touched=0
 constructor(spec:SandSpec){
  if(!(spec.dx>0&&spec.limit>0&&spec.modulus>=0&&spec.exponent>0&&spec.tau>0&&spec.K>0&&spec.cohesion>=0&&spec.friction>=0))throw Error('无效沙床参数')
  this.spec=spec
 }
 get(i:number,j:number){return this.tiles.get(tileKey(i,j))?.d[local(i,j)]??0}
 depth(x:number,z:number){return sinkageAt(this,this.spec.dx,x,z)}
 snapshot(){
  const state:SandTile[]=[]
  for(const t of this.tiles.values()){
   const {id,i,j}=t
   state.push(t.last??={id,i,j,stamp:t.stamp,d:Float32Array.from(t.d)})
  }
  return state
 }
 private add(node:SandNode,dz:number){
  const {i,j}=node,key=tileKey(i,j)
  let t=this.tiles.get(key)
  if(!t){
   t={i:i>>4,j:j>>4,id:key,stamp:0,d:new Float64Array(tileArea)}
   this.tiles.set(key,t)
  }
  const k=local(i,j),s=this.spec
  if(t.d[k]===0)this.touched++
  const d=Math.min(s.limit,t.d[k]+dz)
  this.volume+=s.dx*s.dx*(d-t.d[k])
  // Versions follow physics writes. Reading or skipping a frame must
  // never change a later export or a replay from the same recipe.
  t.d[k]=d;t.stamp=++this.serial;t.last=undefined;this.dirty.add(t)
  this.maxNode=Math.max(this.maxNode,d)
 }

 /** Normal pressure is spread over a rectangular footprint using mid-cell
  * quadrature. Shape derivatives give the slope of the exact same
  * weighted average; nodal forces are its adjoint. */
 footprint(x:number,z:number,dir:V,width:number,length:number){
  const s=this.spec,d=s.dx,L=Math.max(1e-12,Math.hypot(dir[0],dir[2]))
  const tx=dir[0]/L,tz=dir[2]/L
  const nx=Math.max(1,Math.ceil(length/d)),nz=Math.max(1,Math.ceil(width/d))
  const factor=1/(nx*nz),table=new Map<number,SandNode>()
  let dz=0,gx=0,gz=0,yaw=0
  for(let m=0;m<nx;m++)for(let k=0;k<nz;k++){
   const u=length*((m+.5)/nx-.5),v=width*((k+.5)/nz-.5)
   const a=(x+tx*u-tz*v)/d,b=(z+tz*u+tx*v)/d
   const i0=Math.round(a),j0=Math.round(b)
   if(Math.abs(i0)>cellLimit||Math.abs(j0)>cellLimit)throw RangeError('超过本次沙床计算域')
   for(let i=i0-1;i<=i0+1;i++){
    const hx=hat(a-i),dx=hatD(a-i)
    for(let j=j0-1;j<=j0+1;j++){
     const hz=hat(b-j),w=hx*hz*factor
     if(!w)continue
     const id=cellKey(i,j)
     let node=table.get(id)
     if(!node){
      node={i,j,id,old:this.get(i,j),w:0,k:0}
      table.set(id,node)
     }
     node.w+=w
     dz+=node.old*w
     const fx=node.old*factor*dx*hz,fz=node.old*factor*hx*hatD(b-j)
     gx+=fx;gz+=fz
     yaw+=(tx*u-tz*v)*fz-(tz*u+tx*v)*fx
    }
   }
  }
  const nodes=[...table.values()]
  if(s.modulus)for(const q of nodes)q.k=(q.w/(s.modulus*d*d))**(1/s.exponent)
  return {nodes,dz,gx:gx/d,gz:gz/d,yaw:yaw/d}
 }

 /** Backward tire response queries this repeatedly without writing. Only
  * the final nonnegative vertical ground reaction commits compaction. */
 response(nodes:SandNode[],load:number,h:number,commit=false){
  const s=this.spec
  let dz=0,derivative=0
  if(load>0&&s.modulus&&nodes.length){
   const a=-Math.expm1(-h/s.tau),scale=load**(1/s.exponent)
   for(let i=0;i<nodes.length;i++){
    const q=nodes[i],goal=Math.min(s.limit,q.k*scale)
    if(goal<=q.old)continue
    const y=a*(goal-q.old)
    dz+=q.w*y
    if(goal<s.limit)derivative+=q.w*a*goal
    if(commit)this.add(q,y)
   }
   derivative/=s.exponent*load
   if(commit)this.work+=load*dz
  }
  return {dz,derivative}
 }
}

/** A delta stream crosses the worker boundary. IDs and absolute tile values
 * replace previous versions. Stamps are useful only within a single run. */
export class SandChanges{
 private sent=new Map<number,number>()
 clear(){this.sent.clear()}
 delta(all:SandTile[]){
  return all.filter(t=>{
   if(this.sent.get(t.id)===t.stamp)return false
   this.sent.set(t.id,t.stamp)
   return true
  })
 }
}
export function restoreSand(previous:SandTile[]|undefined,delta:SandTile[]){
 if(!previous)return delta
 if(!delta.length)return previous
 const next=new Map(previous.map(t=>[t.id,t]))
 for(const t of delta)next.set(t.id,t)
 return [...next.values()]
}

export function patchLength(R:number,flat:number){
 const d=clamp(flat,0,.28*R)
 return 2*Math.sqrt(Math.max(0,2*R*d-d*d))
}
