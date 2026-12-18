import * as T from 'three'

const fullscreen=`
 varying vec2 st;
 void main(){
  st=uv;
  gl_Position=vec4(position.xy,0.,1.);
 }`

// Reconstruct eye-space geometry even for a shifted perspective projection.
// Prefer the closer depth neighbour on each side of a silhouette. No previous
// state or colour buffer enters the horizon estimate.
export function integratePass(){
 return new T.ShaderMaterial({
  depthWrite:false,depthTest:false,toneMapped:false,blending:T.NoBlending,
  uniforms:{
   image:{value:null},previous:{value:null},depth:{value:null},
   extent:{value:new T.Vector2()},scaleOffset:{value:new T.Vector4()},
   clip:{value:new T.Vector2()},sampleIndex:{value:0},radius:{value:0},amount:{value:1}
  },
  vertexShader:fullscreen,
  fragmentShader:`
   varying vec2 st;
   uniform sampler2D image,previous,depth;
   uniform vec2 extent,clip;
   uniform vec4 scaleOffset;
   uniform float sampleIndex,radius,amount;

   // z is positive distance along the optical axis.
   vec3 backproject(vec2 xy){
    float d=texture2D(depth,xy).r;
    float z=clip.x/(1.-d*(1.-clip.x/clip.y));
    return vec3((xy*2.-1.+scaleOffset.zw)*scaleOffset.xy,-1.)*z;
   }
   vec3 diff(vec2 unitOffset,vec3 p){
    vec3 a=backproject(st+unitOffset)-p,b=p-backproject(st-unitOffset);
    return dot(a,a)<dot(b,b)?a:b;
   }
   float localVisibility(){
    vec3 p=backproject(st);
    if(-p.z>.99*clip.y)return 1.;
    vec2 pixel=1./extent;
    vec3 n=cross(diff(vec2(pixel.x,0.),p),diff(vec2(0.,pixel.y),p));
    n*=inversesqrt(max(dot(n,n),1.e-36));
    float units=-2.*scaleOffset.y*p.z*pixel.y;
    float reach=min(112.,radius/units);
    if(reach<2.)return 1.;
    float spin=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+.61803399*sampleIndex);
    float angle=spin*6.2831853;
    vec2 dir=vec2(cos(angle),sin(angle));
    float blocked=0.;
    float rr=radius*radius;
    for(int i=0;i<6;i++){
     float horizon=0.;
     for(int j=0;j<5;j++){
      float t=(float(j)+fract(spin+float(i)*.7548777)+.3)/5.3;
      vec2 xy=st+floor(dir*(1.3+t*t*reach)+.5)*pixel;
      if(any(lessThanEqual(xy,vec2(0.)))||any(greaterThanEqual(xy,vec2(1.))))continue;
      vec3 ray=backproject(xy)-p;
      float r2=dot(ray,ray);
      float weight=max(0.,1.-r2/rr);
      float cosTheta=(dot(n,ray)-.32*units)*inversesqrt(max(r2,1.e-24));
      horizon=max(horizon,(cosTheta-.065)*weight);
     }
     blocked+=horizon;
     dir=mat2(.5,.8660254,-.8660254,.5)*dir;
    }
    return max(.11,exp(-amount*blocked*.41));
   }

   void main(){
    vec3 rgb=texture2D(image,st).rgb;
    if(amount>0.)rgb*=localVisibility();
    if(sampleIndex>0.)rgb=mix(texture2D(previous,st).rgb,rgb,1./(sampleIndex+1.));
    gl_FragColor=vec4(rgb,1.);
   }`})
}

export function displayPass(){
 return new T.ShaderMaterial({
  depthWrite:false,depthTest:false,toneMapped:true,blending:T.NoBlending,
  uniforms:{radiance:{value:null}},
  vertexShader:fullscreen,
  fragmentShader:`
   varying vec2 st;
   uniform sampler2D radiance;
   void main(){
    gl_FragColor=vec4(texture2D(radiance,st).rgb,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`})
}
