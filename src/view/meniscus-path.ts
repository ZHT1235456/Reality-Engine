/** Nonuniform DDA through the exact four-triangle capillary graph.
 * See geometry/meniscus-path.ts for the independent double-precision
 * evaluation used by the optical audit. */
export const meniscusGLSL=/* glsl */`
 uniform highp sampler3D phasePlanes;
 uniform vec3 tankLo,tankSize;
 float rePortion(float a,float b){
  if(a>=0.&&b>=0.)return 1.;
  if(a<=0.&&b<=0.)return 0.;
  return max(a,b)/abs(a-b);
 }
 float reSplit(float a,float b){return a*b<0.?a/(a-b):1.;}
 float reIntegral(vec3 a,vec3 b,vec4 h){
  float mean=dot(h,vec4(.25));
  vec2 slope=vec2(dot(h,vec4(-.5,.5,.5,-.5)),dot(h,vec4(-.5,-.5,.5,.5)));
  float mixed=dot(h,vec4(.25,-.25,.25,-.25));
  float left=mean+dot(slope,a.xz)-a.y,right=mean+dot(slope,b.xz)-b.y;
  vec2 p=vec2(a.x+a.z,a.x-a.z),q=vec2(b.x+b.z,b.x-b.z);
  float f=reSplit(p.x,q.x),g=reSplit(p.y,q.y);
  float lo=min(f,g),hi=max(f,g);
  vec4 s=vec4(0.,lo,hi,1.);
  vec4 gap=left+(right-left)*s+mixed*(abs(p.x+(q.x-p.x)*s)-abs(p.y+(q.y-p.y)*s));
  return lo*rePortion(gap.x,gap.y)+(hi-lo)*rePortion(gap.y,gap.z)+(1.-hi)*rePortion(gap.z,gap.w);
 }
 float liquidPath(vec3 position,vec3 direction){
  ivec2 dims=textureSize(phasePlanes,0).xz;
  vec3 pos=clamp(position-tankLo,vec3(0.),tankSize);
  ivec2 cell=ivec2(0),end=dims;
  for(int i=0;i<12;i++){
   if(all(lessThanEqual(end-cell,ivec2(1))))break;
   ivec2 m=(cell+end)/2;
   vec4 box=texelFetch(phasePlanes,ivec3(m.x,1,m.y),0);
   if(box.x<=pos.x)cell.x=m.x;else end.x=m.x;
   if(box.z<=pos.z)cell.y=m.y;else end.y=m.y;
  }
  float exitY=direction.y==0.?1.e12:((direction.y>0.?tankSize.y:0.)-pos.y)/direction.y;
  float t=0.,wet=0.;
  for(int i=0;i<dims.x+dims.y;i++){
   ivec3 key=ivec3(cell.x,0,cell.y);
   vec4 box=texelFetch(phasePlanes,key+ivec3(0,1,0),0);
   float tx=direction.x==0.?1.e12:((direction.x>0.?box.y:box.x)-pos.x)/direction.x;
   float tz=direction.z==0.?1.e12:((direction.z>0.?box.w:box.z)-pos.z)/direction.z;
   float stop=max(t,min(exitY,min(tx,tz)));
   if(stop>t){
    vec3 a=pos+direction*t,b=pos+direction*stop;
    a.xz=(a.xz-box.xz)/(box.yw-box.xz)-.5;
    b.xz=(b.xz-box.xz)/(box.yw-box.xz)-.5;
    wet+=(stop-t)*reIntegral(a,b,texelFetch(phasePlanes,key,0));
   }
   if(exitY<=stop)break;
   if(tx<=stop)cell.x+=direction.x>0.?1:-1;
   if(tz<=stop)cell.y+=direction.z>0.?1:-1;
   if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,dims)))break;
   t=stop;
  }
  return wet;
 }
`
