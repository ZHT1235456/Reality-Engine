/** Lawson flips in the ALREADY QUANTISED xy plane. Keep the outer and
 * through-hole constraints; only edges with two incident faces may flip.
 * In the mathematical y-up convention used here orient2d is negative for
 * counterclockwise points and incircle is positive for an interior point. */
import {orient2d,incircle} from 'robust-predicates'
type P=[number,number]
const ccw=(a:P,b:P,c:P)=>orient2d(a[0],a[1],b[0],b[1],c[0],c[1])<0
export function legalize(points:P[],tris:number[][]){
 const N=points.length,edges=new Map<number,number>(),work:number[]=[]
 function attach(i:number){
  const f=tris[i]
  for(let k=0;k<3;k++){
   const x=f[k],y=f[(k+1)%3]
   if(edges.has(N*x+y))throw Error('重复的平面有向边')
   edges.set(N*x+y,i*3+k)
   if(edges.has(N*y+x))work.push(N*x+y)
  }
 }
 function detach(i:number){
  const f=tris[i]
  for(let j=0;j<3;j++)edges.delete(N*f[j]+f[(j+1)%3])
 }
 for(let i=0;i<tris.length;i++)attach(i)
 let flips=0
 while(work.length){
  const edge=work.pop()!,a=Math.floor(edge/N),b=edge%N
  const u=edges.get(edge),v=edges.get(b*N+a)
  if(u===undefined||v===undefined)continue
  const i=Math.floor(u/3),j=Math.floor(v/3)
  const c=tris[i][(u+2)%3],d=tris[j][(v+2)%3]
  const A=points[a],B=points[b],C=points[c],D=points[d]
  if(!ccw(C,A,D)||!ccw(D,B,C))continue
  if(ccw(A,B,C)&&ccw(B,A,D)&&incircle(A[0],A[1],B[0],B[1],C[0],C[1],D[0],D[1])<=0)continue
  detach(i);detach(j)
  tris[i]=[c,a,d];tris[j]=[d,b,c]
  attach(i);attach(j)
  if(++flips>100*tris.length)throw Error('平面剖分未收敛')
 }
 for(const [a,b,c] of tris)if(!ccw(points[a],points[b],points[c]))throw Error('离散后的平面包含倒置三角形')
 return flips
}
