// SI units. Instance transforms are affine world-to-local maps. The
// local ray direction is deliberately not normalized, so t is in metres.
struct World {
  root:u32, span:f32, water:f32, glass:f32,
  absorption:vec3f, unused:f32,
}
struct Node { lo:vec3f, first:u32, hi:vec3f, count:u32 }
struct Instance {
  x:vec4f, y:vec4f, z:vec4f, root:u32, material:u32, source:u32, bonded:u32,
}
struct Vertex { pos:vec3f, normal:u32, uv:vec2f, color:u32, flags:u32 }
struct Ray { o:vec3f, d:vec3f }
struct Hit { t:f32, face:u32, instance:u32, tag:u32, bary:vec3f }
@group(0) @binding(0) var<uniform> scene:World;
@group(0) @binding(1) var<storage,read> nodes:array<Node>;
@group(0) @binding(2) var<storage,read> objects:array<Instance>;
@group(0) @binding(3) var<storage,read> vertices:array<Vertex>;
@group(0) @binding(4) var<storage,read> faces:array<vec4u>;
const NO_HIT=0xffffffffu;
const INF_T=1.0e16;

fn localVector(obj:Instance,p:vec4f)->vec3f{
 return vec3(dot(obj.x,p),dot(obj.y,p),dot(obj.z,p));
}
fn worldNormal(instance:u32,n:vec3f)->vec3f{
 let a=objects[instance];
 return normalize(n.x*a.x.xyz+n.y*a.y.xyz+n.z*a.z.xyz);
}
fn faceNormal(h:Hit)->vec3f{
 let tri=faces[h.face];
 let a=vertices[tri.x].pos;
 return worldNormal(h.instance,cross(vertices[tri.y].pos-a,vertices[tri.z].pos-a));
}
fn rayInv(d:vec3f)->vec3f{
 return select(vec3f(1e26),1.0/select(vec3f(1),d,abs(d)>vec3f(1e-26)),abs(d)>vec3f(1e-26));
}
fn boxHit(b:Node,o:vec3f,r:vec3f,lo:f32,hi:f32)->bool{
 let u=(b.lo-o)*r;
 let v=(b.hi-o)*r;
 let a=min(u,v);
 let z=max(u,v);
 return max(max(a.x,a.y),max(a.z,lo))<=min(min(z.x,z.y),min(z.z,hi));
}
fn treeEnd(root:u32)->u32{
 let b=nodes[root];
 return select(b.first,root+1u,b.count!=0u);
}
fn query(ray:Ray,tmin:f32,tmax:f32,ignore:vec2u,state:u32,prior:Hit)->Hit{
 // At a dielectric reflection, two neighbouring triangles can be only a
 // few nanometres apart along the new ray. Evaluate differences between
 // nearby vertices before applying the previous barycentric displacement.
 // Tagged glass, water and bed meshes share the same unscaled SI frame.
 let anchored=prior.face!=NO_HIT&&prior.tag!=SOLID;
 var anchor=vec3f(0.);
 var delta=vec3f(0.);
 if(anchored){
  let previous=faces[prior.face];
  // Use the dominant barycentric vertex to keep the residual small
  // close to a corner, preserving positive distances to adjacent faces.
  let q=prior.bary;
  var a=select(0u,1u,q.y>q.x);
  a=select(a,2u,q.z>q[a]);
  let b=(a+1u)%3u;
  let c=(a+2u)%3u;
  anchor=vertices[previous[a]].pos;
  delta=(vertices[previous[b]].pos-anchor)*q[b]+(vertices[previous[c]].pos-anchor)*q[c];
 }
 let inv=rayInv(ray.d);
 let eps=scene.span*4e-7;
 // The air-facing lip of the seat is itself a BED. At an exact rim
 // hit its outgoing ray may enter the vertical pane with zero chord.
 let fromPad=state==AIR&&prior.face!=NO_HIT&&
  (prior.tag==BED||(prior.tag==SOLID&&objects[prior.instance].bonded!=0u));
 // The hull may end at the free surface. After a solid hit a rounded
 // ray origin can be on either side of the contact line. Search the
 // neighbourhood for a correctly oriented, possibly zero length chord.
 let fromBody=prior.face!=NO_HIT&&prior.tag==SOLID&&(state==AIR||state==WATER);
 let near=select(tmin,-eps,state==PLATE||anchored||fromPad||fromBody);
 var hit=Hit(tmax,NO_HIT,0u,0u,vec3f(0));
 let stop=treeEnd(scene.root);
 var i=scene.root;
 while(i<stop){
  let b=nodes[i];
  if(!boxHit(b,ray.o,inv,near,hit.t+eps)){
   i=select(b.first,i+1u,b.count!=0u);
   continue;
  }
  i++;
  for(var j=b.first;j<b.first+b.count;j++){
   let obj=objects[j];
   let o=localVector(obj,vec4f(ray.o,1));
   let d=localVector(obj,vec4f(ray.d,0));
   let r=rayInv(d);
   var z=select(1u,0u,abs(d.x)>abs(d.y));
   z=select(z,2u,abs(d.z)>abs(d[z]));
   let x=(z+1u)%3u;
   let y=(x+1u)%3u;
   let shear=vec2(d[x],d[y])/d[z];
   var k=obj.root;
   let last=treeEnd(k);
   while(k<last){
    let m=nodes[k];
    if(!boxHit(m,o,r,near,hit.t+eps)){
     k=select(m.first,k+1u,m.count!=0u);
     continue;
    }
    k++;
    for(var f=m.first;f<m.first+m.count;f++){
     if(f==ignore.x&&j==ignore.y){continue;}
     let tri=faces[f];
     let nearby=anchored&&tri.w!=SOLID;
     let pivot=select(o,anchor,nearby);
     let local=select(vec3f(0),delta,nearby);
     let a=(vertices[tri.x].pos-pivot)-local;
     let c=(vertices[tri.z].pos-pivot)-local;
     let p=(vertices[tri.y].pos-pivot)-local;
     // For flat windows (including the two coplanar triangles of a
     // wetted wall), compute the parameter directly along the exact
     // common coordinate. Avoid distant nearly cancelling t estimates.
     let flat=(a==p)&(p==c);
     var axis=3u;
     if(any(flat)){
      axis=select(select(2u,1u,flat.y),0u,flat.x);
      if(d[axis]==0.||(a[axis]==0.&&state!=PLATE&&!(fromPad&&tri.w==GLASS))){continue;}
     }
     let A=vec2(a[x],a[y])-shear*a[z];
     let B=vec2(p[x],p[y])-shear*p[z];
     let C=vec2(c[x],c[y])-shear*c[z];
     let w=vec3(B.x*C.y-B.y*C.x,C.x*A.y-C.y*A.x,A.x*B.y-A.y*B.x);
     if(any(w<vec3f(0))&&any(w>vec3f(0))){continue;}
     let det=w.x+w.y+w.z;
     if(det==0.){continue;}
     // In a closed pane an air ray can only enter from the front.
     // The cyclic permutation preserves sign: det*d[z] has the sign
     // of the geometric normal dotted with d. In glass, allow a zero
     // length exit through an adjacent edge, never through the entry face.
     let outward=det*d[z]>0.;
     if(tri.w==GLASS&&((state==AIR&&outward)||(state==PLATE&&!outward))){continue;}
     let exitNow=state==PLATE&&(tri.w==GLASS||(tri.w==WET&&!outward));
     let close=nearby&&(
      (state==WATER&&((outward&&(tri.w==FREE||tri.w==WET))||tri.w==BED))||
      (state==AIR&&!outward&&(tri.w==GLASS||tri.w==FREE))
     );
     var t=dot(w,vec3(a[z],p[z],c[z]))/(det*d[z]);
     if(axis!=3u){t=a[axis]/d[axis];}
     let intoPane=fromPad&&!outward&&tri.w==GLASS;
     let atLine=fromBody&&tri.w==FREE&&abs(t)<=eps;
     if(atLine&&((state==AIR&&outward)||(state==WATER&&!outward))){continue;}
     if(!(t>select(select(tmin,0.,close),-eps,exitNow||intoPane||atLine)&&t<tmax)){continue;}
     t=max(0.,t);
     let wet=(hit.tag==GLASS&&tri.w==WET)||(hit.tag==WET&&tri.w==GLASS);
     // An exterior pad is optically bonded. An interior ray reaching
     // the pad meets an opaque interface without crossing a fictitious
     // sub-micron air film. Only explicitly bonded instances can win.
     var ignoreCandidate=t>=hit.t;
     if(abs(t-hit.t)<=eps){
      if(wet){ignoreCandidate=hit.tag>tri.w;}
      if(state==PLATE){
       let onPad=tri.w==SOLID&&obj.bonded!=0u&&hit.tag==GLASS;
       let onGlass=tri.w==GLASS&&hit.tag==SOLID&&objects[hit.instance].bonded!=0u;
       if(onPad||onGlass){
        // At the bottom rim an air-facing vertical face can be just
        // nanometres before the horizontal pad. Equal time alone does
        // not imply coincident planes. Preserve their geometric order.
        let g=faceNormal(Hit(t,f,j,tri.w,w/det));
        if(abs(dot(g,faceNormal(hit)))>0.999999){ignoreCandidate=onGlass;}
       }
      }
     }
     if(ignoreCandidate){continue;}
     hit=Hit(t,f,j,tri.w,w/det);
    }
   }
  }
 }
 return hit;
}

fn traceExcept(ray:Ray,tmin:f32,tmax:f32,ignore:vec2u)->Hit{
 return query(ray,tmin,tmax,ignore,NO_HIT,Hit(0.,NO_HIT,0u,0u,vec3f(0)));
}
fn trace(ray:Ray,tmin:f32,tmax:f32)->Hit{
 return traceExcept(ray,tmin,tmax,vec2u(NO_HIT));
}

// Dielectric meshes are in unscaled world SI coordinates. Form the next
// origin from barycentrics rather than adding a large t*d to the camera.
// The relative expression preserves constant-coordinate planes exactly,
// even at grazing incidence on a welded glass/water boundary.
fn dielectricPoint(h:Hit)->vec3f{
 let tri=faces[h.face];
 let a=vertices[tri.x].pos;
 let b=vertices[tri.y].pos;
 let c=vertices[tri.z].pos;
 let t=objects[h.instance];
 let p=a+(h.bary.y*(b-a)+h.bary.z*(c-a));
 return p-vec3(t.x.w,t.y.w,t.z.w);
}
fn adjacent(tag:u32,m:u32)->u32{
 if(tag==FREE&&m!=PLATE){return select(AIR,WATER,m==AIR);}
 if(tag==WET&&m!=AIR){return select(WATER,PLATE,m==WATER);}
 if(tag==GLASS&&m!=WATER){return select(AIR,PLATE,m==AIR);}
 return NO_HIT;
}
fn ior(m:u32)->f32{
 return select(1.0,select(scene.water,scene.glass,m==PLATE),m!=AIR);
}
struct Bend { direction:vec3f, reflectance:f32, internal:bool }
fn refracted(d:vec3f,opposed:vec3f,ratio:f32)->Bend{
 let ci=clamp(-dot(d,opposed),0.,1.);
 let q=1.-ratio*ratio*(1.-ci*ci);
 if(q<=0.){return Bend(reflect(d,opposed),1.,true);}
 let ct=sqrt(q);
 let rs=(ratio*ci-ct)/(ratio*ci+ct);
 let rp=(ci-ratio*ct)/(ci+ratio*ct);
 let R=clamp(0.5*(rs*rs+rp*rp),0.,1.);
 return Bend(normalize(ratio*d+(ratio*ci-ct)*opposed),R,false);
}
fn opposedTo(h:Hit,d:vec3f)->vec3f{
 let n=faceNormal(h);
 return select(n,-n,dot(n,d)>0.);
}
