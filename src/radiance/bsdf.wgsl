// Local z points out of the surface. wi and wo both point away from it.
struct Lobe {
 base:vec3f,metal:f32,spec:vec3f,f0:f32,
 alpha:vec2f,coat:f32,clear:f32,prob:vec3f
}
fn fifth(x:f32)->f32{
 let y=x*x;
 return y*y*x;
}
fn edgeReflection(x:f32)->f32{
 return fifth(1.-clamp(x,0.,1.));
}
fn fresnel(f:f32,x:f32)->f32{
 return select(f+(1.-f)*edgeReflection(x),0.,f==0.);
}
fn luminance(c:vec3f)->f32{return dot(c,vec3(.2126,.7152,.0722));}
fn prepare(m:Film,base:vec3f,v:vec3f)->Lobe{
 let ratio=(m.index-1.)/(m.index+1.);
 let f0=ratio*ratio;
 let spec=mix(vec3f(f0),base,m.metal);
 let aspect=sqrt(1.-.9*clamp(m.anisotropy,0.,1.));
 let alpha=clamp(max(.002,m.rough*m.rough)*vec2(1./aspect,aspect),vec2f(.002),vec2f(1.));
 let d=(1.-m.metal)*luminance(base);
 let f=edgeReflection(v.z);
 let s=select(max(.025,luminance(mix(spec,vec3f(1),f))),0.,f0==0.&&m.metal==0.);
 let c=m.coat*(.04+.96*f);
 let prob=vec3(d,s,c)/max(1.e-12,d+s+c);
 return Lobe(base,m.metal,spec,f0,alpha,m.coat,clamp(m.coatRough*m.coatRough,.002,1.),prob);
}
// Return D G2 / (4 cos theta_i cos theta_o) and the density of the
// reflected direction, not that of the sampled half vector.
fn smith(h:vec3f,v:vec3f,l:vec3f,a:vec2f)->vec2f{
 let q=vec3(h.xy/a,h.z);
 let den=dot(q,q);
 let D=1./(PI*a.x*a.y*den*den);
 let V=length(vec3(v.xy*a,v.z));
 let L=length(vec3(l.xy*a,l.z));
 return .5*D/vec2(l.z*V+v.z*L,v.z+V);
}
fn evaluate(b:Lobe,v:vec3f,l:vec3f)->vec4f{
 if(v.z<=0.||l.z<=0.){return vec4f(0);}
 let h=normalize(v+l);
 let vh=min(1.,.5*length(v+l));
 let primary=smith(h,v,l,b.alpha);
 let diffuse=(1.-b.metal)*(1.-fresnel(b.f0,l.z))*(1.-fresnel(b.f0,v.z))/PI;
 let F=select(mix(b.spec,vec3f(1),edgeReflection(vh)),vec3f(0),b.f0==0.&&b.metal==0.);
 var f=b.base*diffuse+F*primary.x;
 var pdf=b.prob.x*l.z/PI+b.prob.y*primary.y;
 if(b.coat>0.){
  let coat=smith(h,v,l,vec2f(b.clear));
  let through=(1.-b.coat*fresnel(.04,l.z))*(1.-b.coat*fresnel(.04,v.z));
  f=f*through+vec3f(b.coat*fresnel(.04,vh)*coat.x);
  pdf+=b.prob.z*coat.y;
 }
 return vec4(f,pdf);
}
// Heitz 2018. Stretch to a hemisphere, sample its visible projected disk,
// and transform back to the ellipsoid.
fn visibleNormal(v:vec3f,a:vec2f,p:vec2f)->vec3f{
 let n=normalize(vec3(v.xy*a,v.z));
 var t=vec3f(1,0,0);
 if(dot(n.xy,n.xy)>1.e-16){t=normalize(vec3(-n.y,n.x,0.));}
 let c=circle(p);
 let y=mix(sqrt(max(0.,1.-c.x*c.x)),c.y,.5*(1.+n.z));
 let z=sqrt(max(0.,1.-c.x*c.x-y*y));
 let s=t*c.x+cross(n,t)*y+n*z;
 return normalize(vec3(s.xy*a,max(0.,s.z)));
}
fn scatter(b:Lobe,v:vec3f)->vec3f{
 let k=random();
 let p=random2();
 if(k<b.prob.x){
  return vec3(circle(p),sqrt(max(0.,1.-p.x)));
 }
 let a=select(b.alpha,vec2f(b.clear),k>=b.prob.x+b.prob.y);
 let h=visibleNormal(v,a,p);
 return reflect(-v,h);
}
