// All distances are metres. RGB values are linear until export/display.
// A rectangular emitter lives on a plane at unit distance on a far dome.
const PI=3.141592653589793;
struct Panel { direction:vec3f, chance:f32, right:vec3f, w:f32, up:vec3f, h:f32, luminance:vec3f, unused:f32 }
struct Picture {
 width:u32,height:u32,start:u32,count:u32,
 iteration:u32,bounces:u32,seed:u32,lights:u32,
 eye:vec3f,aperture:f32,forward:vec3f,focus:f32,
 right:vec3f,tanX:f32,up:vec3f,tanY:f32,
 shift:vec2f, mode:u32, segments:u32,
 zenith:vec4f,horizon:vec4f,nadir:vec4f,
 panel:array<Panel,3>,series:array<vec4f,4>,
 shore:vec4f,anchor:vec2f,bedSize:f32,bottom:f32,
 still:f32,substrate:u32,ocean:u32,initial:u32,
}
struct Film {
 color:vec3f,rough:f32, emission:vec3f,metal:f32,
 opacity:f32,cut:f32,index:f32,thin:f32,
 coat:f32,coatRough:f32,anisotropy:f32,grain:f32,
 tx:vec3f,layer:f32,ty:vec3f,bits:f32
}
struct Pixel { even:vec4f,odd:vec4f }
@group(1) @binding(0) var<uniform> picture:Picture;
@group(1) @binding(1) var<storage,read> films:array<Film>;
@group(1) @binding(2) var bilinear:sampler;
@group(1) @binding(3) var labels:texture_2d_array<f32>;
@group(1) @binding(4) var<storage,read_write> image:array<Pixel>;
@group(1) @binding(5) var<storage,read_write> metrics:array<atomic<u32>>;

struct Warning {
 origin:vec3f,iteration:u32, direction:vec3f,pixel:u32,
 hit:vec3f,medium:u32, prior:vec4u, current:vec4u,
}
struct Auxiliary {
 warnings:array<Warning,128>,
 queued:array<u32>,
}
@group(1) @binding(6) var<storage,read_write> aux:Auxiliary;
var<private> pixel:u32;
var<private> rotation:u32;
fn label(face:u32,instance:u32)->vec4u{
 if(face==NO_HIT){return vec4u(NO_HIT);}
 return vec4u(face,instance,faces[face].w,objects[instance].material);
}
fn recordRay(id:u32,ray:Ray,h:Hit,prior:vec2u,medium:u32){
 if(id>=128u){return;}
 let point=select(ray.o+h.t*ray.d,ray.o,h.face==NO_HIT);
 aux.warnings[id]=Warning(ray.o,picture.iteration,ray.d,pixel,point,medium,
  label(prior.x,prior.y),label(h.face,h.instance));
}
var<private> dimension:u32;
fn hashed(x:u32)->u32{
 var v=x;
 v=(v^(v>>16u))*0x7feb352du;
 v=(v^(v>>15u))*0x846ca68bu;
 return v^(v>>16u);
}
fn failedRay(ray:Ray,h:Hit,prior:vec2u,medium:u32){
 if(picture.mode==2u){return;}
 recordRay(atomicAdd(&metrics[13],1u),ray,h,prior,medium);
}
fn beginPixel(k:u32){
 pixel=k;
 rotation=hashed(k^(picture.seed+0x9e3779b9u*(picture.iteration&1u)));
 dimension=0u;
}
fn random()->f32{
 let j=dimension;
 dimension++;
 let offset=rotation+0x9e3779b9u*j;
 if(j<16u){
  let base=picture.series[j>>2u][j&3u];
  return fract(base+f32(hashed(offset)>>8u)*(1./16777216.));
 }
 return f32(hashed(offset^hashed(picture.iteration))>>8u)*(1./16777216.);
}
fn random2()->vec2f{
 let a=random();
 return vec2(a,random());
}
fn circle(r:vec2f)->vec2f{
 let t=2.*PI*r.y;
 return sqrt(r.x)*vec2(cos(t),sin(t));
}
fn cameraRay(p:vec2u)->Ray{
 let uv=(vec2f(p)+random2())/vec2f(f32(picture.width),f32(picture.height));
 let screen=vec2(2.*uv.x-1.,1.-2.*uv.y)+picture.shift;
 let d=picture.forward+picture.right*(screen.x*picture.tanX)+picture.up*(screen.y*picture.tanY);
 let a=circle(random2())*picture.aperture;
 let pupil=picture.right*a.x+picture.up*a.y;
 return Ray(picture.eye+pupil,normalize(d*picture.focus-pupil));
}
fn dome(n:vec3f)->vec3f{
 return mix(picture.horizon.xyz,select(picture.nadir.xyz,picture.zenith.xyz,n.y>0.),sqrt(abs(n.y)));
}
fn mis(a:f32,b:f32)->f32{
 return a*a/max(1.e-30,a*a+b*b);
}
// Evaluate the sum (panels can overlap) and the matching mixture pdf.
fn boxes(d:vec3f)->vec4f{
 var rgb=vec3f(0.);
 var pdf=0.;
 for(var i=0u;i<picture.lights;i++){
  let b=picture.panel[i];
  let z=dot(d,b.direction);
  if(z<=0.||abs(dot(d,b.right))>b.w*z||abs(dot(d,b.up))>b.h*z){continue;}
  rgb+=b.luminance;
  pdf+=b.chance/(4.*b.w*b.h*z*z*z);
 }
 return vec4(rgb,pdf);
}
fn panelSample()->vec3f{
 let r=random();
 var i=0u;
 var sum=picture.panel[0].chance;
 while(i+1u<picture.lights&&sum<=r){
  i++;
  sum+=picture.panel[i].chance;
 }
 let b=picture.panel[i];
 let uv=2.*random2()-1.;
 return normalize(b.direction+b.right*(uv.x*b.w)+b.up*(uv.y*b.h));
}

struct AtPoint { film:Film, baseColor:vec4f, localNormal:vec3f, localP:vec3f }
fn tinted(m:Film,coord:vec2f)->vec4f{
 let flags=u32(m.bits);
 var base=vec4(m.color,m.opacity);
 if(m.layer>=0.){
  let z=vec3(coord,1.);
  var uv=vec2(dot(z,m.tx),dot(z,m.ty));
  if((flags&4u)!=0u){uv.y=1.-uv.y;}
  let halfTexel=.5/f32(textureDimensions(labels).x);
  uv=select(uv,clamp(uv,vec2f(halfTexel),vec2f(1.-halfTexel)),vec2((flags&8u)!=0u,(flags&16u)!=0u));
  let tex=textureSampleLevel(labels,bilinear,uv,i32(m.layer),0.);
  base*=vec4(tex.rgb,select(tex.a,1.,(flags&32u)!=0u));
 }
 return base;
}
fn pigment(h:Hit)->AtPoint{
 let idx=faces[h.face];
 let m=films[objects[h.instance].material];
 let a=vertices[idx.x];
 let b=vertices[idx.y];
 let c=vertices[idx.z];
 let q=h.bary;
 let flags=u32(m.bits);
 var base=tinted(m,a.uv*q.x+b.uv*q.y+c.uv*q.z);
 if((flags&1u)!=0u){
  base*=unpack4x8unorm(a.color)*q.x+unpack4x8unorm(b.color)*q.y+unpack4x8unorm(c.color)*q.z;
 }
 var n=vec3f(0);
 if((flags&2u)==0u&&a.flags!=0u){
  n=decoded(a.normal)*q.x+decoded(b.normal)*q.y+decoded(c.normal)*q.z;
 }
 return AtPoint(m,base,n,a.pos*q.x+b.pos*q.y+c.pos*q.z);
}
fn decoded(k:u32)->vec3f{
 let u=unpack2x16snorm(k);
 let z=1.-abs(u.x)-abs(u.y);
 let t=max(-z,0.);
 return normalize(vec3(u+select(vec2f(t),vec2f(-t),u>=vec2f(0)),z));
}
// Map tangent vectors by the inverse of the world-to-object linear map.
fn worldAxis(obj:Instance,v:vec3f)->vec3f{
 let a=cross(obj.y.xyz,obj.z.xyz);
 let b=cross(obj.z.xyz,obj.x.xyz);
 let c=cross(obj.x.xyz,obj.y.xyz);
 return (a*v.x+b*v.y+c*v.z)*sign(dot(a,obj.x.xyz));
}
fn shadingFrame(h:Hit,pt:AtPoint,ng:vec3f,wo:vec3f)->mat3x3f{
 var n=ng;
 if(dot(pt.localNormal,pt.localNormal)>1.e-12){
  let s=worldNormal(h.instance,pt.localNormal);
  let o=select(s,-s,dot(ng,s)<0.);
  if(dot(o,wo)>1.e-4){n=o;}
 }
 var t=cross(select(vec3f(0,0,1),vec3f(1,0,0),abs(n.z)>.8),n);
 if(pt.film.grain>0.){
  let ln=pt.localNormal;
  var axis=select(vec3f(0,0,1),vec3f(1,0,0),abs(ln.z)>.8);
  if(pt.film.grain==2.){
   axis=select(vec3f(0,1,0),vec3f(pt.localP.x,0,pt.localP.z),abs(ln.y)>.72);
  }
  let m=worldAxis(objects[h.instance],axis);
  let dir=m-n*dot(n,m);
  if(dot(dir,dir)>1.e-18){t=dir;}
 }
 t=normalize(t);
 return mat3x3f(t,cross(n,t),n);
}
