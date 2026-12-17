import {experiment,relative} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {absorber} from '../src/experiments/absorber.ts'
import {validField} from '../src/experiments/fields.ts'
import {compareResponse,ringdown,modalTrial} from '../reference/absorber.ts'
import {BranchedBeam,BranchMotion,steelRig} from '../src/fem/branch.ts'
import {inner,SparseBuilder} from '../src/math/sparse.ts'
import {blockModes} from '../src/math/modes.ts'
import {resolvent} from '../src/fem/frf.ts'

export function testAbsorber(){
 experiment(8,'分支梁 · 独立 SciPy 全坐标矩阵与对称消元对照',check=>{
  const cases=compareResponse()
  check('参与比较的算例缺口',Math.abs(32-cases.length),0)
  check('频率最大相对差',Math.max(...cases.map(c=>c.frequencyError)),4e-8)
  check('静挠度最大差',Math.max(...cases.map(c=>c.staticError)),1e-11,'m')
  check('复响应最大相对差',Math.max(...cases.map(c=>c.dynamicError)),1e-8)
  check('动态刚度最大残差',Math.max(...cases.map(c=>c.residual)),5e-9)
  return {cases}
 })
 experiment(8,'块逆迭代 · 近重根、重根与非节点支承',check=>{
  const K=new SparseBuilder(12),M=new SparseBuilder(12)
  for(let j=0;j<12;j++){K.add(j,j,(j+1)*(j<2?2:j===2?2.000001:j*5));M.add(j,j,j+1)}
  const r=blockModes(K.build(),M.build(),3)
  check('近重根与重根',Math.max(...r.map((a,i)=>Math.abs(a.value-(i===2?2.000001:2)))),1e-12)
  let maxResidual=0,maxInner=0,iterations=0,cases=0
  for(const n of [6,12,24])for(const arm of [.13,.2,.25])for(const mass of [.08,.56])
   for(const inset of [0,.160])for(const stiffness of [undefined,1e3,500e3]){
    const s=steelRig(true,210e9,n)
    s.junction=.38-inset;s.twin!.mass=mass;s.twin!.mount=arm;s.mountK=stiffness
    const b=new BranchedBeam(s),m=b.modes(2)
    maxInner=Math.max(maxInner,Math.abs(inner(m[0].shape,b.M.mul(m[1].shape))))
    maxResidual=Math.max(maxResidual,...m.map(e=>e.relative))
    iterations=Math.max(iterations,...m.map(e=>e.iterations))
    cases++
   }
  check('组合数差',Math.abs(cases-108),0)
  check('广义特征方程相对残差上限',maxResidual,3.4e-8)
  check('质量正交误差',maxInner,1e-11)
  return {maxResidual,maxInner,iterations,cases}
 })
 experiment(8,'分支重力、自重形变与弹性连接反力',check=>{
  const spec=steelRig(true)
  spec.junction=.2903;spec.mountK=34500;spec.twin!.mount=.176
  const b=new BranchedBeam(spec),d=new BranchMotion(b,1/1920,0,5)
  const {section:s,length:L,mass:m}=spec.primary,x=spec.junction,g=9.81
  const side=spec.twin!,F=2*g*(side.section.area*side.section.rho*side.length+side.mass)
  const u=-(g*m*L**3/3+g*s.rho*s.area*L**4/8+F*x*x*(3*L-x)/6)/(s.E*s.I)
  check('主梁端静挠度',relative(d.equilibrium[b.hub],u),1e-9)
  const slip=d.equilibrium[b.connector!]-inner(d.equilibrium,b.atJoint)
  check('接头竖直力平衡',Math.abs(slip*spec.mountK+F),1e-8,'N')
  const staticResp=resolvent(b.K,b.M,d.linear.C,0,b.unit())
  check('零频柔度',relative(staticResp.real[b.hub],L**3/(3*s.E*s.I)),1e-9)
  for(let i=0;i<5760;i++)d.step(0)
  check('受预载后无阻尼释放的机械能差',Math.abs(d.residual),1e-10,'J')
  return {tip:u,slip,load:F}
 })
 experiment(8,'单梁静载释放 · 时间段外推与数值复算',check=>{
  const sample=ringdown(),fine=ringdown(3840)
  check('独立时间段缺失',Math.abs(sample.holdout.n-24),0)
  check('离散步长变化的 RMS 差异',Math.abs(sample.holdout.rmse-fine.holdout.rmse),2e-4,'V')
  check('未改善恒幅外推',Number(sample.holdout.rmse>=sample.constant.rmse),0)
  check('耗散能量结算',Math.abs(sample.residual),1e-10,'J')
  return {sample}
 })
 experiment(8,'T-380 移动配重、实际挠度与操作重演',check=>{
  const lab=new Lab(absorber,{arm:205,inset:72,stiffness:50,pull:12})
  const g=lab.rig.grid!,model=lab.rig.assemblies!.fixture
  const z=model.parts.find(c=>c.name==='右配重 · 质量套')!.p[2]
  check('配重局部坐标',Math.abs(z-.205),1e-12,'m')
  check('几何与挠曲单元分区数',Math.abs(g.panels!.length-3),0)
  check('覆盖表面索引',Math.abs(g.panels!.reduce((s,a)=>s+a.count,0)-g.faces!.length),0)
  for(let i=0;i<480;i++){
   if(i===75)lab.act('tap',1)
   if(i===190)lab.act('driver',0)
   if(i===201)lab.act('frequency',10.7)
   if(i===224)lab.act('driver',1)
   lab.step()
  }
  const frame=lab.frame(),q=frame.field!
  validField(g,q)
  const tip=4*lab.p.mesh
  const centerY=.5*(q.x[3*tip+1]+q.x[3*tip+4])+model.props.center[1]
  check('端部表面形心随挠度更新',Math.abs(centerY-.236-frame.values.tip*.001),1e-7,'m')
  check('一阶模态显示范围',Math.abs(Math.max(...q.scalars.firstMode.map(Math.abs))-1),1e-6)
  check('复算一致性',Number(JSON.stringify(frame)!==JSON.stringify(Lab.restore(absorber,lab.recipe()).frame())),0)
  check('运动能量残差',Math.abs(frame.values.energyBalance),1e-10,'J')
  return {values:frame.values}
 })
 experiment(8,'双峰预测冻结值复现 · 仅检查数值复现性',check=>{
  const f=modalTrial(true)
  check('与提交 8500459 中频率值最大差',Math.max(...f.hz.map((n,i)=>Math.abs(n-[5.8522543,10.2385376][i]))),1e-6,'Hz')
  return {f,metExperimentalTarget:f.percent.every(p=>Math.abs(p)<=5),report:'reports/absorber.md'}
 })
}
