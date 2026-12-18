import type {Proxy} from './bvh.ts'
import {eligible,overlap} from './bvh.ts'
import {type V,dot,norm,zero,rotate,Y,mv} from '../math/linear.ts'
import type {Bounds} from '../geometry/shapes.ts'
import type {Body} from '../dynamics/body.ts'

/** Upper bound about the actual centre of rotation, not the box centre.
 * A clipped hull or an imported surface need not be centrally symmetric. */
export function turnRadius(s:Proxy){
 if(s.shape.kind==='sphere')return norm(s.offset)
 const {lo,hi}=s.bounds,p=s.body.p
 const x=Math.max(Math.abs(lo[0]-p[0]),Math.abs(hi[0]-p[0]))
 const y=Math.max(Math.abs(lo[1]-p[1]),Math.abs(hi[1]-p[1]))
 const z=Math.max(Math.abs(lo[2]-p[2]),Math.abs(hi[2]-p[2]))
 return Math.sqrt(x*x+y*y+z*z)
}

/** Bound |dω_mid/dt| along the variable-duration kick-drift-kick
 * predictor. For B = R A R', ||B'|| <= 2 ||A-λI|| ||Ω_half||.
 * The differential of exp on SO(3) has spectral norm at most one.
 * Consequently |Ω_drift(t)-ω(0)| <= 2t D for 0 <= t <= h. */
export function spinDerivativeBound(b:Body,h:number){
 if(!b.invMass)return 0
 const A=b.invI,mean=(A[0]+A[4]+A[8])/3
 const dev=Math.hypot(A[0]-mean,A[1],A[2],A[3],A[4]-mean,A[5],A[6],A[7],A[8]-mean)
 const tau=norm(b.torque),maxL=norm(b.L)+.5*h*tau
 const half=.5*(norm(b.w)+h*norm(mv(A,b.torque)))
 return 2*dev*half*maxL+.5*Math.hypot(...A)*tau
}

/** Bound the nominal constant-acceleration, constant-omega CCD path.
 * Per-axis translation includes any interior extremum. The rotation is
 * enclosed by arc length, also covering tangent predictors. */
export function sweptBounds(s:Proxy,a:V,h:number,angularMargin=0):Bounds{
 const {lo:x,hi:y}=s.bounds,v=s.body.v
 const w=norm(s.body.w)+angularMargin
 const margin=5e-8+(w>0?w*h*turnRadius(s):0)
 const lo=zero(),hi=zero()
 for(let i=0;i<3;i++){
  const end=h*(v[i]+a[i]*h*.5)
  const t=a[i]?-v[i]/a[i]:0
  const mid=t>0&&t<h?.5*v[i]*t:0
  const eps=margin+1e-13*(Math.abs(x[i])+Math.abs(y[i])+Math.abs(end)+Math.abs(mid))
  lo[i]=x[i]+Math.min(0,end,mid)-eps
  hi[i]=y[i]+Math.max(0,end,mid)+eps
 }
 return {lo,hi}
}

function relevant(a:Proxy,b:Proxy,sweepBoxes:boolean,sweepHulls:boolean){
 if(!eligible(a.body,b.body)||!(a.body.invMass&&a.body.ccd||b.body.invMass&&b.body.ccd))return false
 const x=a.shape.kind,y=b.shape.kind
 return sweepHulls||x==='plane'||y==='plane'||x==='sphere'||y==='sphere'||sweepBoxes&&x==='box'&&y==='box'
}

export const planeGap=(box:Bounds,point:V,n:V)=>{
 const {lo,hi}=box
 return dot(n,[ (n[0]>=0?lo:hi)[0]-point[0],(n[1]>=0?lo:hi)[1]-point[1],(n[2]>=0?lo:hi)[2]-point[2] ])
}
/** Encoded i*N+j pairs sorted in the exhaustive solver's original order.
 * Dense pathological scenes fall back to enumeration without truncation. */
export function sweptCandidates(all:Proxy[],acc:Map<Body,V>,h:number,sweepBoxes=false,cap=262144,sweepHulls=false){
 const n=all.length,result:number[]=[],planes:{i:number;n:V}[]=[]
 const bodies:{i:number;bounds:Bounds}[]=[]
 const first:V=[Infinity,Infinity,Infinity],last:V=[-Infinity,-Infinity,-Infinity],sum=zero()
 const empty=zero(),extra=new Map<Body,number>()
 let singles=0,boxes=0
 for(let i=0;i<n;i++){
  const p=all[i]
  if(p.shape.kind==='plane'){planes.push({i,n:rotate(p.q,Y)});continue}
  if(p.shape.kind==='sphere')singles++
  if(p.shape.kind==='box')boxes++
  if(sweepHulls&&!extra.has(p.body))extra.set(p.body,2*h*spinDerivativeBound(p.body,h))
  const bounds=sweptBounds(p,acc.get(p.body)??empty,h,extra.get(p.body))
  for(let j=0;j<3;j++){
   first[j]=Math.min(first[j],bounds.lo[j]);last[j]=Math.max(last[j],bounds.hi[j])
   sum[j]+=bounds.hi[j]-bounds.lo[j]
  }
  bodies.push({i,bounds})
 }
 const save=(i:number,j:number)=>result.push(i<j?i*n+j:j*n+i)
 for(const a of planes)for(const b of bodies){
  if(planeGap(b.bounds,all[a.i].p,a.n)<=0&&relevant(all[a.i],all[b.i],sweepBoxes,sweepHulls)&&save(a.i,b.i)>cap)return
 }
 if(sweepHulls||singles||sweepBoxes&&boxes>1){
  let k=0
  for(let j=1;j<3;j++)if((last[j]-first[j])*sum[k]>(last[k]-first[k])*sum[j])k=j
  bodies.sort((a,b)=>a.bounds.lo[k]-b.bounds.lo[k]||a.i-b.i)
  for(let i=0;i<bodies.length;i++){
   const a=bodies[i],edge=a.bounds.hi[k]
   for(let j=i+1;j<bodies.length;j++){
    const b=bodies[j]
    if(b.bounds.lo[k]>edge)break
    if(!overlap(a.bounds,b.bounds)||!relevant(all[a.i],all[b.i],sweepBoxes,sweepHulls))continue
    if(save(a.i,b.i)>cap)return
   }
  }
 }
 return result.sort((a,b)=>a-b)
}
