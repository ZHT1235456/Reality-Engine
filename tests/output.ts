import validator from 'gltf-validator'
import {createHash} from 'node:crypto'
import {type Payload,chunks,readRecipe,saveTransfer,unitBytes} from '../src/exchange/transfer.ts'
import {type OutputFormat,modelFile} from '../src/exchange/output.ts'
import {fromZip} from '../src/exchange/archive.ts'
import {readEngineering} from '../src/exchange/import.ts'
import {compile,placeMass} from '../src/exchange/physical.ts'
import {entity,project,pose,rpy,validateProject,type Project} from '../src/exchange/model.ts'
import {workcell} from '../src/experiments/workcell.ts'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {jsonParts,bodyCsv,bodyRows} from '../src/experiments/io.ts'
import {norm,sub,unit} from '../src/math/linear.ts'
import {metrology} from '../src/models/metrology.ts'
import {forward} from '../src/control/manipulator.ts'
import {experimentAsync,relative} from './harness.ts'

function binary(data:Payload){return Buffer.concat([...chunks(data)])}
const source=(l:Lab,kind:OutputFormat)=>{
 const {suffix,data}=modelFile(l,l.frame(),kind)
 return {name:'generated'+suffix,bytes:binary(data)}
}

export async function testOutput(){
 await experimentAsync(9,'多格式回读 · 真实刚体姿态、单位和朝向',async check=>{
  const g=entity('试样',{kind:'box',size:[.4,.2,.12]},pose([.5,0,0],rpy([.25,.47,-.18])),0x7f3c80)
  const a=project('box','RE','Y',[g])
  const l=new Lab(workcell(a),{clearance:290})
  l.push({body:'link0',point:[.1,.05,0],vector:[-.25,.27,.15]})
  for(let i=0;i<18;i++)l.step()
  const b=l.rig.primary,frame=l.frame()
  const ref=placeMass(l.rig.engineering!.compiled.models[0].parts[0].props,pose())
  const labCenter=b.p
  for(const fmt of ['obj','gltf','glb','stl'] as const){
   const data=source(l,fmt)
   const doc=await readEngineering([data]),c=compile(doc)
   const p=placeMass(c.models[0].props,c.frames[0])
   check(fmt+' 几何中心',norm(sub(p.center,labCenter)),1e-6,'m')
   check(fmt+' 体积',relative(p.mass,ref.mass),2e-6)
   if(fmt==='glb'||fmt==='gltf')check(fmt+' 颜色',+(doc.links[0].visual[0].color!==g.color),0)
   check(fmt+' 翻转三角形',c.report.links[0].parts[0].checks!.flips,0)
  }
  check('导出修改物理状态',+(JSON.stringify(frame)!==JSON.stringify(l.frame())),0)
  return {labCenter}
 })
 await experimentAsync(9,'五平台与测量臂 GLB · Khronos、绕序、逐件闭合',async check=>{
  const rows=[]
  for(const id of ['uav','ugv','humanoid','quadruped','usv','workcell']){
   const l=new Lab(getExperiment(id))
   l.step()
   const buf=source(l,'glb')
   const a=await validator.validateBytes(buf.bytes,{maxIssues:4})
   check(id+' 格式错误与警告',a.issues.numErrors+a.issues.numWarnings,0)
   const d=await readEngineering([buf]),r=compile(d,{proxy:'none'}).report
   const expected=Object.values(l.rig.assemblies!).reduce((n,s)=>n+s.parts.length,0)
   check(id+' 丢失零件',Math.abs(expected-r.parts),0)
   check(id+' 未闭合',+!r.release,0)
   check(id+' 翻转三角面',r.links[0].parts.reduce((n,g)=>n+(g.checks?.flips??0),0),0)
   rows.push({id,parts:r.parts,bytes:buf.bytes.length,triangles:r.triangles,validator:a.validatorVersion})
  }
  return {rows}
 })
 await experimentAsync(9,'URDF 压缩包 · 偏心关节、质心和惯量投影',async check=>{
  const p=metrology()
  p.links[1].joint!.anchor=[-.01,.004,.03]
  p.links[2].joint!.axis=unit([.3,.4,1])
  p.links[0].p=[.21,-.02,.38]
  p.links[0].q=rpy([.24,-.4,.54])
  const l=new Lab(workcell(p)),a=source(l,'urdf'),b=source(l,'urdf')
  check('相同设计压缩包不一致',+!a.bytes.equals(b.bytes),0)
  const d=await readEngineering([a])
  const a1=compile(p),a2=compile(d)
  check('连杆计数差',Math.abs(d.links.length-p.links.length),0)
  check('接触体计数差',Math.abs(a1.report.contacts-a2.report.contacts),0)
  const q=[0,.35,-.67,.08,.011]
  const evaluate=(s:Project)=>forward(s,q)
  const r=evaluate(p),s=evaluate(d)
  for(let i=0;i<r.length;i++){
   const x=placeMass(a1.models[i].props,r[i]),y=placeMass(a2.models[i].props,s[i])
   check(i+' 质心',norm(sub(x.center,y.center)),1e-10,'m')
   check(i+' 惯量',Math.hypot(...x.inertia.map((v,k)=>v-y.inertia[k])),1e-11,'kg·m²')
  }
  const copy=Buffer.from(a.bytes),view=new DataView(copy.buffer,copy.byteOffset,copy.byteLength)
  const start=view.getUint32(copy.length-6,true)
  copy[start+16]^=4
  let rejected=false
  try{fromZip({name:a.name,bytes:copy})}catch{rejected=true}
  check('CRC 损坏未拦截',+!rejected,0)
  return {sha256:createHash('sha256').update(a.bytes).digest('hex')}
 })
 await experimentAsync(9,'工程重放 · 分块读取长记录头与中文字符边界',async check=>{
  const doc=validateProject(metrology())
  doc.links[0].name='零件 }{ 跨块 🚀'
  const l=new Lab(workcell(doc),{drive:1})
  const frames=[l.frame()]
  l.act('axis1',15)
  for(let i=0;i<28;i++){l.step();frames.push(l.frame())}
  const archive=l.recipe(),b=new Blob([...chunks(jsonParts(archive,frames))])
  const header=await readRecipe(b)
  check('存档头改写',+(header!==JSON.stringify(archive)),0)
  const r=JSON.parse(header),restored=Lab.restore(getExperiment(r.scene,r.project),r)
  check('完整帧未复现',+(JSON.stringify(restored.frame())!==JSON.stringify(l.frame())),0)
  check('CSV 分行不一致',+(bodyCsv(frames)!==[...bodyRows(frames)].join('')),0)
  const value=['x','中Δ文 🧰','\ud83d','\ude80','e','🚗'.repeat(259),'ok']
  for(const n of [4,5,7,47,200])check('块 '+n+' B',+(Buffer.concat([...chunks(value,n)]).toString('utf8')!==value.join('')),0)
  return {bytes:b.size,tick:r.tick}
 })
 await experimentAsync(9,'二进制传输 · 2 MiB 边界、丢块和中断',async check=>{
  const buf=new Uint8Array(unitBytes*2+3)
  for(let i=0;i<buf.length;i++)buf[i]=(i*7+11)&255
  const hash=()=>createHash('sha256')
  const raw=hash(),status:{commit:boolean;seq:number;n:number}[]=[]
  let index=0,errors=0
  const end=async(commit:boolean,seq:number,n:number)=>{status.push({commit,seq,n})}
  const n=await saveTransfer(47,buf,async chunk=>{
   const v=new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength)
   if(v.getUint32(0,true)!==47||v.getUint32(4,true)!==index++)errors++
   raw.update(chunk.subarray(8))
  },end)
  const fail=await saveTransfer(46,buf,async()=>{throw Error('mock')},end).then(()=>1,()=>0)
  const ctrl=new AbortController()
  const canceled=await saveTransfer(45,buf,async()=>{ctrl.abort()},end,undefined,ctrl.signal).then(()=>1,()=>0)
  check('包头与次序',errors,0)
  check('完整字节长度',Math.abs(n-buf.length),0)
  check('内容不同',+(hash().update(buf).digest('hex')!==raw.digest('hex')),0)
  check('中断状态',fail+canceled+(+!status[0].commit)+(+status[1].commit)+(+status[2].commit),0)
  check('不完整块数差',Math.abs(status[2].seq-1),0)
  return {status}
 })
}
