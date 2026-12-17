import type {Vec} from '../math/sparse.ts'
import type {V} from '../math/linear.ts'
import type {Region} from './mac.ts'

/** A pairwise quadrature remap, not a force on the liquid.
 * After advection we redistribute crowded equal-mass samples. For a
 * radial pair separation r -> r', retain centroid & mean velocity and
 * scale transverse relative velocity by r/r'. This conserves the linear
 * and orbital angular momentum of the point samples. The kinetic loss
 * is accumulated, not returned as resolved motion. Physical tracer paths
 * must be obtained from the velocity field when resampling is on. */
export class PairRemap{
 lo:V;hi:V;dim:number;spacing:number;bin:number;sy:number;sz:number
 head:Int32Array;link:Int32Array;loss=0;count=0;total=0;max=0
 constructor(spec:Region,count:number,spacing:number){
  const {lo,dx,cells}=spec
  this.lo=lo.map(x=>x+dx*.99e-6) as V
  this.hi=lo.map((x,i)=>x+dx*(cells[i]-.99e-6)) as V
  this.spacing=spacing;this.dim=cells[2]===1?2:3
  this.bin=dx
  this.sy=cells[0]+2;this.sz=this.sy*(cells[1]+2)
  this.head=new Int32Array(this.sz*(cells[2]+2));this.link=new Int32Array(count)
 }
 run(x:Vec,v:Vec,mass:number,cutoff:number,relax:number){
  const {head,link,lo,hi,sy,sz,dim,spacing}=this,inv=1/this.bin
  const d=spacing*cutoff,d2=d*d,depth=dim===3?sz:0
  head.fill(-1)
  let loss=0,count=0,total=0,max=0
  const limit=(i:number,j:number,u:number)=>u>0?Math.min(hi[i%3]-x[i],x[j]-lo[i%3])/u:
   u<0?Math.min(x[i]-lo[i%3],hi[i%3]-x[j])/(-u):Infinity
  for(let i=0;i<link.length;i++){
   const p=i*3
   const off=1+sy+sz+Math.floor((x[p]-lo[0])*inv)+sy*Math.floor((x[p+1]-lo[1])*inv)+sz*Math.floor((x[p+2]-lo[2])*inv)
   for(let z=off-depth;z<=off+depth;z+=sz)for(let y=z-sy;y<=z+sy;y+=sy)for(let c=y-1;c<=y+1;c++){
    for(let j=head[c];j>=0;j=link[j]){
     const q=j*3,X=x[p]-x[q],Y=x[p+1]-x[q+1],Z=x[p+2]-x[q+2],r2=X*X+Y*Y+Z*Z
     if(r2>=d2||r2<1e-28)continue
     const r=Math.sqrt(r2),k=Math.min(.5*relax*(d-r)/r,limit(p,q,X),limit(p+1,q+1,Y),limit(p+2,q+2,Z))
     if(k<=0)continue
     const ux=v[p]-v[q],uy=v[p+1]-v[q+1],uz=v[p+2]-v[q+2],normal=(ux*X+uy*Y+uz*Z)/r2
     const u=ux-X*normal,w=uy-Y*normal,t=uz-Z*normal
     const scale=1/(1+2*k),a=.5*(1-scale)
     x[p]+=k*X;x[q]-=k*X;x[p+1]+=k*Y;x[q+1]-=k*Y;x[p+2]+=k*Z;x[q+2]-=k*Z
     v[p]-=a*u;v[q]+=a*u;v[p+1]-=a*w;v[q+1]+=a*w;v[p+2]-=a*t;v[q+2]+=a*t
     loss+=.25*mass*(1-scale*scale)*(u*u+w*w+t*t)
     count++;total+=2*k*r;max=Math.max(max,k*r)
    }
   }
   link[i]=head[off];head[off]=i
  }
  this.loss+=loss;this.count+=count;this.total+=total;this.max=Math.max(this.max,max)
 }
}
