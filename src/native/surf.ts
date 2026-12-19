import {image} from './surf-image.ts'
import {waterTension} from '../materials/water.ts'

type Exports=WebAssembly.Exports&{
 memory:WebAssembly.Memory
 raster_create:(n:number,count:number)=>number
 raster_field:(id:number)=>number
 raster:(count:number,jet:number)=>number
 create:(n:number,rows:number,dx:number,tension:number)=>number
 field:(i:number)=>number
 capacity:()=>number
 advance:(dt:number,closed:number,cf:number,spray:number)=>number
}

let compiled:WebAssembly.Module|undefined
function instance(){
 compiled??=new WebAssembly.Module(Uint8Array.from(atob(image),c=>c.charCodeAt(0)))
 return new WebAssembly.Instance(compiled).exports as Exports
}
/** One independent finite-volume tile. All WASM views are live, never
 * transferred to the renderer or stored in timeline snapshots. */
export class SurfTile{
 readonly n:number
 readonly dx:number
 private api:Exports
 readonly state:Float64Array // [bed,h,u,v,foam], x fastest
 readonly edge:Float64Array  // [eta,u,v], left/right/near/far
 readonly air:Float64Array   // [x,y,z,u,w,v,volume,diameter]
 readonly stats:Float64Array
 constructor(n:number,dx:number,rows=n){
  if(!Number.isInteger(n)||!Number.isInteger(rows))throw Error('Non-integer surf tile')
  const api=this.api=instance()
  if(!api.create(n,rows,dx,waterTension(20)))throw RangeError('Invalid surf parameters')
  const view=(id:number,size:number)=>new Float64Array(api.memory.buffer,api.field(id),size)
  this.n=n;this.dx=dx
  this.state=view(0,5*n*rows);this.edge=view(1,6*(n+rows))
  this.air=view(2,api.capacity()*8);this.stats=view(3,17)
 }
 advance(dt:number,closed:boolean|number=false,friction=.022,spray=true){
  if(!this.api.advance(dt,typeof closed==='number'?closed:closed?15:0,friction,+spray))throw Error('近岸浅水求解未满足稳定性或非负水深条件。')
 }
 get volume(){return this.stats[0]}
 get airborne(){return this.stats[1]}
 get influx(){return this.stats[2]}
 get work(){return this.stats[3]}
 get launchEnergy(){return this.stats[4]}
 get released(){return this.stats[5]}
 get returned(){return this.stats[6]}
 get drops(){return this.stats[7]}
 get power(){return this.stats[8]}
 get cfl(){return this.stats[9]}
 get iterations(){return this.stats[10]}
 get minDepth(){return this.stats[11]}
 get maxSpeed(){return this.stats[12]}
 get runup(){return this.stats[13]}
 get emitted(){return this.stats[14]}
 get time(){return this.stats[15]}
 get saturated(){return this.stats[16]}
}

/** The renderer instantiates separate memory so it can never mutate a
 * worker's hydrostatic state. All positions here are local to the mesh. */
export class PacketRaster{
 private api:Exports
 private x:Float32Array
 private z:Float32Array
 private h:Float32Array
 private f:Float32Array
 private ux:Float32Array
 private uz:Float32Array
 readonly packets:Float32Array
 constructor(size:number,capacity:number){
  const api=this.api=instance()
  if(!api.raster_create(size,capacity))throw Error('Invalid fleet raster extent')
  const view=(key:number,length=size*size)=>new Float32Array(api.memory.buffer,api.raster_field(key),length)
  this.x=view(0,size);this.z=view(1,size);this.packets=view(2,13*capacity)
  this.h=view(3);this.f=view(4);this.ux=view(5);this.uz=view(6)
 }
 draw(p:Float32Array,count:number,x0:number,z0:number,h:Float32Array,f:Float32Array,jet?:{x:Float32Array;z:Float32Array}){
  for(let i=0;i<this.x.length;i++){
   this.x[i]=p[3*i]-x0
   this.z[i]=-p[3*i*this.x.length+1]-z0
  }
  if(!this.api.raster(count,jet?1:0))throw Error('Invalid fleet raster inputs')
  h.set(this.h);f.set(this.f)
  if(jet){jet.x.set(this.ux);jet.z.set(this.uz)}
 }
}
