import * as T from 'three'
import type {FieldFrame,Grid} from '../experiments/fields.ts'

type Volume=NonNullable<Grid['volume']>
/** Cell centered data in the body's local frame. A per-layer display
 * translation can be undone exactly for physical picking and metrology. */
export class VolumeView{
 spec:Volume;tiles:T.InstancedMesh<T.BoxGeometry,T.MeshBasicMaterial>;border:T.LineSegments
 edges:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
 edgeKey=''
 indices:Uint32Array;offsets:Float32Array
 slice=0;split=true;node=-1
 constructor(spec:Volume,count:number,parent:T.Group){
  this.spec=spec
  const {size,dims}=spec
  this.indices=new Uint32Array(count);this.offsets=new Float32Array(count)
  const box=new T.BoxGeometry(...size.map((v,i)=>v/dims[i]) as [number,number,number])
  const c=this.tiles=new T.InstancedMesh(box,new T.MeshBasicMaterial({toneMapped:false}),count)
  c.instanceMatrix.setUsage(T.DynamicDrawUsage);c.frustumCulled=false;c.castShadow=true
  const s=this.border=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color:0xffffff,depthTest:false,transparent:true,opacity:.94}))
  s.scale.setScalar(1.01);s.renderOrder=13;s.visible=false
  const geom=new T.BufferGeometry()
  geom.setAttribute('position',new T.BufferAttribute(new Float32Array(72*count),3))
  this.edges=new T.LineSegments(geom,new T.LineBasicMaterial({color:0xaad1fe,depthWrite:false,transparent:true,opacity:.12}))
  this.edges.frustumCulled=false
  // Move the fill slightly away in clip depth, never in physical space.
  for(const m of [c.material]){m.polygonOffset=true;m.polygonOffsetFactor=1;m.polygonOffsetUnits=1}
  parent.add(c,s,this.edges)
 }
 layer(i:number){
  const {dims:[nx,ny],layers}=this.spec
  return Math.floor((Math.floor(i/nx)%ny)*layers/ny)
 }
 included(i:number){
  const {dims:[nx,ny]}=this.spec
  return this.slice===0||this.slice===1+Math.floor(i/nx)%ny
 }
 place(point:T.Vector3,i:number){
  point.y+=this.offsets[i]
  return point
 }
 physical(hit:T.Intersection){
  if(hit.instanceId===undefined||hit.object!==this.tiles)return hit.point
  const point=this.tiles.worldToLocal(hit.point.clone())
  point.y-=this.offsets[this.indices[hit.instanceId]]
  return this.tiles.localToWorld(point)
 }
 paint(f:FieldFrame,rgb:T.BufferAttribute,arrows:boolean){
  const {tiles:c,border:s}=this
  const {gap,layers}=this.spec
  const m=new T.Matrix4(),color=new T.Color()
  c.visible=!arrows
  this.edges.material.opacity=arrows?.085:.13
  const key=String(this.split)+'-'+this.slice
  const box=s.geometry.getAttribute('position'),edge=this.edges.geometry.getAttribute('position')
  let w=0
  let j=0
  for(let i=0;i<this.indices.length;i++){
   if(!this.included(i))continue
   this.indices[j]=i
   const off=this.offsets[i]=this.split&&!this.slice?gap*(this.layer(i)-(layers-1)/2):0
   c.setMatrixAt(j,m.makeTranslation(f.x[3*i],f.x[3*i+1]+off,f.x[3*i+2]))
   if(key!==this.edgeKey){
    for(let v=0;v<box.count;v++)edge.setXYZ(w++,f.x[3*i]+box.getX(v),f.x[3*i+1]+off+box.getY(v),f.x[3*i+2]+box.getZ(v))
   }
   c.setColorAt(j++,color.fromBufferAttribute(rgb,i))
  }
  if(w){this.edgeKey=key;edge.needsUpdate=true;this.edges.geometry.setDrawRange(0,w)}
  c.count=j;c.instanceMatrix.needsUpdate=true;c.instanceColor!.needsUpdate=true
  c.boundingSphere=null;c.boundingBox=null
  s.visible=this.node>=0&&this.included(this.node)
  if(s.visible)this.place(s.position.fromArray(f.x,3*this.node),this.node)
 }
}
