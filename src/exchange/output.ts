import type {Lab,Frame} from '../experiments/lab.ts'
import {type Payload} from './transfer.ts'
import {snapshot} from './snapshot.ts'
import {objText,binaryStl,encodeScene} from './writer.ts'
import {robotPackage,zipPackage} from './robot-writer.ts'

export const geometryTypes={
 glb:['GLB','二进制 · 保留层级与基色','m / Y ↑'],
 gltf:['glTF','自包含 · 文本与缓冲区','m / Y ↑'],
 stl:['STL','二进制 · 合并三角面','mm / Z ↑'],
 obj:['OBJ','按部件分组 · 无材质','m / Y ↑'],
 urdf:['URDF','关节、惯量与 STL 附件','ZIP / Z ↑'],
 reality:['.reality','可编辑的装配工程','SI'],
} as const
export type OutputFormat=keyof typeof geometryTypes
export function designFormat(f:OutputFormat){
 return f==='urdf'||f==='reality'
}
export function eligible(lab:Lab){
 return lab.rig.visuals.filter(v=>v.style!=='ground'&&(lab.rig.assemblies?.[v.id]?.parts.length||lab.w.get(v.id).colliders.some(c=>c.shape.kind!=='plane')))
}
export function modelFile(lab:Lab,f:Frame,type:OutputFormat,selected?:string):{suffix:string;data:Payload}{
 if(!Object.hasOwn(geometryTypes,type))throw Error('导出格式无效')
 if(designFormat(type)){
  const x=lab.rig.engineering
  if(!x)throw Error('该格式需要先在工程模型工作区创建装配')
  if(selected)throw Error('工程格式需要完整装配')
  if(type==='reality')return {suffix:'.reality',data:JSON.stringify({...x.design,density:lab.p.density??x.design.density})}
  return {suffix:'-urdf.zip',data:zipPackage(robotPackage(x.design,x.compiled).files)}
 }
 const s=snapshot(lab,f,selected)
 const suffix=(selected?'-'+selected.replace(/[^a-z0-9_-]/gi,'_'):'')+'.'+type
 return {suffix,data:type==='glb'?encodeScene(s,true):type==='gltf'?encodeScene(s,false):type==='obj'?objText(s):binaryStl(s.items)}
}
