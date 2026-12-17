import * as T from 'three'
import {finish} from './resources.ts'
import {type V,clamp} from '../math/linear.ts'
import type {Sweep} from '../sensors/lidar.ts'
import {lidarPoint} from '../sensors/lidar.ts'
import type {SensorConfig} from '../sensors/rig.ts'
import {type CameraFrame,unproject} from '../sensors/camera.ts'
import {transformPoint} from '../sensors/optics.ts'
import type {Frame} from '../experiments/lab.ts'

/** The projected markings are expressed in metres in a fixture's local
 * frame, same coordinates as optics.pigment. */
export function fixtureMaterial(color:number,style?:string){
 const m=finish(color,.15,.62)
 const code=style==='check'?`
  float k=mod(floor(10.*localPos.y+0.00001)+floor(10.*localPos.z+0.00001),2.);
  diffuseColor.rgb=mix(vec3(.753,.807,.831), vec3(.018,.021,.034), k);`
 :style==='band'?`
  if(abs(localPos.y)<.11)diffuseColor.rgb=mix(vec3(.018,.021,.034),vec3(.784,.939,.107),mod(floor(6.*(localPos.z-localPos.y)),2.));`
 :style==='rack'?`
  if(abs(localPos.y)>.18||abs(localPos.z)>.28)diffuseColor.rgb=vec3(.018,.021,.034);
  else if(abs(localPos.y)<.032&&abs(localPos.z)<.09)diffuseColor.rgb=vec3(.753,.807,.831);`:''
 if(!code)return m
 m.customProgramCacheKey=()=>style!
 m.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 localPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlocalPos=position;')
  shader.fragmentShader='varying vec3 localPos;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+code)
 }
 return m
}
export type ColorBy='range'|'intensity'|'error'
export const scanValue=(s:Sweep,i:number,by:ColorBy)=>by==='range'?s.range[i]:by==='error'?Math.abs(s.range[i]-s.truth[i])*1000:s.intensity[i]
export const normalized=(v:number,by:ColorBy,far:number)=>by==='range'?Math.log1p(v)/Math.log1p(far):by==='error'?v/22:Math.log1p(v*3000)/Math.log(3001)
const stops=[[216,255,92],[64,240,188],[55,194,255],[116,116,255],[201,109,255]]
export function ramp(t:number,out:Uint8Array|Uint8ClampedArray,i:number){
 const a=clamp(t,0,1)*4,b=Math.min(3,Math.floor(a)),u=a-b
 for(let j=0;j<3;j++)out[i+j]=Math.round(stops[b][j]*(1-u)+stops[b+1][j]*u)
}
export type ScanFlags={cloud:boolean;deskew:boolean;color:ColorBy;history:number}
export type Probe={origin:V;point:V}
export class ScanOverlay{
 root=new T.Group();config:SensorConfig
 private dots:T.Points<T.BufferGeometry,T.PointsMaterial>
 private ray:T.Line<T.BufferGeometry,T.LineBasicMaterial>
 private tip:T.Points<T.BufferGeometry,T.PointsMaterial>
 private pyramid:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
 private key='';private frame?:CameraFrame
 constructor(root:T.Group,c:SensorConfig){
  root.add(this.root)
  this.root.visible=false;this.config=c
  const n=c.laser.angles.length*c.laser.columns*6
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('color',new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage))
  g.setDrawRange(0,0)
  const m=new T.PointsMaterial({color:0xffffff,size:2.7,sizeAttenuation:false,vertexColors:true,transparent:true,
   opacity:.9,depthTest:true,depthWrite:false,toneMapped:false,fog:false})
  this.dots=new T.Points(g,m)
  // Modest clip-space offset avoids speckle where measurements coincide with a rendered surface.
  m.onBeforeCompile=shader=>{
   shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ngl_Position.z-=0.000004*gl_Position.w;')
  }
  this.ray=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:0xe7ff92,transparent:true,opacity:.95,depthTest:false,depthWrite:false,toneMapped:false,fog:false}))
  this.tip=new T.Points(new T.BufferGeometry().setFromPoints([new T.Vector3()]),new T.PointsMaterial({size:9,sizeAttenuation:false,color:0xf8ffb0,depthTest:false,depthWrite:false,transparent:true,toneMapped:false,fog:false}))
  const p=new T.BufferGeometry()
  p.setAttribute('position',new T.BufferAttribute(new Float32Array(48),3))
  this.pyramid=new T.LineSegments(p,new T.LineBasicMaterial({color:0x8dcfff,transparent:true,opacity:.65,depthWrite:false,toneMapped:false}))
  for(const [i,o] of [this.dots,this.pyramid,this.ray,this.tip].entries()){
   o.renderOrder=21+i;o.frustumCulled=false;o.visible=false;this.root.add(o)
   o.raycast=()=>{}
  }
 }
 show(f:ScanFlags,s:Sweep|undefined,c:CameraFrame|undefined,frames:Frame[],index:number,hit?:Probe){
  this.root.visible=true
  const key=[s?.id??-1,f.color,f.history,f.deskew].join('_')
  if(s&&key!==this.key){
   const layers:Sweep[]=[]
   for(let k=index;k>=0&&layers.length<f.history;k--){
    const a=frames[k].sensors?.sweep
    if(a)layers.push(a)
   }
   const g=this.dots.geometry,x=g.getAttribute('position'),rgb=g.getAttribute('color'),color=new T.Color()
   const temp=new Uint8Array(3)
   let n=0
   for(const [age,scan] of layers.entries()){
    for(let i=0;i<scan.range.length;i++){
     const p=lidarPoint(scan,this.config.laser,i,false,f.deskew)
     if(!p)continue
     ramp(normalized(scanValue(scan,i,f.color),f.color,this.config.laser.range.far),temp,0)
     color.setRGB(temp[0]/255,temp[1]/255,temp[2]/255,T.SRGBColorSpace).multiplyScalar(1/(1+.31*age))
     x.setXYZ(n,...p);rgb.setXYZ(n++,color.r,color.g,color.b)
    }
   }
   x.needsUpdate=rgb.needsUpdate=true;g.setDrawRange(0,n)
   this.key=key
  }
  if(c&&c!==this.frame){
   this.frame=c
   const p=this.pyramid.geometry.getAttribute('position'),k=this.config.camera.intrinsics
   const v=[[-.5,-.5],[k.width-.5,-.5],[k.width-.5,k.height-.5],[-.5,k.height-.5]].map(([i,j])=>transformPoint(c.pose,unproject(k,i,j,.35)))
   for(let i=0;i<4;i++){
    p.setXYZ(i*4,...c.pose.p);p.setXYZ(i*4+1,...v[i]);p.setXYZ(i*4+2,...v[i]);p.setXYZ(i*4+3,...v[(i+1)%4])
   }
   p.needsUpdate=true
  }
  this.ray.visible=this.tip.visible=!!hit
  this.dots.visible=f.cloud&&!!s
  this.pyramid.visible=!!c
  if(hit){
   const pos=this.ray.geometry.getAttribute('position'),end=this.tip.geometry.getAttribute('position')
   pos.setXYZ(0,...hit.origin);pos.setXYZ(1,...hit.point);end.setXYZ(0,...hit.point)
   pos.needsUpdate=end.needsUpdate=true
  }
 }
}
