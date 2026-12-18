import init,{type OpenCascade} from 'occt-import-js'
import type {V} from '../math/linear.ts'
import {Assets,fileType,baseName} from './assets.ts'
import {type Entity,toMeter,entity,pose,project,finite,budgets} from './model.ts'
import {srgbColor} from './triangles.ts'

let ready:Promise<OpenCascade>|undefined
async function start(){
 if(typeof process!=='undefined'&&process.versions?.node)return init({print(){}})
 const {default:url}=await import('occt-import-js/dist/occt-import-js.wasm?url')
 const bin=await fetch(url)
 if(!bin.ok)throw Error('无法读取内置 CAD 转换器')
 return init({wasmBinary:await bin.arrayBuffer(),print(){}})
}
export async function cadFile(assets:Assets){
 const type=fileType(assets.entry.name)
 const format=type==='stp'||type==='step'?'STEP':type==='iges'||type==='igs'?'IGES':'BREP'
 const k=format==='BREP'?toMeter(assets.options.unit??'mm'):1
 const distance=finite(assets.options.deflection??.0001,true,1)
 if(distance<1e-6)throw Error('弦偏差过小')
 const occt=await (ready??=start())
 const {success,root,meshes}=occt[format==='BREP'?'ReadBrepFile':format==='STEP'?'ReadStepFile':'ReadIgesFile'](assets.entry.bytes,
  {linearUnit:'meter',linearDeflectionType:'absolute_value',linearDeflection:distance/k,angularDeflection:.3})
 if(!success||!meshes?.length)throw Error('OCCT 未能从工程文件中提取三角面')
 const items:Entity[]=[]
 let nv=0,nf=0
 function read(node:typeof root,path:string,depth:number){
  if(depth>100)throw Error('CAD 装配层数超限')
  for(const index of node.meshes){
   const m=meshes[index],v=m.attributes.position.array,f=m.index.array
   const vertices:V[]=[],faces:number[][]=[]
   if(!f.length)continue
   if((nf+=f.length/3)>budgets.faces||(nv+=v.length/3)>budgets.vertices||items.length>=budgets.parts)throw Error('CAD 网格过大，请放宽弦偏差或拆分装配')
   for(let i=0;i<v.length;i+=3)vertices.push([v[i]*k,v[i+1]*k,v[i+2]*k])
   for(let i=0;i<f.length;i+=3)faces.push([f[i],f[i+1],f[i+2]])
   const e=entity(m.name||node.name||'实体 '+(index+1),{kind:'mesh',skin:{vertices,faces}},pose(),m.color?srgbColor(m.color):undefined)
   e.group=path||node.name||'实体'
   if(m.brep_faces?.some(f=>f.color))assets.note('仅保留实体主色，未细分面级着色')
   items.push(e)
  }
  for(const sub of node.children)read(sub,[path,node.name].filter(Boolean).join(' / '),depth+1)
 }
 read(root,'',0)
 assets.note('Open CASCADE · 目标弦偏差 '+(distance*1000).toPrecision(4)+' mm，角度 0.3 rad，质量按离散闭壳估算')
 assets.note('保留装配路径和三角面，未保留 B-Rep 曲面、工艺特征和装配约束')
 return project(root.name||baseName(assets.entry.name),format,assets.options.up??'Z',items)
}
