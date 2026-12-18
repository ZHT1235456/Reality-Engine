import {bounds,worldShape,type Bounds,type Geometry} from '../geometry/shapes.ts'
import {sub,type V,rotate,Y} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'

export type Proxy=Geometry & {body:Body;index:number;order:number;bounds:Bounds}
type Node={box:Bounds;leaf?:Proxy;left?:Node;right?:Node;parent?:Node;height:number}
function area(b:Bounds){const [x,y,z]=sub(b.hi,b.lo);return x*y+y*z+x*z}
function merge(a:Bounds,b:Bounds):Bounds{
 const x=a.lo,y=a.hi,z=b.lo,w=b.hi
 return {lo:[Math.min(x[0],z[0]),Math.min(x[1],z[1]),Math.min(x[2],z[2])],
 hi:[Math.max(y[0],w[0]),Math.max(y[1],w[1]),Math.max(y[2],w[2])]}
}
function expand(b:Bounds,m:number):Bounds{
 return {lo:b.lo.map(x=>x-m) as V,hi:b.hi.map(x=>x+m) as V}
}
function contains(a:Bounds,b:Bounds){
 for(let i=0;i<3;i++)if(a.lo[i]>b.lo[i]||a.hi[i]<b.hi[i])return false
 return true
}
export function overlap(a:Bounds,b:Bounds,margin=0){
 for(let i=0;i<3;i++)if(a.lo[i]>b.hi[i]+margin||a.hi[i]+margin<b.lo[i])return false
 return true
}
export function eligible(a:Body,b:Body){
 return a!==b&&!!(a.invMass||b.invMass)&&!!(a.mask&b.layer)&&!!(b.mask&a.layer)
}
function refit(n?:Node){
 while(n){
  if(!n.leaf){n.box=merge(n.left!.box,n.right!.box);n.height=1+Math.max(n.left!.height,n.right!.height)}
  n=n.parent
 }
}
/** Dynamic AABB tree with fat leaves and a deterministic median rebuild for degenerate trees. */
export class BroadPhase{
 root?:Node
 leaves=new Map<object,Node>()
 clear(){this.root=undefined;this.leaves.clear()}
 remove(node:Node){
  const p=node.parent
  if(!p){this.root=undefined;return}
  const sib=p.left===node?p.right!:p.left!,g=p.parent
  sib.parent=g
  if(!g)this.root=sib
  else if(g.left===p)g.left=sib
  else g.right=sib
  node.parent=undefined;refit(g)
 }
 insert(leaf:Node){
  if(!this.root){this.root=leaf;return}
  let n=this.root
  while(!n.leaf){
   const l=n.left!,r=n.right!
   n=area(merge(l.box,leaf.box))-area(l.box)<=area(merge(r.box,leaf.box))-area(r.box)?l:r
  }
  const g=n.parent,p:Node={left:n,right:leaf,parent:g,height:1,box:merge(n.box,leaf.box)}
  if(!g)this.root=p
  else if(g.left===n)g.left=p
  else g.right=p
  n.parent=p;leaf.parent=p;refit(p)
 }
 rebuild(nodes:Node[]):Node{
  if(nodes.length===1){nodes[0].parent=undefined;return nodes[0]}
  const box=nodes.map(n=>n.box).reduce(merge),d=sub(box.hi,box.lo),axis=d.indexOf(Math.max(...d))
  nodes.sort((a,b)=>a.box.lo[axis]+a.box.hi[axis]-b.box.lo[axis]-b.box.hi[axis])
  const mid=nodes.length>>1,left=this.rebuild(nodes.slice(0,mid)),right=this.rebuild(nodes.slice(mid))
  const n:Node={box,left,right,height:1+Math.max(left.height,right.height)}
  left.parent=right.parent=n;return n
 }
 proxies(bodies:Body[]){
  const all:Proxy[]=[]
  for(const body of bodies)for(let index=0;index<body.colliders.length;index++){
    const g=worldShape(body,body.colliders[index])
    all.push({...g,body,index,order:all.length,bounds:bounds(g)})
  }
  return all
 }
 pairs(bodies:Body[],margin:number,disabled:Set<string>=new Set(),all=this.proxies(bodies)){
  const planes:{p:Proxy;n:V}[]=[],live=new Set<object>()
  for(const a of all){
   if(a.shape.kind==='plane'){planes.push({p:a,n:rotate(a.q,Y)});continue}
   const key=a.body.colliders[a.index]
   live.add(key)
   let n=this.leaves.get(key)
   if(n){n.leaf=a;if(contains(n.box,a.bounds))continue;this.remove(n)}
   n={leaf:a,box:expand(a.bounds,0.02),height:0}
   this.leaves.set(key,n);this.insert(n)
  }
  for(const [key,n] of this.leaves)if(!live.has(key)){this.remove(n);this.leaves.delete(key)}
  if(this.root&&this.root.height>2*Math.ceil(Math.log2(live.size))+3)this.root=this.rebuild([...this.leaves.values()])
  const out:[Proxy,Proxy][]=[]
  function tryPair(a:Proxy,b:Proxy){
   if(!eligible(a.body,b.body)||!overlap(a.bounds,b.bounds,margin))return
   if(disabled.size&&(disabled.has(a.body.id+'|'+b.body.id)||disabled.has(b.body.id+'|'+a.body.id)))return
   out.push(a.order<b.order?[a,b]:[b,a])
  }
  for(const a of all){
   if(a.shape.kind==='plane')continue
   for(const {p,n} of planes){
    const {lo,hi}=a.bounds
    // A plane is infinite, but distant objects cannot be in its current
    // contact shell. CCD examines the full motion separately.
    const gap=n[0]*((n[0]>=0?lo:hi)[0]-p.p[0])+n[1]*((n[1]>=0?lo:hi)[1]-p.p[1])+n[2]*((n[2]>=0?lo:hi)[2]-p.p[2])
    if(gap<=margin+1e-10)tryPair(a,p)
   }
   if(!this.root)continue
   const stack=[this.root]
   while(stack.length){
    const n=stack.pop()!
    if(!overlap(a.bounds,n.box,margin))continue
    if(n.leaf){if(a.order<n.leaf.order)tryPair(a,n.leaf)}
    else stack.push(n.left!,n.right!)
   }
  }
  return out.sort((x,y)=>x[0].order-y[0].order||x[1].order-y[1].order)
 }
}
