import {inflateSync} from 'fflate'
import levels from '../../data/flange.json' with {type:'json'}
import {type V,add,sub,zero} from '../math/linear.ts'
import {type Stock,type AssemblyModel,Assembly,skin,tube,ball} from '../geometry/assembly.ts'
import {type Skin,requireClosed} from '../geometry/loft.ts'
import {shareSurface} from '../geometry/triangle-tree.ts'
import {turning} from '../geometry/turning.ts'
import {box,collider} from '../geometry/shapes.ts'
import {dop26} from '../exchange/topology.ts'

export const flangeInfo=levels.map(({source,um,n,m,volume})=>({source,um,n,m,volume}))
const meshCache=new Map<number,Skin>()
export function flangeSkin(i:number){
 const old=meshCache.get(i)
 if(old)return old
 const a=levels[i]
 if(!a)throw Error('未知法兰离散级别')
 const bytes=inflateSync(Uint8Array.from(atob(a.packed),v=>v.charCodeAt(0)))
 if(bytes.length!==24*a.n+6*a.m)throw Error('F-116 面数据长度错误')
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const f=(j:number)=>d.getFloat64(j*8,true),t=(j:number)=>d.getUint16(24*a.n+j*2,true)
 const mesh:Skin={vertices:Array.from({length:a.n},(_,k)=>[f(3*k),f(3*k+1),f(3*k+2)]),
  faces:Array.from({length:a.m},(_,k)=>[t(3*k),t(3*k+1),t(3*k+2)])}
 requireClosed(mesh)
 meshCache.set(i,mesh)
 return mesh
}
export const clearanceHeight=.049
const steel=0x8595a0,iron=0x233244,trim=0xc1fb3f,mount=0x34465a
const seat=turning([[.0495,-.005],[.060,-.005],[.061,-.004],[.061,-.001],[.060,0],[.0495,0]],128)
const build=new Map<string,AssemblyModel>()
export function flangeAssembly(index:number,convex:boolean){
 const key=String(index)+convex
 const existing=build.get(key)
 if(existing)return existing
 const plate=flangeSkin(index)
 const base=new Assembly()
 const table='试件',housing='夹具',mounting='紧固件'
 for(const k of [table,housing,mounting])base.group(k)
 const put=(group:string,name:string,stock:Stock,p:V,color:number,material='al6061')=>{
  const item=base.add({name,stock,p,color,group,material,finish:material==='ss304'?'metal':material==='rubber'?'rubber':color===trim?'paint':'brushed',
   grain:stock.kind==='skin'?'turned':undefined})
  if(material!=='rubber')item.pbr={metal:color===trim?.18:group===table?.94:.77,roughness:color===trim?.32:group===table?.285:.29,twoSided:false}
 }
 put(table,'F-116 · 带键槽法兰',skin(plate),zero(),0xa2aeb9)
 put(housing,'环形支座',skin(seat),zero(),iron)
 put(housing,'对准标识圈',tube(.06112,.00048,.061,128),[0,-.0017,0],trim,'pom')
 for(let i=0;i<4;i++){
  const a=Math.PI*.5*i+.28,p:V=[.056*Math.cos(a),0,.056*Math.sin(a)]
  const at=(y:number)=>add(p,[0,y,0])
  const k=' · '+(i+1)
  put(housing,'立柱'+k,tube(.0048,.038,0,48),at(-.024),mount,'ss304')
  put(mounting,'上轴套'+k,tube(.00595,.005,.0048,48),at(-.0075),steel,'ss304')
  put(mounting,'下锁紧环'+k,tube(.0064,.006,.0048,48),at(-.040),steel,'ss304')
  put(mounting,'沉头支脚'+k,tube(.009,.004,0,48),at(-.045),iron)
  put(mounting,'脚垫'+k,tube(.008,.002),at(-.048),0x17212b,'rubber')
 }
 const result=base.build(),center=result.props.center
 // The flange carries the exact imported facets. The stand is represented
 // by the turned seat and a combined turned skin of each support foot.
 const part=collider(dop26(plate.vertices),sub(zero(),center),'法兰')
 if(!convex)part.refinement=plate
 result.colliders.push(part)
 const support=collider(box(.122,.005,.122),sub([0,-.0025,0],center),'环形支座')
 support.refinement={vertices:seat.vertices.map(p=>add(p,[0,.0025,0])),faces:seat.faces}
 result.colliders.push(support)
 for(const c of result.parts){
  if(!c.name.startsWith('立柱'))continue
  const outline=turning([[0,-.049],[.008,-.049],[.008,-.047],[.009,-.047],[.009,-.043],[.0064,-.043],
   [.0064,-.037],[.0048,-.037],[.0048,-.01],[.00595,-.01],[.00595,-.005],[0,-.005]],48)
  const proxy=collider(box(.018,.044,.018),sub(add(c.p,[0,-.003,0]),center),c.name)
  proxy.refinement={vertices:outline.vertices.map(p=>add(p,[0,.027,0])),faces:outline.faces}
  result.colliders.push(proxy)
 }
 for(const c of result.colliders)if(c.refinement)shareSurface(c.refinement)
 build.set(key,result)
 return result
}
export function probeAssembly(r:number){
 const a=new Assembly()
 a.add({name:'测量球',stock:ball(r),material:'ss304',color:0xd5fc53,finish:'paint',collision:true})
 return a.build()
}
