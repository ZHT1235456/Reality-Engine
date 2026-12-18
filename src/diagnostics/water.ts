import type {V} from '../math/linear.ts'
import type {OpticalCells} from '../geometry/water-path.ts'

export function waterPacket(cells:OpticalCells){
 const {lo,size}=cells.spec
 const nx=64,ny=48,count=nx*ny
 const rays=new Float32Array(8*count)
 // Ray origins on six faces. For half the rays the direction is normal,
 // the rest enter toward a point on the opposite interior of the tank.
 let state=234567
 function sample(){state=(Math.imul(1664525,state)+1013904223)>>>0;return (state+.5)/2**32}
 for(let i=0;i<count;i++){
  const d=(i%6)>>1,high=i%2,axial=i<count/2
  for(let k=0;k<3;k++){
   const s=k===d?high:sample()
   rays[i*4+k]=lo[k]+s*size[k]
   rays[(count+i)*4+k]=k===d?(1-2*high)*size[k]:axial?0:size[k]*(sample()-s)
  }
 }
 return {rays,nx,ny,count}
}
export function waterError(cells:OpticalCells,pixels:Uint8Array){
 const {lo,size}=cells.spec
 const {rays,count}=waterPacket(cells)
 if(pixels.length!==count*4)throw Error('Mismatched ray count')
 const data=new DataView(pixels.buffer,pixels.byteOffset,pixels.byteLength)
 const rows=Array.from({length:count},(_,i)=>{
  const start=Array.from(rays.subarray(4*i,4*i+3)) as V
  const direction=Array.from(rays.subarray(4*(count+i),4*(count+i)+3)) as V
  // As in the shader, remove a possible float32 outward roundoff at
  // the tank boundary (do not change the ray direction or clip the path).
  const axis=(i%6)>>1
  start[axis]=lo[axis]+(i%2)*size[axis]
  const fp64=cells.path(start,direction),gpu=data.getFloat32(4*i,true)
  if(!(gpu>=0&&gpu<=Math.hypot(...size)+1e-5))throw Error('光程回读异常，无法完成校验。')
  return {i,start,direction,fp64,gpu,absolute:Math.abs(gpu-fp64)}
 })
 const delta=rows.map(v=>v.absolute).sort((a,b)=>a-b)
 const wet=rows.filter(v=>v.fp64>0).length,hit=rows.filter(v=>v.gpu>0).length
 if(wet>0&&!hit)throw Error('未读到非零水层长度。请检查显卡驱动。')
 const max=delta[count-1],p95=delta[Math.ceil(.95*count)-1]
 const rms=Math.sqrt(delta.reduce((s,v)=>s+v*v,0)/count)
 const tolerance=5e-5
 return {n:count,dimensions:cells.dims,units:'m',wet,hit,max,p95,rms,tolerance,aboveTolerance:delta.filter(x=>x>tolerance).length,rows}
}
