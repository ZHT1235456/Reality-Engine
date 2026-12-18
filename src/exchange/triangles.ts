import {type V,sub,cross,norm,add,scale,dot,zero} from '../math/linear.ts'
import {type Entity,entity,materialColor,budgets} from './model.ts'
import type {Skin} from '../geometry/loft.ts'
import {type Source} from './model.ts'
import {type Assets,baseName,scalar,numbers,readText} from './assets.ts'

export function stl(f:Source,k:number){
 const data=f.bytes,view=new DataView(data.buffer,data.byteOffset,data.byteLength)
 const n=data.length>=84?view.getUint32(80,true):-1
 const skin:Skin={vertices:[],faces:[]}
 const {vertices:v,faces:g}=skin
 if(n>0&&84+50*n===data.byteLength){
  if(n>budgets.faces)throw Error('二进制 STL 面数超过限制')
  for(let i=0;i<n;i++){
   for(let j=0;j<3;j++){
    const u=96+50*i+12*j
    v.push([k*view.getFloat32(u,true),k*view.getFloat32(u+4,true),k*view.getFloat32(u+8,true)])
   }
   g.push([3*i,3*i+1,3*i+2])
  }
 }else{
  const text=readText(f)
  if(!/^\s*solid\b/i.test(text))throw Error('STL 长度、格式或文件头错误')
  const facets=text.matchAll(/\bfacet\b([\s\S]*?)\bendfacet\b/gi)
  let cursor=0
  for(const match of facets){
   if(g.length>=budgets.faces)throw Error('ASCII STL 面数超过限制')
   const a=match[1].trim().split(/\s+/)
   let t=0
   const token=(s:string)=>{if(a[t++]?.toLowerCase()!==s)throw Error('STL 三角面语法错误')}
   if(a[0]?.toLowerCase()==='normal'){
    token('normal');scalar(a[t++]);scalar(a[t++]);scalar(a[t++])
   }
   token('outer');token('loop')
   const i=v.length
   for(let j=0;j<3;j++){token('vertex');v.push([k*scalar(a[t++]),k*scalar(a[t++]),k*scalar(a[t++])])}
   token('endloop')
   if(t!==a.length)throw Error('STL 只支持三角面')
   if(/\b(?:facet|endfacet|vertex)\b/i.test(text.slice(cursor,match.index)))throw Error('不完整的 STL 三角面')
   cursor=match.index+match[0].length
   g.push([i,i+1,i+2])
  }
  if(!g.length||/\bfacet\b/i.test(text.slice(cursor))||!/\bendsolid\b/i.test(text.slice(cursor)))throw Error('STL 数据为空或末尾缺失')
 }
 return entity(baseName(f.name),{kind:'mesh',skin})
}
export function srgbColor(color:number[]){
 if(color.length<3||color.slice(0,3).some(x=>!Number.isFinite(x)||x<0||x>1))throw Error('颜色通道超出 [0,1]')
 const rgb=color.slice(0,3).map(x=>Math.round(255*(x<.0031308?12.92*x:1.055*x**(1/2.4)-.055)))
 return rgb[0]*65536+rgb[1]*256+rgb[2]
}
function signed(a:V,b:V,c:V,n:V){
 return dot(cross(sub(b,a),sub(c,b)),n)
}
/** Ear clipping on the polygon plane. For non-planar faces a diagonal
 * would change the represented surface. Require the caller to choose it. */
export function triangulate(indices:number[],v:V[]){
 if(indices.length<3||indices.length>1024)throw Error('OBJ 面顶点数非法或大于 1024')
 const f=indices.slice()
 if(f[0]===f.at(-1))f.pop()
 if(f.length===3)return [f]
 if(new Set(f).size!==f.length)throw Error('OBJ 多边形存在重复顶点')
 const a=v[f[0]]
 let vec=zero(),diam=0
 for(let i=1;i<f.length;i++){
  const d=sub(v[f[i]],a)
  diam=Math.max(diam,norm(d))
  if(i>1)vec=add(vec,cross(sub(v[f[i-1]],a),d))
 }
 const eps=diam*diam*1e-13
 if(norm(vec)<=eps)throw Error('OBJ 多边形退化')
 const n=scale(vec,1/norm(vec))
 for(const i of f)if(Math.abs(dot(n,sub(v[i],a)))>1e-5*diam)throw Error('OBJ 非共面多边形，请在建模软件中三角化')
 const out:number[][]=[]
 while(f.length>3){
  let clipped=false
  for(let i=0;i<f.length;i++){
   const u=f[(i+f.length-1)%f.length],w=f[i],z=f[(i+1)%f.length]
   const A=v[u],B=v[w],C=v[z],s=signed(A,B,C,n)
   if(s<=eps)continue
   let inside=false
   for(const k of f)if(k!==u&&k!==w&&k!==z){
    const p=v[k]
    if(signed(A,B,p,n)>=-eps&&signed(B,C,p,n)>=-eps&&signed(C,A,p,n)>=-eps){inside=true;break}
   }
   if(inside)continue
   out.push([u,w,z]);f.splice(i,1);clipped=true;break
  }
  if(!clipped)throw Error('OBJ 多边形自交或退化')
 }
 out.push(f)
 return out
}

export function obj(f:Source,k:number,library:Assets){
 const materials=new Map<string,number>()
 const all:V[]=[],out:Entity[]=[]
 let title=baseName(f.name),group='OBJ',paint='',color:string|undefined
 let tris:number[][]=[],count=0
 const flush=()=>{
  if(!tris.length)return
  const id=new Map<number,number>(),vertices:V[]=[]
  const faces=tris.map(t=>t.map(i=>{
   const j=id.get(i)
   if(j!==undefined)return j
   id.set(i,vertices.length);vertices.push(all[i]);return vertices.length-1
  }))
  const piece=entity(title,{kind:'mesh',skin:{vertices,faces}})
  piece.group=group
  if(color)piece.color=materials.get(color)??materialColor
  out.push(piece)
  if(out.length>budgets.parts)throw Error('OBJ 零件数超过限制')
  color=undefined;tris=[]
 }
 const lines=(f:Source)=>readText(f).replace(/\\\r?\n/g,' ').split(/\r?\n/).map(row=>row.split('#',1)[0].trim()).filter(r=>r)
 for(const row of lines(f)){
  const a=row.split(/\s+/),key=a.shift()!,value=a.join(' ')
  if(key==='v'){
   if(a.length<3||a.length>7||all.length>=budgets.vertices)throw Error('OBJ 顶点记录或数量非法')
   const w=a.length===4?scalar(a[3]):1
   if(w===0)throw Error('无穷远顶点')
   all.push(scale(a.slice(0,3).map(scalar) as V,k/w))
   if(a.length>=6)library.note('OBJ 顶点颜色未参与外观')
  }else if(key==='f'){
   const indices=a.map(el=>{
    const i=scalar(el.split('/')[0])
    const j=i>0?i-1:all.length+i
    if(!Number.isSafeInteger(i)||i===0||j<0||j>=all.length)throw Error('OBJ 面引用了未知顶点')
    return j
   })
   if(color===undefined)color=paint
   if(color!==paint)library.note('同一 OBJ 物体的多种表面使用其首个材质，保留连续封闭外壳')
   const g=triangulate(indices,all)
   if((count+=g.length)>budgets.faces)throw Error('OBJ 三角面超过限制')
   tris.push(...g)
  }else if(key==='o'){
   flush();title=value
  }else if(key==='g'){
   if(!tris.length)group=value
  }else if(key==='usemtl')paint=value
  else if(key==='mtllib'){
   let m:Source
   try{m=library.resolve(value,f)}catch{library.note('缺失或无法识别的 MTL，使用默认外观');continue}
   let label=''
   for(const q of lines(m)){
    if(q.startsWith('newmtl '))label=q.slice(7).trim()
    else if(label&&q.startsWith('Kd '))materials.set(label,srgbColor(numbers(q.slice(3),3)))
    else if(q.startsWith('map_'))library.note('不载入外部图像贴图')
   }
  }else if(!['vn','vt','vp','s'].includes(key))library.note('仅导入多边形，不支持的 OBJ 行 '+key)
 }
 flush()
 if(!out.length)throw Error('OBJ 中未找到多边形')
 return out
}
