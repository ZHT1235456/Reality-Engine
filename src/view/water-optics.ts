import * as T from 'three'
import {OpticalCells,particleGrid} from '../geometry/water-path.ts'
import {meniscusGLSL} from './meniscus-path.ts'
import {MeniscusPath} from '../geometry/meniscus-path.ts'
import {MeniscusSurface} from '../geometry/meniscus-surface.ts'
import {PolyLiquid} from '../geometry/poly-liquid.ts'
import type {LiquidSurface} from '../geometry/liquid-surface.ts'
import type {FieldFrame} from '../experiments/fields.ts'
import {transmittance,refractiveIndex} from '../materials/water.ts'
import type {V} from '../math/linear.ts'

/** March in unit-cell coordinates, measuring intervals in world metres.
 * The render mesh lies on or within the box. March all connected pieces,
 * integrating only the parts on the wet side of the local PLIC plane. */
export const pathGLSL=/* glsl */`
 uniform highp sampler3D phasePlanes;
 uniform vec3 tankLo, invSpacing;
 float liquidPath(vec3 position,vec3 direction){
   vec3 dims=vec3(textureSize(phasePlanes,0));
   vec3 u=direction*invSpacing;
   vec3 base=clamp((position-tankLo)*invSpacing,vec3(0.),dims);
   vec3 stride=mix(vec3(-1.),vec3(1.),step(vec3(0.),u));
   vec3 cell=clamp(floor(base+1.e-5*sign(u)),vec3(0.),dims-1.);
   vec3 delta=1./max(abs(u),vec3(1.e-20));
   vec3 edge=abs(cell+max(stride,vec3(0.))-base)*delta;
   // A floating-point mix(huge,edge,1) can compile to huge+(edge-huge)
   // on ANGLE and erase the very first interval. Add the sentinel solely
   // on stationary axes, where an edge crossing is impossible.
   vec3 nextEdge=edge+1.e12*step(abs(u),vec3(1.e-14));
   int maxHits=int(dims.x+dims.y+dims.z);
   float t=0.,wet=0.;
   for(int i=0;i<maxHits;i++){
     vec4 cut=texelFetch(phasePlanes,ivec3(cell),0);
     float stop=min(nextEdge.x,min(nextEdge.y,nextEdge.z));
     vec3 local=base-cell;
     float a=cut.w-dot(cut.xyz,local+u*t);
     float b=cut.w-dot(cut.xyz,local+u*stop);
     if(a>=0.&&b>=0.)wet+=stop-t;
     else if(a>0.||b>0.)wet+=(stop-t)*max(a,b)/abs(a-b);
     vec3 crossed=step(nextEdge,vec3(stop));
     cell+=crossed*stride;
     if(any(lessThan(cell,vec3(0.)))||any(greaterThanEqual(cell,dims)))break;
     nextEdge+=crossed*delta;
     t=stop;
   }
   return wet;
 }
`
const colors=['#202859','#165ca9','#0eb7c3','#7df1a3','#f4fe77','#ff8052']
const refraction=refractiveIndex(20,998.2)
const dye:V=[6.5,1.1,.24] // display only, not a measured dye concentration
type Net=LiquidSurface|PolyLiquid|MeniscusSurface
export class WaterLight{
 readonly cells:OpticalCells
 readonly planes:T.Data3DTexture
 readonly material=new T.MeshPhysicalMaterial({ior:refraction,metalness:0,roughness:.065,attenuationDistance:1})
 readonly hi:number
 private mode=''
 private paths={value:false}
 get legend(){return {label:'穿水长度 · 点选读数',unit:'mm',colors,lo:0,hi:1000*this.hi}}
 get kernel(){return this.cells instanceof MeniscusPath?meniscusGLSL:pathGLSL}
 get uniforms(){
  return {phasePlanes:{value:this.planes},tankSize:{value:new T.Vector3(...this.cells.spec.size)},tankLo:{value:new T.Vector3(...this.cells.spec.lo)},invSpacing:{value:new T.Vector3(...this.cells.inv)}}
 }
 constructor(n:Net){
  const cells=this.cells=n instanceof MeniscusSurface?new MeniscusPath(n):new OpticalCells(n.spec,n instanceof PolyLiquid?n.dims:particleGrid(n))
  const [nx,ny,nz]=cells.dims
  const tex=this.planes=new T.Data3DTexture(cells.planes,nx,cells instanceof MeniscusPath?2:ny,nz)
  tex.type=T.FloatType;tex.format=T.RGBAFormat
  tex.minFilter=tex.magFilter=T.NearestFilter
  tex.generateMipmaps=false
  const {size}=n.spec
  this.hi=Math.min(Math.hypot(...size),1.5*size[2])
  const mat=this.material
  if(n.spec.capillary)mat.ior=refractiveIndex(n.spec.capillary.temperature,n.spec.capillary.rho)
  Object.assign(mat,{phaseVolume:tex})
  const palette=colors.map(c=>new T.Color(c))
  mat.customProgramCacheKey=()=>n.spec.capillary?'water-meniscus/v1':'water-dda/v2'
  mat.onBeforeCompile=shader=>{
   const stock=T.ShaderChunk.transmission_fragment
   const start='vec4 transmitted = getIBLVolumeRefraction('
   if(!stock.includes(start))throw Error('Water refraction hook missing')
   const fragment=stock.replace(start,`
    material.thickness = liquidPath(pos,normalize(refract(-v,normalize(n),1./material.ior)));
    `+start)
   Object.assign(shader.uniforms,this.uniforms,{pathColors:{value:palette},pathLimit:{value:this.hi},visualizePath:this.paths})
   shader.fragmentShader=shader.fragmentShader
    .replace('#include <transmission_pars_fragment>',`
     #include <transmission_pars_fragment>
     #ifdef USE_TRANSMISSION
       ${this.kernel}
       uniform vec3 pathColors[6];
       uniform float pathLimit;
       uniform bool visualizePath;
     #endif`)
    .replace('#include <transmission_fragment>',fragment)
    .replace('#include <opaque_fragment>',`
     #ifdef USE_TRANSMISSION
       if(visualizePath){
         float z=5.*clamp(material.thickness/pathLimit,0.,1.);
         int k=min(4,int(z));
         outgoingLight=mix(pathColors[k],pathColors[k+1],z-float(k));
       }
     #endif
     #include <opaque_fragment>`)
  }
  this.select('solid')
 }
 load(n:Net,f:FieldFrame){
  if(n instanceof PolyLiquid)this.cells.fromVolume(f.scalars.fraction,f.vectors!.normal)
  else if(n instanceof MeniscusSurface){
   if(!(this.cells instanceof MeniscusPath))throw Error('Incompatible optical model')
   this.cells.load(n)
  }
  else this.cells.fromParticles(n)
  this.planes.needsUpdate=true
 }
 select(mode:string){
  if(this.mode===mode)return
  this.mode=mode
  const path=this.paths.value=mode==='path'
  const pure=mode==='pure',wire=mode==='wire',xray=mode==='xray'
  const m=this.material
  m.toneMapped=m.fog=!path
  m.wireframe=wire;m.transparent=xray
  m.opacity=xray?.33:1;m.depthWrite=!xray
  m.color.set(pure||path?0xffffff:wire||xray?0x24c5d9:0x93dff7)
  m.transmission=wire||xray?0:pure||path?1:.91
  m.envMapIntensity=.85
  const tint=this.cells.spec.capillary?[112,26,5] as V:dye
  m.attenuationColor.setRGB(...transmittance(1,pure||path?undefined:tint))
  m.needsUpdate=true
 }
 probe(hit:T.Intersection,direction:T.Vector3){
  const n=(hit.normal??hit.face!.normal).clone().transformDirection(hit.object.matrixWorld)
  const cos=-n.dot(direction),eta=1/this.material.ior
  const u=direction.clone().multiplyScalar(eta).addScaledVector(n,eta*cos-Math.sqrt(1-eta*eta*(1-cos*cos)))
  return this.cells.path(hit.point.toArray(),u.toArray())
 }
}
