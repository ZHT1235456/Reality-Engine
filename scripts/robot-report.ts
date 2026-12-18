import * as T from 'three'
import {mkdirSync,writeFileSync} from 'node:fs'
import validator from 'gltf-validator'
import {getExperiment} from '../src/experiments/catalog.ts'
import {Lab} from '../src/experiments/lab.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {chunks} from '../src/exchange/transfer.ts'
import {modelFile} from '../src/exchange/output.ts'
import {readEngineering} from '../src/exchange/import.ts'
import {compile} from '../src/exchange/physical.ts'
import {assemblyCsv} from '../src/ui/assembly.ts'
import {stockGeometry} from '../src/view/cad.ts'
import {stereoRig} from '../src/view/boresight.ts'
import {inspectionPoints} from '../src/view/robot-closeup.ts'
import {eyeMount,stereoFov} from '../src/models/terrain-head.ts'
import {rotate,sub} from '../src/math/linear.ts'
import {lens,unproject} from '../src/sensors/camera.ts'
import {testRobotAssembly} from '../tests/robot-assembly.ts'
import {results,passed} from '../tests/harness.ts'

const dir='reports/robots/'
mkdirSync(dir,{recursive:true})
testRobotAssembly()
if(!results.every(passed))throw Error('装配验证失败')
const models=[]
const mat=new T.MeshBasicMaterial({side:T.DoubleSide})
function checkWindow(id:string,human:boolean,eyeTrim:number){
 const lab=new Lab(getExperiment(id),{...entryParameters(id),eyeTrim})
 const link=inspectionPoints(lab)[0].link
 const m=lab.rig.assemblies![link],rig=stereoRig(lab,link)
 const objects=m.parts.filter(p=>!p.marking).map(p=>{
  const mesh=new T.Mesh(stockGeometry(p.stock),mat)
  mesh.position.set(...sub(p.p,m.props.center));mesh.quaternion.set(...p.q);mesh.updateMatrixWorld()
  mesh.name=p.name
  return mesh
 })
 const c=lens(32,18,stereoFov(human))
 const rot=eyeMount(human,true,eyeTrim).tilt
 const hits:Record<string,number>={}
 for(const {p} of rig.axes)for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
  const ray=new T.Raycaster(new T.Vector3(...p),new T.Vector3(...rotate(rot,unproject(c,x,y,1))).normalize(),.00001,.23)
  const hit=ray.intersectObjects(objects,false)[0]
  if(hit)hits[hit.object.name]=(hits[hit.object.name]??0)+1
 }
 for(const o of objects)o.geometry.dispose()
 if(Object.keys(hits).length)throw Error('镜头被遮挡 '+id+' '+eyeTrim+' '+JSON.stringify(hits))
 return {id,eyeTrim,rays:2*c.width*c.height,hits}
}
for(const [id,name,sensor] of [['humanoid','H-24','stair'],['quadruped','K-12','trail']]){
 const l=new Lab(getExperiment(id),entryParameters(id))
 const human=id==='humanoid',bytes=Buffer.concat([...chunks(modelFile(l,l.frame(),'glb').data)])
 const check=await validator.validateBytes(bytes,{maxIssues:5})
 const data=await readEngineering([{name:name+'.glb',bytes}]),r=compile(data,{proxy:'none'}).report
 const count=Object.values(l.rig.assemblies!).reduce((s,m)=>s+m.parts.length,0)
 const flips=r.links.flatMap(v=>v.parts).reduce((s,p)=>s+(p.checks?.flips??0),0)
 if(check.issues.numErrors+check.issues.numWarnings+flips>0||count!==r.parts||!r.release)throw Error(name+' GLB 回读失败')
 const windows=[id,sensor].flatMap(scene=>[-12,0,12].map(a=>checkWindow(scene,human,a)))
 writeFileSync(dir+name+'.glb',bytes)
 writeFileSync(dir+name+'.csv','\ufeff'+assemblyCsv(l).replaceAll('\r\n','\n'))
 const m=eyeMount(human,true)
 models.push({id,name,bytes:bytes.length,parts:r.parts,mass:l.read().mass,triangles:r.triangles,baseline:m.baseline,pitch:m.pitch,
  horizontalDegrees:stereoFov(human)*180/Math.PI,validator:check.validatorVersion,flips,errors:check.issues.numErrors,warnings:check.issues.numWarnings,windows})
 console.log(name,count+' parts',r.triangles+' triangles',bytes.length+' bytes')
}
mat.dispose()
writeFileSync(dir+'checks.json',JSON.stringify({models,results},null,2)+'\n')
const lines=['# 双目安装与机器人装配','','| H-24 高架检修 | K-12 管廊巡检 |','|---|---|',
 '| ![H-24](H-24.png) | ![K-12](K-12.png) |','',
 '进入外场，按 0 查看镜筒。按 O 切换光轴，按 V 交替预览左右眼，按 1 返回。修改双目俯角会从零时刻重新计算实验。两眼装在同一根横梁，向下为正。','',
 '| 外场 | 件数 | 质量 kg | 三角形 | 基线 mm | 俯角范围 | 装配文件 |','|---|---:|---:|---:|---:|---|---|',
 ...models.map(m=>'| '+[m.name,m.parts,m.mass.toFixed(6),m.triangles,(1000*m.baseline).toFixed(2),m.pitch-12+'° 至 '+(m.pitch+12)+'°','[GLB]('+m.name+'.glb) · [明细]('+m.name+'.csv)'].join(' | ')+' |'),
 '','以上两幅图由运行程序导出。GLB 是初始帧整机外形，重建请运行 `npm.cmd run robots`。CSV 中的几何坐标相对于各自连杆的装配基准。两份 GLB 通过 Khronos 检查，逐件回读并核对零件数、闭合和面片绕向。','',
 '按默认和微调两端三个角度，在外场与对应感知实验分别从每个窗口前端追踪 32 × 18 条射线，距离 0.01 至 230 mm。'+models.flatMap(m=>m.windows).reduce((s,w)=>s+w.rays,0)+' 条射线均未命中同一连杆上的非贴花几何。离散采样不保证任意像素、任意姿态或其他连杆都无遮挡。','',
 '预览框显示理想针孔视野，测量帧另有时延、曝光和噪声。安装范围与质量为设计输入，未经过实物标定。见 [检查数据](checks.json) 与 [足式动力学](../stage-6.md)。']
writeFileSync(dir+'README.md',lines.join('\n')+'\n')
