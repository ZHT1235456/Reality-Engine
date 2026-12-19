import * as T from 'three'
import type {Reflector} from 'three/addons/objects/Reflector.js'
import {rippleCount,type Harmonic} from '../hydro/wind-sea.ts'
import {indices} from '../tracing/interface.ts'
import {SurfaceWash,washExtent,washSize,washSlice} from '../hydro/wash.ts'
import type {SurfaceSpec} from '../hydro/sea.ts'
import type {V} from '../math/linear.ts'
import type {Daylight} from './sky-light.ts'

const vertexShader=/* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
#include <fog_pars_vertex>
attribute float aeration;
varying float bubbles;
varying vec3 waterPoint;
varying vec3 outward;
void main(){
 vec4 worldPosition=modelMatrix*vec4(position,1.);
 vec4 mvPosition=viewMatrix*worldPosition;
 gl_Position=projectionMatrix*mvPosition;
 bubbles=aeration;
 waterPoint=worldPosition.xyz;
 outward=normalize(mat3(modelMatrix)*normal);
 vec3 transformedNormal=normalize(normalMatrix*normal);
 #include <shadowmap_vertex>
 #include <fog_vertex>
}
`
const fragmentShader=/* glsl */`
#include <common>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#include <fog_pars_fragment>
varying vec3 waterPoint;
varying vec3 outward;
varying float bubbles;
uniform sampler2D reflected;
uniform sampler2D reflectedZ;
uniform sampler2D through;
uniform sampler2D throughZ;
uniform sampler2D atmosphere;
uniform sampler2D washSheet;
uniform vec3 patchOrigin;
uniform bool showWake;
uniform vec2 fleetScale;
uniform vec3 key[5];
uniform float froudeFactor;
uniform vec4 waves[${rippleCount}];
uniform vec3 sunDir;
uniform vec3 sunLight;
uniform mat4 fromMirror;
uniform mat4 toMirror;
uniform mat4 fromView;
uniform mat4 toView;
uniform float skyAngle;
uniform float skyGain;
uniform float waterIndex;
uniform float seabed;
uniform bool haveSky;
uniform bool roughWater;
uniform float mirrorOK;

vec2 ndc(vec4 q){return .5+.5*q.xy/max(q.w,.00001);}
float bound(vec2 p){
 vec2 a=min(p,1.-p);
 return smoothstep(.0001,.055,min(a.x,a.y));
}
vec3 pointAt(vec2 uv,mat4 back,float z){
 vec4 v=back*vec4(2.*uv-1.,2.*z-1.,1.);
 return v.xyz/max(.00001,v.w);
}
vec3 skyColor(vec3 d){
 float c=cos(skyAngle),s=sin(skyAngle);
 vec3 a=vec3(c*d.x-s*d.z,max(.002,d.y),s*d.x+c*d.z);
 if(!haveSky)return mix(vec3(.64,.76,.92),vec3(.22,.38,.62),d.y);
 return texture2D(atmosphere,equirectUv(normalize(a))).rgb*skyGain;
}
vec3 reflectedColor(vec3 d){
 // Estimate parallax using the depth from the oblique mirror camera.
 // Fall back to the measured sky outside the reflected footprint.
 vec4 q=toMirror*vec4(waterPoint,1.),v=toMirror*vec4(d,0.);
 vec2 p=ndc(q+.26*v);
 float z=texture2D(reflectedZ,p).x;
 vec3 h=pointAt(p,fromMirror,z)-waterPoint;
 float l=clamp(dot(h,d),0.,80.);
 if(z>=.99999)l=80.;
 vec2 t=ndc(q+l*v);
 vec3 ground=texture2D(reflected,t).rgb;
 return mix(skyColor(d),ground,bound(t)*mirrorOK);
}
vec3 transmittedColor(vec3 d,float shadow){
 vec4 a=toView*vec4(waterPoint,1.);
 vec4 b=toView*vec4(d,0.);
 float lengthToBed=max(.0001,(seabed+waterPoint.y)/max(.02,-d.y));
 // Use the first view-space thickness, then reproject along the refracted ray.
 // An above-surface foreground pixel is never blended into a submerged ray.
 vec2 orig=ndc(a);
 float d0=texture2D(throughZ,orig).x;
 vec3 x=pointAt(orig,fromView,d0);
 float depth=clamp(dot(x-waterPoint,d),.0001,lengthToBed);
 vec2 t=ndc(a+min(depth,.22)*b);
 float z=texture2D(throughZ,t).x;
 vec3 h=pointAt(t,fromView,z)-waterPoint;
 float lake=bound(t)*step(.0001,dot(h,d))*step(h.y,.001)*step(z,.99999);
 float s=clamp(dot(h,d),.0001,lengthToBed);
 t=ndc(a+b*s);
 vec3 p=pointAt(t,fromView,texture2D(throughZ,t).x)-waterPoint;
 float valid=lake*bound(t)*step(p.y,.001)*step(.0001,dot(p,d));
 float path=mix(lengthToBed,clamp(dot(p,d),.0001,lengthToBed),valid);
 // First-order in-scattering model. Effective coefficients include suspended solids.
 vec3 extinction=vec3(1.42,.72,.59);
 vec3 light=vec3(.18,.21,.18);
 light=mix(light,texture2D(through,t).rgb,valid);
 float down=max(.0001,-d.y*path);
 vec3 transmission=exp(-extinction*(path+1.06*down));
 vec3 scatter=vec3(.008,.095,.123)*(.52+.48*shadow);
 return light*transmission+scatter*(1.-exp(-extinction*path));
}
float fleck(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float froth(vec2 p){
 vec2 i=floor(p),a=fract(p);
 a=a*a*(3.-2.*a);
 return mix(mix(fleck(i),fleck(i+vec2(1.,0.)),a.x),
            mix(fleck(i+vec2(0.,1.)),fleck(i+vec2(1.)),a.x),a.y);
}
float fresnel(float c){
 float ct=sqrt(max(0.,1.-(1.-c*c)/(waterIndex*waterIndex)));
 float a=(c-waterIndex*ct)/(c+waterIndex*ct);
 float b=(waterIndex*c-ct)/(waterIndex*c+ct);
 return .5*(a*a+b*b);
}
void main(){
 vec3 V=normalize(cameraPosition-waterPoint);
 vec3 N=normalize(outward);
 vec2 slope=-N.xz/max(.15,N.y);
 vec2 uvWake=(waterPoint.xz-patchOrigin.xy)*patchOrigin.z;
 vec3 jet=texture2D(washSheet,uvWake).rgb*bound(uvWake);
 if(showWake){
  float diagnostic=fleetScale.x!=0.?bubbles*fleetScale.x+fleetScale.y:jet.b;
  float h=clamp(4.*diagnostic,0.,4.);
  vec3 paint=mix(key[0],key[1],min(h,1.));
  paint=mix(paint,key[2],clamp(h-1.,0.,1.));
  paint=mix(paint,key[3],clamp(h-2.,0.,1.));
  paint=mix(paint,key[4],clamp(h-3.,0.,1.));
  gl_FragColor=vec4(paint,1.);
  #include <colorspace_fragment>
  return;
 }
 // Modulate the short-wave slope variance by a fraction of the local
 // turbulent Froude number squared. The surface displacement is unchanged.
 float turbulent=min(.016,jet.r*jet.r*froudeFactor);
 float scaleFine=sqrt(1.+turbulent/.0025);
 vec2 dx=dFdx(waterPoint.xz),dz=dFdy(waterPoint.xz);
 float blur=.00042+(roughWater?.34:1.)*turbulent;
 if(roughWater)for(int i=0;i<${rippleCount};i++){
  vec4 w=waves[i];
  // Integrate a band-limited slope over the pixel. Unresolved
  // variance broadens the sun lobe instead of flickering.
  vec2 v=vec2(dot(w.xy,dx),dot(w.xy,dz));
  float q=exp(-dot(v,v)/24.);
  slope-=scaleFine*w.z*sin(dot(w.xy,waterPoint.xz)+w.w)*w.xy*q;
  blur+=.5*scaleFine*scaleFine*w.z*w.z*dot(w.xy,w.xy)*(1.-q*q);
 }
 N=normalize(vec3(-slope.x,1.,-slope.y));
 float c=clamp(dot(V,N),.001,1.);
 vec3 R=reflect(-V,N);
 vec3 D=refract(-V,N,1./waterIndex);
 float f=fresnel(c);
 float shadow=getShadowMask();
 vec3 diffuse=transmittedColor(D,shadow);
 vec3 radiance=mix(diffuse,reflectedColor(R),f);
 // Directional key, isotropic GGX for the unresolved slope distribution.
 vec3 halfway=normalize(V+sunDir);
 float nl=max(0.,dot(N,sunDir)),nh=max(0.,dot(N,halfway));
 float den=1.-(1.-blur)*nh*nh;
 float distribution=blur/(PI*den*den);
 float geometry=.5/max(.00001,nl*sqrt(c*c*(1.-blur)+blur)+c*sqrt(nl*nl*(1.-blur)+blur));
 float spec=fresnel(clamp(dot(halfway,V),0.,1.))*distribution*geometry*nl;
 radiance+=sunLight*spec*shadow;
 // Subpixel bubble coverage from the sampled aeration field.
 radiance=mix(radiance,vec3(.53,.64,.67)*(.54+.46*shadow),jet.g);
 if(bubbles>.001){
  vec2 uv=waterPoint.xz+waterPoint.y*.38;
  float pixel=max(length(dx),length(dz));
  float fine=1.-smoothstep(.006,.04,pixel);
  float grain=mix(.5,froth(uv*101.),fine);
  float lace=froth(uv*24.+vec2(3.*grain,1.1*grain));
  float density=.19+.51*grain+.55*lace+.60*froth(uv*8.);
  float cover=1.-exp(-1.48*bubbles*density);
  cover*=mix(1.,smoothstep(.10,.82,grain+.34*lace),fine*.68);
  vec3 scatter=vec3(.74,.88,.91)*(.46+.54*shadow)*(.85+.26*grain);
  radiance=mix(radiance,scatter,cover);
 }
 gl_FragColor=vec4(radiance,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 #include <fog_fragment>
}
`
function imagePlane(width:number,height:number){
 return new T.WebGLRenderTarget(width,height,{type:T.HalfFloatType,
  depthTexture:new T.DepthTexture(width,height,T.UnsignedIntType)})
}
export const levelScale=['#00bade','#007aaf','#0c1a31','#f5ae48','#ff514d']
export const wakeScale=['#0c1831','#07548d','#27b3cb','#e5e664','#f0523a']
export class CoastalWater{
 readonly sheet=new SurfaceWash()
 readonly wakeTex=new T.DataTexture(this.sheet.data,washSize,washSize,T.RGBAFormat)
 readonly spec:SurfaceSpec
 readonly view=imagePlane(960,600)
 readonly mat:T.ShaderMaterial
 readonly list:Harmonic[]
 constructor(mesh:Reflector,spec:SurfaceSpec,list:Harmonic[]){
  this.spec=spec
  this.wakeTex.minFilter=this.wakeTex.magFilter=T.LinearFilter
  this.wakeTex.needsUpdate=true
  this.list=list
  const mirror=mesh.getRenderTarget()
  mirror.depthTexture=new T.DepthTexture(mirror.width,mirror.height,T.UnsignedIntType)
  const u={
   ...T.UniformsUtils.clone(T.UniformsLib.lights),
   ...T.UniformsUtils.clone(T.UniformsLib.fog),
   reflected:{value:mirror.texture},reflectedZ:{value:mirror.depthTexture},
   through:{value:this.view.texture},throughZ:{value:this.view.depthTexture},
   washSheet:{value:this.wakeTex},showWake:{value:false},fleetScale:{value:new T.Vector2()},patchOrigin:{value:new T.Vector3(0,0,1/washExtent)},
   key:{value:wakeScale.map(s=>new T.Color(s))},froudeFactor:{value:.04*.25/(spec.g*.076)},
   atmosphere:{value:null as T.Texture|null},
   waves:{value:new Float32Array(4*rippleCount)},
   sunDir:{value:new T.Vector3()},sunLight:{value:new T.Color()},
   toMirror:{value:new T.Matrix4()},fromMirror:{value:new T.Matrix4()},
   toView:{value:new T.Matrix4()},fromView:{value:new T.Matrix4()},
   skyGain:{value:1},skyAngle:{value:0},seabed:{value:spec.depth},waterIndex:{value:indices().index[1]},
   haveSky:{value:false},roughWater:{value:!!list.length},mirrorOK:{value:1}
  }
  const mat=this.mat=new T.ShaderMaterial({uniforms:u,lights:true,fog:true,vertexShader,fragmentShader})
  const reflection=mesh.onBeforeRender.bind(mesh)
  mesh.onBeforeRender=(renderer,scene,camera,geometry,material,group)=>{
   if(material===mat&&u.showWake.value)return
   reflection(renderer,scene,camera,geometry,material,group)
   if(material!==mat)return
   const other=mesh.getReflectionCamera(camera)
   u.toMirror.value.multiplyMatrices(other.projectionMatrix,other.matrixWorldInverse)
   u.fromMirror.value.copy(u.toMirror.value).invert()
   u.toView.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
   u.fromView.value.copy(u.toView.value).invert()
   u.mirrorOK.value=camera.position.y>0?1:0
   // A colour and depth pass in the real camera. Never render the water
   // into itself, never reuse another camera's depth after a lens sample.
   const dest=renderer.getRenderTarget(),auto=renderer.shadowMap.autoUpdate
   const xr=renderer.xr.enabled,face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
   try{
    mesh.visible=false;renderer.shadowMap.autoUpdate=false;renderer.xr.enabled=false
    renderer.setRenderTarget(this.view);renderer.render(scene,camera)
   }finally{
    renderer.setRenderTarget(dest,face,mip);renderer.xr.enabled=xr
    renderer.shadowMap.autoUpdate=auto;mesh.visible=true
   }
  }
 }
 update(frame:Float32Array,center:V,deep:boolean){
  const level=deep?washSlice:0
  this.sheet.fill(frame,center,this.spec,level)
  this.sheet.display(deep)
  this.wakeTex.needsUpdate=true
  this.mat.uniforms.patchOrigin.value.set(this.sheet.x0,this.sheet.z0,1/washExtent)
 }
 expose(day:Daylight,time:number){
  const u=this.mat.uniforms
  u.atmosphere.value=day.map?.dome??null;u.haveSky.value=!!day.map
  u.sunDir.value.copy(day.sun);u.sunLight.value.copy(day.color)
  u.skyAngle.value=day.yaw;u.skyGain.value=day.gain
  for(const [i,w] of this.list.entries())
   u.waves.value.set([w.kx,w.kz,w.amp,w.phase-w.frequency*time],4*i)
 }
 dispose(){this.wakeTex.dispose();this.view.dispose();this.mat.dispose()}
}
