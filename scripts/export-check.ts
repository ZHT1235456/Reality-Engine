import {writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import validator from 'gltf-validator'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {metrology} from '../src/models/metrology.ts'
import {readEngineering} from '../src/exchange/import.ts'
import {compile,placeMass} from '../src/exchange/physical.ts'
import {robotPackage,zipPackage} from '../src/exchange/robot-writer.ts'
import {snapshot} from '../src/exchange/snapshot.ts'
import {encodeScene} from '../src/exchange/writer.ts'
import {type V,unit} from '../src/math/linear.ts'
import {offset,rpy,validateProject} from '../src/exchange/model.ts'
import {forward} from '../src/control/manipulator.ts'
import {combine} from '../src/geometry/shapes.ts'

const dir='.local/exchange/'
mkdirSync(dir,{recursive:true})
const store=(file:string,buffer:Uint8Array)=>{
 writeFileSync(dir+file,buffer)
 return createHash('sha256').update(buffer).digest('hex')
}
const design=[]
for(const model of ['M475','Offset']){
 const src=metrology()
 if(model==='Offset'){
  src.basis='Z'
  src.links[0].p=[-.113,.028,.25];src.links[0].q=rpy([.52,-.13,1.27])
  for(const [i,b] of src.links.entries()){
   if(!b.joint)continue
   b.joint.anchor=[.004*i,.002/i,-.008]
   b.joint.axis=unit([.18*i,-.03*i*i,1])
   b.q=rpy([-.35*i,i===2?Math.PI*.5:.85/i,.2*i])
  }
 }
 const d=validateProject(src),c=compile(d)
 const pkg=robotPackage(d,c),sha256=store(model+'.zip',zipPackage(pkg.files))
 const samples=[]
 function value(i:number,k:number){
  const [lo,hi]=d.links[i].joint!.limits!
  if(k===0)return 0
  if(k<=2)return k===1?lo:hi
  const f=(Math.sqrt([0,2,3,5,7][i])*k)%1
  return lo+(hi-lo)*f
 }
 for(let k=0;k<67;k++){
  const q=d.links.map((b,i)=>i?value(i,k):0)
  const frames=forward(d,q),tcp=offset(frames[d.tool!.link],d.tool!.point)
  const world=c.models.map((model,i)=>placeMass(model.props,frames[i]))
  const total=combine(world)
  const origins=d.links.map((l,i)=>i?offset(frames[i],l.joint!.anchor):[0,0,0] as V)
  samples.push({q:q.slice(1),tcp,origins,world,total})
 }
 design.push({model,sha256,samples})
}
const scenes=[]
for(const id of ['workcell','uav','ugv','humanoid','quadruped','usv']){
 const l=new Lab(getExperiment(id))
 for(let i=0;i<Math.round(.25/l.dt);i++)l.step()
 const s=snapshot(l,l.frame()),bytes=encodeScene(s,true)
 const report=await validator.validateBytes(bytes,{maxIssues:5})
 const sha256=store(id+'.glb',bytes)
 const source=await readEngineering([{name:id+'.glb',bytes}])
 const {report:r}=compile(source,{density:1,proxy:'none'})
 const flips=r.links[0].parts.reduce((t,a)=>t+(a.checks?.flips??0),0)
 const a={id,sha256,time:s.time,parts:s.items.length,triangles:r.triangles,flips,volume:r.mass,
  center:r.links[0].props.center,inertia:r.links[0].props.inertia,size:bytes.length,glTF:report.issues,version:report.validatorVersion}
 console.log(id,a.time,a.parts,a.triangles,a.volume,flips,a.glTF.numErrors)
 if(!r.release||a.glTF.numErrors||a.glTF.numWarnings||flips)throw Error('模型交付检查失败 '+id)
 scenes.push(a)
}
writeFileSync(dir+'generated.json',JSON.stringify({design,scenes})+'\n')
