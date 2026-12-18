import * as T from 'three'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import type {Venue} from '../experiments/trials.ts'
import type {V} from '../math/linear.ts'

type SkyName='high'|'low'|'coastal'|'arid'
export const radianceFiles={
 arid:'qwantani_afternoon_2k.hdr',
 coastal:'small_harbour_morning_2k.hdr',
 high:'kloppenheim_03_puresky_2k.hdr',
 low:'hilly_terrain_01_puresky_2k.hdr'
}
type Setup={
 sky:SkyName
 bearing:number
 haze:number
 fog:number
 gain:number
}
export const outdoors:Record<Venue,Setup>={
 harbour:{sky:'coastal',bearing:53,haze:.007,fog:0x92a6bc,gain:.62},
 dunes:{sky:'arid',bearing:114,haze:.013,fog:0xc4b1a8,gain:.55},
 apron:{sky:'high',bearing:140,haze:.014,fog:0xb9d3df,gain:.96},
 plant:{sky:'high',bearing:131,haze:.031,fog:0x8ba4a9,gain:.71},
 viaduct:{sky:'low',bearing:-124,haze:.022,fog:0xceac8d,gain:.78}
}
export type Sunlight={
 direction:V
 radiance:V
 diffuse:Float32Array
 mean:number
 direct:number
}
/** Extract a collimated key from measured HDR radiance. Keep RGB ratios
 * and integrate all excess radiance with the exact solid angle of each
 * equirectangular row. The IBL then contains only the residual. */
export function integrateSky(data:Float32Array,w:number,h:number,threshold=12):Sunlight{
 if(data.length!==w*h*4||w!==2*h||threshold<=0)throw Error('不支持的天空图。')
 const diffuse=new Float32Array(data.length)
 const C=2*Math.PI/w
 let x=0,y=0,z=0,mean=0,total=0,r=0,g=0,b=0
 for(let j=0;j<h;j++){
  const t=Math.PI*j/h,a=t+Math.PI/(2*h)
  const dy=Math.cos(a),dx=Math.sin(a)
  const area=C*(Math.cos(t)-Math.cos(t+Math.PI/h))
  for(let i=0,k=j*w*4;i<w;i++,k+=4){
   const Y=.2126*data[k]+.7152*data[k+1]+.0722*data[k+2]
   const sun=dy>0&&Y>threshold?1-threshold/Y:0
   if(sun){
    const alpha=(i+.5)*C-Math.PI
    const mass=sun*Y*area
    x+=mass*dx*Math.cos(alpha);y+=mass*dy;z+=mass*dx*Math.sin(alpha)
    total+=mass
    r+=sun*area*data[k];g+=sun*area*data[k+1];b+=sun*area*data[k+2]
   }
   if(dy>0)mean+=(1-sun)*Y*area*dy/Math.PI
   for(let q=k;q<k+3;q++)diffuse[q]=data[q]*(1-sun)
   diffuse[k+3]=1
  }
 }
 const d=Math.hypot(x,y,z)
 if(!(d>0&&Number.isFinite(total+mean)))throw Error('天空图缺少定向光。')
 return {direction:[x/d,y/d,z/d],radiance:[r,g,b],direct:total,mean,diffuse}
}

export type Illumination={
 mean?:number
 dome:T.DataTexture
 light:T.Color
 azimuth:number
 elevation:number
}
async function loadSky(name:SkyName){
 const src=await new HDRLoader().setDataType(T.FloatType).loadAsync('/sites/'+radianceFiles[name])
 const {width,height,data}=src.image
 const a=integrateSky(data as unknown as Float32Array,width,height)
 src.dispose()
 const half=new Uint16Array(a.diffuse.length)
 for(let i=0;i<half.length;i++)half[i]=T.DataUtils.toHalfFloat(Math.min(65504,a.diffuse[i]))
 const dome=new T.DataTexture(half,width,height,T.RGBAFormat,T.HalfFloatType)
 dome.colorSpace=T.LinearSRGBColorSpace;dome.flipY=true
 dome.wrapS=T.RepeatWrapping
 dome.magFilter=dome.minFilter=T.LinearFilter
 dome.mapping=T.EquirectangularReflectionMapping
 dome.needsUpdate=true
 const [x,y,z]=a.direction
 return {dome,mean:a.mean,azimuth:Math.atan2(z,x),elevation:Math.asin(y),light:new T.Color(...a.radiance)}
}

// Decoded environment maps are shared by all presets and resets.
const cache=new Map<SkyName,Promise<Illumination>>()
export class Daylight{
 name?:SkyName
 map?:Illumination
 gain=1
 yaw=0
 sun=new T.Vector3(.35,.81,-.47).normalize()
 color=new T.Color(2.25,2.17,1.86)
 change:()=>void
 constructor(change:()=>void){this.change=change}
 load(site:Venue){
  const style=outdoors[site],name=style.sky
  this.gain=style.gain
  if(name!==this.name){
   this.name=name;this.map=undefined
   if(!cache.has(name))cache.set(name,loadSky(name))
   void cache.get(name)!.then(map=>{
    if(name!==this.name)return
    this.map=map;this.change()
   }).catch(error=>{
    cache.delete(name)
    console.warn('未能加载本地 HDR 天空。保留近似日光。',error)
   })
  }
  const bearing=style.bearing*Math.PI/180
  const elevation=this.map?.elevation??(name==='high'?1.02:name==='coastal'?.60:.2),f=Math.cos(elevation)
  this.sun.set(f*Math.cos(bearing),Math.sin(elevation),f*Math.sin(bearing))
  if(this.map){
   this.yaw=this.map.azimuth-bearing
   this.color.copy(this.map.light).multiplyScalar(style.gain)
  }else this.color.setRGB(2.25,2.17,1.86)
  return style
 }
}
