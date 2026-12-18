import * as T from 'three'
import type {Frame} from '../../experiments/lab.ts'
import {Z,rotate} from '../../math/linear.ts'
import {treadRadius} from '../../vehicle/tread.ts'

/** A sphere of radius b at distance l entirely above the horizon covers
 * max(0,n·dir) b²/l² of the projected sky hemisphere. Approximate the
 * pneumatic section by the nearest such sphere around the wheel axis.
 * Only sky irradiance receives this factor. The sun has a shadow map. */
export class WheelSky{
 private centre=Array.from({length:4},()=>new T.Vector4(0,0,0,0))
 private axle=Array.from({length:4},()=>new T.Vector4(0,0,1,.040375))
 attach(m:T.MeshStandardMaterial){
  const compile=m.onBeforeCompile.bind(m),key=m.customProgramCacheKey()
  m.customProgramCacheKey=()=>key+'/tireSky'
  m.onBeforeCompile=(s,r)=>{
   compile(s,r)
   s.uniforms.uHub={value:this.centre};s.uniforms.uAxis={value:this.axle}
   s.vertexShader='uniform vec4 uHub[4], uAxis[4]; varying float vWheelSky;\n'+s.vertexShader.replace(
    '#include <project_vertex>',[
     '#include <project_vertex>',
     'vec3 groundPoint = (modelMatrix * vec4(transformed,1.)).xyz;',
     'vWheelSky=1.;',
     'for(int i=0; i<4; ++i){',
     ' vec3 d=uHub[i].xyz-groundPoint;',
     ' float b=uAxis[i].w;',
     ' if(uHub[i].w<=0.)continue;',
     ' vec3 v=d-uAxis[i].xyz*dot(d,uAxis[i].xyz);',
     ' vec3 f=d-(uHub[i].w-b)*v*inversesqrt(max(dot(v,v),1.e-12));',
     ' float l=inversesqrt(max(dot(f,f),1.e-12));',
     ' vWheelSky*=1.-clamp(dot(normal,f)*l*l*l*b*b,0.,1.);',
     '}'
    ].join('\n'))
   s.fragmentShader='varying float vWheelSky;\n'+s.fragmentShader.replace(
    '#include <aomap_fragment>','#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vWheelSky;')
  }
 }
 set(frame:Frame,centre:(id:string)=>{x:number;y:number;z:number}|undefined){
  for(let i=0;i<4;i++){
   const id='wheel'+i,p=centre(id),c=this.centre[i],b=frame.bodies[id]
   if(!p||!b){c.w=0;continue}
   c.set(p.x,p.y,p.z,treadRadius)
   const v=rotate(b.q,Z)
   this.axle[i].set(...v,.040375)
  }
 }
}
