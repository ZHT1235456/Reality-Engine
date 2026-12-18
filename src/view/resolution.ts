/** Raster budget only. The physics frequency, sensor buffers, projection,
 * path-tracing resolution and browser layout are independent of this. */
export const displaySizes={
 balanced:'自动 · 2.07 MP',device:'设备 · ≤1.75×',
 hd:'1280 × 720',full:'1920 × 1080',quad:'2560 × 1440'
}
export type DisplaySize=keyof typeof displaySizes
export function rasterScale(key:DisplaySize,w:number,h:number,ratio:number,maxEdge:number){
 if(!(w>0&&h>0&&ratio>0&&maxEdge>0))throw Error('无效的视口尺寸')
 const current=Math.min(ratio,1.75),edge=maxEdge/Math.max(w,h)
 if(key==='device')return Math.min(edge,current)
 if(key==='balanced')return Math.min(edge,current,Math.sqrt(1920*1080/(w*h)))
 const height={hd:720,full:1080,quad:1440}[key]
 if(!height)throw Error('未知的像素预算')
 return Math.min(edge,16*height/(9*w),height/h)
}
