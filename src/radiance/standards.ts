/** Controlled radiance tests. Coordinates in m, triplets of relative
 * linear intensities. All fixtures use the exact production kernel. */
import {plus,had,scale,type V} from '../math/linear.ts'
import {indices,surface,type Surface} from '../tracing/interface.ts'
import type {TraceMesh} from '../tracing/mesh.ts'
import {evaluate,lobe} from './scattering.ts'
import {studio,diffuseLight,baseSeed,paint,type LightName,type Stage,type Finish,type Quality} from './stage.ts'
import {checkQuality,type Counters,type Diagnostics} from './frame.ts'

export type Standard={
 name:string;id:string;stage:Stage;q:Quality;n:number;target:V;tolerance:number
}
export type Reading={
 id:string;n:number;quality:Quality;stats:Diagnostics;counts:Counters
 ms:number;gpuMs?:number;setup:number;adapter:string
}
export type Comparison={name:string;target:V;tolerance:number;error:number;passed:boolean;reading:Reading}
export type PhotonCheck={schema:'re.studio.1';elapsed:number;sha?:string;results:Comparison[]}

const black:V=[0,0,0],white:V=[1,1,1],albedo:V=[.25,.5,.75]
function screen(y=0):TraceMesh{
 return {
  position:new Float32Array([-2,y,-2,2,y,-2,2,y,2,-2,y,2]),
  index:new Uint16Array([0,2,1,0,3,2]),uv:new Float32Array([0,0,1,0,1,1,0,1])
 }
}
function box(bottom:number,top:number,tag:Surface=surface.solid):TraceMesh{
 const coords=[bottom,top].flatMap(y=>[-2,y,-2,2,y,-2,2,y,2,-2,y,2])
 return {tag,position:new Float32Array(coords),
  index:new Uint16Array([0,1,2,0,2,3,4,6,5,4,7,6,
   3,2,6,3,6,7,0,4,5,0,5,1,1,5,6,1,6,2,0,3,7,0,7,4])}
}
const lambert=(base:V)=>({...paint(base),ior:1})
function template(id:string,name:string,finish:Finish,n:number,target:V,tolerance:number,light:LightName='white'):Standard{
 const stage:Stage={
  placements:[{material:0,mesh:screen()}],films:[finish],
  maps:[new Uint8Array([255,255,255,255])],size:1,span:4,
  anchor:[0,0,0],water:'none',info:[],optics:indices(),
  lens:{eye:[0,1,0],forward:[0,-1,0],up:[0,0,-1],right:[1,0,0],tanY:.25,
   aspect:4/3,shiftX:0,shiftY:0,focus:1,stop:0}
 }
 return {id,name,stage,q:{width:64,height:48,lens:stage.lens,depth:4,segments:64,seed:baseSeed,light},n,target,tolerance}
}

/** Infinite panel above an upward-facing Lambertian. Projected mean of
 * sqrt(cos(theta)) over the hemisphere = integral_0^1 2u^(3/2) du. */
export function targetLight(light:LightName){
 const s=studio(light)
 const sky=plus(scale(s.horizon,.2),s.top,.8)
 return had(albedo,plus(sky,diffuseLight(s,[0,1,0],256),1))
}

/** Independent deterministic integration in (cos(theta), phi). No VNDF
 * sampling, PDF or MIS is used in this reference. */
export function furnace(finish:Finish,m=256,p=128){
 let target:V=[0,0,0]
 const b=lobe(finish),v:V=[0,0,1]
 for(let i=0;i<m;i++){
  const z=(i+.5)/m,r=Math.sqrt(1-z*z)
  for(let j=0;j<p;j++){
   const phi=2*Math.PI*(j+.5)/p,l:V=[r*Math.cos(phi),r*Math.sin(phi),z]
   const {f}=evaluate(b,v,l)
   target=plus(target,f,z*2*Math.PI/(m*p))
  }
 }
 return target
}
export function transmissivity(index:number,k:V,thickness:number):V{
 const R=((index-1)/(index+1))**2
 return k.map(a=>{
  const f=Math.exp(-a*thickness)
  return (1-R)**2*f/(1-R*R*f*f)
 }) as V
}
export function standards():Standard[]{
 const list:Standard[]=[]
 list.push(template('lambert','均匀白光 · 漫反射板',lambert(albedo),4,albedo,2e-6))
 const rgb=[103,157,219]
 const value=rgb.map(u=>((u/255+.055)/1.055)**2.4) as V
 const color=template('srgb','纹理 · sRGB 解码',{...lambert(white),layer:0},4,value,.002)
 color.stage.maps[0].set(rgb)
 list.push(color)
 const names={polar:'冷光棚',diffuse:'柔光棚',warm:'暖色侧光',sun:'日光'}
 for(const [key,title] of Object.entries(names)){
  const light=key as LightName
  list.push(template('light-'+key,'定向照明 · '+title,lambert(albedo),32,targetLight(light),.006,light))
 }
 const coat={...paint([.9,.72,.38],.53,.61),coat:.68,coatRough:.47,anisotropy:.72}
 const gloss=template('ggx','白炉 · 各向异性与涂层',coat,32,furnace(coat,512,128),.006)
 gloss.q.lens.tanY=1e-4
 list.push(gloss)
 for(const water of [false,true]){
  const optic=indices(),t=.2
  optic.absorption=[2,.8,.35]
  const expected=transmissivity(optic.index[water?1:2],water?optic.absorption:black,t)
  const plate=template(water?'absorption':'window',water?'水层 · 光程衰减':'玻璃 · 多重内反射',lambert(black),64,expected,.004)
  plate.q.lens.tanY=1e-4
  plate.stage.optics=optic
  plate.stage.placements=[{material:0,mesh:box(-t,0,water?surface.free:surface.glass)},
    {material:0,mesh:screen(2)}]
  // Black absorber above eye only. Unblocked transmitted rays leave
  // through the bottom and see a white hemisphere.
  list.push(plate)
 }
 for(const depth of [1,2,6,16]){
  const emission:V=[.19,.12,.055],a:V=[.55,.45,.28]
  const expected=emission.map((x,i)=>x*(1-a[i]**(depth+1))/(1-a[i])) as V
  const room=template('room-'+depth,'封闭腔 · '+depth+' 次反射',{...lambert(a),emission},depth>2?24:4,expected,depth>2?.002:2e-6)
  room.stage.placements[0].mesh=box(-1,2)
  room.q.depth=depth
  list.push(room)
 }
 // Two one-way energy balances with an unbounded seabed. One camera
 // is immersed, the other in air. The finite patch is deliberately
 // 38 metres off-axis, so every primary must hit the analytic extension.
 for(const below of [false,true]){
  const optics=indices(),n=optics.index[1],R=((n-1)/(n+1))**2
  optics.absorption=[2,.8,.35]
  const h=.2,eyeY=below?-.05:1,emission:V=[.6,.85,.33]
  const expected=emission.map((v,i)=>{
   const k=optics.absorption[i]
   if(below)return (1-R)*n*n*Math.exp(k*eyeY)+R*v*Math.exp(-k*(2*h+eyeY))
   return R+(1-R)/(n*n)*v*Math.exp(-k*h)
  }) as V
  const bed={...lambert(black),ior:n,emission}
  const s=template(below?'immersed':'offshore',below?'水下相机 · 出水折射':'远场水面 · 海床辐射',bed,64,expected,.004)
  s.q.lens.eye=[40,eyeY,0]
  s.q.lens.tanY=1e-4
  if(below){
   s.q.lens.forward=[0,1,0];s.q.lens.up=[0,0,1]
   s.stage.pupil={medium:1,clearance:.05}
  }
  s.stage.placements[0].mesh.tag=surface.free
  s.stage.optics=optics
  s.stage.water='sea'
  s.stage.offshore={size:8,material:0,level:0,bottom:-h,x0:-2,x1:2,z0:-2,z1:2}
  list.push(s)
 }
 const dark=template('dark','完全遮挡 · 零泄漏',lambert(albedo),4,black,0,'polar')
 dark.stage.placements[0].mesh=box(-1,2)
 list.push(dark)
 return list
}

/** Evaluate the exported observation again on any machine. Check the
 * complete numerical settings, end states and finite reported values. */
export function compare(s:Standard,r:Reading):Comparison{
 checkQuality(r.quality)
 const q=r.quality
 const c=r.counts
 const total=c.escaped+c.roulette+c.rejected+c.limit+c.order+c.open+c.invalid+c.bounceLimit
 const samples=q.width*q.height*r.n
 const eq=(a:object,b:object)=>Object.entries(a).every(([k,v])=>JSON.stringify(v)===JSON.stringify((b as Record<string,unknown>)[k]))
 if(r.id!==s.id||s.n!==r.n||!eq(s.q,r.quality)||total!==samples||
   !Object.values(c).every(n=>Number.isSafeInteger(n)&&n>=0)||r.stats.rgb.length!==3||
   ![...r.stats.rgb,r.stats.max,r.stats.rms,r.ms,r.setup].every(n=>Number.isFinite(n)&&n>=0))
  throw Error('校验数据与工况不一致 · '+s.id)
 const error=Math.max(...r.stats.rgb.map((x,i)=>Math.abs(x-s.target[i])))
 const clean=c.invalid+c.open+c.order+c.limit===0
 const sealed=!(s.id.startsWith('room-')||s.id==='dark')||c.escaped===0
 const sampled=!['window','absorption'].includes(s.id)||c.interfaces>=samples
 const ocean=!s.stage.offshore||c.outerWater===samples&&c.interfaces===samples&&c.seabed===samples-c.escaped
 const passed=error<=s.tolerance&&clean&&sealed&&sampled&&ocean
 return {name:s.name,target:s.target,tolerance:s.tolerance,error,passed,reading:r}
}
