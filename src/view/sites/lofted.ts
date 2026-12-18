import * as T from 'three'
import {opticalArea,parcelStride} from '../../vehicle/saltation.ts'
import type {Daylight} from '../sky-light.ts'

const palette=['#3079ff','#35ded7','#c5f974','#ffab49','#ff4a62']
export const loftLegend={label:'悬空颗粒速率',unit:'m/s',lo:0,hi:6,colors:palette}
const vs=`
attribute vec4 packet;
attribute vec4 cloud;
uniform vec2 viewport;
uniform bool inspect;
varying vec2 q;
varying vec4 aux;
varying float height;
void main(){
 vec4 eye=modelViewMatrix*vec4(packet.xyz,1.);
 vec2 r=position.xy;
 if(inspect){
  gl_Position=projectionMatrix*eye;
  gl_Position.xy+=7.*r*gl_Position.w/viewport;
  q=r;
  height=1.;
 }else{
  q=r*3.;
  eye.xy+=packet.w*q;
  gl_Position=projectionMatrix*eye;
  height=cloud.y+packet.w*dot(q,viewMatrix[1].xy);
 }
 aux=cloud;
}`
const fs=`
uniform vec3 scatter;
uniform vec3 lut[5];
uniform bool inspect;
varying vec2 q;
varying vec4 aux;
varying float height;
void main(){
 float r2=dot(q,q);
 if(inspect){
  if(r2>1.)discard;
  float f=clamp(aux.z,0.,1.)*4.;
  int i=min(3,int(f));
  gl_FragColor=vec4(mix(lut[i],lut[i+1],f-float(i)),1.-smoothstep(.56,1.,r2));
 }else{
  if(r2>9.||height<0.)discard;
  float depth=aux.x*exp(-.5*r2);
  gl_FragColor=vec4(scatter,1.-exp(-depth));
  #include <tonemapping_fragment>
 }
 #include <colorspace_fragment>
}`

function buffers(capacity:number){
 const g=new T.InstancedBufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
 g.setIndex([0,1,2,0,2,3])
 const attribute=()=>new T.InstancedBufferAttribute(new Float32Array(4*capacity),4).setUsage(T.DynamicDrawUsage)
 g.setAttribute('packet',attribute());g.setAttribute('cloud',attribute());g.instanceCount=0
 return g
}
/** Projected Gaussian column of known mass and optical depth. All
 * contributing packets share the same single-scattered light estimate
 * so Beer transmittances compose without a camera-dependent draw order. */
export class Lofted{
 private source?:Float32Array
 private capacity=512
 private scatter=new T.Color()
 private size=new T.Vector2()
 private inspect={value:false}
 private g=buffers(this.capacity)
 private mat=new T.ShaderMaterial({
  vertexShader:vs,fragmentShader:fs,transparent:true,depthWrite:false,
  uniforms:{scatter:{value:this.scatter},inspect:this.inspect,viewport:{value:this.size},lut:{value:palette.map(c=>new T.Color(c))}}
 })
 readonly mesh=new T.Mesh(this.g,this.mat)
 constructor(parent:T.Group){
  this.mesh.name='悬空砂粒 · 单程输运'
  this.mesh.raycast=()=>{}
  this.mesh.frustumCulled=false;this.mesh.visible=false
  this.mesh.userData.guide=true
  parent.add(this.mesh)
 }
 present(data:Float32Array|undefined,inspect:boolean,day:Daylight,w:number,h:number){
  this.mesh.visible=!!data?.length
  if(!data?.length)return
  this.inspect.value=inspect;this.size.set(w,h)
  this.mat.depthWrite=inspect
  // Isotropic single scattering. Upper hemisphere diffuse irradiance,
  // a Lambertian bounce from the bed, and the directional source.
  const sky=(day.map?.mean??.36)*day.gain
  this.scatter.copy(day.color).multiplyScalar((1+2*.32*day.sun.y)/(4*Math.PI))
  this.scatter.addScalar(sky*.66).multiply(new T.Color(.71,.49,.28))
  if(this.source===data)return
  this.source=data
  const n=data.length/parcelStride
  if(n>this.capacity){
   while(this.capacity<n)this.capacity*=2
   this.g.dispose();this.mesh.geometry=this.g=buffers(this.capacity)
  }
  const p=this.g.getAttribute('packet'),c=this.g.getAttribute('cloud')
  for(let i=0,j=0;i<n;i++,j+=parcelStride){
   const s=data[j+9],speed=Math.hypot(data[j+3],data[j+4],data[j+5])
   const tau=opticalArea(data[j+6],data[j+7])/(2*Math.PI*s*s)
   p.setXYZW(i,data[j],data[j+1],data[j+2],s)
   c.setXYZW(i,tau,data[j+12],speed/loftLegend.hi,0)
  }
  this.g.instanceCount=n;p.needsUpdate=c.needsUpdate=true
 }
 probe(pointer:T.Vector2,camera:T.PerspectiveCamera,limit:number){
  const a=this.source
  if(!this.mesh.visible||!a||!this.inspect.value)return
  let best=limit,found=-1
  const v=new T.Vector3()
  for(let i=0;i<a.length;i+=parcelStride){
   v.fromArray(a,i)
   const z=v.distanceTo(camera.position)
   if(z>=best)continue
   v.project(camera)
   if(Math.abs(v.z)>1)continue
   const dist=Math.hypot((v.x-pointer.x)*this.size.x,(v.y-pointer.y)*this.size.y)/2
   if(dist<=5){best=z;found=i}
  }
  const k=found
  if(k>=0)return {id:a[k+11],wheel:a[k+10],speed:Math.hypot(a[k+3],a[k+4],a[k+5]),mass:a[k+6],diameter:a[k+7],age:a[k+8],above:a[k+12]}
 }
}
