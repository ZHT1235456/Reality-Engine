import {type V,Y,add,dot,plus,rotate,unrotate} from '../math/linear.ts'
import {type Box,radius} from '../geometry/shapes.ts'
import type {Body} from '../dynamics/body.ts'
import type {Point} from '../constraints/contact.ts'
import {type Terrain,terrainHeight} from '../environment/terrain.ts'
import {ease,relief} from '../environment/relief.ts'

/** Surface samples on the box faces. Include the middle of each skid and
 * bumper so a narrow crest is not supported solely by their outside corners. */
function skinNodes(s:Box){
 const count=s.half.map(v=>Math.ceil(2*v/.065)),out:V[]=[]
 for(let i=0;i<=count[0];i++)for(let j=0;j<=count[1];j++)for(let k=0;k<=count[2];k++){
  if(i>0&&j>0&&k>0&&i<count[0]&&j<count[1]&&k<count[2])continue
  out.push([i,j,k].map((a,d)=>(2*a/count[d]-1)*s.half[d]) as V)
 }
 return out
}
// Conservative upper envelope of sandRelief. Beyond the weathered
// shoulders always test the actual surface. Compaction never raises it.
export function ceiling(road:Pick<Terrain,'spec'>,x:number,z:number,r:number){
 const t=road.spec.road
 const high=Math.abs(z)+r
 if(high>8||x-r< -5.5||x+r>70||road.spec.stones)return Infinity
 const grade=t.grade*x+t.bank*z+r*(Math.abs(t.grade)+Math.abs(t.bank))
 const mound=Math.abs(x-t.location)<=t.halfWidth+r?Math.max(0,t.height):0
 const a=road.spec.sand!.relief
 // sin(u+du) <= sin(u) + |du|. The gate takes values in [0,1].
 const wave=Math.min(1,Math.sign(a)*Math.sin(.707*x+.16*z)+.726*r)
 let h=grade+mound+Math.abs(a)*Math.max(0,.052*wave+.0466)*ease(.52,1.48,Math.abs(x)+r)+1e-12
 if(high<=.88)return h
 // Each component of the noise gradient is bounded by 2*1.875.
 const cap=(v:number,s:number)=>Math.min(1,v+s*r)
 const dune=.23+.145*cap(Math.sin(.68*x+.56*z),.89)+.206*cap(relief(x*.3,z*.47,347),2.1)
 h+=ease(.88,3.4,high)*Math.max(0,dune)+.0024*ease(.88,1.6,high)
 if(high>2.5){
  const ridge=.39+.56*cap(relief(.123*x,.153*z,43),.74)+.17*cap(Math.sin(.66*z+.17*x),.69)
  h+=ease(2.5,17,high)*Math.max(0,ridge)
 }
 return h
}

/** Hard backing at the current deformed surface for non-wheel impacts.
 * Wheel loads alone do irreversible work in the reduced soil model. */
export function bedContacts(road:Terrain,a:Body,bodies:Body[]){
 // Spec elevations are constant over a run. Cache small-cell upper
 // bounds where the outer dunes are too steep for the part bound.
 const heights=new Map<number,number>()
 function upper(x:number,z:number){
  const m=Math.round(x*32),n=Math.round(z*32)
  if(Math.abs(m)>2400||Math.abs(n)>257)return Infinity
  const id=m*1024+n
  let h=heights.get(id)
  if(h===undefined){
   h=ceiling(road,m/32,n/32,.0221)
   heights.set(id,h)
  }
  return h
 }
 const groups=bodies.map(b=>b.colliders.map((c,k)=>{
  const s=c.shape
  if(s.kind==='plane')throw Error('不能使用无限平面作为车体')
  const nodes=(s.kind==='box'?skinNodes(s):s.kind==='hull'?s.vertices:[[0,0,0] as V]).map(v=>add(c.offset,rotate(c.q,v)))
  const key=a.id+':0|'+b.id+':'+k
  // Project a conservative box in body axes once per query.
  const r=s.kind==='sphere'?s.r:0,half:V=[r,r,r]
  for(const v of nodes)for(let d=0;d<3;d++)half[d]=Math.max(half[d],Math.abs(v[d]-c.offset[d]))
  return {b,c,k,key,nodes,r,half,reach:radius(s)}
 }))
 return (skin:number)=>{
  const contacts:Point[]=[]
  for(let i=0;i<bodies.length;i++){
   const b=bodies[i],up=unrotate(b.q,Y)
   for(const {c,k,key,nodes,r,half,reach} of groups[i]){
    const centre=b.world(c.offset),h=ceiling(road,centre[0],centre[2],reach)+3*skin
    const extent=Math.abs(up[0])*half[0]+Math.abs(up[1])*half[1]+Math.abs(up[2])*half[2]
    if(centre[1]-extent>h)continue
    for(const v of nodes){
     if(b.p[1]+dot(v,up)-r>h)continue
     let p=b.world(v)
     if(r)p=plus(p,road.near(p,r).n,-r)
     if(p[1]>upper(p[0],p[2])+3*skin)continue
     const base=terrainHeight(road.spec,p[0],p[2])
     if(base-p[1]< -3*skin)continue
     const gap=base-road.sand!.depth(p[0],p[2])-p[1]
     if(gap< -3*skin)continue
     const n=road.normal(p[0],p[2]),depth=n[1]*gap
     if(depth< -skin)continue
     const x=plus(p,n,.5*depth)
     contacts.push({a,b,tagA:'砂床',tagB:c.tag,indexA:0,indexB:k,key,n,x,depth,pre:dot(n,b.velocityAt(x)),tangentPlane:true})
    }
   }
  }
  return contacts
 }
}
