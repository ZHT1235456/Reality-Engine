import {type V,add,cross,dot,expQ,mul,norm,norm2,plus,rotate,scale,sub,unit,unrotate} from '../math/linear.ts'
import {roots01} from '../math/roots.ts'
import {type Box,type Hull,vertices,faces,closestTriangle} from '../geometry/shapes.ts'
import type {Skin} from '../geometry/loft.ts'
import {triangleTree} from '../geometry/triangle-tree.ts'
import {isMinimum} from './surface.ts'
import type {Proxy} from './bvh.ts'

const boundary=new WeakMap<Box|Hull,Skin>()
export function convexBoundary(shape:Box|Hull){
 const old=boundary.get(shape)
 if(old)return old
 const mesh:Skin={vertices:vertices(shape),faces:[]}
 for(const f of faces(shape))for(let i=1;i+1<f.length;i++){
  const a=mesh.vertices[f[0]],b=mesh.vertices[f[i]],c=mesh.vertices[f[i+1]]
  if(norm2(cross(sub(b,a),sub(c,a)))>1e-38)mesh.faces.push([f[0],f[i],f[i+1]])
 }
 boundary.set(shape,mesh)
 return mesh
}
const minTime=1e-10
const loV=(a:V,b:V,r:number):V=>[Math.min(a[0],b[0])-r,Math.min(a[1],b[1])-r,Math.min(a[2],b[2])-r]
const hiV=(a:V,b:V,r:number):V=>[Math.max(a[0],b[0])+r,Math.max(a[1],b[1])+r,Math.max(a[2],b[2])+r]
const sample=(x:V,v:V,a:V,t:number)=>plus(plus(x,v,t),a,t*t)

/** Roots for distance to a point, or to a line after normal projection.
 * Refine with the spatial residual to avoid cancellation for long sweeps. */
function times(d:V,v:V,a:V,r:number,horizon:number){
 // A point on the parabola remains inside the radius |a| H²/4 tube
 // around the chord from 0 to H. Reject distant lines and vertices
 // before forming a quartic. Recheck after every smaller candidate.
 const end=scale(plus(v,a,horizon),horizon)
 const length2=norm2(end)
 const t0=length2?Math.max(0,Math.min(1,-dot(d,end)/length2)):0
 const limit=r+.25*norm(a)*horizon*horizon+1e-10
 if(norm2(plus(d,end,t0))>limit*limit)return []

 const c=[norm2(d)-r*r,2*dot(d,v),norm2(v)+2*dot(d,a),2*dot(v,a),norm2(a)]
 const roots=roots01(c)
 for(let i=0;i<roots.length;i++){
  let t=roots[i]
  for(let k=0;k<4;k++){
   const y=sample(d,v,a,t),g=norm2(y)-r*r
   const s=2*dot(y,plus(v,a,2*t))
   if(Math.abs(g)<r*r*2e-14||Math.abs(s)<1e-24)break
   const u=t-g/s
   if(u<0||u>1||Math.abs(u-t)>1e-4)break
   t=u
  }
  roots[i]=t
 }
 return roots
}

/** Exact feature polynomials for a freely translating sphere against
 * a translating, non-rotating surface with constant relative acceleration.
 * The roots are numerical, not exact arithmetic. Both sides are active. */
export function sphereTriangleTOI(s:Skin,p:V,velocity:V,acceleration:V,r:number,h:number,band=0,threshold=0){
 if(h<=minTime)return Infinity
 const v=scale(velocity,h),a=scale(acceleration,.5*h*h)
 if(norm2(v)+norm2(a)<1e-32)return Infinity
 // A slowly supported sphere has contact constraints in its near band.
 // Advancing it as a free projectile to the same support repeatedly can
 // exhaust the split budget. More distant features remain swept.
 const slow=band>0&&norm(v)+2*norm(a)<=h*threshold
 if(slow&&norm(v)+norm(a)<=band)return Infinity
 const end=sample(p,v,a,1),region={feature:6}
 const reach=r+norm(a)*.25+1e-10
 let best=Infinity
 triangleTree(s).query(loV(p,end,reach),hiV(p,end,reach),tri=>{
  const f=s.faces[tri],A=s.vertices[f[0]],B=s.vertices[f[1]],C=s.vertices[f[2]]
  const n=unit(cross(sub(B,A),sub(C,A)))
  const y=dot(n,sub(p,A)),dy=dot(n,v),ddy=dot(n,a)
  const horizon=Math.min(1,best),m=y+.5*horizon*dy,b=y+horizon*(dy+ddy*horizon)
  // Convex hull of the quadratic Bézier distance to the infinite plane.
  if(Math.min(y,m,b)>r+1e-10||Math.max(y,m,b)< -r-1e-10)return
  const nearest=sub(p,closestTriangle(p,A,B,C)),gap=norm(nearest)
  if(gap>r+1e-10){
   // Distance to the support plane at the closest point lower-bounds
   // distance to the triangle. Its Bézier controls enclose the curve.
   const dv=dot(nearest,v)*horizon,da=dot(nearest,a)*horizon*horizon
   if(gap*(gap-r-1e-10)+Math.min(.5*dv,dv+da)>0)return
  }
  const supported=band>0&&gap<=r+band
  if(supported&&slow)return
  const accept=(t:number)=>{
   if(t>=best||t*h<=minTime)return
   const q=sample(p,v,a,t),x=closestTriangle(q,A,B,C,region)
   const delta=sub(x,q)
   if(Math.abs(norm(delta)-r)>2e-9||dot(delta,plus(v,a,2*t))<=(supported?Math.max(threshold,1e-11):1e-11)*r*h)return
   if(isMinimum(s,tri,region.feature,x,q))best=t
  }
  for(const sign of [-1,1])for(const t of roots01([y+sign*r,dy,ddy]))accept(t)
  for(let k=0;k<3;k++){
   const x=s.vertices[f[k]],d=sub(p,x),edge=sub(s.vertices[f[(k+1)%3]],x)
   const len=norm(edge),axis=scale(edge,1/len),H=Math.min(best,1)
   const u=dot(axis,d),q=H*dot(axis,v),l=u+.5*q,z=u+q+H*H*dot(axis,a)
   if(Math.min(u,l,z)<=len+1e-10&&Math.max(u,l,z)>=-1e-10){
    const project=(u:V)=>plus(u,axis,-dot(u,axis))
    for(const t of times(project(d),project(v),project(a),r,H))accept(t)
   }
   if(Math.min(u,l,z)<=1e-10)for(const t of times(d,v,a,r,H))accept(t)
  }
 })
 return best*h
}

/** For rotation, use the gap to each convex triangle as a support plane
 * in mesh coordinates. The path curves by at most K dt² / 2 relative
 * to the tangent. The acceleration bound includes both angular speeds. */
export function rotatingSurfaceTOI(a:Proxy,b:Proxy,acc:V,h:number,band=0,threshold=0){
 if(a.shape.kind!=='sphere'||!b.refinement||h<=minTime)return Infinity
 const A=a.body,B=b.body,s=b.refinement,r=a.shape.r
 const x=sub(A.p,B.p),v=sub(A.v,B.v),m=sub(a.p,A.p),n=sub(b.p,B.p)
 const w=norm(A.w),z=norm(B.w),ra=norm(m),g=norm(acc)
 const K=g+w*w*ra+2*z*(norm(v)+h*g+w*ra)+z*z*(norm(x)+norm(v)*h+.5*g*h*h+ra)
 const localOffset=unrotate(b.q,n)
 function at(t:number){
  const offset=rotate(expQ(A.w,t),m)
  const q=mul(expQ(B.w,t),b.q)
  const p=add(plus(plus(x,v,t),acc,.5*t*t),offset)
  return {x:sub(unrotate(q,p),localOffset),v:unrotate(q,sub(add(plus(v,acc,t),cross(A.w,offset)),cross(B.w,p)))}
 }
 const first=at(0),tail=at(h)
 const extent=r+K*h*h/8+1e-10,region={feature:6}
 let best=Infinity
 triangleTree(s).query(loV(first.x,tail.x,extent),hiV(first.x,tail.x,extent),i=>{
  const f=s.faces[i],u=s.vertices[f[0]],y=s.vertices[f[1]],z=s.vertices[f[2]]
  const supported=band>0&&norm2(sub(first.x,closestTriangle(first.x,u,y,z)))<=(r+band)**2
  let state=first,t=0
  for(let k=0;k<64;k++){
   const p=state.x,x=closestTriangle(p,u,y,z,region),delta=sub(p,x),len=norm(delta)
   const gap=len-r
   if(len<1e-15||gap< -2e-9)return
   const slope=dot(delta,state.v)/len
   if(gap<=1e-10&&slope<=0){
    if(t>minTime&&slope<(supported?-threshold:0)&&isMinimum(s,i,region.feature,x,p))best=t
    return
   }
   const d=Math.max(0,gap),sqrt=Math.sqrt(slope*slope+2*K*d)
   const dt=slope<0?2*d/(sqrt-slope):K>0?(sqrt+slope)/K:Infinity
   if(!(dt>0))return
   t+=dt
   if(t>h||t>=best)return
   state=at(t)
  }
 })
 return best
}

export function ballSurfaceTOI(a:Proxy,b:Proxy,acc:V,h:number,band=0,threshold=0){
 if(a.shape.kind!=='sphere'||!b.refinement)return Infinity
 if(norm2(b.body.w)>1e-20||norm2(a.body.w)*norm2(a.offset)>1e-24)
  return rotatingSurfaceTOI(a,b,acc,h,band,threshold)
 return sphereTriangleTOI(b.refinement,unrotate(b.q,sub(a.p,b.p)),unrotate(b.q,sub(a.body.v,b.body.v)),unrotate(b.q,acc),a.shape.r,h,band,threshold)
}
