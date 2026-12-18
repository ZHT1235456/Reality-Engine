import {add,sub,scale,plus,unit,dot,cross,norm,norm2,rotate,unrotate,Y,clamp,axes,type V} from '../math/linear.ts'
import {sphereSurface,planeSurface} from './surface.ts'
import {vertices,faces,pointInBox,closestTriangle,type Box,type Hull,type Geometry} from '../geometry/shapes.ts'

/** n points from A to B. depth is signed, positive in compression. */
export type Hit={n:V;x:V;depth:number;facet?:boolean}
const flip=(hits:Hit[])=>hits.map(h=>({...h,n:scale(h.n,-1)}))
const worldVerts=(g:Geometry)=>vertices(g.shape as Box|Hull).map(v=>add(g.p,rotate(g.q,v)))
function planeContacts(a:Geometry,b:Geometry,margin:number):Hit[]{
 const n=rotate(a.q,Y)
 if(b.shape.kind==='plane')return []
 if(b.refinement)return reduce(planeSurface(a,b,margin))
 const r=b.shape.kind==='sphere'?b.shape.r:0
 const v=r?[plus(b.p,n,-r)]:worldVerts(b)
 const hits:Hit[]=[]
 for(const p of v){
  const depth=dot(n,sub(a.p,p))
  if(depth>=-margin)hits.push({n,x:plus(p,n,depth/2),depth})
 }
 return reduce(hits)
}
function sphereContacts(a:Geometry,b:Geometry,m:number):Hit[]{
 if(a.shape.kind!=='sphere')return []
 if(b.refinement){
  const hits=sphereSurface(a,b,m)
  // Select near points only after spanning the actual touching set.
  const touch=hits.filter(h=>h.depth>=-1e-8)
  const support=touch.length>=4?reduce(touch):touch.concat(reduce(hits.filter(h=>h.depth< -1e-8)).slice(0,4-touch.length))
  return support.map(h=>({...h,facet:true}))
 }
 const r=a.shape.r
 if(b.shape.kind==='sphere'){
  const d=sub(b.p,a.p),depth=r+b.shape.r-norm(d),n=unit(d)
  return depth>=-m?[{n,depth,x:plus(a.p,n,r-depth/2)}]:[]
 }
 const p=unrotate(b.q,sub(a.p,b.p))
 let nearest:V,inside=false,faceNormal:V=Y
 if(b.shape.kind==='box'){
  const h=b.shape.half
  nearest=pointInBox(p,h)
  if(norm2(sub(nearest,p))<1e-24){
   const gaps=h.map((x,i)=>x-Math.abs(p[i])),k=gaps.indexOf(Math.min(...gaps))
   faceNormal=scale(axes[k],p[k]>=0?1:-1)
   nearest=plus(p,faceNormal,gaps[k]);inside=true
  }
 }else if(b.shape.kind==='hull'){
  const vs=b.shape.vertices
  nearest=vs[0];let best=Infinity; inside=true
  for(const f of b.shape.faces){
    const x=vs[f[0]],n=unit(cross(sub(vs[f[1]],x),sub(vs[f[2]],x)))
    if(dot(sub(p,x),n)>0)inside=false
    for(let i=1;i<f.length-1;i++){
     const v=closestTriangle(p,x,vs[f[i]],vs[f[i+1]]),dist=norm2(sub(v,p))
     if(dist<best){nearest=v;best=dist;faceNormal=n}
    }
  }
 }else return []
 const diff=sub(nearest,p),depth=r+(inside?1:-1)*norm(diff)
 if(depth< -m)return []
 const n=rotate(b.q,inside?scale(unit(diff,faceNormal),-1):unit(diff,scale(faceNormal,-1)))
 return [{n,depth,x:plus(a.p,n,r-depth/2),facet:b.shape.kind==='hull'||undefined}]
}
type Poly={v:V[];f:{n:V;points:V[]}[];e:{a:V;b:V;dir:V}[]}
function poly(g:Geometry):Poly{
 const v=worldVerts(g),e:Poly['e']=[]
 const directed=g.shape.kind==='hull'?new Map<number,V>():undefined
 const f=faces(g.shape as Box|Hull).map(idx=>{
  const points=idx.map(i=>v[i])
  const n=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])))
  for(let i=0;i<idx.length;i++){
   const j=(i+1)%idx.length
   if(directed){
    // Shared diagonals in a tessellated planar face never contribute
    // a separating axis. Use one copy only of each *physical* edge.
    const other=directed.get(idx[j]*v.length+idx[i])
    if(!other){directed.set(idx[i]*v.length+idx[j],n);continue}
    if(dot(n,other)>1-1e-13)continue
   }else if(idx[i]>=idx[j])continue
   e.push({a:points[i],b:points[j],dir:unit(sub(points[j],points[i]))})
  }
  return {points,n}
 })
 return {v,e,f}
}
function clip(points:V[],n:V,x:V){
 const out:V[]=[]
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],da=dot(n,sub(a,x)),db=dot(n,sub(b,x))
  if(da<=1e-10)out.push(a)
  if((da< -1e-10&&db>1e-10)||(da>1e-10&&db< -1e-10))out.push(plus(a,sub(b,a),da/(da-db)))
 }
 return out
}
function reduce(hits:Hit[]){
 if(hits.length<=4)return hits
 const result=[hits.reduce((a,b)=>a.depth>=b.depth?a:b)]
 while(result.length<4){
  let score=1e-20,best:Hit|undefined
  for(const h of hits){
   const d=Math.min(...result.map(v=>norm2(sub(v.x,h.x))))
   if(d>score){score=d;best=h}
  }
  if(!best)break
  result.push(best)
 }
 return result
}
export function segmentPair(a:V,b:V,c:V,d:V):[V,V]{
 const u=sub(b,a),v=sub(d,c),w=sub(a,c),uu=norm2(u),vv=norm2(v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w)
 const det=uu*vv-uv*uv
 let s=det>1e-16*uu*vv?clamp((uv*vw-vv*uw)/det,0,1):0
 const t=vv?clamp((uv*s+vw)/vv,0,1):0
 s=uu?clamp((uv*t-uw)/uu,0,1):0
 return [plus(a,u,s),plus(c,v,t)]
}
const dotMax=(v:V[],n:V)=>{let max=-Infinity; for(const p of v)max=Math.max(max,dot(p,n));return max}
function unique(dirs:V[]){
 const out:V[]=[]
 for(const d of dirs)if(!out.some(v=>Math.abs(dot(v,d))>1-1e-10))out.push(d)
 return out
}
/** Reliable fallback when a GJK witness pair is only nanometres apart.
 * Any separating axis gives a lower bound on Euclidean separation.
 * Face planes alone are insufficient for a grazing edge/edge hit. */
export function axisSeparation(a:Geometry,b:Geometry){
 const A=poly(a),B=poly(b)
 let gap=-Infinity,n=Y
 const inspect=(d:V)=>{
  const inv=scale(d,-1)
  const f=-dotMax(A.v,d)-dotMax(B.v,inv),g=-dotMax(B.v,d)-dotMax(A.v,inv)
  if(f>gap){gap=f;n=d}
  if(g>gap){gap=g;n=inv}
 }
 for(const f of A.f)inspect(f.n)
 for(const f of B.f)inspect(f.n)
 if(gap>1e-8)return {gap,n}
 const du=unique(A.e.map(e=>e.dir)),dv=unique(B.e.map(e=>e.dir))
 for(const u of du)for(const v of dv){
  const d=cross(u,v)
  if(norm2(d)>1e-16)inspect(unit(d))
 }
 return {gap,n}
}
/** Clip all incident facets that meet the contact slab. In a triangular
 * hull the best-aligned triangle need not contain the support vertex,
 * and a flat reference polygon may be split into many triangles. */
function polyPatch(reference:Poly,incident:Poly,ref:Poly['f'][number],n:V,m:number){
 const hits:Hit[]=[],d=ref.n,point=ref.points[0]
 const front=incident.f.filter(f=>dot(f.n,d)<-1e-12&&f.points.some(v=>dot(d,sub(point,v))>=-m))
 for(const plane of reference.f){
  if(plane!==ref&&(dot(plane.n,d)<1-1e-12||Math.abs(dot(d,sub(plane.points[0],point)))>1e-9))continue
  const pts=plane.points
  const edges=pts.map((p,i)=>unit(cross(sub(pts[(i+1)%pts.length],p),d)))
  for(const f of front){
   let vs=f.points
   for(let i=0;i<pts.length&&vs.length;i++)vs=clip(vs,edges[i],pts[i])
   for(const p of vs){
    const depth=dot(d,sub(point,p))
    if(depth< -m)continue
    const x=plus(p,d,depth*.5)
    if(!hits.some(h=>norm2(sub(h.x,x))<1e-18))hits.push({n,depth,x})
   }
  }
 }
 return reduce(hits)
}
/** Full face + edge SAT with clipped manifolds. */
export function sat(a:Geometry,b:Geometry,m=1e-7):Hit[]{
 const A=poly(a),B=poly(b)
 let depth=Infinity,n=Y,edge=false,edgeA=Y,edgeB=Y
 function test(axis:V,da?:V,db?:V){
  const neg=scale(axis,-1)
  const ab=dotMax(A.v,axis)+dotMax(B.v,neg),ba=dotMax(B.v,axis)+dotMax(A.v,neg)
  const h=Math.min(ab,ba)
  if(h< -m)return false
  if(h<depth-(da?Math.max(1e-7,m*0.5):1e-12)){
   depth=h;n=ab<ba?axis:neg;edge=!!da
   if(da&&db){edgeA=da;edgeB=db}
  }
  return true
 }
 for(const d of unique([...A.f,...B.f].map(f=>f.n)))if(!test(d))return []
 const du=unique(A.e.map(e=>e.dir)),dv=unique(B.e.map(e=>e.dir))
 for(const u of du)for(const v of dv){
  const axis=cross(u,v)
  if(norm2(axis)>1e-16&&!test(unit(axis),u,v))return []
 }
 if(edge){
  function extreme(p:Poly,d:V,dir:V){
    return p.e.filter(e=>Math.abs(dot(e.dir,dir))>1-1e-9).reduce((a,b)=>dot(a.a,d)>dot(b.a,d)?a:b)
  }
  const e=extreme(A,n,edgeA),f=extreme(B,scale(n,-1),edgeB),[p,q]=segmentPair(e.a,e.b,f.a,f.b)
  return [{x:scale(add(p,q),0.5),n,depth}]
 }
 const find=(p:Poly,d:V)=>p.f.reduce((a,b)=>dot(a.n,d)>dot(b.n,d)?a:b)
 const fa=find(A,n),fb=find(B,scale(n,-1)),refA=dot(fa.n,n)>=-dot(fb.n,n)-1e-10
 const ref=refA?fa:fb,inc=refA?fb:fa,pts=ref.points
 if(a.shape.kind==='hull'||b.shape.kind==='hull')return polyPatch(refA?A:B,refA?B:A,ref,n,m)
 let verts=inc.points
 for(let i=0;i<pts.length;i++){
   const x=pts[i],y=pts[(i+1)%pts.length]
   verts=clip(verts,unit(cross(sub(y,x),ref.n)),x)
 }
 const hits:Hit[]=[]
 for(const v of verts){
   const d=dot(ref.n,sub(pts[0],v))
   if(d>=-m)hits.push({n,depth:d,x:plus(v,ref.n,d*0.5)})
 }
 return reduce(hits)
}
export function narrow(a:Geometry,b:Geometry,margin=1e-7):Hit[]{
 if(a.shape.kind==='plane')return planeContacts(a,b,margin)
 if(b.shape.kind==='plane')return flip(planeContacts(b,a,margin))
 if(a.shape.kind==='sphere')return sphereContacts(a,b,margin)
 if(b.shape.kind==='sphere')return flip(sphereContacts(b,a,margin))
 return sat(a,b,margin)
}
