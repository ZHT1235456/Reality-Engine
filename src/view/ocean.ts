import * as T from 'three'
import {Reflector} from 'three/examples/jsm/objects/Reflector.js'
import {type V,dot,sub,tangent,cross,norm2} from '../math/linear.ts'
import {type Frame,type Ocean} from '../experiments/lab.ts'
import type {Legend} from './fields.ts'
import {jetView,speedLimit,washSlice} from '../hydro/wash.ts'
import {CoastalWater,wakeScale,levelScale} from './coastal-water.ts'
import type {Daylight} from './sky-light.ts'
import {FleetWake,fleetMap,levelSpan,jetMax} from '../hydro/fleet-wake.ts'
import {WaveSurface} from '../hydro/wave-surface.ts'
import {accelerateSea} from '../native/swell.ts'
import {WaveGrid} from '../hydro/wavegrid.ts'
import {coastalSamples,waterIndices} from './shore-grid.ts'
import {waterNormal} from '../hydro/flood.ts'
import {compressed} from '../hydro/crush.ts'
import {wetTriangles} from '../hydro/section.ts'
import type {Skin} from '../geometry/loft.ts'
import {spectral,monochrome} from '../ui/themes.ts'

function waterMaterial(mirror:Reflector){
 const r=mirror.material as T.ShaderMaterial
 const mat=new T.MeshPhysicalMaterial({
  color:monochrome()?0x313943:spectral()?0x123955:0x1c4564,
  transparent:true,opacity:.72,roughness:.34,ior:1.333,metalness:0,side:T.DoubleSide,
  envMapIntensity:.23,depthWrite:false
 })
 mat.forceSinglePass=true
 const texture=r.uniforms.tDiffuse,M=r.uniforms.textureMatrix,fresnel={value:1}
 mat.onBeforeCompile=(shader)=>{
  shader.uniforms.rePlane=texture;shader.uniforms.reProjection=M;shader.uniforms.reReflection=fresnel
  shader.vertexShader=`
    varying vec3 reWater;
    varying vec3 reNormal;
    varying vec4 reUV;
    uniform mat4 reProjection;
   `+shader.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    reWater=(modelMatrix * vec4(position,1.)).xyz;
    reNormal=mat3(modelMatrix)*normal;
    reUV=reProjection*vec4(position,1.);
   `)
  shader.fragmentShader=`
    uniform float reReflection;
    uniform sampler2D rePlane;
    varying vec3 reWater;
    varying vec3 reNormal;
    varying vec4 reUV;
    float reLine(vec2 uv){
      vec2 dp=max(fwidth(uv),vec2(0.00001));
      vec2 dist=abs(fract(uv-.5)-.5)/dp;
      return 1.0-smoothstep(0.0,.92,min(dist.x,dist.y));
    }
   `+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec2 world=reWater.xz;
    vec3 n=normalize(reNormal);
    vec3 toEye=normalize(cameraPosition-reWater);
    float cosine=clamp(abs(dot(n,toEye)),0.,1.);
    float f=.0204+.9796*pow(1.-cosine,5.);
    float edge=smoothstep(.012,.32,cosine);
    vec2 texel=reUV.xy/max(reUV.w,0.00001)+.082*(viewMatrix*vec4(n.x,0.,n.z,0.)).xy;
    vec2 border=min(texel,1.-texel);
    float valid=smoothstep(.0,.05,min(border.x,border.y));
    vec3 reflection=texture2D(rePlane,clamp(texel,.001,.999)).rgb;
    outgoingLight=mix(outgoingLight,reflection,min(.93,f/max(.09,diffuseColor.a))*valid*reReflection);
    float s=length(cameraPosition-reWater);
    float grid=reLine(world*5.)*.031*(1.-smoothstep(3.,8.,s))+reLine(world)*.074;
    vec2 px=abs(fract(world-.5)-.5);
    float tick=(1.-smoothstep(.015,.024,max(px.x,px.y)))*(1.-smoothstep(.001,.003,min(px.x,px.y)));
    outgoingLight+=vec3(.27,.59,.84)*(grid+tick*.24)*edge*(1.-smoothstep(3.,16.,s));
    diffuseColor.a=mix(diffuseColor.a,1.,f*reReflection);
    #include <opaque_fragment>
   `)
 }
 r.dispose();mirror.material=mat
 return {mat,fresnel}
}
/** Wetted walls and the plane cutting a vented chamber. Intersection segments
 * form oriented closed rings. Use planar triangulation for the free surface. */
function fillTriangles(g:Skin,up:V,level:number,center:V,p:T.BufferAttribute){
 const depth=g.vertices.map(v=>level-dot(v,up))
 let index=0
 const put=(v:V)=>p.setXYZ(index++,v[0]-center[0],v[1]-center[1],v[2]-center[2])
 const links:[V,V][]=[]
 wetTriangles(g,depth,(a,b,c,A,B,C)=>{
  put(a);put(b);put(c)
  if(!A&&!B)links.push([b,a])
  if(!B&&!C)links.push([c,b])
  if(!C&&!A)links.push([a,c])
 })
 const e=tangent(up),f=cross(up,e),same=(a:V,b:V)=>norm2(sub(a,b))<1e-20
 while(links.length){
  const [a,b]=links.pop()!,points=[a,b]
  while(!same(a,points.at(-1)!)){
   const k=links.findIndex(l=>same(l[0],points.at(-1)!))
   if(k<0)break
   const next=links.splice(k,1)[0][1]
   if(!same(next,points.at(-1)!))points.push(next)
  }
  if(points.length<4)continue
  points.pop()
  const xy=points.map(v=>new T.Vector2(dot(v,e),dot(v,f)))
  for(const t of T.ShapeUtils.triangulateShape(xy,[]))for(const j of t)put(points[j])
 }
 p.needsUpdate=true
 return index
}
function ballast(){
 const g=new T.BufferGeometry()
 const p=new T.BufferAttribute(new Float32Array(3*2400),3).setUsage(T.DynamicDrawUsage)
 g.setAttribute('position',p);g.setDrawRange(0,0)
 const m=new T.MeshPhysicalMaterial({flatShading:true,color:0x28daf7,roughness:.24,metalness:.04,
 emissive:0x065a73,emissiveIntensity:.46,side:T.DoubleSide,transparent:true,opacity:.78})
 const mesh=new T.Mesh(g,m)
 mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=4
 return {mesh,p}
}
function gridMesh(count:number){
 const g=new T.BufferGeometry()
 const a=new T.BufferAttribute(new Float32Array(3*count*count),3).setUsage(T.DynamicDrawUsage)
 const normal=new T.BufferAttribute(new Float32Array(3*count*count),3).setUsage(T.DynamicDrawUsage)
 g.setIndex(waterIndices(count));g.setAttribute('position',a);g.setAttribute('normal',normal)
 const extent=count>185
 const mesh=new Reflector(g,{textureWidth:extent?1024:864,textureHeight:extent?640:540,clipBias:.002,multisample:0})
 mesh.rotation.x=-Math.PI/2;mesh.receiveShadow=true;mesh.frustumCulled=false
 const {mat,fresnel}=waterMaterial(mesh)
 mesh.renderOrder=-3
 return {mesh,a,normal,mat,fresnel}
}
export class OceanView{
 ocean:Ocean;grid:WaveGrid;surface:ReturnType<typeof gridMesh>;volumes:ReturnType<typeof ballast>[]
 last?:Frame
 focusKey=''
 samples:WaveSurface
 response?:FleetWake
 open?:CoastalWater;legend?:Legend;deep=false
 constructor(stage:T.Group,rig:Ocean,coastal=false,chart?:number){
  const fleet=chart!==undefined
  this.samples=fleet?WaveSurface.fleet():coastal?new WaveSurface(132,96,2.36):new WaveSurface()
  this.grid=new WaveGrid(rig.spec,rig.wave,coastal?coastalSamples:128)
  accelerateSea(this.grid,this.samples.count)
  this.surface=gridMesh(this.samples.count)
  if(fleet)this.response=new FleetWake(this.samples.count,chart)
  this.surface.mesh.geometry.setAttribute('aeration',new T.BufferAttribute(this.response?.foam??new Float32Array(this.samples.count**2),1).setUsage(T.DynamicDrawUsage))
  if(coastal)this.open=new CoastalWater(this.surface.mesh,rig.spec,this.grid.incident.train.ripples)
  this.ocean=rig
  stage.add(this.surface.mesh)
  this.volumes=rig.cells.map(()=>{
   const v=ballast();stage.add(v.mesh)
   return v
  })

 }
 display(day:Daylight|undefined){
  if(!this.open)return
  const {mesh,mat}=this.surface
  mesh.material=day?this.open.mat:mat
  if(day)this.open.expose(day,this.last?.time??0)
 }
 dispose(){
  this.open?.dispose();this.surface.mat.dispose()
  this.surface.mesh.getRenderTarget().dispose()
 }
 fleetLegend(mode:string):Legend|undefined{
  if(!this.response||!fleetMap(mode))return
  return mode==='wake-level'?{label:'艇源水位扰动',unit:'mm',lo:-levelSpan,hi:levelSpan,colors:levelScale}:
   {label:'螺旋桨射流 · 水下 7.5 cm',unit:'m/s',lo:0,hi:jetMax,colors:wakeScale}
 }
 update(f:Frame,mode:string,assembly:boolean,visible:boolean,focus?:V){
  const b=f.bodies.ship,u=f.extra,{a,mesh,normal,mat,fresnel}=this.surface
  const sub=b.p[1]<-.25
  const wash=this.open&&jetView(mode),deep=mode==='jet'
  const map=this.fleetLegend(mode)
  this.legend=map??(wash?{label:deep?'射流水平速度 · 水下 15 cm':'射流水平速度 · 表层',unit:'m/s',lo:0,hi:speedLimit(deep),colors:wakeScale}:undefined)
  if(f.wash&&this.open&&(this.last!==f||this.deep!==deep)){
   this.open.update(f.wash,b.p,deep);this.deep=deep
  }
  mesh.position.y=deep?-washSlice:0
  if(this.open){
   const u=this.open.mat.uniforms
   u.showWake.value=!!(wash||map)
   if(this.response){
    u.fleetScale.value.set(map?1/(map.hi-map.lo):0,map?-map.lo/(map.hi-map.lo):0)
    if(map)for(let i=0;i<5;i++)u.key.value[i].set(map.colors[i])
   }
  }
  const analyze=mode!=='solid'||sub||assembly
  mat.opacity=analyze?.18:.72;fresnel.value=analyze?.15:1
  mesh.visible=mode!=='collision'&&!assembly
  const n=waterNormal(b.q)
  const offset=subOffset(this.ocean.center,u.dx,u.dy,u.dz)
  for(const [i,v] of this.volumes.entries()){
   const fill=u['fill'+i],show=visible&&fill>1e-9&&mode!=='collision'
   if(show&&(!v.mesh.visible||this.last!==f)){
    const c=this.ocean.cells[i],s=c.zone===2?u['s'+c.side]:1
    const g=s===1?c.cavity.mesh:compressed(c.cavity.mesh,s)
    const size=fillTriangles(g,n,u['water'+i],offset,v.p)
    v.mesh.geometry.setDrawRange(0,size)
    v.mesh.position.set(...b.p);v.mesh.quaternion.set(...b.q)
   }
   v.mesh.visible=show
  }
  const key=(map?mode:'')+(focus?focus[0]+','+focus[2]:'')
  if((this.last===f&&key===this.focusKey)||!f.wave)return
  this.focusKey=key
  this.last=f
  const grid=this.grid
  grid.reconstruct(f.wave)
  this.samples.fill(grid,focus??b.p,f.time,a.array as Float32Array,normal.array as Float32Array)
  if(this.response){
   this.response.apply(a.array as Float32Array,normal.array as Float32Array,f.time,f.stern??[],f.surf,mode)
   mesh.geometry.getAttribute('aeration').needsUpdate=true
  }
  a.needsUpdate=true;normal.needsUpdate=true
 }
}
function subOffset(center:V,x:number,y:number,z:number):V{return sub(center,[x,y,z])}
