import * as T from 'three'

export type Atlas={x:number;z:number;length:number;width:number;height:number;pixels:number}

/** Orthographic projection sheared along the measured sun. Rectangular
 * sites use all of the texture, even with oblique solar azimuth. Any two
 * points separated by t*sun land at identical UVs. Depth increases down. */
export function sunProject(a:Atlas,sun:T.Vector3){
 if(!(sun.y>0&&a.height>0&&a.length>0&&a.width>0))throw Error('日光投影超出范围')
 const h=a.height,dx=sun.x/sun.y,dz=sun.z/sun.y
 const c=new T.OrthographicCamera(-a.length/2,a.length/2,a.width/2,-a.width/2,.01,2*h)
 c.position.set(a.x+dx*h,h,a.z+dz*h)
 c.up.set(0,0,-1);c.lookAt(c.position.x,0,c.position.z);c.updateMatrixWorld()
 const m=c.projectionMatrix
 m.elements[8]=-2*dx/a.length
 m.elements[9]=2*dz/a.width
 c.projectionMatrixInverse.copy(m).invert()
 const uv=new T.Matrix4().set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1).multiply(m).multiply(c.matrixWorldInverse)
 return {c,uv}
}

/** Render immobile obstacles once, separately from the moving camera's
 * high resolution shadow. The lesser visibility wins, so two occluders
 * do not darken the ground twice. No change to IBL, path tracing or contact. */
export class SiteShade{
 atlas:Atlas
 private sun=new T.Vector3()
 private target:T.WebGLRenderTarget
 private depth=new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false,blending:T.NoBlending})
 private m=new T.Matrix4()
 private active={value:false}
 private scene=new T.Scene()
 constructor(atlas:Atlas){
  this.atlas=atlas
  const w=atlas.pixels,h=Math.ceil(w*atlas.width/atlas.length)
  const depthTexture=new T.DepthTexture(w,h,T.UnsignedIntType)
  depthTexture.compareFunction=T.LessEqualCompare
  depthTexture.minFilter=depthTexture.magFilter=T.LinearFilter
  this.target=new T.WebGLRenderTarget(w,h,{depthTexture,depthBuffer:true,format:T.RedFormat})
  this.scene.overrideMaterial=this.depth
 }
 /** Only ordinary, non-instanced ground receivers. */
 receive(mat:T.MeshStandardMaterial){
  const original=mat.onBeforeCompile.bind(mat),prior=mat.customProgramCacheKey()
  const code=T.ShaderChunk.lights_fragment_begin.replace(
   /(directLight\.color \*= )(.+getShadow\( directionalShadowMap.+);/,
   '$1min( siteVisibility(), $2 );')
  if(!code.includes('siteVisibility()'))throw Error('场地阴影与当前光照着色器不兼容')
  mat.customProgramCacheKey=()=>prior+'/siteShadow1'
  mat.onBeforeCompile=(s,r)=>{
   original(s,r)
   s.uniforms.uSiteDepth={value:this.target.depthTexture}
   s.uniforms.uSiteActive=this.active
   s.uniforms.uSiteLight={value:this.m}
   s.vertexShader='varying vec3 vSite; uniform mat4 uSiteLight;\n'+s.vertexShader.replace(
    '#include <project_vertex>','#include <project_vertex>\n vSite = (uSiteLight * modelMatrix * vec4(transformed,1.)).xyz;')
   s.fragmentShader=[
    'varying vec3 vSite;',
    'uniform highp sampler2DShadow uSiteDepth;',
    'uniform bool uSiteActive;',
    'float siteVisibility(){',
    ' if(!uSiteActive || any(lessThan(vSite,vec3(0.))) || any(greaterThan(vSite,vec3(1.))))return 1.;',
    ' return texture(uSiteDepth, vSite-vec3(0.,0.,.00003));',
    '}',
    s.fragmentShader.replace('#include <lights_fragment_begin>',code)
   ].join('\n')
  }
 }
 invalidate(){this.sun.set(0,0,0);this.active.value=false}
 update(renderer:T.WebGLRenderer,objects:T.Group,sun:T.Vector3,show:boolean){
  this.active.value=show&&objects.visible&&sun.y>.08
  if(!this.active.value||sun.equals(this.sun))return
  const last=renderer.getRenderTarget(),enabled=renderer.shadowMap.enabled
  const {c,uv}=sunProject(this.atlas,sun)
  const owner=objects.parent
  try{
   this.scene.add(objects)
   renderer.shadowMap.enabled=false
   renderer.setRenderTarget(this.target)
   renderer.clear()
   renderer.render(this.scene,c)
   this.m.copy(uv);this.sun.copy(sun)
  }finally{
   this.scene.remove(objects);owner?.add(objects)
   renderer.setRenderTarget(last)
   renderer.shadowMap.enabled=enabled
  }
 }
 dispose(){this.target.dispose();this.depth.dispose()}
}
