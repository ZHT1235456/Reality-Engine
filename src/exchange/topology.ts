import {type V,add,sub,plus,cross,dot,norm,norm2,scale,zero,unit,diag} from '../math/linear.ts'
import {type Bounds,type MassPart,polyMass} from '../geometry/shapes.ts'
import {boxSkin,requireClosed,type Skin} from '../geometry/loft.ts'
import {findIntersection,pinchedVertex} from '../geometry/intersections.ts'
import {inertiaAt} from './model.ts'

export function extent(vs:Iterable<V>):Bounds{
 const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity]
 for(const v of vs)for(let i=0;i<3;i++){
  lo[i]=Math.min(lo[i],v[i]);hi[i]=Math.max(hi[i],v[i])
 }
 if(![...lo,...hi].every(Number.isFinite))throw Error('网格为空或包含非有限坐标')
 return {lo,hi}
}
export type MeshChecks={
 volume:number;area:number;removed:number;merged:number;boundary:number;nonmanifold:number;islands:number;flips:number;cavities:number;tolerance:number;pairs?:number;crossing?:[number,number]
}
export type Analyzed={
 skin:Skin;bounds:Bounds;report:MeshChecks;properties?:MassPart;warning?:string
}
function inside(point:V,triangles:number[],{vertices:v,faces:f}:Skin){
 // Generalized winding number. Called only for nested component bounds.
 let sum=0
 for(const i of triangles){
  const g=f[i],x=sub(v[g[0]],point),y=sub(v[g[1]],point),z=sub(v[g[2]],point)
  const a=norm(x),b=norm(y),c=norm(z)
  sum+=2*Math.atan2(dot(x,cross(y,z)),a*b*c+a*dot(y,z)+b*dot(x,z)+c*dot(x,y))
 }
 return Math.abs(sum)>2*Math.PI
}
const overlaps=(a:Bounds,b:Bounds,tol:number)=>a.lo.every((v,i)=>v<=b.hi[i]+tol&&b.lo[i]<=a.hi[i]+tol)
const covers=(a:Bounds,b:Bounds,tol:number)=>a.lo.every((v,i)=>v<=b.lo[i]+tol&&b.hi[i]<=a.hi[i]+tol)
const includes=(a:Bounds,p:V,t:number)=>p.every((v,i)=>v>=a.lo[i]-t&&v<=a.hi[i]+t)

function weld(src:Skin,tolerance:number){
 // Insert referenced vertices in fixed face order. Never fill an open
 // boundary. The finite tolerance is recorded in the part inspection.
 const map=new Map<string,number>()
 const vertices:V[]=[],faces:number[][]=[],cache=new Int32Array(src.vertices.length).fill(-1)
 let removed=0,merged=0,area=0
 const index=(i:number)=>{
  if(cache[i]>=0)return cache[i]
  const p=src.vertices[i]
  if(!p)throw Error('非法三角面索引')
  const k=Math.round(p[0]/tolerance)+','+Math.round(p[1]/tolerance)+','+Math.round(p[2]/tolerance)
  let v=map.get(k)
  if(v===undefined){v=vertices.length;map.set(k,v);vertices.push(p)}
  else merged++
  return cache[i]=v
 }
 for(const face of src.faces){
  const [i,j,k]=face.map(index),a=vertices[i],b=vertices[j],c=vertices[k]
  const twice=norm(cross(sub(b,a),sub(c,a)))
  if(twice<=tolerance*tolerance){removed++;continue}
  area+=twice*.5;faces.push([i,j,k])
 }
 if(!faces.length)throw Error('没有有效三角形')
 // Drop any isolated vertices created by a discarded zero-area face.
 if(removed){
  const renumber=new Int32Array(vertices.length).fill(-1)
  const kept:V[]=[]
  for(const f of faces)for(let j=0;j<3;j++){
   const i=f[j]
   if(renumber[i]<0){renumber[i]=kept.length;kept.push(vertices[i])}
   f[j]=renumber[i]
  }
  return {skin:{vertices:kept,faces},removed,merged,area}
 }
 return {skin:{vertices,faces},removed,merged,area}
}
export function analyzeSkin(source:Skin):Analyzed{
 const root=extent(source.vertices)
 const diagonal=norm(sub(root.hi,root.lo))
 const tolerance=Math.max(1e-12,diagonal*1e-8)
 const {skin,removed,merged,area}=weld(source,tolerance)
 const {faces,vertices}=skin,N=vertices.length
 const boundary=extent(vertices)
 const center=scale(add(boundary.hi,boundary.lo),.5)
 const report:MeshChecks={removed,merged,area,volume:0,boundary:0,nonmanifold:0,islands:0,flips:0,cavities:0,tolerance}
 const result:Analyzed={skin,bounds:boundary,report}
 const reject=(warning:string)=>({...result,warning})
 // Directed half edges. The sign stores the relative winding relation.
 const edges=new Map<number,number>(),other=new Int32Array(faces.length*3)
 for(let i=0;i<faces.length;i++){
  const tri=faces[i]
  for(let j=0;j<3;j++){
   const a=tri[j],b=tri[(j+1)%3],id=Math.min(a,b)*N+Math.max(a,b)
   const man=edges.get(id),ref=i*3+j
   if(man===undefined){edges.set(id,ref);report.boundary++;continue}
   if(man<0){report.nonmanifold++;continue}
   const sign=faces[Math.floor(man/3)][man%3]===a?-1:1
   other[ref]=sign*(1+man);other[man]=sign*(1+ref)
   edges.set(id,-1);report.boundary--
  }
 }
 if(report.nonmanifold)return reject('存在多于两个相邻面的非流形棱')
 if(report.boundary)return reject('存在 '+report.boundary+' 条开放棱，无法推断封闭实体')
 const pinch=pinchedVertex(skin,other)
 if(pinch>=0){report.nonmanifold++;return reject('顶点 '+pinch+' 处相邻面不组成单一环')}
 const signs=new Int8Array(faces.length),owner=new Int32Array(N).fill(-1)
 const islands:{faces:number[];bounds:Bounds;sample:V;flip:number}[]=[]
 const lock=(p:V)=>sub(p,center)
 for(let i=0;i<faces.length;i++){
  if(signs[i])continue
  if(islands.length>=256)return reject('独立闭合壳过多，请拆分装配件')
  const stack=[i],chunk:number[]=[],unique:number[]=[]
  signs[i]=1
  let volume6=0
  while(stack.length){
   const t=stack.pop()!,f=faces[t]
   chunk.push(t)
   volume6+=signs[t]*dot(lock(vertices[f[0]]),cross(lock(vertices[f[1]]),lock(vertices[f[2]])))
   for(let j=0;j<3;j++){
    const v=f[j]
    if(owner[v]<0){owner[v]=islands.length;unique.push(v)}
    else if(owner[v]!==islands.length){report.nonmanifold++;return reject('两个独立壳共用单点')}
    const match=other[3*t+j],s=Math.sign(match)*signs[t],k=Math.floor((Math.abs(match)-1)/3)
    if(!signs[k]){signs[k]=s;stack.push(k)}
    if(signs[k]!==s)return reject('封闭曲面不可一致定向')
   }
  }
  if(Math.abs(volume6)<tolerance**3)return reject('零体积或重叠重面')
  const bounds=extent(unique.map(j=>vertices[j]))
  islands.push({faces:chunk,bounds,sample:vertices[unique[0]],flip:Math.sign(volume6)})
 }
 report.islands=islands.length
 const found=findIntersection(skin)
 report.pairs=found.count
 if(found.over)return reject('潜在相交面过多，未能证明闭壳有效')
 if(found.pair){
  report.crossing=found.pair
  return reject('检测到自交或重叠，三角面序号 '+found.pair.join(' / '))
 }
 for(const a of islands){
  let n=0
  for(const b of islands){
   if(a===b||!overlaps(a.bounds,b.bounds,tolerance))continue
   if(covers(b.bounds,a.bounds,tolerance)){
    if(inside(a.sample,b.faces,skin))n++
   }else if(!covers(a.bounds,b.bounds,tolerance)&&includes(b.bounds,a.sample,tolerance)&&inside(a.sample,b.faces,skin)){
    return reject('独立壳疑似相交，需要先在 CAD 里布尔处理')
   }
  }
  if(n%2)report.cavities++
  const flip=n%2?-a.flip:a.flip
  for(const k of a.faces){
   if(signs[k]*flip<0){faces[k].reverse();report.flips++}
  }
 }
 try{
  // Translate before accumulating moments to avoid cancellation from a far CAD origin.
  const m=polyMass({kind:'hull',vertices:vertices.map(lock),faces},1)
  result.properties=inertiaAt({...m,center:add(m.center,center)})
  report.volume=m.mass
 }catch{return reject('积分的质量或惯性无效，请检查壳的相交和法向')}
 return result
}

/** Closed meshes have unit-density moments. An explicitly requested
 * envelope estimate is reported separately and never pretends to be one. */
export const noInertia=(center:V=zero()):MassPart=>({mass:0,center,inertia:diag(0)})

type ClipFace=V[]
/** Circumscribed support polytope. Clip a slightly padded AABB by the
 * 20 remaining support planes of a 26-direction discrete oriented polytope.
 * Convexity and containment are checked before enabling contacts. */
export function dop26(src:V[]){
 const {hi,lo}=extent(src)
 const span=norm(sub(hi,lo)),center=scale(add(hi,lo),.5)
 const eps=Math.max(1e-10,span*1e-8)
 const v=src.map(q=>sub(q,center))
 const size=plus(sub(hi,lo),[1,1,1],eps*4)
 const boxCorners=boxSkin(size)
 let polygons=boxCorners.faces.map(f=>f.map(i=>boxCorners.vertices[i]))
 for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
  if(Math.abs(x)+Math.abs(y)+Math.abs(z)<=1)continue
  const d=unit([x,y,z])
  let h=-Infinity
  for(const p of v)h=Math.max(h,dot(p,d))
  h+=eps*4
  const next:ClipFace[]=[],cap:V[]=[]
  const addUnique=(list:V[],p:V)=>{
   if(!list.some(q=>norm2(sub(q,p))<eps*eps*.001))list.push(p)
  }
  for(const f of polygons){
   const cut:V[]=[]
   let a=f.at(-1)!,u=dot(d,a)-h
   for(const b of f){
    const w=dot(d,b)-h
    if((u>0)!==(w>0)){
     const p=plus(a,sub(b,a),u/(u-w))
     addUnique(cut,p);addUnique(cap,p)
    }
    if(w<=0)addUnique(cut,b)
    a=b;u=w
   }
   if(cut.length>=3)next.push(cut)
  }
  if(cap.length>=3){
   const o=scale(cap.reduce(add,zero()),1/cap.length),e=unit(sub(cap[0],o)),g=cross(d,e)
   const angle=(p:V)=>Math.atan2(dot(sub(p,o),g),dot(sub(p,o),e))
   cap.sort((a,b)=>angle(a)-angle(b))
   next.push(cap)
  }
  polygons=next
 }
 const vertices:V[]=[],faces=polygons.map(poly=>poly.map(p=>{
  const j=vertices.findIndex(q=>norm2(sub(p,q))<eps*eps*.001)
  if(j>=0)return j
  vertices.push(p);return vertices.length-1
 }))
 const hull={kind:'hull' as const,vertices,faces}
 requireClosed(hull)
 for(const f of faces){
  // Sum the fan area vectors to avoid relying on two nearly collinear edges.
  const o=vertices[f[0]]
  let n=zero()
  for(let j=1;j<f.length-1;j++)n=add(n,cross(sub(vertices[f[j]],o),sub(vertices[f[j+1]],o)))
  if(norm(n)<=eps*eps*.01)throw Error('几何退化导致代理面过小')
  const u=scale(n,1/norm(n)),height=dot(u,o)
  for(const p of v)if(dot(p,u)>height+.03*eps)throw Error('外包代理未能覆盖整个装配件')
 }
 hull.vertices=vertices.map(v=>add(center,v))
 return hull
}
