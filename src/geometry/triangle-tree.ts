import type {V} from '../math/linear.ts'
import type {Skin} from './loft.ts'

type Visit=(triangle:number)=>boolean|void
const group=8
const frozen=new WeakSet<Skin>()
/** Opt-in deep immutability permits sharing a boundary and its index
 * across shots without sharing mutable body or solver state. */
export function shareSurface(s:Skin){
 if(!frozen.has(s)){
  for(const v of s.vertices)Object.freeze(v)
  for(const f of s.faces)Object.freeze(f)
  Object.freeze(s.vertices);Object.freeze(s.faces);Object.freeze(s)
  frozen.add(s)
 }
 return s
}
export const sharedSurface=(s:Skin)=>frozen.has(s)
const trees=new WeakMap<Skin,TriangleTree>()
export function triangleTree(s:Skin){
 let t=trees.get(s)
 if(!t){t=new TriangleTree(s);trees.set(s,t)}
 return t
}

function partition(ids:Int32Array,from:number,until:number,k:number,c:Float64Array,axis:number){
 let l=from,r=until
 const value=(i:number)=>c[3*ids[i]+axis]
 const swap=(a:number,b:number)=>{const t=ids[a];ids[a]=ids[b];ids[b]=t}
 for(let it=0;r-l>1;it++){
  if(it>30){
   ids.subarray(l,r).sort((a,b)=>c[3*a+axis]-c[3*b+axis]||a-b)
   break
  }
  const a=value(l),b=value(r-1),v=value((l+r)>>1)
  const mid=Math.max(Math.min(a,b),Math.min(Math.max(a,b),v))
  let i=l,left=l,right=r
  while(i<right){
   const x=value(i)
   if(x<mid)swap(i++,left++)
   else if(x>mid)swap(i,--right)
   else i++
  }
  if(k<left)r=left
  else if(k>=right)l=right
  else break
 }
}

/** Stackless pre-order BVH. Coordinates are fixed in the collider's local
 * frame. The same immutable skin can be shared by instances and shots. */
export class TriangleTree{
 mesh:Skin
 order:Int32Array;start:Int32Array;end:Int32Array;escape:Int32Array
 boxes:Float64Array;bounds:Float64Array
 nodes=0;count:number
 constructor(mesh:Skin){
  this.mesh=mesh
  const {faces:f,vertices:v}=mesh,n=this.count=f.length
  if(!n)throw Error('三角面集合为空')
  const size=4*Math.ceil(n/group)+1
  const order=this.order=new Int32Array(n),start=this.start=new Int32Array(size),end=this.end=new Int32Array(size)
  const skip=this.escape=new Int32Array(size),boxes=this.boxes=new Float64Array(size*6)
  const bb=this.bounds=new Float64Array(n*6),centers=new Float64Array(n*3)
  for(let t=0;t<n;t++){
   if(f[t].length!==3)throw Error('输入需先三角化')
   const [a,b,c]=f[t]
   order[t]=t
   for(let j=0;j<3;j++){
    bb[t*6+j]=Math.min(v[a][j],v[b][j],v[c][j])
    bb[t*6+j+3]=Math.max(v[a][j],v[b][j],v[c][j])
    centers[t*3+j]=v[a][j]+v[b][j]+v[c][j]
   }
  }
  const build=(first:number,last:number)=>{
   const index=this.nodes++,k=index*6
   boxes[k]=boxes[k+1]=boxes[k+2]=Infinity
   boxes[k+3]=boxes[k+4]=boxes[k+5]=-Infinity
   for(let i=first;i<last;i++){
    const p=order[i]*6
    for(let j=0;j<3;j++){
     boxes[k+j]=Math.min(boxes[k+j],bb[p+j])
     boxes[k+3+j]=Math.max(boxes[k+3+j],bb[p+3+j])
    }
   }
   if(last-first<=group){start[index]=first;end[index]=last}
   else{
    let axis=0
    for(let j=1;j<3;j++)if(boxes[k+3+j]-boxes[k+j]>boxes[k+3+axis]-boxes[k+axis])axis=j
    const split=(first+last)>>1
    partition(order,first,last,split,centers,axis)
    build(first,split);build(split,last)
   }
   skip[index]=this.nodes
  }
  build(0,n)
  if(this.nodes>size)throw Error('三角形索引长度越界')
 }
 /** Callback can return true to stop. Touching boxes must not be skipped. */
 query(lo:V,hi:V,visit:Visit){
  const {boxes,order,start,end,bounds,escape}=this
  const [x,y,z]=lo,[u,v,w]=hi
  const outside=(b:Float64Array,i:number)=>b[i]>u||b[i+1]>v||b[i+2]>w||b[i+3]<x||b[i+4]<y||b[i+5]<z
  for(let i=0;i<this.nodes;){
   if(outside(boxes,6*i)){i=escape[i];continue}
   for(let j=start[i];j<end[i];j++){
    const t=order[j]
    if(!outside(bounds,t*6)&&visit(t))return true
   }
   i++
  }
  return false
 }
 /** Triangles touching n·x <= limit. For parallel support and rotational CCD. */
 below(n:V,limit:number,visit:Visit){
  const a=n[0]<0?3:0,b=n[1]<0?4:1,c=n[2]<0?5:2
  const outside=(q:Float64Array,i:number)=>n[0]*q[i+a]+n[1]*q[i+b]+n[2]*q[i+c]>limit
  const {boxes,order,start,end,bounds,escape}=this
  for(let i=0;i<this.nodes;){
   if(outside(boxes,6*i)){i=escape[i];continue}
   for(let j=start[i];j<end[i];j++){
    const t=order[j]
    if(!outside(bounds,t*6)&&visit(t))return true
   }
   i++
  }
  return false
 }
}

export function vertexFans(mesh:Skin){
 const first=new Int32Array(mesh.vertices.length).fill(-1),next=new Int32Array(3*mesh.faces.length)
 for(let j=0;j<mesh.faces.length;j++)for(let k=0;k<3;k++){
  const v=mesh.faces[j][k],i=3*j+k
  next[i]=first[v];first[v]=i
 }
 return {first,next}
}
