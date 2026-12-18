import * as T from 'three'
import type {Viewport} from './viewport.ts'

/** Logical resources referenced by the current scene. This counts hidden
 * geometry too, even before it is uploaded. It cannot measure residency. */
export function sceneResources(scene:T.Scene){
 const buffers=new Set<unknown>(),maps=new Set<T.Texture>(),materials=new Set<T.Material>()
 let geometry=0,textures=0,shadows=0,omitted=0
 function attribute(a?:T.BufferAttribute|T.InterleavedBufferAttribute|null){
  if(!a)return
  const buffer='data' in a?a.data:a
  if(buffers.has(buffer))return
  buffers.add(buffer)
  geometry+=buffer.array.byteLength
 }
 function size(t?:T.Texture|null){
  if(!t||maps.has(t))return 0
  maps.add(t)
  const it=t.image as {width:number;height:number;depth?:number}|null
  if(!it||!(it.width>0&&it.height>0)){omitted++;return 0}
  let {width:w,height:h,depth:d=1}=it,bytes=0
  if(t.format===T.DepthFormat)return w*h*(t.type===T.UnsignedShortType?2:4)
  try{
   for(;;){
    bytes+=d*T.TextureUtils.getByteLength(w,h,t.format,t.type)
    if(!t.generateMipmaps||w===1&&h===1&&d===1)return bytes
    w=Math.max(1,w>>1);h=Math.max(1,h>>1);if(t instanceof T.Data3DTexture)d=Math.max(1,d>>1)
   }
  }catch{omitted++;return 0}
 }
 function material(m:T.Material){
  if(materials.has(m))return
  materials.add(m)
  for(const v of Object.values(m)){
   if(v instanceof T.Texture)textures+=size(v)
  }
  if(m instanceof T.ShaderMaterial){
   for(const u of Object.values(m.uniforms))if(u.value instanceof T.Texture)textures+=size(u.value)
  }
 }
 textures+=size(scene.environment)
 if(scene.background instanceof T.Texture)textures+=size(scene.background)
 scene.traverse(o=>{
  if(o instanceof T.Mesh||o instanceof T.Line||o instanceof T.Points){
   const g=o.geometry as T.BufferGeometry
   attribute(g.index)
   for(const a of Object.values(g.attributes))attribute(a)
   if(o instanceof T.InstancedMesh){attribute(o.instanceMatrix);attribute(o.instanceColor)}
   if(o instanceof T.BatchedMesh){
    const n=o.maxInstanceCount,side=Math.max(4,4*Math.ceil(Math.sqrt(4*n)/4))
    textures+=16*side*side+4*Math.ceil(Math.sqrt(n))**2
   }
   if(Array.isArray(o.material))o.material.forEach(material)
   else material(o.material)
  }
  if(o instanceof T.Sprite)material(o.material)
  if(o instanceof T.DirectionalLight||o instanceof T.SpotLight){
   const s=o.shadow.map
   if(s)shadows+=size(s.texture)+size(s.depthTexture)
  }
 })
 return {geometry,textures,shadows,omitted,estimatedBytes:geometry+textures+shadows}
}

export function jsHeap(){
 const stat=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory
 return stat?.usedJSHeapSize??null
}
export function gpuIdentity(view:Viewport){
 const gl=view.renderer.getContext() as WebGL2RenderingContext
 const e=gl.getExtension('WEBGL_debug_renderer_info')
 const gpu=String(gl.getParameter(e?e.UNMASKED_RENDERER_WEBGL:gl.RENDERER))
 return {gpu,hardwareConcurrency:navigator.hardwareConcurrency,glVersion:String(gl.getParameter(gl.VERSION)),
  gpuTimer:view.film.meter.available,shadow:view.renderer.shadowMap.enabled,samples:Number(gl.getParameter(gl.SAMPLES)),
  width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,pixelRatio:view.renderer.getPixelRatio(),
  cssWidth:view.host.clientWidth,cssHeight:view.host.clientHeight,userAgent:navigator.userAgent}
}
export function resourceAudit(view:Viewport){
 const {film,renderer}=view
 const assets=sceneResources(view.scene)
 const memory=renderer.info.memory
 return {assets,film:film.bytes,estimatedBytes:assets.estimatedBytes+film.bytes,
  geometryCount:memory.geometries,textureCount:memory.textures,programCount:renderer.info.programs?.length??null,
  jsHeapBytes:jsHeap()}
}
