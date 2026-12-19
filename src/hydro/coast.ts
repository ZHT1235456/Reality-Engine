import type {Reef} from '../missions/passage.ts'
import {SurfTile} from '../native/surf.ts'
import {FleetField,both,clearWater} from './fleet-field.ts'
import {ReefGrid} from './reef.ts'
import type {Incident} from './sea.ts'

export type SurfFrame={id:number;time:number;cells:Uint16Array;drops:Int16Array}
export const dropStride=5
export function decodeVelocity(code:number,v=[0,0,0]){
 v[0]=((code&31)-16)*.5;v[1]=(((code>>>5)&63)-32)*.25;v[2]=(((code>>>11)&31)-16)*.5
 return v
}
const signedCode=(u:number,n:number,rate:number)=>Math.min(n-1,Math.max(0,Math.round(u*rate)+n/2))
const sat=(x:number)=>Math.min(1,Math.max(0,x))
const encode=(x:number)=>Math.max(-32767,Math.min(32767,Math.round(x*1000)))
export const surfInterval=1/30

/** The external Riemann state is the resolved sea at a vertical boundary.
 * Impose long-wave impedance for the long harmonic. For shorter waves the
 * linear depth-mean velocity follows continuity (omega/kH). */
export class ReefWater{
 grid:ReefGrid
 tile:SurfTile
 private locations:Float64Array
 private flow=clearWater()
 private last?:SurfFrame
 initial=0
 constructor(grid:ReefGrid){
  this.grid=grid
  const {n,dx,bed,x0,z0}=grid
  const tile=this.tile=new SurfTile(n,dx)
  for(let i=0;i<n*n;i++){
   const depth=Math.max(0,-bed[i])
   tile.state[5*i]=bed[i];tile.state[5*i+1]=depth
   this.initial+=depth*dx*dx
  }
  const xz=this.locations=new Float64Array(8*n)
  for(let i=0;i<n;i++){
   xz.set([x0-dx,z0+i*dx],2*i)
   xz.set([x0+n*dx,z0+i*dx],2*(i+n))
   xz.set([x0+i*dx,z0-dx],2*(i+2*n))
   xz.set([x0+i*dx,z0+n*dx],2*(i+3*n))
  }
 }
 advance(dt:number,time:number,sea:Incident,wake?:FleetField,mode=both){
  const {edge}=this.tile
  const ramp=sat((this.tile.time+.5*dt)/1.6)
  const gain=ramp*ramp*(3-2*ramp)
  const {frequency,k,direction,train,amplitude}=sea
  const depth=.58,speed=Math.sqrt(sea.surface.g/depth)
  for(let i=0,j=0;i<this.locations.length;i+=2,j+=3){
   const x=this.locations[i],z=this.locations[i+1]
   let h=amplitude*Math.cos(k*(x*direction[0]+z*direction[2])-frequency*time)
   let u=h*speed*direction[0],v=h*speed*direction[2]
   for(let l=0;l<train.resolved.length;l++){
    const w=train.resolved[l]
    const dh=w.amp*Math.cos(w.kx*x+w.kz*z+w.phase-w.frequency*time)
    const q=dh*w.omega/(depth*w.k*w.k)
    h+=dh;u+=q*w.kx;v+=q*w.kz
   }
   if(wake&&mode){
    const w=wake.sample(x,z,-1,mode,.1,this.flow)
    h+=w.eta;u+=w.ux+w.jetX;v+=w.uz+w.jetZ
   }
   edge[j]=gain*h;edge[j+1]=gain*u;edge[j+2]=gain*v
  }
  this.tile.advance(dt)
  this.last=undefined
 }
 snapshot(time:number){
  if(this.last)return this.last
  const {state,air,drops}=this.tile,{active,id}=this.grid
  // Ten bits of absolute surface level in mm plus six of aeration.
  // Zero is reserved for dry rock. The integration never sees this codec.
  const cells=new Uint16Array(active.length)
  for(let i=0;i<active.length;i++){
   const j=5*active[i]
   if(state[j+1]<=.0001)continue
   const eta=Math.round((state[j]+state[j+1])*1000)+512
   cells[i]=Math.max(1,Math.min(1023,eta))|(Math.round(63*sat(state[j+4]))<<10)
  }
  // Effective diameter preserves the summed projected area of all
  // droplets in the parcel. Positions in mm, optical diameter in 10 µm.
  // Last word is a 5/6/5-bit velocity sample for optical motion blur.
  const data=new Int16Array(drops*dropStride)
  for(let i=0,j=0;i<data.length;i+=dropStride,j+=8){
   data[i]=encode(air[j]);data[i+1]=encode(air[j+1]);data[i+2]=encode(air[j+2])
   data[i+3]=Math.min(32767,Math.round(1e5*Math.sqrt(6*air[j+6]/(Math.PI*air[j+7]))))
   data[i+4]=signedCode(air[j+3],32,2)|(signedCode(air[j+4],64,4)<<5)|(signedCode(air[j+5],32,2)<<11)
  }
  return this.last={id,time,cells,drops:data}
 }
}

export type ShelfFlow={weight:number;eta:number;ux:number;uz:number;depth:number}
export class Coast{
 readonly wet=new Map<number,ReefWater>()
 private terrain:Reef[]
 private sea:Incident
 private steps=0
 private time=0
 power=0;count=0;high=0;emitted=0;work=0;saturated=0;error=0;cfl=0;runup=0
 constructor(terrain:Reef[],sea:Incident){
  this.terrain=terrain;this.sea=sea
 }
 step(time:number,center:number,field:FleetField,mode:number){
  // Fixed 30 Hz coupling windows, internally CFL-subcycled. Only run
  // tiles in the moving laboratory reach. Activate well before passage.
  if(++this.steps%4!==0||!this.terrain.length)return
  this.time=time
  this.power=this.count=this.high=this.runup=0
  const reach=Math.max(30,1.1+Math.min(...this.terrain.map(r=>Math.abs(r.x-center))))
  for(const [id,r] of this.terrain.entries()){
   if(Math.abs(r.x-center)>reach){
    this.wet.delete(id);continue
   }
   let island=this.wet.get(id)
   if(!island){
    island=new ReefWater(new ReefGrid(id,r))
    this.wet.set(id,island)
   }
   island.advance(surfInterval,time-.5*surfInterval,this.sea,field,mode)
   const s=island.tile
   this.power+=s.power;this.count+=s.drops;this.emitted+=s.emitted;this.saturated+=s.saturated
   this.cfl=Math.max(this.cfl,s.cfl)
   this.work+=s.power*surfInterval
   this.error=Math.max(this.error,Math.abs(s.volume+s.airborne-s.influx-island.initial))
   this.runup=Math.max(this.runup,s.runup)
   for(let j=0;j<s.drops;j++)this.high=Math.max(this.high,s.air[8*j+1])
  }
 }
 /** The last completed shallow-water window. The identical spatial blend
  * is used for the water surface, waterplane patches and propeller disks. */
 sample(x:number,z:number):ShelfFlow|undefined{
  for(const w of this.wet.values()){
   const {n,dx,x0,z0,blend}=w.grid
   const u=(x-x0)/dx,v=(z-z0)/dx
   if(u<0||v<0||u>=n-1||v>=n-1)continue
   const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,l=j*n+i
   const w0=(1-a)*(1-b)*blend[l],w1=a*(1-b)*blend[l+1],w2=(1-a)*b*blend[l+n],w3=a*b*blend[l+n+1]
   const weight=w0+w1+w2+w3
   if(weight<1e-8)continue
   const q=w.tile.state
   const read=(k:number)=>(w0*q[5*l+k]+w1*q[5*(l+1)+k]+w2*q[5*(l+n)+k]+w3*q[5*(l+n+1)+k])/weight
   const depth=read(1)
   return {weight:Math.min(1,weight),eta:read(0)+depth,ux:read(2),uz:read(3),depth}
  }
 }
 snapshot(){return Array.from(this.wet.values(),w=>w.snapshot(this.time))}
}
