import type {ReefGrid} from '../hydro/reef.ts'

export const coastalSamples=256

// Both surfaces must use *the same diagonal*. Even identical nodal depths
// do not prevent a thin film crossing a non-planar quad split the other way.
export function waterIndices(count:number){
 const idx:number[]=[]
 for(let j=0;j<count-1;j++)for(let i=0;i<count-1;i++){
  const k=j*count+i
  idx.push(k,k+count,k+1,k+1,k+count,k+count+1)
 }
 return idx
}

/** The fleet's zero-current display grid is fixed in world space. Reconstruct
 * the stationary bed once on its inner lattice with the same bilinear weights
 * as the replayed water. Coarsen only beyond the breaker's outer blend. */
export function reefVertices(g:ReefGrid,step:number){
 const {r:{x,z,r},bed,x0,z0,n,dx}=g
 const core=Math.ceil((1.08*r+1.32)/step)+1
 const half=core+Math.ceil(3/(3*step)),width=2*half+1
 const coord=(origin:number,i:number)=>Math.fround((Math.round(origin/step)+i+
  Math.sign(i)*2*Math.max(0,Math.abs(i)-core))*step)
 const vertices=new Float32Array(3*width*width)
 let p=0
 for(let j=-half;j<=half;j++)for(let i=-half;i<=half;i++){
  const u=coord(x,i),v=coord(z,j),s=(u-x0)/dx,t=(v-z0)/dx
  let h=-.58
  if(s>=0&&t>=0&&s<n-1&&t<n-1){
   const l=Math.floor(t)*n+Math.floor(s),a=s-Math.floor(s),b=t-Math.floor(t)
   h=(1-a)*(1-b)*bed[l]+a*(1-b)*bed[l+1]+(1-a)*b*bed[l+n]+a*b*bed[l+n+1]
  }
  const d=Math.max(0,Math.hypot(u-x,v-z)-r*1.08-1.5)
  vertices[p++]=u
  vertices[p++]=Math.max(-6.1,h-.92*d*d)
  vertices[p++]=v
 }
 return {vertices,width}
}
