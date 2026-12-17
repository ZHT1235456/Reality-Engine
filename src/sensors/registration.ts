import type {Pose} from '../geometry/shapes.ts'
import {type Q,type V,add,sub,plus,scale,cross,principal,norm,rotate,unrotate,mul,conj,expQ,qnorm,logQ,diag,zero} from '../math/linear.ts'
import {Factor} from '../math/dense.ts'
import {vec} from '../math/sparse.ts'

export function relativePose(a:Pose,b:Pose):Pose{
 return {p:unrotate(a.q,sub(b.p,a.p)),q:qnorm(mul(conj(a.q),b.q))}
}
export function composePose(a:Pose,b:Pose):Pose{
 return {p:add(a.p,rotate(a.q,b.p)),q:qnorm(mul(a.q,b.q))}
}
/** Integer voxel coordinates with unambiguous 16 bits per axis, bounded
 * domain [-32767,32767) cells. Never silently wrap a tile. */
const stride=65536,slab=4294967296
function key(x:number,y:number,z:number){
 if(!(Math.abs(x)<32767&&Math.abs(y)<32767&&Math.abs(z)<32767))throw Error('Scan outside registration volume')
 return x*slab+y*stride+z
}
class Patch{
 count=0;next=8
 p=zero();n?:V;m=diag(0);roughness=0
 /** Welford update. Only recompute the eigensystem on geometric growth.
  * Retiring a full patch prevents a long dwell overwriting an earlier wall. */
 push(x:V,limit:number){
  if(this.count>=limit)return
  const d=sub(x,this.p),n=++this.count,m=this.m
  this.p=plus(this.p,d,1/n)
  const r=sub(x,this.p)
  for(let i=0;i<3;i++)for(let j=0;j<=i;j++)m[3*j+i]=m[3*i+j]+=d[i]*r[j]
 }
 update(size:number){
  if(this.count<this.next)return
  this.next=Math.ceil(this.count*1.45)
  const {vectors:R,values:e}=principal(this.m)
  const i=e[0]<e[1]?(e[0]<e[2]?0:2):(e[1]<e[2]?1:2)
  const noise=Math.max(e[i],0)/this.count
  const minor=Math.min(e[(i+1)%3],e[(i+2)%3])/this.count
  this.roughness=Math.sqrt(noise)
  this.n=minor>size*size*.004&&noise<minor*.19&&this.roughness<size*.095?[R[i],R[3+i],R[6+i]]:undefined
 }
}
export type ScanOptions={
 size:number;distance:number;kernel:number;coarse:number;iterations:number;
 limit:number;minInliers:number;translationPrior:number;rotationPrior:number
}
export const indoorRegistration:ScanOptions={size:.24,distance:.085,kernel:.023,coarse:.105,
 iterations:5,limit:192,minInliers:36,translationPrior:2,rotationPrior:9}

export type ScanUpdate={pose:Pose;matches:number;rmse:number;iterations:number;used:number;accepted:boolean;shift:number;turn:number;conditioning:number}
const clampLength=(x:V,max:number)=>norm(x)>max?scale(x,max/norm(x)):x
/** Point-to-plane registration against measured, locally planar cells.
 * Pose updates use a world translation and a left rotation at the sensor
 * origin. The axis prior is about the measured relative pose, not ground truth. */
export class PlaneAtlas{
 options:ScanOptions
 private cells=new Map<number,Patch>()
 scans=0
 constructor(options:Partial<ScanOptions>={}){
  this.options={...indoorRegistration,...options}
  const p=this.options
  if(!(p.size>0&&p.distance>0&&p.kernel>0&&p.coarse>0&&p.limit>=8&&p.iterations>=1&&Number.isInteger(p.iterations)&&p.minInliers>=6&&p.translationPrior>0&&p.rotationPrior>0))throw Error('Invalid plane atlas')
 }
 get size(){return this.cells.size}
 integrate(pose:Pose,cloud:V[]){
  const size=this.options.size,changed=new Set<Patch>()
  for(const x of cloud){
   const p=add(pose.p,rotate(pose.q,x))
   const k=key(Math.floor(p[0]/size),Math.floor(p[1]/size),Math.floor(p[2]/size))
   let a=this.cells.get(k)
   if(!a){a=new Patch();this.cells.set(k,a)}
   if(a.count>=this.options.limit)continue
   a.push(p,this.options.limit)
   if(a.count>=a.next)changed.add(a)
  }
  for(const a of changed)a.update(size)
  this.scans++
 }
 /** First point from each local voxel. This is independent from atlas keys. */
 sparse(cloud:V[]){
  const r=this.options.coarse,visited=new Set<number>(),out:V[]=[]
  for(const x of cloud){
   const k=key(Math.floor(x[0]/r),Math.floor(x[1]/r),Math.floor(x[2]/r))
   if(!visited.has(k)){out.push(x);visited.add(k)}
  }
  return out
 }
 private nearest(x:number,y:number,z:number){
  const a=this.options.size
  const i=Math.floor(x/a-.5),j=Math.floor(y/a-.5),k=Math.floor(z/a-.5)
  const base=key(i,j,k)
  let hit:Patch|undefined,best=.95*a*a
  for(let u=base;u<=base+slab;u+=slab)for(let v=u;v<=u+stride;v+=stride)for(let w=v;w<=v+1;w++){
   const h=this.cells.get(w)
   if(!h?.n)continue
   const p=h.p,d=(x-p[0])**2+(y-p[1])**2+(z-p[2])**2
   if(d<best){hit=h;best=d}
  }
  return hit
 }
 fit(prior:Pose,cloud:V[]){
  const c=this.options,probe=this.sparse(cloud)
  const result:ScanUpdate={pose:prior,used:probe.length,matches:0,rmse:0,iterations:0,accepted:false,shift:0,turn:0,conditioning:0}
  const H=vec(36),b=vec(6),L=new Factor(6),j=vec(6)
  let p=prior.p,q=prior.q
  for(let pass=0;pass<c.iterations;pass++){
   H.fill(0);b.fill(0)
   let count=0,sq=0
   for(const local of probe){
    const r=rotate(q,local),x=p[0]+r[0],y=p[1]+r[1],z=p[2]+r[2]
    const patch=this.nearest(x,y,z)
    if(!patch?.n)continue
    const n=patch.n,d=patch.p,e=n[0]*(x-d[0])+n[1]*(y-d[1])+n[2]*(z-d[2])
    if(Math.abs(e)>c.distance)continue
    const w=1/(1+(e/c.kernel)**2+(patch.roughness/c.kernel)**2)
    j.set(n);j.set(cross(r,n),3)
    for(let i=0;i<6;i++){
     const a=w*j[i]
     b[i]-=a*e
     for(let k=0;k<=i;k++)H[6*i+k]+=a*j[k]
    }
    count++;sq+=e*e
   }
   result.iterations=pass+1;result.matches=count
   if(count<c.minInliers)return result
   result.rmse=Math.sqrt(sq/count)
   const dp=sub(p,prior.p),rot=relativeAngle(q,prior.q)
   for(let i=0;i<6;i++){
    const w=i<3?c.translationPrior:c.rotationPrior
    H[i*7]+=w
    b[i]-=w*(i<3?dp[i]:rot[i-3])
    for(let k=0;k<i;k++)H[k*6+i]=H[i*6+k]
   }
   const dx=L.factor(H).solve(b)
   // Positive priors bound unconstrained updates. Report the smallest
   // normalized elimination pivot, not a formal inverse covariance.
   let min=Infinity
   for(let i=0;i<6;i++)min=Math.min(min,L.L[i*7]**2/(i<3?c.translationPrior:c.rotationPrior))
   result.conditioning=min
   const shift=clampLength([dx[0],dx[1],dx[2]],c.distance*.6)
   const turn=clampLength([dx[3],dx[4],dx[5]],.038)
   p=add(p,shift);q=qnorm(mul(expQ(turn),q))
   if(norm(shift)<.00010&&norm(turn)<.00006)break
  }
  result.shift=norm(sub(p,prior.p));result.turn=norm(relativeAngle(q,prior.q))
  if(result.shift>1.6*c.distance||result.turn>.085)return result
  result.pose={p,q};result.accepted=true
  return result
 }
 /** Diagnostic readonly snapshots, used for point-plane inspection. */
 patches(){
  const out:{p:V;n:V;count:number;rms:number}[]=[]
  for(const c of this.cells.values())if(c.n)out.push({p:[...c.p],n:[...c.n],count:c.count,rms:c.roughness})
  return out
 }
}
function relativeAngle(q:Q,p:Q){return logQ(mul(q,conj(p)))}
