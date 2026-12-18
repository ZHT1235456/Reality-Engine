import {type V,add,sub,rotate,unrotate,plus,scale,expQ,mul,qnorm,mv,norm,cross,dot} from '../math/linear.ts'
import {support,worldShape,type Geometry} from '../geometry/shapes.ts'
import {midSpin} from '../dynamics/body.ts'
import {type Proxy,overlap} from './bvh.ts'
import {gjk} from './convex.ts'
import {axisSeparation} from './narrow.ts'
import {turnRadius,sweptBounds,spinDerivativeBound} from './swept-pairs.ts'

/** Trajectory of a free collider under the actual constant loads.
 * Mutating the live body to find an impact would disturb its caches. */
export function predictDrift(g:Proxy,a:V,t:number):Geometry{
 const b=g.body
 if(!b.invMass||!t)return g
 const p=plus(plus(b.p,b.v,t),a,.5*t*t)
 const L=plus(b.L,b.torque,t*.5),w=midSpin(b,t,L,mv(b.invI,L))
 return worldShape({p,q:qnorm(mul(expQ(w,t),b.q))},b.colliders[g.index])
}
function extreme(g:Geometry,n:V){
 if(g.shape.kind==='plane')throw Error('需使用有界形状')
 return add(g.p,rotate(g.q,support(g.shape,unrotate(g.q,n))))
}
function separation(a:Geometry,b:Geometry,previous?:V){
 if(previous){
  const gap=dot(previous,sub(extreme(b,scale(previous,-1)),extreme(a,previous)))
  if(gap>4e-9)return {gap,n:previous}
 }
 const {result:r}=gjk(a,b,2e-11)
 if(r.gap<=4e-9||!previous&&r.gap<=1e-8)return r
 {
  // The simplex distance is an upper bound. Advance only with the
  // support-plane lower bound, even if the witnesses are ill conditioned.
  const n=r.n,s=dot(n,sub(extreme(b,scale(n,-1)),extreme(a,n)))
  if(s>.5*r.gap)return {gap:s,n}
 }
 return axisSeparation(a,b)
}

/** Directional displacement bound, accounting for eccentric installations.
 * For any vertex r, n·(ω×r) = (n×ω)·r. The point that can close fastest
 * need not be the closest one. Query the support of the transported
 * direction, then bound the residual from rotation and applied torque. */
function advance(p:Geometry,g:Proxy,n:V,a:V,radius:number,D:number,t:number,h:number){
 const b=g.body
 if(!b.invMass)return 0
 const center=plus(plus(b.p,b.v,t),a,.5*t*t),u=h-t
 const rate=cross(n,b.w),d=plus(n,rate,u)
 const r=sub(extreme(p,d),center)
 const linear=dot(n,sub(add(center,r),extreme(p,n)))/u+dot(rate,r)
 const deviation=radius*(D*(2*t+u)+.5*norm(rate)*(norm(b.w)+2*h*D)*u)
 return linear+deviation
}

/** Conservative advancement between solid convex polytopes. The moving
 * axis need not stay optimal: we fix it for one advancement and bound
 * the closing rate of both support functions on that interval.
 * As with the other sweep modes a new constraint impulse invalidates the
 * free-flight predictor. The next world split re-evaluates the manifold. */
export function polytopeTOI(a:Proxy,b:Proxy,aa:V,ab:V,h:number,threshold:number){
 const A=a.body,B=b.body
 const da=spinDerivativeBound(A,h),db=spinDerivativeBound(B,h)
 if(!overlap(sweptBounds(a,aa,h,2*h*da),sweptBounds(b,ab,h,2*h*db)))return Infinity
 const ra=turnRadius(a),rb=turnRadius(b)
 const v=sub(A.v,B.v),acc=sub(aa,ab)
 let t=0,last:V|undefined
 for(let i=0;i<96;i++){
  if(h-t<=1e-13)return t>1e-12?t:Infinity
  const pa=predictDrift(a,aa,t),pb=predictDrift(b,ab,t)
  const {gap,n}=separation(pa,pb,last)
  last=n
  // Equal to the manifold admission tolerance. A contact already
  // supported by World.detect must not be repeatedly split at t ≈ 0.
  if(i===0&&gap<=1e-8)return Infinity
  if(gap<=4e-9)return t>1e-12?t:Infinity
  // A support function is convex in direction, so the endpoint
  // secant bounds every intermediate linearised motion from above.
  const spin=advance(pa,a,n,aa,ra,da,t,h)+advance(pb,b,scale(n,-1),ab,rb,db,t,h)
  const ac=dot(n,acc),speed=dot(n,v)+ac*t+spin+.5*Math.max(0,ac)*(h-t)
  if(speed<=0||speed*(h-t)<gap-1e-12)return Infinity
  // Let low-speed near contacts enter the resting solver; repeated
  // sub-micron splits near a supported corner would cause chatter.
  if(!i&&gap<1e-4&&speed<threshold)return Infinity
  const d=gap/speed
  if(t+d>h)return Infinity
  t+=d
 }
 // A tight grazing pair can exhaust the inner iteration. Returning
 // the certified safe prefix lets the world split instead of tunneling.
 return t>1e-12?t:Infinity
}
