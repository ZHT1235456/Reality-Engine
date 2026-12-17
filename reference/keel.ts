import {type Body} from '../src/dynamics/body.ts'
import {type V,add,rotate,clamp} from '../src/math/linear.ts'
import {vertices,worldShape,faces} from '../src/geometry/shapes.ts'

/** Scoring only. Exact on the nominal full-width, piecewise planar bed
 * beneath the exercise area. On a ramp/shelf seam, a minimum can occur in
 * the interior of a collider edge. Include those intersections explicitly. */
export function keelClearance(hull:Body,depth:number,shoal:number){
 let low=Infinity
 const bed=(x:number)=>-depth+(shoal?clamp((x-1)/4.8,0,1)*(depth-shoal):0)
 const score=(p:V)=>{
  if(shoal&&(Math.abs(p[2])>6||p[0]>17.8))throw Error('Outside scoring footprint')
  low=Math.min(low,p[1]-bed(p[0]))
 }
 for(const c of hull.colliders){
  const {p,q,shape:s}=worldShape(hull,c)
  if(s.kind==='sphere'||s.kind==='plane')throw Error('Scoring requires polyhedral bodies')
  const pts=vertices(s).map(v=>add(p,rotate(q,v)))
  pts.forEach(score)
  if(!shoal||!pts.some(x=>x[0]>5.8)||!pts.some(x=>x[0]<5.8))continue
  for(const f of faces(s)){
   let a=pts[f.at(-1)!]
   for(const i of f){
    const b=pts[i]
    if((a[0]-5.8)*(b[0]-5.8)<0){
     const v=(5.8-a[0])/(b[0]-a[0])
     score([5.8,a[1]+(b[1]-a[1])*v,a[2]+(b[2]-a[2])*v])
    }
    a=b
   }
  }
 }
 return low
}
