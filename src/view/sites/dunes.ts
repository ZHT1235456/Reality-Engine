import * as T from 'three'
import {type TerrainSpec,terrainHeight} from '../../environment/terrain.ts'
import {tileSide,SandMap,SandSampler,sinkageAt,type SandTile} from '../../environment/sand.ts'
import {survey,type Survey} from './sand-survey.ts'
import {type V} from '../../math/linear.ts'
import {type Patch,divisions as N,sandGrid,sandIndices,stitchKey} from './sand-grid.ts'
import {surfacing} from './fabric.ts'
import type {SiteShade} from './shade.ts'
import {WheelSky} from './tyre-sky.ts'

const stride=N+1,count=stride*stride,halo=N+3
const scale=['#12213a','#16528a','#009cb0','#4cdca2','#e2fc82','#ffaf56','#ff5345','#e83768','#cd48d6','#fff0fe']
const colors=scale.map(x=>new T.Color(x))
export const rutScale={label:'砂面压密深度',unit:'mm',lo:0,hi:65,colors:scale}
function channel(n:number){return new T.BufferAttribute(new Float32Array(n*count),n)}
const tone=new T.Color()

/** Uniform local sample lattice with a one-vertex halo. All coordinates,
 * UVs, the colour field and compaction stay anchored in the world. */
class LandTile{
 pos=channel(3);norm=channel(3);tint=channel(3);uv=channel(2)
 geo=new T.BufferGeometry()
 obj:T.Mesh
 index=new T.BufferAttribute(new Uint16Array(6*N*N),1)
 patch!:Patch;edges=-1
 y!:Float32Array
 base!:Float32Array
 constructor(m:T.Material){
  const g=this.geo
  g.setIndex(this.index)
  g.setAttribute('position',this.pos);g.setAttribute('normal',this.norm)
  g.setAttribute('color',this.tint);g.setAttribute('uv',this.uv)
  const obj=this.obj=new T.Mesh(g,m)
  obj.name='干砂试验段';obj.receiveShadow=true
 }
 connect(q:Patch){
  const key=stitchKey(q.edges)
  if(this.edges===key)return
  this.edges=key
  const index=sandIndices(q.edges)
  this.index.array.set(index);this.index.needsUpdate=true
  this.geo.setDrawRange(0,index.length)
 }
 terrain(t:TerrainSpec,q:Patch,unit:number,data:Survey){
  this.patch=q
  const {lo,hi,positions,y,base,uv}=data,ox=q.x*unit,oz=q.z*unit,d=q.s*unit
  this.pos.array.set(positions);this.uv.array.set(uv)
  this.y=y;this.base=base;this.uv.needsUpdate=true
  const box=this.geo.boundingBox=new T.Box3(new T.Vector3(ox,lo-t.sand!.limit,oz),new T.Vector3(ox+d,hi,oz+d))
  this.geo.boundingSphere=box.getBoundingSphere(new T.Sphere())
 }
 deform(bed:SandMap,dx:number,inspect:boolean,changed:boolean,scratch:Float32Array,sampler:SandSampler){
  const {x,z,s}=this.patch
  const u=x*tileSide,v=z*tileSide,r=s*tileSide/N,d=dx*r
  if(changed){
   sampler.sample(bed,2*u-s,2*v-s,s,scratch)
  }else scratch.fill(0)
  const k=1/(2*d),h=this.y
  for(let j=0,a=0;j<=N;j++)for(let i=0;i<=N;i++,a++){
   const b=(j+1)*halo+i+1,y=scratch[b]
   this.pos.setY(a,h[b]-y)
   const nx=(h[b-1]-scratch[b-1]-h[b+1]+scratch[b+1])*k
   const nz=(h[b-halo]-scratch[b-halo]-h[b+halo]+scratch[b+halo])*k
   const l=1/Math.sqrt(1+nx*nx+nz*nz)
   this.norm.setXYZ(a,nx*l,l,nz*l)
   if(inspect){
    const t=Math.min(colors.length-1,y*1000/rutScale.hi*(colors.length-1)),p=Math.min(colors.length-2,Math.floor(t))
    tone.copy(colors[p]).lerp(colors[p+1],t-p)
    this.tint.setXYZ(a,tone.r,tone.g,tone.b)
   }else{
    // Diffuse response of the compacted track. Its geometry comes
    // only from the interpolated solver values above.
    const shade=1-.42*Math.min(1,y/.021)
    this.tint.setXYZ(a,this.base[3*a]*shade,this.base[3*a+1]*shade,this.base[3*a+2]*shade)
   }
  }
  this.pos.needsUpdate=this.norm.needsUpdate=this.tint.needsUpdate=true
 }
}

function affected(q:Patch,tiles:SandTile[]){
 const pad=1.5/tileSide+q.s/N
 for(const t of tiles)if(q.x+q.s+pad>=t.i&&q.x-pad<=t.i+1&&q.z+q.s+pad>=t.j&&q.z-pad<=t.j+1)return true
 return false
}
export class Dunes{
 readonly sky=new WheelSky()
 t:TerrainSpec;ground=new T.Group();bed=new SandMap()
 last?:SandTile[];legend?:typeof rutScale
 live=new Map<number,LandTile>()
 private reserve:LandTile[]=[]
 private worker?:Worker
 private outstanding=new Set<number>()
 private cache=new Map<number,Survey>()
 private lastX?:number
 private sampler=new SandSampler(halo)
 private focus='';private scratch=new Float32Array(halo*halo)
 private normal:T.MeshStandardMaterial
 private visual=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false,fog:false})
 receive(shade:SiteShade){shade.receive(this.normal);this.sky.attach(this.normal)}
 constructor(parent:T.Object3D,t:TerrainSpec,change:()=>void,material?:T.MeshStandardMaterial){
  this.t=t
  this.normal=material??surfacing('desert',change,.77)
  this.normal.vertexColors=true
  parent.add(this.ground)
  if(typeof Worker!=='undefined'&&!material){
   try{
    this.worker=new Worker(new URL('./sand-worker.ts',import.meta.url),{type:'module'})
    this.worker.onmessage=({data}:{data:Survey})=>{
     this.outstanding.delete(data.id)
     if(this.live.has(data.id))return
     this.cache.set(data.id,data)
     while(this.cache.size>96)this.cache.delete(this.cache.keys().next().value!)
    }
    this.worker.onerror=()=>this.stop()
   }catch{this.stop()}
  }
 }
 private stop(){
  this.worker?.terminate();this.worker=undefined
  this.outstanding.clear();this.cache.clear()
 }
 private lookAhead(x:number,z:number,inspect:boolean){
  if(!this.worker||this.outstanding.size>72)return
  const dir=this.lastX===undefined||x>=this.lastX?1:-1
  this.lastX=x
  const queue:Patch[]=[]
  const scale=Math.round(.025/this.t.sand!.dx)
  for(let a=1;a<=4;a++)for(const [id,q] of sandGrid(x+a*dir,z,[],inspect,scale)){
   if(this.outstanding.has(id)||this.cache.has(id)||this.live.has(id))continue
   this.outstanding.add(id)
   queue.push(q)
  }
  if(queue.length)this.worker.postMessage({queue,t:this.t})
 }
 dispose(){
  this.stop()
  for(const tile of this.reserve)tile.geo.dispose()
  this.reserve.length=0
  // The currently active material is released by the parent.
  if(!this.live.size||this.legend){
   for(const m of new Set([this.normal.map,this.normal.normalMap,this.normal.roughnessMap]))m?.dispose()
   this.normal.dispose()
  }
  if(!this.live.size||!this.legend)this.visual.dispose()
 }
 update(tiles:SandTile[],focus:V,inspect:boolean){
  const dx=this.t.sand!.dx,unit=dx*tileSide
  const ix=Math.round(focus[0]/unit)-.5,iz=Math.round(focus[2]/unit)-.5
  const key=ix+'/'+iz,mode=inspect!==!!this.legend
  const layout=key!==this.focus||mode||inspect&&tiles.length!==this.last?.length
  if(!layout&&tiles===this.last)return
  this.legend=inspect?rutScale:undefined
  const changes:SandTile[]=[]
  if(tiles!==this.last){
   for(const t of tiles)if(t!==this.bed.tiles.get(t.id))changes.push(t)
   if((this.last?.length??0)>tiles.length){
    const keep=new Set(tiles.map(t=>t.id))
    for(const t of this.last!)if(!keep.has(t.id))changes.push(t)
   }
   this.bed.load(tiles)
  }
  const added=new Set<number>()
  const material=inspect?this.visual:this.normal
  if(layout){
   const plan=sandGrid(ix,iz,tiles,inspect,Math.round(.025/dx))
   for(const [id,tile] of this.live)if(!plan.has(id)){
    this.live.delete(id)
    this.reserve.push(tile)
    tile.obj.removeFromParent()
   }
   for(const [id,q] of plan){
    let tile=this.live.get(id)
    if(!tile){
     tile=this.reserve.pop()??new LandTile(material)
     this.live.set(id,tile);this.ground.add(tile.obj)
     tile.terrain(this.t,q,unit,this.cache.get(id)??survey(this.t,q))
     this.cache.delete(id)
     added.add(id)
    }
    tile.connect(q)
    tile.obj.material=material
   }
   if(key!==this.focus)this.lookAhead(ix,iz,inspect)
   while(this.reserve.length>36)this.reserve.pop()!.geo.dispose()
  }
  this.focus=key;this.last=tiles
  for(const [id,tile] of this.live){
   if(!added.has(id)&&!mode&&!affected(tile.patch,changes))continue
   tile.deform(this.bed,dx,inspect,affected(tile.patch,tiles),this.scratch,this.sampler)
  }
 }
 probe(p:T.Vector3){
  const {x,z}=p,depth=sinkageAt(this.bed,this.t.sand!.dx,x,z)
  return {x,z,depth,height:terrainHeight(this.t,x,z)-depth}
 }
}
