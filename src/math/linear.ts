/** SI units, right-handed, row-major matrices and active xyzw rotations. */
export type V = [number,number,number]
export type Q = [number,number,number,number]
export type M = [number,number,number,number,number,number,number,number,number]
export const X:V=[1,0,0], Y:V=[0,1,0], Z:V=[0,0,1], axes=[X,Y,Z]
export const zero=():V=>[0,0,0]
export const identity=():Q=>[0,0,0,1]
export const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
export const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
export const scale=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s]
export const plus=(a:V,b:V,s:number):V=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s]
export const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export const norm2=(a:V)=>dot(a,a)
export const norm=(a:V)=>Math.sqrt(dot(a,a))
export function unit(a:V,fallback:V=X){const d=norm(a);return d<1e-15?[...fallback] as V:scale(a,1/d)}
export const clamp=(v:number,l:number,h:number)=>Math.max(l,Math.min(h,v))
export const abs=(v:V):V=>[Math.abs(v[0]),Math.abs(v[1]),Math.abs(v[2])]
export const had=(a:V,b:V):V=>[a[0]*b[0],a[1]*b[1],a[2]*b[2]]
export const tangent=(n:V)=>unit(cross(Math.abs(n[0])<0.7?X:Y,n))
export const diag=(x:number,y=x,z=x):M=>[x,0,0,0,y,0,0,0,z]
export const transpose=(m:M):M=>[m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]]
export const mv=(a:M,v:V):V=>[a[0]*v[0]+a[1]*v[1]+a[2]*v[2],a[3]*v[0]+a[4]*v[1]+a[5]*v[2],a[6]*v[0]+a[7]*v[1]+a[8]*v[2]]
export const row=(a:M,i:number):V=>[a[3*i],a[3*i+1],a[3*i+2]]
export const rows=(x:V,y:V,z:V):M=>[x[0],x[1],x[2],y[0],y[1],y[2],z[0],z[1],z[2]]
export const outer=(a:V,b:V):M=>rows(scale(b,a[0]),scale(b,a[1]),scale(b,a[2]))
export const madd=(a:M,b:M,s=1):M=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2],a[3]+s*b[3],a[4]+s*b[4],a[5]+s*b[5],a[6]+s*b[6],a[7]+s*b[7],a[8]+s*b[8]]
export const times=(a:M,s:number):M=>[a[0]*s,a[1]*s,a[2]*s,a[3]*s,a[4]*s,a[5]*s,a[6]*s,a[7]*s,a[8]*s]
export const trace=(m:M)=>m[0]+m[4]+m[8]
export function mm(a:M,b:M):M{
 return [a[0]*b[0]+a[1]*b[3]+a[2]*b[6],
  a[0]*b[1]+a[1]*b[4]+a[2]*b[7],
  a[0]*b[2]+a[1]*b[5]+a[2]*b[8],
  a[3]*b[0]+a[4]*b[3]+a[5]*b[6],
  a[3]*b[1]+a[4]*b[4]+a[5]*b[7],
  a[3]*b[2]+a[4]*b[5]+a[5]*b[8],
  a[6]*b[0]+a[7]*b[3]+a[8]*b[6],
  a[6]*b[1]+a[7]*b[4]+a[8]*b[7],
  a[6]*b[2]+a[7]*b[5]+a[8]*b[8]]
}
export const det=(a:M)=>a[0]*(a[4]*a[8]-a[5]*a[7])+a[1]*(a[5]*a[6]-a[3]*a[8])+a[2]*(a[3]*a[7]-a[4]*a[6])
export function inverse(a:M):M{
 const x=row(a,0),y=row(a,1),z=row(a,2),c=cross(y,z),d=dot(x,c)
 if(!Number.isFinite(d)||Math.abs(d)<=1e-14*norm(x)*norm(y)*norm(z))throw Error('Singular matrix')
 return times(transpose(rows(c,cross(z,x),cross(x,y))),1/d)
}
export function qnorm(q:Q):Q{
 const n=Math.sqrt(q[0]**2+q[1]**2+q[2]**2+q[3]**2)
 if(!(n>1e-15&&Number.isFinite(n)))throw Error('Invalid attitude')
 return [q[0]/n,q[1]/n,q[2]/n,q[3]/n]
}
export const conj=(q:Q):Q=>[-q[0],-q[1],-q[2],q[3]]
export const mul=([a,b,c,d]:Q,[x,y,z,w]:Q):Q=>[
 d*x+a*w+b*z-c*y, d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z]
export function expQ(v:V,h=1):Q{
 const a=norm(v)*h/2, s=Math.abs(a)<1e-6?h*0.5*(1-a*a/6):h*0.5*Math.sin(a)/a
 return [v[0]*s,v[1]*s,v[2]*s,Math.cos(a)]
}
export function logQ(q:Q):V{
 const v:V=[q[0],q[1],q[2]],d=norm(v)
 return scale(v,d<1e-12?2*Math.sign(q[3]):2*Math.atan2(d,Math.abs(q[3]))/d*(q[3]<0?-1:1))
}
export const rotate=(q:Q,v:V)=>{
 // v + 2w (qv × v) + 2 qv × (qv × v). Keep the reference
 // operation order without creating four intermediate vectors.
 const x=q[0],y=q[1],z=q[2],s=2*q[3],a=v[0],b=v[1],c=v[2]
 const i=y*c-z*b,j=z*a-x*c,k=x*b-y*a
 return [a+i*s+(y*k-z*j)*2,b+j*s+(z*i-x*k)*2,c+k*s+(x*j-y*i)*2] as V
}
export const unrotate=(q:Q,v:V)=>rotate(conj(q),v)
export const rotation=([a,b,c,d]:Q):M=>[
 1-2*(b*b+c*c),2*(a*b-c*d),2*(a*c+b*d),
 2*(a*b+c*d),1-2*(a*a+c*c),2*(b*c-a*d),
 2*(a*c-b*d),2*(b*c+a*d),1-2*(a*a+b*b)]
export const transform=(m:M,q:Q)=>{const r=rotation(q);return mm(mm(r,m),transpose(r))}
export function fromTo(a:V,b:V):Q{
 const u=unit(a),v=unit(b),c=dot(u,v)
 return c< -0.999999999?expQ(tangent(u),Math.PI):qnorm([...cross(u,v),1+c])
}
/** Jacobi rotations for a real symmetric 3×3 matrix. Vectors are columns. */
export function principal(t:M){
 let a=t,r=diag(1)
 for(let it=0;it<24;it++){
  let p=0,q=1
  for(const [i,j] of [[0,2],[1,2]])if(Math.abs(a[3*i+j])>Math.abs(a[3*p+q])){p=i;q=j}
  const x=a[3*p+q]
  if(Math.abs(x)<1e-14*Math.max(1e-30,...a.map(Math.abs)))break
  const theta=0.5*Math.atan2(2*x,a[3*q+q]-a[3*p+p]),s=Math.sin(theta),c=Math.cos(theta),u=diag(1)
  u[3*p+p]=u[3*q+q]=c;u[3*p+q]=s;u[3*q+p]=-s
  a=mm(transpose(u),mm(a,u));r=mm(r,u)
 }
 return {values:[a[0],a[4],a[8]] as V, vectors:r}
}
