import {SaxesParser} from 'saxes'
import {type V,had,zero} from '../math/linear.ts'
import {type Geometry,type Entity,budgets} from './model.ts'
import {Assets,readText,numbers,scalar,fileType} from './assets.ts'
import {stl,obj} from './triangles.ts'

export type Attr=Record<string,string>
export type Tag={name:string;a:Attr;children:Tag[]}
export function xml(assets:Assets){
 const parser=new SaxesParser({xmlns:false}),stack:Tag[]=[]
 let root:Tag|undefined,count=0
 parser.on('doctype',()=>{throw Error('工程 XML 不接受文档类型或外部实体')})
 parser.on('opentag',({name,attributes})=>{
  if(stack.length>=160||++count>50000)throw Error('XML 层数或元素过多')
  if(name==='include'||name.includes(':'))throw Error('请先离线展开 include、宏和命名空间节点 '+name)
  const next:Tag={name,a:Object.assign(Object.create(null),attributes),children:[]}
  if(!stack.length)root=next
  else stack.at(-1)!.children.push(next)
  stack.push(next)
 })
 parser.on('closetag',()=>{stack.pop()})
 parser.write(readText(assets.entry)).close()
 if(!root)throw Error('空的机器人描述')
 return root
}
export const branch=(node:Tag,key:string)=>node.children.filter(k=>k.name===key)
export const first=(node:Tag,key:string)=>node.children.find(k=>k.name===key)
export const attr=(node:Tag,key:string)=>first(node,key)?.a
export const vector=(v?:string,alt:V=zero())=>v===undefined?alt:numbers(v,3) as V
export const num=(v?:string)=>v===undefined?undefined:scalar(v)
export const requireText=(text:string|undefined,field:string)=>{if(!text?.trim())throw Error('缺少 '+field);return text}
export const positiveAxis=(v:V)=>{if(Math.hypot(...v)<1e-10)throw Error('无效方向轴');return v}
export class RobotMeshes{
 assets:Assets;cache=new Map<string,Geometry>();size=0;count=0
 constructor(assets:Assets){this.assets=assets}
 read(file:string,k:V){
  if(k.some(x=>x===0))throw Error('网格比例不能为零')
  const f=this.assets.resolve(file),id=JSON.stringify([f.name,k])
  const old=this.cache.get(id)
  if(old)return old
  const ext=fileType(f.name)
  let groups:Entity[]
  if(ext==='stl')groups=[stl(f,1)]
  else if(ext==='obj')groups=obj(f,1,this.assets)
  else throw Error('机器人描述的外部网格须为 STL 或 OBJ')
  const vertices:V[]=[],faces:number[][]=[]
  for(const g of groups){
   if(g.geometry.kind!=='mesh')throw Error('网格类型错误')
   const mesh=g.geometry.skin,base=vertices.length
   if((this.size+=mesh.vertices.length)>budgets.vertices||(this.count+=mesh.faces.length)>budgets.faces)throw Error('机器人组合网格超限')
   for(const v of mesh.vertices)vertices.push(had(v,k))
   for(const f of mesh.faces)faces.push(f.map(i=>i+base))
  }
  const geo:Geometry={kind:'mesh',skin:{vertices,faces}}
  this.cache.set(id,geo)
  return geo
 }
}
