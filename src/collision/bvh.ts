import {bounds,radius,worldShape,type Bounds,type Geometry} from '../geometry/shapes.ts'
import {sub,norm,norm2,zero,type V,type Q,rotate,Y} from '../math/linear.ts'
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
function seal(b:Body){
 for(const c of b.colliders){
  if(c.shape.kind==='hull')for(const a of [c.shape.vertices,c.shape.faces]){
   for(const v of a)Object.freeze(v)
   Object.freeze(a)
  }
  if(c.shape.kind==='box')Object.freeze(c.shape.half)
  Object.freeze(c.shape);Object.freeze(c.offset);Object.freeze(c.q);Object.freeze(c)
 }
 Object.freeze(b.colliders)
}

/** An optional first level for a small mechanism with many colliders in
 * a mostly empty outdoor course. The sphere about each COM encloses the
 * whole body at every orientation. The swept COM interval includes both
 * the tangent and constant-acceleration predictions. Any uncertainty or
 * candidate delegates to the usual per-shape tree and TOI solver. */
function mechanism(bodies:Body[],disabled:Set<string>){
 if(bodies.some(b=>b.colliders.some(c=>c.refinement||c.shape.kind==='plane'&&b.invMass)))
  throw Error('机组包围盒不适用动态无限平面或细分表面')
 const members=bodies.map(b=>{
  seal(b)
  let r=0,arm=0
  for(const c of b.colliders){
   r=Math.max(r,norm(c.offset)+radius(c.shape))
   // The analytic sphere-sphere predictor extrapolates the tangent.
   if(c.shape.kind==='sphere')arm=Math.max(arm,norm(c.offset))
  }
  return {b,r,arm,dynamic:!!b.invMass,id:b.id,shapes:b.colliders,mask:b.mask,layer:b.layer,
   p:[...b.p],q:[...b.q],sweep:{lo:zero(),hi:zero()}}
 })
 const moving=members.filter(m=>m.dynamic),fixed=members.filter(m=>!m.dynamic)
 const exclusions:string[]=[],checks:[Bounds,Bounds][]=[],fixtures:Bounds[]=[]
 const live=(a:Body,b:Body)=>{
  if(!eligible(a,b))return false
  for(const key of [a.id+'|'+b.id,b.id+'|'+a.id]){
   if(disabled.has(key)){exclusions.push(key);return false}
  }
  return true
 }
 for(const [i,a] of moving.entries())for(let j=0;j<i;j++){
  const b=moving[j]
  if(live(a.b,b.b))checks.push([a.sweep,b.sweep])
 }
 for(const {b} of fixed)if(moving.some(a=>live(a.b,b)))
  for(const c of b.colliders)fixtures.push(bounds(worldShape(b,c)))
 const fleet:Bounds={lo:zero(),hi:zero()}
 return (all:Body[],skip:Set<string>,acc:Map<Body,V>,h:number,skin:number,fixedOnly=false)=>{
  if(all.length!==members.length)return false
  for(let i=0;i<members.length;i++){
   const m=members[i],b=all[i]
   if(m.b!==b||m.shapes!==b.colliders||m.dynamic!==!!b.invMass||m.id!==b.id||m.layer!==b.layer||m.mask!==b.mask)return false
   if(m.dynamic)continue
   if(norm2(b.v)||norm2(b.w))return false
   for(let d=0;d<3;d++)if(b.p[d]!==m.p[d])return false
   for(let d=0;d<4;d++)if(b.q[d]!==m.q[d])return false
  }
  for(let i=0;i<exclusions.length;i++)if(!skip.has(exclusions[i]))return false
  fleet.lo.fill(Infinity);fleet.hi.fill(-Infinity)
  for(const m of moving){
   const b=m.b,a=acc.get(b),{lo,hi}=m.sweep
   if(!a)return false
   const r=m.r+skin+1e-7+(m.arm?m.arm*norm(b.w)*h:0)
   for(let i=0;i<3;i++){
    const t=b.v[i]*h,margin=r+Math.abs(a[i])*h*h+1e-13*(Math.abs(b.p[i])+Math.abs(t))
    lo[i]=b.p[i]+Math.min(0,t)-margin
    hi[i]=b.p[i]+Math.max(0,t)+margin
    fleet.lo[i]=Math.min(fleet.lo[i],lo[i]);fleet.hi[i]=Math.max(fleet.hi[i],hi[i])
   }
  }
  if(!fixedOnly)for(let i=0;i<checks.length;i++)if(overlap(checks[i][0],checks[i][1]))return false
  for(let i=0;i<fixtures.length;i++)if(overlap(fleet,fixtures[i]))return false
  return true
 }
}

/** Dynamic AABB tree with fat leaves and a deterministic median rebuild for degenerate trees. */
export class BroadPhase{
 private fixed=new WeakMap<Body,{first:number;all:Proxy[];p:V;q:Q;shapes:Body['colliders']}>()
 /** Immutable fixtures opt in. Ordinary static objects stay editable.
  * Moving a fixed transform, replacing the set or reordering the bodies
  * invalidates the aggregate at the next query. */
 registerFixture(b:Body){
  if(b.invMass||b.colliders.some(s=>s.refinement))throw Error('仅可缓存固定基本碰撞体')
  seal(b)
  this.fixed.set(b,{first:-1,all:[],p:[...b.p],q:[...b.q],shapes:b.colliders})
 }
 clearSweep?:ReturnType<typeof mechanism>
 /** Opt-in only. Changing geometry requires replacing the collider array. */
 registerMechanism(bodies:Body[],disabled:Set<string>){this.clearSweep=mechanism(bodies,disabled)}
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
  for(const body of bodies){
   const record=body.invMass?undefined:this.fixed.get(body)
   const prev=record?.shapes===body.colliders?record:undefined
   const first=all.length
   if(prev&&prev.first===first&&prev.p.every((x,i)=>x===body.p[i])&&prev.q.every((x,i)=>x===body.q[i])){
    for(const p of prev.all)all.push(p)
    continue
   }
   for(let index=0;index<body.colliders.length;index++){
    const g=worldShape(body,body.colliders[index])
    all.push({...g,body,index,order:all.length,bounds:bounds(g)})
   }
   if(prev){
    prev.first=first;prev.p=[...body.p];prev.q=[...body.q]
    prev.all=all.slice(first)
   }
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
   if(!a.body.invMass||a.shape.kind==='plane')continue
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
    if(n.leaf){if(!n.leaf.body.invMass||a.order<n.leaf.order)tryPair(a,n.leaf)}
    else stack.push(n.left!,n.right!)
   }
  }
  return out.sort((x,y)=>x[0].order-y[0].order||x[1].order-y[1].order)
 }
}
