import {clamp} from '../math/linear.ts'
export function ease(a:number,b:number,x:number){
 const u=clamp((x-a)/(b-a),0,1)
 return u*u*(3-2*u)
}
const fall=(u:number)=>u*u*u*(10+u*(6*u-15))
const mix=(a:number,b:number,u:number)=>a+(b-a)*u
function sample(x:number,z:number,seed:number){
 let u=Math.imul(x,0x517cc1b7)^Math.imul(z,0x27d4eb2d)^seed
 u=Math.imul(u^(u>>>16),0x7feb352d)
 u=Math.imul(u^(u>>>15),0x846ca68b)
 return ((u^(u>>>16))>>>0)/2147483648-1
}
/** Time-invariant C² interpolated noise for relief and aggregate colour. */
export function relief(x:number,z:number,seed=1){
 const i=Math.floor(x),j=Math.floor(z),u=fall(x-i),v=fall(z-j)
 return mix(mix(sample(i,j,seed),sample(i+1,j,seed),u),
  mix(sample(i,j+1,seed),sample(i+1,j+1,seed),u),v)
}
export function upland(x:number,z:number,octaves=5,seed=7){
 let value=0,w=1
 for(let i=0;i<octaves;i++){
  value+=w*relief(x,z,seed+i)
  w*=.48
  const a=x*1.84+z*.94
  z=z*1.84-x*.94
  x=a
 }
 return value
}
