import {type Project,type Source,type ReadOptions,project,validateProject,toMeter} from './model.ts'
import {Assets,baseName,fileType,readText} from './assets.ts'
import {obj,stl} from './triangles.ts'
import {gltf} from './gltf.ts'
import {xml} from './xml.ts'
import {urdf} from './urdf.ts'
import {fromZip} from './archive.ts'
import {mjcf} from './mjcf.ts'

export async function readEngineering(sources:Source[],settings:ReadOptions={}):Promise<Project>{
 if(sources.length===1&&fileType(sources[0].name)==='zip'){
  const unpacked=fromZip(sources[0])
  if(unpacked.some(v=>fileType(v.name)==='zip'))throw Error('请先展开嵌套压缩包')
  sources=unpacked;settings={...settings,entry:undefined}
 }
 const assets=new Assets(sources,settings),f=assets.entry,name=baseName(f.name)
 const type=fileType(name)
 let data:Project
 switch(type){
  case 'reality':return validateProject(JSON.parse(readText(f)))
  case 'xml':case 'urdf':case 'mjcf':{
   const root=xml(assets)
   if(root.name==='robot')data=urdf(assets,root)
   else if(root.name==='mujoco')data=mjcf(assets,root)
   else throw Error('请输入 URDF robot 或 MJCF mujoco 工程')
   break
  }
  case 'glb':case 'gltf':data=gltf(assets);break
  case 'stp':case 'step':case 'igs':case 'iges':case 'brp':case 'brep':{
   const {cadFile}=await import('./occ.ts')
   data=await cadFile(assets);break
  }
  case 'obj':case 'stl':{
   const k=toMeter(settings.unit??(type==='obj'?'m':'mm')),up=settings.up??(type==='obj'?'Y':'Z')
   data=project(name,type==='obj'?'OBJ':'STL',up,type==='obj'?obj(f,k,assets):[stl(f,k)])
   assets.note('无固有单位，读取时按 1 单位 = '+k+' m 处理')
   break
  }
  default:throw Error('未知工程模型格式')
 }
 data.provenance=await assets.manifest()
 data.notes.push(...assets.notes)
 return validateProject(data)
}
