struct InputRay { point:vec3f, pad:f32, dir:vec3f, reserved:f32 }
struct LightPath {
 lengths:vec3f, end:f32, pos:vec3f, count:f32,
 direction:vec3f, critical:f32, power:vec3f, code:u32,
}
@group(1) @binding(0) var<storage,read> rays:array<InputRay>;
@group(1) @binding(1) var<storage,read_write> paths:array<LightPath>;

fn primary(r:Ray)->LightPath{
 var ray=r;
 var beam=vec3f(1);
 var state=AIR;
 var lengths=vec3f(0);
 var critical=0u;
 var count=0u;
 var code=0u;
 var entrance=0u;
 var reason=3.;
 var skip=vec2u(NO_HIT);
 for(var j=0u;j<MAX_PATH;j++){
  let h=traceExcept(ray,scene.span*5e-8,INF_T,skip);
  if(h.face==NO_HIT){reason=select(4.,0.,state==AIR);break;}
  count++;
  if(count==2u){entrance=h.tag;}
  code=13u*code+h.tag;
  skip=vec2(h.face,h.instance);
  ray.o=dielectricPoint(h);
  lengths[state]+=h.t;
  if(state==WATER){beam*=exp(-h.t*scene.absorption);}
  if(h.tag==BED||h.tag==SOLID){reason=select(1.,2.,h.tag==BED);break;}
  let next=adjacent(h.tag,state);
  if(next==NO_HIT){reason=4.;break;}
  let bend=refracted(ray.d,opposedTo(h,ray.d),ior(state)/ior(next));
  ray.d=bend.direction;
  if(bend.internal){critical++;code+=5u;}
  else{beam*=1.-bend.reflectance;state=next;}
 }
 return LightPath(lengths,reason,ray.o,f32(count+4096u*entrance),ray.d,f32(critical),beam,code);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u){
 if(gid.x<arrayLength(&rays)){
  let input=rays[gid.x];
  paths[gid.x]=primary(Ray(input.point,normalize(input.dir)));
 }
}
