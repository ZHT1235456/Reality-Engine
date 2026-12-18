import * as T from 'three'

/** Local, isotropic PBR sets. Diffuse is sRGB, normals are +Y, the packed
 * linear map holds AO/roughness/metalness. All construction UVs are in
 * tile units. No rescaling or mip changes are shared between users. */
export const surfaces={
 quay:'rough_concrete', asphalt:'garage_floor',slab:'concrete_floor_damaged_01',
 desert:'sand_02',grain:'sand_03',plates:'metal_plate_02',
 rust:'rusty_painted_metal',wood:'weathered_planks',stone:'seaside_rock'
} as const
export type Cover=keyof typeof surfaces
type Kind='diff'|'nor_gl'|'arm'
// Reuse decoded sources. Scene-scoped textures still release their
// GPU objects normally when changing experiments.
const sources=new Map<string,Promise<HTMLImageElement>>()
function image(id:string,channel:Kind,change:()=>void){
 const path='/sites/'+id+'_'+channel+'_1k.jpg'
 if(!sources.has(path))sources.set(path,new T.ImageLoader().loadAsync(path))
 const initial=document.createElement('canvas')
 initial.width=initial.height=1
 const c=initial.getContext('2d')!
 c.fillStyle=channel==='diff'?'#938d81':channel==='nor_gl'?'#8080ff':'#ffea00'
 c.fillRect(0,0,1,1)
 const tex:T.Texture=new T.Texture(initial)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.colorSpace=channel==='diff'?T.SRGBColorSpace:T.NoColorSpace
 tex.anisotropy=4
 tex.needsUpdate=true
 let live=true
 tex.addEventListener('dispose',()=>{live=false})
 void sources.get(path)!.then(img=>{
  if(!live)return
  // WebGL2 texStorage2D cannot resize immutable 1×1 storage. Release
  // the fallback before the new dimensions reach WebGLTextures.
  tex.dispose()
  tex.image=img;tex.needsUpdate=true;change()
 }).catch(error=>{
  sources.delete(path)
  if(live)console.warn('场地材质未加载',path,error)
 })
 return tex
}
export function surfacing(name:Cover,change:()=>void,strength=1){
 const id=surfaces[name],packed=image(id,'arm',change)
 return new T.MeshStandardMaterial({
  map:image(id,'diff',change),normalMap:image(id,'nor_gl',change),
  normalScale:new T.Vector2(strength,strength),roughness:1,metalness:1,
  aoMap:packed,roughnessMap:packed,metalnessMap:packed,aoMapIntensity:.88
 })
}
