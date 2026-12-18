import {loft} from '../geometry/loft.ts'
import {skin,type Point2} from '../geometry/assembly.ts'
import type {V} from '../math/linear.ts'

/** Constant-chamfer closed sections swept along X. All stations are in
 * metres [station, centre height, thickness, width, lateral centre]. */
export type Section=[number,number,number,number,number?]
export function formed(rows:Section[],corner=.005){
 return skin(loft(rows.map(([x,y,t,w,z=0])=>{
  const a=t/2,b=w/2,r=Math.min(corner,a*.82,b*.82)
  const yz:Point2[]=[[-a,-b+r],[-a+r,-b],[a-r,-b],[a,-b+r],[a,b-r],[a-r,b],[-a+r,b],[-a,b-r]]
  return yz.map(([h,u])=>[x,y+h,z+u] as V)
 })))
}
