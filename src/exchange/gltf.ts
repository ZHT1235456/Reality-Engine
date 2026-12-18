/** Static glTF 2.0 geometry. Accessors are decoded in the worker with explicit
 * byte limits. No browser image, scripting or network features are involved.
 * Bake the complete affine chain, including nonuniform scale and mirrors. */
import {type V,type M,diag,mm,mv,det,rotation,add} from '../math/linear.ts'
import {type Entity,attitude,budgets,entity,pose,finite,project} from './model.ts'
import {Assets,readText,fileType,baseName} from './assets.ts'
import {srgbColor} from './triangles.ts'

type Region={bufferView:number;byteOffset?:number}
type Accessor=Partial<Region>&{componentType:number;count:number;type:string;normalized?:boolean
 sparse?:{count:number;indices:Region&{componentType:number};values:Region}}
type Node={name?:string;matrix?:number[];translation?:V;rotation?:[number,number,number,number];scale?:V;mesh?:number;skin?:number;children?:number[]}
type Primitive={attributes:{POSITION:number};indices?:number;material?:number;mode?:number;targets?:unknown[]}
type Document={
 asset:{version:string};scene?:number;scenes?:{name?:string;nodes?:number[]}[];nodes:Node[]
 meshes:{name?:string;primitives:Primitive[]}[]
 accessors:Accessor[];bufferViews:({buffer:number;byteLength:number;byteStride?:number;byteOffset?:number})[]
 buffers:{uri?:string;byteLength:number}[]
 materials?:{name?:string;pbrMetallicRoughness?:{baseColorFactor?:number[];metallicFactor?:number;roughnessFactor?:number};alphaMode?:string}[]
 images?:unknown[];animations?:unknown[];extensionsRequired?:string[];extensionsUsed?:string[]
}
const guard=(ok:unknown,msg='文件结构或数组索引无效')=>{if(!ok)throw Error('glTF · '+msg)}
const integer=(i:number,max=budgets.total)=>{guard(Number.isSafeInteger(i)&&i>=0&&i<=max,'索引、长度或偏移越界');return i}
function at<T>(a:T[]|undefined,i:number):T{
 if(!Array.isArray(a)||!a[integer(i)])throw Error('glTF · 引用了不存在的对象')
 return a[i]
}
const triple=(x:V)=>{guard(x.length===3);return x.map(v=>finite(v)) as V}
function transform(n:Node){
 if(n.matrix){
  const m=n.matrix.map(x=>finite(x))
  guard(m.length===16&&m[3]===0&&m[7]===0&&m[11]===0&&m[15]===1&&!n.translation&&!n.scale&&!n.rotation,'节点矩阵非仿射或与 TRS 冲突')
  return {A:[m[0],m[4],m[8],m[1],m[5],m[9],m[2],m[6],m[10]] as M,t:m.slice(12,15) as V}
 }
 return {A:mm(rotation(attitude(n.rotation??[0,0,0,1])),diag(...triple(n.scale??[1,1,1]))),t:triple(n.translation??[0,0,0])}
}
function unpack(asset:Assets){
 const f=asset.entry
 if(fileType(f.name)!=='glb')return {doc:JSON.parse(readText(f)) as Document}
 const bin=f.bytes,view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
 const u=(i:number)=>view.getUint32(i,true)
 guard(bin.length>=20&&u(0)===0x46546c67&&u(4)===2&&u(8)===bin.length&&u(16)===0x4e4f534a,'GLB 文件头错误')
 let json:Uint8Array|undefined,raw:Uint8Array|undefined
 for(let i=12;i<bin.length;){
  const len=u(i),kind=u(i+4)
  guard(len%4===0&&i+8+len<=bin.length,'无效二进制块')
  const bytes=bin.subarray(i+8,i+8+len)
  if(kind===0x4e4f534a){guard(!json);json=bytes}
  else if(kind===0x004e4942){guard(!raw);raw=bytes}
  else asset.note('已跳过未知的 GLB 扩展块')
  i+=8+len
 }
 guard(json)
 return {doc:JSON.parse(readText({name:f.name,bytes:json!})) as Document,raw}
}
export function gltf(asset:Assets){
 const {doc:d,raw}=unpack(asset)
 guard(d.asset.version==='2.0','仅支持版本 2.0')
 if(d.extensionsRequired?.length)throw Error('请先展开 glTF 必需扩展 '+d.extensionsRequired.join(' / '))
 if(d.extensionsUsed?.length)asset.note('按基础 glTF 数据读取，忽略可选扩展')
 if(d.images?.length)asset.note('保留 PBR 基色、金属度和粗糙度，不读取图像贴图')
 if(d.animations?.length)asset.note('只取节点初始姿态，忽略动画')
 let size=0,nf=0,nv=0
 const buffers=d.buffers.map(({uri,byteLength},i)=>{
  const n=integer(byteLength)
  guard((size+=n)<=budgets.total,'解码数据超过预算')
  let bytes:Uint8Array
  if(uri===undefined){
   guard(i===0&&raw&&raw.length-n<=3)
   bytes=raw!
  }else if(uri.startsWith('data:')){
   guard(/^data:application\/(?:gltf-buffer|octet-stream);base64,/i.test(uri),'仅支持二进制数据 URI')
   const s=atob(uri.slice(uri.indexOf(',')+1))
   bytes=Uint8Array.from(s,c=>c.charCodeAt(0))
  }else bytes=asset.resolve(uri).bytes
  guard(bytes.length>=n,'缓冲区短于声明长度')
  return new DataView(bytes.buffer,bytes.byteOffset,n)
 })
 function reader(r:Region,type:number,width:number,count:number,tight=false){
  const v=at(d.bufferViews,r.bufferView),data=at(buffers,v.buffer)
  const bytes=type===5121?1:type===5123?2:type===5125||type===5126?4:0
  guard(bytes,'位置须为浮点，索引须为无符号整数')
  const off=integer(v.byteOffset??0),len=integer(v.byteLength),local=integer(r.byteOffset??0)
  const packed=width*bytes,stride=integer(v.byteStride??packed,252)
  guard(!tight||!v.byteStride,'稀疏数组须连续存放')
  guard(stride>=packed&&stride%bytes===0&&(off+local)%bytes===0&&off+len<=data.byteLength&&
   local+(count-1)*stride+packed<=len,'访问器越界或未对齐')
  return (i:number,c=0)=>{
   const pos=off+local+i*stride+c*bytes
   return type===5121?data.getUint8(pos):type===5123?data.getUint16(pos,true):type===5125?data.getUint32(pos,true):data.getFloat32(pos,true)
  }
 }
 function array(id:number,width:number){
  const a=at(d.accessors,id),n=integer(a.count,budgets.vertices)
  guard(n>0&&!a.normalized&&(width===3?a.type==='VEC3'&&a.componentType===5126:a.type==='SCALAR'&&a.componentType!==5126),'无效位置或索引访问器')
  const out=new Float64Array(n*width)
  if(a.bufferView!==undefined){
   const get=reader(a as Region,a.componentType,width,n)
   for(let i=0;i<n;i++)for(let j=0;j<width;j++)out[i*width+j]=get(i,j)
  }else guard(!a.byteOffset)
  if(a.sparse){
   const b=a.sparse,m=integer(b.count,n)
   guard(m>0&&b.indices.componentType!==5126)
   const index=reader(b.indices,b.indices.componentType,1,m,true),value=reader(b.values,a.componentType,width,m,true)
   let last=-1
   for(let i=0;i<m;i++){
    const k=index(i)
    guard(k>last&&k<n,'稀疏索引须递增')
    for(let j=0;j<width;j++)out[k*width+j]=value(i,j)
    last=k
   }
  }
  return out
 }
 const scene=d.scenes?at(d.scenes,d.scene??0):undefined
 const visited=new Set<number>(),items:Entity[]=[]
 function visit(i:number,A:M,t:V,group:string,depth:number){
  guard(!visited.has(i)&&depth<=128&&visited.size<20000,'节点循环、复用或嵌套过深')
  visited.add(i)
  const n=at(d.nodes,i),next=transform(n)
  guard(n.skin===undefined,'当前不支持蒙皮网格，请先烘焙')
  const m=mm(A,next.A),p=add(mv(A,next.t),t),mirrored=det(m)<0
  const name=n.name||'节点 '+(i+1)
  if(n.mesh!==undefined){
   const mesh=at(d.meshes,n.mesh)
   for(const [j,g] of mesh.primitives.entries()){
    guard(items.length<budgets.parts)
    if(g.targets?.length)throw Error('请先烘焙变形目标')
    const mode=g.mode??4
    guard([4,5,6].includes(mode),'只接受三角面、三角带和三角扇')
    const pos=array(g.attributes.POSITION,3),count=pos.length/3
    const ids=g.indices===undefined?null:array(g.indices,1),k=ids?.length??count
    guard(k>=3&&(mode!==4||k%3===0))
    guard((nf+=mode===4?k/3:k-2)<=budgets.faces&&(nv+=count)<=budgets.vertices,'网格实例化后超过面数限制')
    const vertices:V[]=[],faces:number[][]=[]
    for(let b=0;b<pos.length;b+=3)vertices.push(add(p,mv(m,[pos[b],pos[b+1],pos[b+2]])))
    const id=(c:number)=>integer(ids?ids[c]:c,count-1)
    for(let b=2;b<k;b+=mode===4?3:1){
     const a=id(mode===6?0:b-2),u=id(b-1),v=id(b)
     if(a!==u&&u!==v&&v!==a)faces.push(mirrored!==(mode===5&&b%2===1)?[u,a,v]:[a,u,v])
    }
    if(!faces.length)continue
    const mat=g.material===undefined?undefined:at(d.materials,g.material),s=mat?.pbrMetallicRoughness
    const part=entity((n.name||mesh.name||name)+(mesh.primitives.length>1?' · '+(j+1):''),{kind:'mesh',skin:{vertices,faces}},pose(),srgbColor(s?.baseColorFactor??[1,1,1]))
    part.group=group||name;part.metal=s?.metallicFactor??1;part.roughness=s?.roughnessFactor??1;part.material=mat?.name
    if(mat?.alphaMode&&mat.alphaMode!=='OPAQUE')asset.note('基础导入按不透明材质处理')
    items.push(part)
   }
  }
  for(const child of n.children??[])visit(child,m,p,name,depth+1)
 }
 guard(Array.isArray(d.nodes)&&d.nodes.length<=20000)
 if(scene){for(const i of scene.nodes??[])visit(i,diag(1),[0,0,0],'',0)}
 else{
  const children=new Set(d.nodes.flatMap(n=>n.children??[]))
  d.nodes.forEach((_,i)=>{if(!children.has(i))visit(i,diag(1),[0,0,0],'',0)})
  guard(visited.size===d.nodes.length,'无根节点')
 }
 asset.note('静态节点按统一刚体读取，保留各几何件及上级名称')
 return project(scene?.name||baseName(asset.entry.name),raw||fileType(asset.entry.name)==='glb'?'GLB':'glTF',asset.options.up??'Y',items)
}
