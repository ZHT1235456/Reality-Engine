import {type Snapshot,type PartMesh,type SurfaceMesh,linearColor,worldVertex} from './snapshot.ts'
import {type V,sub,cross,unit} from '../math/linear.ts'
import {binaryArray} from '../sensors/export.ts'

function concat(parts:Uint8Array[]){
 const out=new Uint8Array(parts.reduce((n,s)=>n+s.length,0))
 let pos=0
 for(const s of parts){out.set(s,pos);pos+=s.length}
 return out
}
const utf8=new TextEncoder()
export function encodeScene(s:Snapshot,binary:true):Uint8Array
export function encodeScene(s:Snapshot,binary:false):string
export function encodeScene(s:Snapshot,binary:boolean):string|Uint8Array{
 const nodes:object[]=[],meshes:object[]=[],materials:object[]=[],bufferViews:object[]=[],accessors:object[]=[],chunks:Uint8Array[]=[]
 const byGeometry=new Map<SurfaceMesh,{POSITION:number;NORMAL:number;indices:number}>(),byMaterial=new Map<string,number>()
 const membership=new Map<string,number[]>()
 let pos=0
 function describe(data:Float32Array|Uint32Array,type:'VEC3'|'SCALAR',position=false){
  const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
  const block=bufferViews.length,id=accessors.length
  bufferViews.push({buffer:0,byteOffset:pos,byteLength:bytes.length,target:type==='SCALAR'?34963:34962})
  chunks.push(bytes);pos+=bytes.length
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  if(position)for(let i=0;i<data.length;i++){
   const j=i%3
   min[j]=Math.min(min[j],data[i]);max[j]=Math.max(max[j],data[i])
  }
  accessors.push({bufferView:block,type,count:type==='SCALAR'?data.length:data.length/3,componentType:data instanceof Uint32Array?5125:5126,...(position?{min,max}:{})})
  return id
 }
 for(const e of s.items){
  const d=e.data
  let set=byGeometry.get(d)
  if(!set){
   set={POSITION:describe(d.positions,'VEC3',true),NORMAL:describe(d.normals,'VEC3'),indices:describe(d.indices,'SCALAR')}
   byGeometry.set(d,set)
  }
  const {indices,...attributes}=set
  const code=[e.color,e.metal,e.roughness].join('_')
  if(!byMaterial.has(code)){
   byMaterial.set(code,materials.length)
   materials.push({pbrMetallicRoughness:{baseColorFactor:[...linearColor(e.color),1],metallicFactor:e.metal,roughnessFactor:e.roughness}})
  }
  const id=nodes.length
  nodes.push({name:e.name,translation:e.p,rotation:e.q,mesh:meshes.length,extras:{group:e.group,body:e.id}})
  meshes.push({name:e.name,primitives:[{attributes,indices,material:byMaterial.get(code)}]})
  if(!membership.has(e.id))membership.set(e.id,[])
  membership.get(e.id)!.push(id)
 }
 const roots:number[]=[]
 for(const [name,children] of membership){
  roots.push(nodes.length);nodes.push({name,children})
 }
 const buffer=concat(chunks)
 const doc={asset:{version:'2.0',generator:'Reality Engine'},scene:0,scenes:[{name:s.name,nodes:roots}],nodes,meshes,materials,accessors,bufferViews,
  buffers:[{byteLength:pos,...(binary?{}:{uri:'data:application/octet-stream;base64,'+binaryArray(buffer).base64})}],
  extras:{time_s:s.time,tick:s.tick,notes:s.notes}}
 const text=JSON.stringify(doc)
 if(!binary)return text
 const json=utf8.encode(text),m=Math.ceil(json.length/4)*4,total=28+m+pos
 const header=new Uint8Array(28+m),v=new DataView(header.buffer)
 for(const [i,n] of [0x46546c67,2,total,m,0x4e4f534a].entries())v.setUint32(4*i,n,true)
 header.fill(32,20,20+m);header.set(json,20)
 v.setUint32(20+m,pos,true);v.setUint32(24+m,0x004e4942,true)
 return concat([header,buffer])
}
/** STL has no unit or up-axis tag. Standalone output is mm Z-up.
 * URDF attachments are in metres in the visual's local coordinates. */
export function binaryStl(items:PartMesh[],standalone=true){
 const count=items.reduce((n,p)=>n+p.data.indices.length/3,0)
 const out=new Uint8Array(84+count*50),buf=new DataView(out.buffer)
 out.set(utf8.encode('Reality Engine / '+(standalone?'millimetres Z-up':'metres local')+' / triangle soup'))
 buf.setUint32(80,count,true)
 let next=84
 const put=(v:V)=>{for(const x of v){buf.setFloat32(next,x,true);next+=4}}
 for(const item of items){
  const {indices:idx}=item.data
  const vertex=(i:number):V=>{
   const p=worldVertex(item,idx[i],standalone?1000:1)
   return standalone?[p[0],-p[2],p[1]]:p
  }
  for(let j=0;j<idx.length;j+=3){
   const a=vertex(j),b=vertex(j+1),c=vertex(j+2)
   put(unit(cross(sub(b,a),sub(c,a))))
   put(a);put(b);put(c);next+=2
  }
 }
 return out
}
export function* objText(s:Snapshot){
 yield '# Reality Engine | metres Y-up | time '+s.time+' s\n'
 let base=1
 for(const e of s.items){
  const data=e.data,idx=data.indices,rows=['o '+e.name.replace(/[\r\n#\\]/g,'_')]
  for(let j=0;j<data.positions.length/3;j++)rows.push('v '+worldVertex(e,j).join(' '))
  for(let j=0;j<idx.length;j+=3)rows.push('f '+[base+idx[j],base+idx[j+1],base+idx[j+2]].join(' '))
  base+=data.positions.length/3
  yield rows.join('\n')+'\n'
 }
}
