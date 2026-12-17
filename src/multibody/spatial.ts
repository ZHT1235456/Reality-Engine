/** Spatial vectors [angular, linear] in link coordinates. Revolute and prismatic 1-DOF trees. */
import {zero,add,sub,plus,scale,unit,dot,cross,rotate,unrotate,identity,expQ,mul,conj,rotation,diag,madd,times,mm,type M,type V,type Q} from '../math/linear.ts'
import {parallelAxis} from '../geometry/shapes.ts'
export type Spatial=[number,number,number,number,number,number]
type Matrix=Spatial[]
export interface Link{
 name:string;parent:number;kind:'R'|'P';axis:V;offset:V;rest?:Q
 mass:number;com:V;inertia:M;armature?:number
}
const pair=(x:V,y:V):Spatial=>[...x,...y]
const ang=(v:Spatial):V=>[v[0],v[1],v[2]]
const lin=(v:Spatial):V=>[v[3],v[4],v[5]]
const zero6=():Spatial=>[0,0,0,0,0,0]
const dot6=(x:Spatial,y:Spatial)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2]+x[3]*y[3]+x[4]*y[4]+x[5]*y[5]
const sum=(a:Spatial,b:Spatial,s=1):Spatial=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2],a[3]+s*b[3],a[4]+s*b[4],a[5]+s*b[5]]
const mul6=(a:Matrix,b:Spatial)=>a.map(row=>dot6(row,b)) as Spatial
const trans=(m:Matrix)=>m.map((_,j)=>m.map(r=>r[j]) as Spatial)
const prod=(a:Matrix,b:Matrix)=>{const bt=trans(b);return a.map(v=>mul6(bt,v))}
const skew=([x,y,z]:V):M=>[0,-z,y,z,0,-x,-y,x,0]
function block(a:M,b:M,c:M,d:M):Matrix{
 const row=(l:M,r:M,i:number):Spatial=>[l[i],l[i+1],l[i+2],r[i],r[i+1],r[i+2]]
 return [row(a,b,0),row(a,b,3),row(a,b,6),row(c,d,0),row(c,d,3),row(c,d,6)]
}
function spatialInertia(b:Link){
 const off=times(skew(b.com),b.mass)
 return block(madd(b.inertia,parallelAxis(b.mass,b.com)),off,times(off,-1),diag(b.mass))
}
const crm=(v:Spatial,u:Spatial)=>pair(cross(ang(v),ang(u)),add(cross(ang(v),lin(u)),cross(lin(v),ang(u))))
const crf=(v:Spatial,f:Spatial)=>pair(add(cross(ang(v),ang(f)),cross(lin(v),lin(f))),cross(ang(v),lin(f)))
export type Kinematics={p:V;q:Q;X:Matrix;XT:Matrix;S:Spatial;v:Spatial;c:Spatial}
export function wrench(k:Kinematics,point:V,force:V,torque=zero()):Spatial{
 return pair(unrotate(k.q,add(torque,cross(sub(point,k.p),force))),unrotate(k.q,force))
}
export function pointState(k:Kinematics,local:V){
 return {p:add(k.p,rotate(k.q,local)),v:rotate(k.q,add(lin(k.v),cross(ang(k.v),local)))}
}
export class Tree{
 links:Link[];inertias:Matrix[];gravity:V
 constructor(links:Link[],gravity:V=[0,-9.81,0]){
  this.links=links.map((l,i)=>{
   if(l.parent>=i||l.parent< -1||!Number.isInteger(l.parent)||l.mass<0||dot(l.axis,l.axis)<1e-20)throw Error('Invalid tree at '+l.name)
   return {...l,axis:unit(l.axis)}
  })
  this.inertias=links.map(spatialInertia);this.gravity=gravity
 }
 kinematics(q:number[],qd:number[]){
  if(q.length!==this.links.length||q.length!==qd.length)throw Error('Invalid tree state dimension')
  const k:Kinematics[]=[]
  this.links.forEach((l,i)=>{
   const parent=k[l.parent],r=l.rest??identity(),rev=l.kind==='R',s=l.axis
   const rot=rev?mul(r,expQ(s,q[i])):r,offset=rev?l.offset:plus(l.offset,rotate(r,s),q[i])
   const E=rotation(conj(rot)),X=block(E,diag(0),times(mm(E,skew(offset)),-1),E)
   const S=rev?pair(s,zero()):pair(zero(),s),vj=sum(zero6(),S,qd[i])
   const v=parent?sum(mul6(X,parent.v),vj):vj
   k.push({p:parent?add(parent.p,rotate(parent.q,offset)):offset,q:parent?mul(parent.q,rot):rot,X,XT:trans(X),S,v,c:crm(v,vj)})
  })
  return k
 }
 /** Recursive Newton–Euler, given q̈. External wrenches are about joint origins, in local frames. */
 inverse(q:number[],qd:number[],qdd:number[],external:Spatial[]=[]){
  const k=this.kinematics(q,qd),a:Spatial[]=[],f:Spatial[]=[],tau:number[]=[]
  const base=pair(zero(),scale(this.gravity,-1))
  this.links.forEach((l,i)=>{
   const {X,v,c,S}=k[i],I=this.inertias[i]
   a[i]=sum(sum(mul6(X,a[l.parent]??base),c),S,qdd[i])
   f[i]=sum(sum(mul6(I,a[i]),crf(v,mul6(I,v))),external[i]??zero6(),-1)
  })
  for(let i=k.length-1;i>=0;i--){
   const l=this.links[i],j=l.parent
   tau[i]=dot6(k[i].S,f[i])+(l.armature??0)*qdd[i]
   if(j>=0)f[j]=sum(f[j],mul6(k[i].XT,f[i]))
  }
  return tau
 }
 /** Featherstone ABA. No joint-space mass matrix inversion. */
 forward(q:number[],qd:number[],tau:number[],external:Spatial[]=[],pose?:Kinematics[]){
  const k=pose??this.kinematics(q,qd),IA=this.inertias.slice()
  const pa=k.map(({v},i)=>sum(crf(v,mul6(IA[i],v)),external[i]??zero6(),-1))
  const U:Spatial[]=[],d:number[]=[],u:number[]=[]
  for(let i=k.length-1;i>=0;i--){
   const l=this.links[i],j=l.parent,{X,XT,S,c}=k[i]
   U[i]=mul6(IA[i],S);d[i]=dot6(S,U[i])+(l.armature??0)
   if(!(d[i]>1e-16))throw Error('Singular articulated inertia: '+l.name)
   u[i]=tau[i]-dot6(S,pa[i])
   if(j>=0){
    const small=IA[i].map((r,j)=>sum(r,U[i],-U[i][j]/d[i]))
    const bias=sum(sum(pa[i],mul6(small,c)),U[i],u[i]/d[i])
    const delta=prod(XT,prod(small,X))
    IA[j]=IA[j].map((r,n)=>sum(r,delta[n]))
    pa[j]=sum(pa[j],mul6(XT,bias))
   }
  }
  const base=pair(zero(),scale(this.gravity,-1)),a:Spatial[]=[],qdd:number[]=[]
  this.links.forEach((l,i)=>{
   const {X,S,c}=k[i]
   const free=sum(mul6(X,a[l.parent]??base),c)
   qdd[i]=(u[i]-dot6(U[i],free))/d[i]
   a[i]=sum(free,S,qdd[i])
  })
  return qdd
 }
 jacobian(k:Kinematics[],id:number,point:V){
  const cols=this.links.map(()=>zero())
  for(let i=id;i>=0;i=this.links[i].parent){
   const l=this.links[i],axis=rotate(k[i].q,l.axis)
   cols[i]=l.kind==='R'?cross(axis,sub(point,k[i].p)):axis
  }
  return cols
 }
 energy(k:Kinematics[]){
  let kinetic=0,potential=0
  k.forEach((s,i)=>{
   kinetic+=.5*dot6(s.v,mul6(this.inertias[i],s.v))
   potential-=this.links[i].mass*dot(this.gravity,pointState(s,this.links[i].com).p)
  })
  return {kinetic,potential,total:kinetic+potential}
 }
}
