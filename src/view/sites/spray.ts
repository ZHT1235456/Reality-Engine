import * as T from 'three'
import {dropStride,decodeVelocity,type SurfFrame} from '../../hydro/coast.ts'
import type {Reef} from '../../missions/passage.ts'

/** Samples come from the physics worker. Drawing a frame does not advance
 * particles, and seeking backwards cannot retain drops from the future. */
export function spray(root:T.Object3D,reefs:Reef[]){
 const count=8192*reefs.length
 const positions=new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage)
 const velocity=new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage)
 const diameter=new T.BufferAttribute(new Float32Array(count),1).setUsage(T.DynamicDrawUsage)
 const geo=new T.BufferGeometry()
 geo.setAttribute('velocity',velocity)
 geo.setAttribute('position',positions);geo.setAttribute('diameter',diameter)
 geo.setDrawRange(0,0)
 const height={value:720}
 const mat=new T.ShaderMaterial({
  uniforms:{height},transparent:true,depthWrite:false,depthTest:true,
  vertexShader:`
   attribute float diameter;
   attribute vec3 velocity;
   uniform float height;
   varying float coverage;
   varying vec2 smear;
   varying float radius;
   void main(){
    vec4 r=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*r;
    float depth=max(.001,-r.z);
    float pixel=.5*height*projectionMatrix[1][1]/depth;
    float projected=pixel*diameter;
    float width=clamp(1.4*projected,1.6,16.);
    // Project physical velocity over a centred 1/240 s exposure.
    vec3 v=mat3(modelViewMatrix)*velocity;
    vec2 streak=pixel*(v.xy+r.xy*v.z/depth)/240.;
    float len=length(streak);
    float size=min(36.,len+width);
    gl_PointSize=size;
    radius=width/size;
    smear=streak/max(.001,len)*(1.-radius);
    coverage=clamp(2.7*projected*projected/(width*(width+1.27*len)),0.,1.);
   }
  `,
  fragmentShader:`
   varying float coverage;
   varying vec2 smear;
   varying float radius;
   void main(){
    vec2 uv=2.*gl_PointCoord-1.;
    uv.y=-uv.y;
    float along=clamp(dot(uv,smear)/max(1e-6,dot(smear,smear)),-1.,1.);
    uv=(uv-along*smear)/radius;
    float r=dot(uv,uv);
    if(r>1.)discard;
    float glint=max(0.,1.-3.2*length(uv+vec2(.26,.3)));
    vec3 color=mix(vec3(.28,.48,.59),vec3(2.1,2.8,3.2),.18+.71*glint+.11*r);
    gl_FragColor=vec4(color,coverage*(1.-smoothstep(.1,1.,r)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }
  `
 })
 const points=new T.Points(geo,mat),size=new T.Vector2()
 points.name='破浪飞溅 · 拉格朗日水滴包'
 points.renderOrder=5;points.frustumCulled=false
 points.raycast=()=>{}
 points.onBeforeRender=renderer=>{
  height.value=renderer.getRenderTarget()?.height??renderer.getDrawingBufferSize(size).y
 }
 root.add(points)
 let last:SurfFrame[]|undefined
 return (frames?:SurfFrame[])=>{
  if(frames===last)return
  last=frames
  const v=[0,0,0]
  let used=0
  for(const {id,drops} of frames??[]){
   if(used+drops.length/dropStride>count)throw Error('Spray frame exceeds graphics buffers')
   const reef=reefs[id]
   for(let i=0;i<drops.length;i+=dropStride){
    positions.setXYZ(used,reef.x+drops[i]*.001,drops[i+1]*.001,reef.z+drops[i+2]*.001)
    decodeVelocity(drops[i+4],v)
    velocity.setXYZ(used,v[0],v[1],v[2])
    diameter.setX(used++,drops[i+3]*.00001)
   }
  }
  geo.setDrawRange(0,used)
  velocity.clearUpdateRanges();positions.clearUpdateRanges();diameter.clearUpdateRanges()
  if(used){
   velocity.addUpdateRange(0,3*used);positions.addUpdateRange(0,3*used);diameter.addUpdateRange(0,used)
   velocity.needsUpdate=positions.needsUpdate=diameter.needsUpdate=true
  }
 }
}
