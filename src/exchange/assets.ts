import {type Source,type ReadOptions,finite,budgets} from './model.ts'

export const fileType=(name:string)=>name.toLowerCase().split('.').at(-1)!
export const baseName=(name:string)=>name.replaceAll('\\','/').split('/').at(-1)!
const text=new TextDecoder('utf-8',{fatal:true})
const supported=new Set(['obj','stl','gltf','glb','step','stp','brp','brep','iges','igs','xml','mjcf','urdf','reality'])
export const readText=(f:Source)=>text.decode(f.bytes)
export function scalar(x:string){
 if(typeof x!=='string'||!/^[+-]?(?:(?:\d+\.?\d*)|(?:\.\d+))(?:[eE][+-]?\d+)?$/.test(x))throw Error('非法数值 '+String(x).slice(0,64))
 return finite(Number(x),false,1e22)
}
export function numbers(v:string,k:number){
 const a=v.trim().split(/\s+/).map(scalar)
 if(a.length!==k)throw Error('需提供 '+k+' 个数值')
 return a
}
function path(value:string){
 const name=value.replaceAll('\\','/').normalize('NFC')
 const a:string[]=[]
 for(const part of name.split('/')){
  if(!part||part==='.')continue
  if(part==='..'){a.pop();continue}
  a.push(part)
 }
 return a.join('/')
}
/** Resolves only files that were supplied to this call. Does not use fetch,
 * the shell, ambient directories, a ROS installation or glTF script loaders. */
export class Assets{
 entry:Source;files:Source[];options:ReadOptions;notes:string[]=[];used=new Set<Source>()
 constructor(files:Source[],options:ReadOptions={}){
  const size=files.reduce((t,v)=>t+v.bytes.length,0)
  if(!files.length||files.length>budgets.files||size>budgets.total)throw Error('单次工程读取上限为 512 个文件、96 MiB')
  this.files=files;this.options=options
  const models=files.filter(f=>supported.has(fileType(f.name)))
  const top=models.filter(f=>['mjcf','xml','urdf','gltf','reality'].includes(fileType(f.name)))
  const entry=options.entry?files.find(f=>f.name===options.entry):top.length===1?top[0]:models.length===1?models[0]:null
  if(!entry)throw Error('请指定一个主文件，可同时选中网格与二进制依赖。')
  this.entry=entry;this.used.add(entry)
 }
 note(message:string){if(!this.notes.includes(message)&&this.notes.length<128)this.notes.push(message)}
 resolve(uri:string,owner=this.entry){
  if(typeof uri!=='string'||!uri||uri.length>2048||uri.includes('\0'))throw Error('材料或网格文件名无效')
  const file=decodeURIComponent(uri.replace(/^package:\/\//i,''))
  if(/^[a-z][\w+.-]*:|^[\\/]/i.test(file))throw Error('只接受选中的本地相对资源')
  const exact=path(path(owner.name).split('/').slice(0,-1).join('/')+'/'+file)
  const find=(test:(f:Source)=>boolean)=>{
   const a=this.files.filter(test)
   if(a.length>1)throw Error('存在同名依赖，无法唯一匹配 '+uri)
   return a[0]
  }
  const entry=find(f=>path(f.name)===exact)??find(f=>path(f.name).endsWith('/'+path(file)))??
   find(f=>baseName(f.name).toLowerCase()===baseName(file).toLowerCase())
  if(!entry)throw Error('请同时选中依赖文件 '+uri)
  this.used.add(entry)
  return entry
 }
 async manifest(){
  return Promise.all([...this.used].map(async({name,bytes})=>{
   const hash=globalThis.crypto?.subtle?await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>):undefined
   return {file:name,bytes:bytes.length,sha256:hash?Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''):undefined}
  }))
 }
}
