import {DataTexture,RGBAFormat,FloatType} from 'three'
import {EXRExporter,ZIP_COMPRESSION} from 'three/examples/jsm/exporters/EXRExporter.js'

/** EXRExporter accepts a bottom-up DataTexture. The path tracer and
 * canvas UI both count from the top. Preserve unclipped FP32 samples. */
export async function linearEXR(data:Float32Array<ArrayBuffer>,w:number,h:number){
 if(data.length!==4*w*h)throw Error('线性帧大小不匹配。')
 const row=w*4,flipped=new Float32Array(data.length)
 for(let y=0;y<h;y++)flipped.set(data.subarray(y*row,(y+1)*row),(h-1-y)*row)
 const texture=new DataTexture(flipped,w,h,RGBAFormat,FloatType)
 try{return await new EXRExporter().parse(texture,{compression:ZIP_COMPRESSION,type:FloatType})}
 finally{texture.dispose()}
}
