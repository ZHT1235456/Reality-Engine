import * as T from 'three'
import {FullScreenQuad} from 'three/examples/jsm/postprocessing/Pass.js'
import {pathGLSL,type WaterLight} from './water-optics.ts'
import {waterPacket,waterError} from '../diagnostics/water.ts'

/** Opt-in hardware check. Run the display kernel directly on stratified
 * rays and read its unrounded float bits over RGBA8. Never run in playback. */
export function auditWater(r:T.WebGLRenderer,light:WaterLight){
 const {cells}=light
 const {rays,nx,ny,count}=waterPacket(cells)
 const tex=new T.DataTexture(rays,nx,2*ny,T.RGBAFormat,T.FloatType)
 tex.needsUpdate=true
 const mat=new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
  uniforms:{...light.uniforms,rays:{value:tex}},
  vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`
   ${pathGLSL}
   uniform highp sampler2D rays;
   void main(){
    ivec2 i=ivec2(gl_FragCoord.xy);
    vec3 a=texelFetch(rays,i,0).xyz;
    vec3 d=texelFetch(rays,i+ivec2(0,${ny}),0).xyz;
    uint word=floatBitsToUint(liquidPath(a,normalize(d)));
    uvec4 bytes=(uvec4(word)>>uvec4(0u,8u,16u,24u))&uvec4(255u);
    gl_FragColor=vec4(bytes)/255.;
   }`})
 const draw=new FullScreenQuad(mat),rt=new T.WebGLRenderTarget(nx,ny,{depthBuffer:false})
 const pixels=new Uint8Array(4*count),prior=r.getRenderTarget(),before=r.info.autoReset
 try{
  r.info.autoReset=false
  r.setRenderTarget(rt)
  draw.render(r)
  r.readRenderTargetPixels(rt,0,0,nx,ny,pixels)
 }finally{
  r.setRenderTarget(prior);r.info.autoReset=before
  tex.dispose();mat.dispose();rt.dispose();draw.dispose()
 }
 return waterError(cells,pixels)
}
