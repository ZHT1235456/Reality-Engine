import type {Viewport} from './viewport.ts'

/** A rendering of the inspection scene, independent of the sensor model.
 * PNG is display-referred. EXR is the accumulated linear colour before EV. */
export async function capture(view:Viewport,format:'png'|'exr'){
 const {renderer:r,film}=view
 const ready=()=>!view.dirty&&(film.goal===0||film.finished)
 if(!ready())throw Error('请等当前采样完成。')
 const id=film.frameId
 if(format==='exr'){
  const {EXRExporter,ZIP_COMPRESSION}=await import('three/examples/jsm/exporters/EXRExporter.js')
  if(!ready()||film.frameId!==id||!film.finished||!film.source)throw Error('请在精细或摄影模式下定格画面。')
  return new EXRExporter().parse(r,film.source,{compression:ZIP_COMPRESSION,type:film.source.texture.type})
 }
 if(film.finished)film.display()
 else r.render(view.scene,view.camera)
 const blob=await new Promise<Blob>((resolve,reject)=>r.domElement.toBlob(b=>b?resolve(b):reject(Error('无法编码 PNG')),'image/png'))
 return new Uint8Array(await blob.arrayBuffer())
}
