import {axes,scale,sub,mv,cross,type M,type V} from '../math/linear.ts'
import {inner,vec,type Vec} from '../math/sparse.ts'
import {read3} from '../multibody/floating.ts'

export type ContactPlan={active:boolean;p:V;n:V;friction:number;maxLoad:number}
export type Preview={
 steps:ContactPlan[][];dt:number;mass:number;inverseInertia:M;com:V;gravity:V;speed:V
 error:V;angle:V;velocityError:V;omega:V
 weights:number[];rates:number[];regularization:number
}
/** Euclidean projection onto {0 <= Fn <= cap, |Ft| <= μ Fn}. */
export function cone(x:Vec,k:number,n:V,mu:number,cap:number){
 const a=x[k],b=x[k+1],c=x[k+2]
 const normal=a*n[0]+b*n[1]+c*n[2]
 const u=a-normal*n[0],v=b-normal*n[1],w=c-normal*n[2],t=Math.hypot(u,v,w)
 const d=t<=mu*normal?normal:(normal+mu*t)/(1+mu*mu)
 const load=Math.min(cap,Math.max(0,d)),r=t>0?Math.min(1,mu*load/t):0
 x[k]=load*n[0]+r*u;x[k+1]=load*n[1]+r*v;x[k+2]=load*n[2]+r*w
}
/** Condensed linear centroidal MPC. Input blocks are physical 3-D contact forces
 * normalized by a reference weight. An adjoint evaluates the exact gradient of
 * the discretized objective, with fixed moment arms within the convex solve. */
export class CentroidalQP{
 preview:Preview;count:number;N:number;n:number;B:Vec;nominal:Vec;state:Vec;scale:number
 constructor(preview:Preview){
  const {steps,gravity,mass,inverseInertia:inv,com,speed,dt}=this.preview=preview
  const count=this.count=steps[0].length*3,N=this.N=steps.length
  const n=this.n=count*N
  this.state=vec((N+1)*12);this.B=vec(n*6);this.nominal=vec(n)
  const ref=this.scale=Math.max(1,Math.hypot(...gravity))*mass
  this.state.set([...preview.error,...preview.angle,...preview.velocityError,...preview.omega])
  for(let i=0;i<N;i++){
   const row=steps[i],active=row.filter(z=>z.active).length
   if(row.length*3!==count)throw Error('MPC contact dimension')
   for(let j=0;j<count/3;j++){
    if(!row[j].active)continue
    const arm=sub(sub(row[j].p,com),scale(speed,i*dt))
    for(let d=0;d<3;d++){
     const col=i*count+3*j+d
     this.B[col*6+d]=ref/mass
     this.B.set(mv(inv,cross(arm,scale(axes[d],ref))),col*6+3)
     this.nominal[col]=-gravity[d]*mass/(ref*active)
    }
   }
  }
 }
 project(x:Vec){
  const {steps}=this.preview
  for(let i=0;i<this.N;i++)for(let j=0;j<this.count/3;j++){
   const p=steps[i][j],k=this.count*i+3*j
   if(!p.active)x[k]=x[k+1]=x[k+2]=0
   else cone(x,k,p.n,p.friction,p.maxLoad/this.scale)
  }
 }
 evaluate(u:Vec,grad?:Vec){
  const {N,count,state:x,B,nominal,preview:p}=this,{weights:w,rates:r,dt:h,regularization:lambda}=p
  const a=vec(6),lp=vec(6),lv=vec(6)
  let cost=0
  for(let i=0;i<N;i++){
   const k=12*i
   a.set(p.gravity);a[3]=a[4]=a[5]=0
   for(let j=count*i;j<count*(i+1);j++){
    const d=u[j]-nominal[j]
    cost+=lambda*d*d
    for(let l=0;l<6;l++)a[l]+=B[6*j+l]*u[j]
   }
   for(let l=0;l<6;l++){
    const v=x[k+6+l],b=k+12+l
    x[b]=x[k+l]+h*(v+.5*h*a[l]);x[b+6]=v+h*a[l]
    cost+=w[l]*(x[b]**2*r[l]**2+x[b+6]**2)
   }
  }
  if(grad)for(let i=N-1;i>=0;i--){
   const k=12*(i+1)
   for(let l=0;l<6;l++){
    lp[l]+=w[l]*r[l]*r[l]*x[k+l]
    lv[l]+=w[l]*x[k+6+l]
    a[l]=h*(lv[l]+.5*h*lp[l]);lv[l]+=h*lp[l]
   }
   for(let j=count*i;j<count*(i+1);j++){
    let v=lambda*(u[j]-nominal[j])
    for(let l=0;l<6;l++)v+=a[l]*B[6*j+l]
    grad[j]=v
   }
  }
  return cost*.5
 }
}
export class ForcePlanner{
 previous?:Vec
 L=7;initialCost=0;cost=0;iterations=0;projected=0
 solve(p:Preview,budget=20){
  const qp=new CentroidalQP(p),{n}=qp
  let last=this.previous?.length===n?this.previous.slice():qp.nominal.slice()
  qp.project(last)
  this.initialCost=qp.evaluate(last)
  const y=last.slice(),g=vec(n),diff=vec(n)
  let next=vec(n),t=1,L=Math.max(.1,this.L*.75)
  for(let j=0;j<budget;j++){
   const cost=qp.evaluate(y,g)
   for(let tries=0;;tries++){
    for(let i=0;i<n;i++)next[i]=y[i]-g[i]/L
    qp.project(next)
    for(let i=0;i<n;i++)diff[i]=next[i]-y[i]
    if(qp.evaluate(next)<=cost+inner(diff,g)+.5*L*inner(diff,diff)+1e-12)break
    if(tries>28)throw Error('Centroidal QP backtracking failed')
    L*=2
   }
   const tNext=.5*(1+Math.sqrt(1+4*t*t)),beta=(t-1)/tNext
   for(let i=0;i<n;i++)y[i]=next[i]+beta*(next[i]-last[i])
   t=tNext
   const old=last;last=next;next=old
   this.iterations=j+1
   if(inner(diff,diff)<1e-16)break
  }
  this.L=L;this.cost=qp.evaluate(last,g)
  for(let i=0;i<n;i++)diff[i]=last[i]-g[i]/L
  qp.project(diff);for(let i=0;i<n;i++)diff[i]-=last[i]
  this.projected=L*Math.sqrt(inner(diff,diff))
  this.previous=last
  return Array.from({length:qp.count/3},(_,i)=>scale(read3(last,i*3),qp.scale))
 }
}
