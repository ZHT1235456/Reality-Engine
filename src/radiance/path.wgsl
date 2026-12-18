// The direct estimator samples only the bright panels. The continuous sky
// is sampled solely by the BSDF. Treat caustic chains as delta paths, so
// direct-light MIS cannot suppress an indirect specular transmission.
fn absent(pt:AtPoint)->bool{
 if(pt.film.thin>0.){return false;}
 if(pt.film.cut>0.){return pt.baseColor.w<pt.film.cut;}
 if(pt.baseColor.w>=1.){return false;}
 return random()>=pt.baseColor.w;
}

fn visible(ray:Ray,prev:vec2u)->bool{
 var originRay=ray;
 var skip=prev;
 let eps=scene.span*3.e-7;
 for(var i=0u;i<12u;i++){
  let h=traceExcept(originRay,eps,INF_T,skip);
  if(h.face==NO_HIT){return true;}
  if(h.tag!=SOLID){return false;}
  let m=films[objects[h.instance].material];
  if(m.cut==0.&&m.opacity>=1.&&(m.layer<0.||(u32(m.bits)&32u)!=0u)){return false;}
  if(!absent(pigment(h))){return false;}
  originRay.o+=h.t*ray.d;
  skip=vec2(h.face,h.instance);
 }
 return false;
}

fn lightPath(primary:Ray)->vec4f{
 var L=vec3f(0.);
 var weight=vec3f(1.);
 var ray=primary;
 var medium=AIR;
 var skip=vec2u(NO_HIT);
 var previous=Hit(0.,NO_HIT,0u,0u,vec3f(0.));
 var pdf=0.;
 var hits=0u;
 var zeroChord=0u;
 var bonded=0u;
 var shadows=0u;
 var rough=0u;
 var interfaces=0u;
 var internal=0u;
 var cause=3u;
 // First pass queues long paths by pixel index. Retry using the same
 // deterministic sequence with only the path cap changed. No double writes.
 let split=picture.segments>64u&&picture.mode==0u;
 let cap=select(picture.segments,64u,split);
 for(var step=0u;step<cap;step++){
  let h=query(ray,scene.span*5.e-8,INF_T,skip,medium,previous);
  if(picture.mode==2u){recordRay(step,ray,h,skip,medium);}
  if(h.face==NO_HIT){
   if(medium!=AIR){failedRay(ray,h,skip,medium);cause=5u;break;}
   let boxesAt=boxes(ray.d);
   let w=select(1.,mis(pdf,boxesAt.w),pdf>0.);
   L+=weight*(dome(ray.d)+w*boxesAt.rgb);
   cause=0u;
   break;
  }
  hits++;
  if(h.t==0.){zeroChord++;}
  if(objects[h.instance].bonded!=0u){bonded++;}
  previous=h;
  let prior=skip;
  skip=vec2(h.face,h.instance);
  if(medium==WATER){weight*=exp(-h.t*scene.absorption);}
  let ng=opposedTo(h,ray.d);
  if(h.tag!=SOLID&&h.tag!=BED){
   let next=adjacent(h.tag,medium);
   if(next==NO_HIT){failedRay(ray,h,prior,medium);cause=4u;break;}
   interfaces++;
   ray.o=dielectricPoint(h);
   let ratio=ior(medium)/ior(next);
   let bend=refracted(ray.d,ng,ratio);
   if(bend.internal){internal++;}
   if(bend.internal||random()<bend.reflectance){
    ray.d=normalize(reflect(ray.d,ng));
   }else{
    ray.d=bend.direction;
    weight*=ratio*ratio;
    medium=next;
   }
   pdf=0.;
   continue;
  }
  let pt=pigment(h);
  let m=pt.film;
  let color=clamp(pt.baseColor.rgb,vec3f(0.),vec3f(1.));
  if(h.tag==BED){ray.o=dielectricPoint(h);}else{ray.o+=h.t*ray.d;}
  if(absent(pt)){continue;}
  let epsilon=scene.span*5.e-7;
  if(m.thin>0.){
   let bend=refracted(ray.d,ng,ior(medium)/m.index);
   let reflectance=2.*bend.reflectance/(1.+bend.reflectance);
   if(random()<reflectance){
    ray.d=normalize(reflect(ray.d,ng));
    ray.o+=ng*epsilon;
   }else{
    ray.o-=ng*epsilon;
    weight*=mix(vec3f(1),color,m.opacity);
   }
   pdf=0.;
   continue;
  }
  L+=weight*m.emission;
  if(rough>=picture.bounces){cause=7u;break;}
  rough++;
  // Leave bonded pad origins on the actual surface. Its rounded edge
  // can be closer to the window than a normal offset. We already skip
  // the source face explicitly in the next intersection query.
  if(h.tag!=BED&&objects[h.instance].bonded==0u){ray.o+=ng*epsilon;}
  let F=shadingFrame(h,pt,ng,-ray.d);
  let v=transpose(F)*(-ray.d);
  if(v.z<=0.){cause=2u;break;}
  var finish=m;
  finish.index=m.index/ior(medium);
  let material=prepare(finish,color,v);
  if(medium==AIR&&picture.lights>0u){
   let light=panelSample();
   let local=transpose(F)*light;
   if(local.z>0.&&dot(ng,light)>0.){
    let incoming=boxes(light);
    let bs=evaluate(material,v,local);
    if(incoming.w>0.){
     shadows++;
     if(visible(Ray(ray.o,light),skip)){
      let factor=mis(incoming.w,bs.w)*local.z/incoming.w;
      L+=weight*incoming.rgb*bs.rgb*factor;
     }
    }
   }
  }
  let l=scatter(material,v);
  ray.d=normalize(F*l);
  if(l.z<=0.||dot(ray.d,ng)<=0.){cause=2u;break;}
  let bs=evaluate(material,v,l);
  if(bs.w<=0.){cause=2u;break;}
  weight*=bs.rgb*(l.z/bs.w);
  pdf=select(0.,bs.w,medium==AIR);
  if(rough>=3u){
   let w=weight*ior(medium)*ior(medium);
   let survive=clamp(max(w.x,max(w.y,w.z)),.06,.95);
   if(random()>=survive){cause=1u;break;}
   weight/=survive;
  }
 }
 // Keep all terminations measurable. Invalid paths are never silently
 // counted as successful rays or used as a denoising mask.
 if(!all(L>=vec3f(0.))||!all(L<vec3f(1.e25))){cause=6u;L=vec3f(0);}
 if(picture.mode==2u){return vec4f(0);}
 if(cause==3u&&split){
  let i=atomicAdd(&metrics[14],1u);
  aux.queued[i]=pixel;
  atomicAdd(&metrics[16],1u);
  if((i&63u)==0u){atomicAdd(&metrics[15],1u);}
  return vec4f(0);
 }
 atomicAdd(&metrics[cause],1u);
 atomicAdd(&metrics[8],hits);
 atomicAdd(&metrics[9],shadows);
 atomicAdd(&metrics[10],rough);
 atomicAdd(&metrics[11],interfaces);
 atomicAdd(&metrics[12],internal);
 if(hits>=64u){atomicMax(&metrics[17],hits);}
 if(zeroChord>0u){atomicAdd(&metrics[18],zeroChord);}
 if(bonded>0u){atomicAdd(&metrics[19],bonded);}
 return vec4(L,1.);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) tid:vec3u){
 if(tid.x>=picture.count){return;}
 var k=picture.start+tid.x;
 if(picture.mode==1u){
  if(tid.x>=atomicLoad(&metrics[14])){return;}
  k=aux.queued[tid.x];
 }
 if(k>=picture.width*picture.height){return;}
 beginPixel(k);
 let ray=cameraRay(vec2(k%picture.width,k/picture.width));
 let value=lightPath(ray);
 if(value.w==0.){return;}
 if((picture.iteration&1u)==0u){
  image[k].even+=value;
 }else{
  image[k].odd+=value;
 }
}
