import {readFileSync,writeFileSync} from 'node:fs'
import {readEngineering} from '../src/exchange/import.ts'
import {compile} from '../src/exchange/physical.ts'
import {type M,type V,norm,sub} from '../src/math/linear.ts'
import {relative} from '../tests/harness.ts'

type Native={file:string;sha256:string;volume:number;center:V;area:number;inertia:M;analyticVolume?:number}
const native=JSON.parse(readFileSync('reports/cad-reference.json','utf8')) as Native[]
const output=[]
const lines=['# 曲面离散与质量属性','','[Open CASCADE 原生曲面积分](https://dev.opencascade.org/doc/refman/html/class_b_rep_g_prop.html)和引擎三角面有向四面体积分使用两条计算路径。两者共用同族 CAD 内核解析 STEP，不是两套独立的 CAD 内核。单位密度 1 kg/m³，质心和惯量均在文件的设计坐标中比较。角度控制为 0.3 rad，弦偏差是[离散目标](https://dev.opencascade.org/doc/overview/html/occt_user_guides__mesh.html)，不能保证面积、体积和惯量达到同样的相对误差。','','F-116 是本项目设计的测试法兰，扣除键槽、8 个沉台通孔和 1 个定位孔后的解析体积为 '+(native[0].analyticVolume!*1e6).toFixed(9)+' cm³。其余文件来自 [occt-import-js 0.0.23 的测试目录](https://github.com/kovacsv/occt-import-js/tree/main/test/testfiles)，测试时直接从 npm 包读取。文件散列见[原生参考](cad-reference.json)。AS1 装配按独立实例求和，不作布尔并。','',
'| STEP | 弦偏差 mm | 实体 | 面 | 体积误差 % | 面积误差 % | 质心偏差 μm | 惯量相对差 % | 总用时 ms |',
'|---|---:|---:|---:|---:|---:|---:|---:|---:|']
const fmt=(u:number)=>Number(u.toPrecision(5)).toString()
for(const [i,r] of native.entries()){
 const bytes=readFileSync(r.file),name=r.file.split('/').at(-1)!
 for(const deflection of i<4?[.5,.1,.025,.01,.005,.002,.001]:[.1]){
  const t=performance.now()
  const d=await readEngineering([{name,bytes}],{deflection:deflection*.001})
  if(d.provenance![0].sha256!==r.sha256)throw Error('重新运行 reference/cad.py 以匹配文件')
  const {report:a}=compile(d,{density:1}),b=a.links[0]
  const props=b.props
  const v={file:name,deflection,triangles:a.triangles,parts:a.parts,volume:props.mass,area:b.parts.reduce((t,p)=>t+p.area,0),
   center:props.center,inertia:props.inertia,unresolved:a.links.filter(l=>l.origin==='missing').length,ms:performance.now()-t}
  const errors={volume:relative(v.volume,r.volume),area:relative(v.area,r.area),position:norm(sub(v.center,r.center)),tensor:Math.hypot(...v.inertia.map((x,i)=>x-r.inertia[i]))/Math.hypot(...r.inertia)}
  output.push({...v,errors})
  const row='| '+[name,deflection,v.parts,v.triangles,...[errors.volume*100,errors.area*100,errors.position*1e6,errors.tensor*100].map(fmt),v.ms.toFixed(2)].join(' | ')+' |'
  lines.push(row);console.log(row)
 }
}
lines.push('','惯量指标是质心惯性矩阵之差与原生矩阵的 Frobenius 范数比。耗时含解码、规范化、几何诊断、质量积分和碰撞体构建，第一项另含 WebAssembly 冷启动。使用的 Node 版本为 '+process.version+'。这些比较仅检查数值与格式转换，不涉及实体公差或标定。')
writeFileSync('reports/cad.json',JSON.stringify(output,null,2)+'\n')
writeFileSync('reports/cad.md',lines.join('\n')+'\n')
if(output.some(s=>s.unresolved))throw Error('存在质量无法计算的导入件')
