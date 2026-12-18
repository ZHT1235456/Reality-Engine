import * as T from 'three'
import {add as sum,sub,det,type M,type V} from '../math/linear.ts'
import {horizon, type Offshore} from './exterior.ts'
import {locatePupil} from './pupil.ts'
import {bondedWindow,withoutSeatTop} from './bonds.ts'
import {bedMesh,liquidMesh,type TraceMesh} from '../tracing/mesh.ts'
import {surface,indices} from '../tracing/interface.ts'
import type {Placement} from '../tracing/scene.ts'
import type {Viewport} from '../view/viewport.ts'
import {paint,type Finish,type Stage,type Camera} from './stage.ts'

type Attribute=T.BufferAttribute|T.InterleavedBufferAttribute
const rgb=(c:T.Color):V=>[c.r,c.g,c.b]
function copy(a:Attribute,n:number){
 const v=new Float32Array(a.count*n)
 for(let i=0;i<a.count;i++){
  v[n*i]=a.getX(i);v[n*i+1]=a.getY(i)
  if(n===3)v[n*i+2]=a.getZ(i)
 }
 return v
}
/** Snapshot only the live draw range. A growable mesh may have stale
 * indices after its end and unused vertex slots throughout its lifetime. */
export function triangleMesh(g:T.BufferGeometry,start=0,count=Infinity):TraceMesh|undefined{
 const p=g.getAttribute('position')
 if(!p)return
 const lo=Math.max(start,g.drawRange.start)
 const end=Math.min(start+count,g.drawRange.start+g.drawRange.count,g.index?.count??p.count)
 if(end-lo<3)return
 const n=end-lo-(end-lo)%3
 const index=new Uint32Array(n)
 for(let i=0;i<n;i++)index[i]=g.index?g.index.getX(lo+i):lo+i
 const data:TraceMesh={position:copy(p,3),index}
 const optional=(key:string,k:number)=>{
  const a=g.getAttribute(key)
  if(a&&a.count===p.count&&a.itemSize>=k)return copy(a,k)
 }
 data.uv=optional('uv',2);data.normal=optional('normal',3);data.color=optional('color',3)
 return data
}
/** Clip in object space, interpolating all attributes. Like the inspection
 * viewport, a section removes triangles and does not invent a closing cap. */
export function sliced(mesh:TraceMesh,plane:T.Plane):TraceMesh|undefined{
 const {position:p,index:t}=mesh
 const d=new Float64Array(p.length/3)
 let low=Infinity,high=-Infinity
 for(let j=0;j<t.length;j++){
  const a=t[j],i=a*3
  const v=d[a]=plane.normal.x*p[i]+plane.normal.y*p[i+1]+plane.normal.z*p[i+2]+plane.constant
  low=Math.min(low,v);high=Math.max(high,v)
 }
 if(low>=0)return mesh
 if(high<0)return
 const xyz:number[]=[],normal:number[]=[],color:number[]=[],uv:number[]=[],tri:number[]=[]
 const add=(i:number,j=i,f=0)=>{
  const id=xyz.length/3
  const attr=(src:Float32Array|undefined,a:number[],n=3)=>{
   if(src)for(let k=0;k<n;k++)a.push(src[i*n+k]+f*(src[j*n+k]-src[i*n+k]))
  }
  attr(p,xyz);attr(mesh.normal,normal);attr(mesh.color,color);attr(mesh.uv,uv,2)
  return id
 }
 for(let i=0;i<t.length;i+=3){
  const a:number[]=[]
  for(let k=0;k<3;k++){
   const j=t[i+k],l=t[i+(k+1)%3]
   if(d[j]>=0)a.push(add(j))
   if(d[j]*d[l]<0)a.push(add(j,l,d[j]/(d[j]-d[l])))
  }
  for(let q=2;q<a.length;q++)tri.push(a[0],a[q-1],a[q])
 }
 if(!tri.length)return
 return {position:new Float32Array(xyz),index:new Uint32Array(tri),normal:normal.length?new Float32Array(normal):undefined,
  color:color.length?new Float32Array(color):undefined,uv:uv.length?new Float32Array(uv):undefined}
}
export function frameCamera(c:T.PerspectiveCamera,anchor:V,focus:number,stop:number):Camera{
 c.updateMatrixWorld(true)
 const e=c.matrixWorld.elements,m=c.projectionMatrix.elements
 return {eye:sub([e[12],e[13],e[14]],anchor),right:[e[0],e[1],e[2]],up:[e[4],e[5],e[6]],forward:[-e[8],-e[9],-e[10]],
  tanY:1/m[5],aspect:m[5]/m[0],shiftX:m[8],shiftY:m[9],focus,stop}
}
function textureLayers(textures:T.Texture[]){
 if(!textures.length)return {size:1,maps:[new Uint8Array([255,255,255,255])]}
 const size=textures.length<=12?1024:textures.length<=48?512:256
 if(textures.length>192)throw Error('贴图超过 192 张，请隐藏部分装配。')
 const c=document.createElement('canvas');c.width=size;c.height=size
 const ctx=c.getContext('2d',{willReadFrequently:true})!
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
 const maps=textures.map(t=>{
  ctx.clearRect(0,0,size,size)
  const image=t.image
  if(!(image instanceof HTMLCanvasElement||image instanceof HTMLImageElement||image instanceof ImageBitmap||
      typeof OffscreenCanvas!=='undefined'&&image instanceof OffscreenCanvas))
   throw Error('当前贴图不能转换为线性颜色。')
  ctx.drawImage(image,0,0,size,size)
  return new Uint8Array(ctx.getImageData(0,0,size,size).data.buffer)
 })
 return {size,maps}
}

function transfer(mat:T.Material,images:T.Texture[]):Finish{
 const m=mat as T.MeshPhysicalMaterial
 const r=paint(m.color?rgb(m.color):[1,1,1],m.roughness??.65,m.metalness??0)
 if(m.emissive)r.emission=rgb(m.emissive.clone().multiplyScalar(m.emissiveIntensity))
 r.opacity=m.transparent?m.opacity:1
 r.cut=m.alphaTest
 r.thin=!!m.isMeshPhysicalMaterial&&m.transparent&&m.opacity<1&&m.ior>1
 r.ior=m.ior??1.5
 r.coat=m.clearcoat??0;r.coatRough=m.clearcoatRoughness??.2
 r.anisotropy=m.anisotropy??0
 if(r.anisotropy){
  const key=m.customProgramCacheKey()
  r.grain=key.includes('turned')?2:1
 }
 if(m.vertexColors)r.flags|=1
 if(m.flatShading)r.flags|=2
 const tex=m.map
 if(tex?.image){
  if(tex.matrixAutoUpdate)tex.updateMatrix()
  const a=tex.matrix.elements
  r.tx=[a[0],a[3],a[6]];r.ty=[a[1],a[4],a[7]]
  if(tex.flipY)r.flags|=4
  if(tex.wrapS!==T.RepeatWrapping)r.flags|=8
  if(tex.wrapT!==T.RepeatWrapping)r.flags|=16
  if(!m.transparent&&!m.alphaTest)r.flags|=32
  let layer=images.indexOf(tex)
  if(layer<0){layer=images.length;images.push(tex)}
  r.layer=layer
 }
 return r
}

export function snapshot(view:Viewport):Stage{
 if(!view.canExpose)throw Error('请先切换到实体材质或水体模式。')
 const tank=view.field?.tank,sea=view.ocean
 const anchor=view.controls.target.toArray() as V
 const {focus,aperture}=view.film.exposure
 const lens=frameCamera(view.camera,anchor,focus||view.controls.getDistance(),aperture)
 let seat=-1
 let bed:Pick<Offshore,'material'|'size'|'bottom'>|undefined
 let ocean:ReturnType<typeof horizon>['bounds']|undefined
 const interfaces:TraceMesh[]=[]
 const placements:Placement[]=[],films:Finish[]=[],textures:T.Texture[]=[],info:string[]=[]
 const materials=new Map<T.Material,number>(),geometry=new Map<string,TraceMesh>()
 const film=(mat:T.Material)=>{
  const k=materials.get(mat)
  if(k!==undefined)return k
  const id=films.push(transfer(mat,textures))-1
  materials.set(mat,id);return id
 }
 const add=(o:T.Mesh,m:T.Matrix4,mat:T.Material,start=0,count=Infinity,tint?:T.Color)=>{
  if(!mat.visible||mat.opacity<=0)return
  let material=film(mat)
  if(tint)material=films.push({...films[material],base:rgb(new T.Color(...films[material].base).multiply(tint))})-1
  if(sea&&o.userData.seabedWidth){
   bed={size:o.userData.seabedWidth,material,bottom:m.elements[13]}
   return
  }
  if(tank&&o.userData.opticalBed){
   placements.push({name:'槽底',mesh:bedMesh(tank.net.spec),material})
   return
  }
  const g=o.geometry,key=g.id+'|'+start+'|'+count
  let part=geometry.get(key)
  if(!part){
   part=triangleMesh(g,start,count)
   if(!part)return
   geometry.set(key,part)
  }
  if(tank&&tank.water.visible&&o.userData.opticalSeat){
   part=withoutSeatTop(part)
   seat=material
  }
  const a=m.elements
  const linear:M=[a[0],a[4],a[8],a[1],a[5],a[9],a[2],a[6],a[10]]
  const translation:V=[a[12],a[13],a[14]]
  if(det(linear)===0)return
  if(view.section&&mat.clippingPlanes?.some(p=>p===view.sectionPlane)){
   part=sliced(part,view.sectionPlane.clone().applyMatrix4(m.clone().invert()))
   if(!part)return
  }
  if(sea&&o===sea.surface.mesh){
   // Dielectric vertices are unscaled SI coordinates in world space.
   const position=part.position.slice(),v=new T.Vector3()
   for(let i=0;i<position.length;i+=3)v.fromArray(position,i).applyMatrix4(m).toArray(position,i)
   const surfaceMesh={position,index:part.index,tag:surface.free}
   const field=horizon(surfaceMesh,sea.samples.count,sea.last?.wave?.[0]??0,sea.ocean.spec.length)
   ocean=field.bounds
   interfaces.push(field.mesh)
   placements.push({material,mesh:field.mesh,name:'波面'})
   return
  }
  placements.push({mesh:part,material,linear,translation,bonded:!!o.userData.bonded,name:o.name||o.parent?.name||''})
 }
 view.world.updateMatrixWorld(true)
 let water=false
 view.world.traverseVisible(o=>{
  if(!(o instanceof T.Mesh))return
  if(o.userData.guide||tank?.glass.includes(o))return
  if(tank&&o===tank.water){
   water=true
   const material=films.push(paint([1,1,1]))-1
   const net=liquidMesh(tank.net)
   if(net.index.length)placements.push({mesh:net,material,name:'液面'})
   if(seat<0)throw Error('没有找到玻璃下方的密封垫。')
   const {glass,seal,exposed}=bondedWindow(tank.net.spec)
   interfaces.push(net,glass)
   placements.push({mesh:glass,material,name:'内外玻璃'},
    {mesh:seal,material:seat,name:'垫片与玻璃接触面'},
    {mesh:exposed,material:seat,name:'垫片外缘'})
   return
  }
  const one=(matrix:T.Matrix4,tint?:T.Color)=>{
   if(Array.isArray(o.material)){
    for(const q of o.geometry.groups)if(o.material[q.materialIndex??0])add(o,matrix,o.material[q.materialIndex??0],q.start,q.count,tint)
   }else add(o,matrix,o.material,0,Infinity,tint)
  }
  if(o instanceof T.InstancedMesh){
   const m=new T.Matrix4(),color=new T.Color()
   for(let i=0;i<o.count;i++){
    o.getMatrixAt(i,m)
    if(o.instanceColor)o.getColorAt(i,color)
    one(m.premultiply(o.matrixWorld),o.instanceColor?color:undefined)
   }
  }else one(o.matrixWorld)
 })
 if(!placements.length)throw Error('场景没有可见的三角面。')
 const {maps,size}=textureLayers(textures)
 if(view.loft?.mesh.visible)info.push('离线光路不含扬砂体散射')
 if(view.section)info.push('保持切面开口')
 if(films.some(m=>m.thin))info.push('装配透明罩按薄片近似')
 const offshore=ocean&&bed?{...ocean,...bed}:undefined
 if(ocean&&!bed)throw Error('缺少海床几何。')
 const pupil=interfaces.length?locatePupil(sum(anchor,lens.eye),interfaces,offshore?.bottom??tank!.net.spec.lo[1],offshore):undefined
 if(offshore)info.push('标称清水，远处波面过渡到平均水位，海床水平延伸')
 if(pupil?.medium)info.push('镜头位于'+(pupil.medium===1?'水':'玻璃')+'中')
 if(water&&view.mode!=='pure')info.push('水体使用示踪色')
 return {placements,films,maps,size,anchor,lens,span:view.span,info,
  offshore,pupil,water:water?'tank':offshore?'sea':'none',optics:indices(tank?.net.spec,water&&view.mode!=='pure')}
}

/** Detach only snapshot-owned arrays. Repeated meshes are sent once. */
export function transferable(s:Stage):ArrayBuffer[]{
 const set=new Set<ArrayBuffer>()
 for(const m of s.maps)set.add(m.buffer)
 for(const p of s.placements)for(const v of Object.values(p.mesh))
  if(ArrayBuffer.isView(v)&&v.buffer instanceof ArrayBuffer)set.add(v.buffer)
 return [...set]
}
