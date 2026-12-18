import type {Viewport} from './viewport.ts'

/** One-off diagnostic. Never called in the interactive timing window.
 * OpenGL starts at the lower left, the reported maximum uses image axes. */
export function compare8(a:Uint8Array,b:Uint8Array,width:number){
 if(!Number.isSafeInteger(width)||width<1||!a.length||a.length!==b.length||a.length%(4*width))throw Error('像素尺寸不匹配')
 let sum=0,sq=0,max=0,imax=-1,changed=0,above=0
 const pixels=a.length/4
 for(let k=0;k<a.length;k+=4){
  let peak=0
  for(let j=k;j<k+3;j++){
   const d=Math.abs(a[j]-b[j])
   if(d>peak)peak=d
   sum+=d;sq+=d*d
  }
  if(peak)changed++
  if(peak>8)above++
  if(peak>max){max=peak;imax=k/4}
 }
 return {pixels,mae:sum/(3*pixels),rmse:Math.sqrt(sq/(3*pixels)),max,changed,above,
  at:imax<0?null:[imax%width,pixels/width-1-Math.floor(imax/width)]}
}

export function checkImages(v:Viewport){
 const {renderer:r,instances:group,film}=v,gl=r.getContext()
 const {drawingBufferWidth:w,drawingBufferHeight:h}=gl
 if(!group||!group.clusters.length||v.dirty||r.getRenderTarget()||gl.isContextLost())throw Error('请等待观察视角稳定')
 if(!w||!h||w*h>9_000_000)throw Error('同帧检查上限为 900 万像素')
 const auto=r.info.autoReset
 function draw(p:Uint8Array,packed:boolean){
  r.info.reset()
  const render=()=>r.render(v.scene,v.camera)
  if(packed)group!.present(render)
  else render()
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p)
  if(gl.isContextLost()||!p[3])throw Error('图像读取失败')
  return {calls:r.info.render.calls,triangles:r.info.render.triangles}
 }
 const a=new Uint8Array(4*w*h),b=new Uint8Array(a.length)
 try{
  r.info.autoReset=false
  const direct=draw(a,false)
  const grouped=draw(b,true)
  const diff=compare8(a,b,w)
  draw(b,false)
  const repeat=compare8(a,b,w)
  return {scene:v.lab.def.id,tick:v.lastFrame!.tick,width:w,height:h,direct,grouped,diff,repeat}
 }finally{
  r.info.autoReset=auto
  if(film.finished)film.display()
  else v.dirty=true
 }
}
