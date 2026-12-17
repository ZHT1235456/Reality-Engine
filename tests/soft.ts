import {experiment,relative} from './harness.ts'
import {norm,zero,unit,sub,add,scale,cross,plus,rotate,expQ,rotation,type V} from '../src/math/linear.ts'
import {Particles,volume,bulkConstraint,distance,sphereTriangle} from '../src/soft/xpbd.ts'
import {regularSheet,sheet,dihedral} from '../src/soft/shell.ts'
import {Lab} from '../src/experiments/lab.ts'
import {trampoline} from '../src/experiments/shell.ts'
import {structural,compliant} from '../src/experiments/structure.ts'
import {validField} from '../src/experiments/fields.ts'
import {Tetrahedra,regularBox} from '../src/fem/tetra.ts'
import {markStress,bisect} from '../src/fem/adapt.ts'
import {FastElastic} from '../src/fem/assembly.ts'
import {inner,axpy,length2,vec,SparseBuilder,prescribe} from '../src/math/sparse.ts'
import {json,vtk} from '../src/experiments/io.ts'

export function testSoft(){
 experiment(4,'带状分解与 CSR 独立装配 · 非均匀旋转与非零边界',check=>{
  const s=new Tetrahedra(regularBox([.1,.03,.04],[5,2,2]),1500)
  const op=new FastElastic(s),law={E:1e6,nu:.35}
  const R=s.elements.map((_,i)=>rotation(expQ(unit([1,i%13,i%3]),.3*Math.cos(i))))
  const w=Float64Array.from(s.elements,(_,i)=>.5+.47*Math.sin(i*.35))
  const fixed=new Map<number,number>([[0,.005],[1,.003],[3,.008],[s.size-1,.002]])
  const f=vec(s.size).map((_,i)=>Math.sin(i*.43)),k=.001,m=1.9
  const a=op.solve(law,f,fixed,R,w,k,m),K=new SparseBuilder(s.size).plus(s.stiffness(law,R,w),k).plus(s.lumpedMass(),m).build()
  const b=prescribe(K,f,fixed,'direct')
  check('带存储已使用',+!op.band,0)
  check('位移范数相对差',length2(axpy(a.x.slice(),-1,b.x))/length2(b.x),1e-10)
  check('反力相对差',length2(axpy(a.reactions.slice(),-1,b.reactions))/length2(b.reactions),1e-10)
  check('平衡残差',a.residual,1e-11)
  return {n:s.size,halfBandwidth:op.band!.stride-1,energy:.5*inner(a.x,K.mul(a.x))}
 })
 experiment(4,'三维局部网格加密、历史变量传递与相容性',check=>{
  const s=new Tetrahedra(regularBox([.045,.03,.015],[3,2,1]),1000),law={E:5e7,nu:.27}
  const u=vec(s.size).map((_,i)=>.00002*Math.cos(.34*i))
  const material={kind:'linear' as const,...law},r=s.response(u,material)
  const indicator=markStress(s,r.results.map(x=>x.stress),.3)
  s.state.forEach((v,i)=>v.heat=i)
  const {solid,interpolate,parents,inserted}=bisect(s,indicator.marked)
  const field=solid.response(interpolate(u),material)
  const surface=new Map<string,number>()
  for(const e of solid.elements)for(const i of e.nodes){
   const id=e.nodes.filter(j=>j!==i).sort((a,b)=>a-b).join('/')
   surface.set(id,(surface.get(id)??0)+1)
  }
  let holes=0
  for(const [key,n] of surface)if(n!==2){
   const vs=key.split('/').map(i=>solid.mesh.nodes[+i])
   if(n!==1||![.045,.03,.015].some((p,i)=>[0,p].some(a=>vs.every(v=>Math.abs(v[i]-a)<1e-12))))holes++
  }
  check('非边界面未闭合',holes,0)
  check('局部加密发生',+!(inserted.length>0&&indicator.marked.size<s.elements.length),0)
  check('体积守恒',relative(solid.volume,s.volume),1e-13)
  check('分片线性场插值应变能差',relative(field.energy,r.energy),1e-12)
  check('单元历史变量差',Math.max(...solid.state.map((v,i)=>Math.abs(v.heat-parents[i]))),0)
  return {before:s.elements.length,after:solid.elements.length,marked:indicator.marked.size,inserted:inserted.length}
 })
 experiment(4,'XPBD 线性顺应性与体积约束',check=>{
  const spring=(n:number)=>{
   const s=new Particles([[0,0,0],[0,-.2,0]],[1,.1],[0])
   s.rules.push(distance(0,1,.2,100))
   for(let i=0;i<900;i++)s.step(.005,[0,-10,0],n,undefined,5)
   return Math.abs(s.x[1][1]+.21)
  }
  check('弹簧静伸长误差，单次迭代',spring(1),1e-7,'m')
  check('弹簧静伸长误差，八次迭代',spring(8),1e-7,'m')
  const pts:V[]=[[0,0,0],[.2,0,0],[0,.2,0],[0,0,.2]]
  const s=new Particles(pts,[1,1,1,1])
  s.rules.push(bulkConstraint(pts,0,1,2,3,1e12))
  s.v[1]=[-1,0,0]
  const init=volume(s.rest,0,1,2,3).value
  s.step(.005,zero(),10)
  const after=volume(s.x,0,1,2,3).value
  check('近不可压体积相对差',relative(after,init),1e-7)
  check('体积投影后动量差',norm(sub(s.v.reduce(add,zero()),[-1,0,0])),1e-12)
  return {init,after}
 })
 experiment(4,'薄壳转角梯度、膜能量、刚体客观性及接触反力',check=>{
  const points:V[]=[[.01,.03,.02],[.21,.12,.02],[-.01,.11,.06],[.05,-.19,.09]]
  const g=dihedral(points,0,1,2,3),eps=1e-7
  let diff=0
  for(let i=0;i<4;i++)for(let j=0;j<3;j++){
   const v=points[i][j]
   points[i][j]=v+eps;const p=dihedral(points,0,1,2,3)
   points[i][j]=v-eps;const n=dihedral(points,0,1,2,3)
   points[i][j]=v;diff=Math.max(diff,Math.abs((p.value-n.value)/(2*eps)-g.g[i][j]))
  }
  check('二面角梯度中心差分',diff,1e-7)
  check('平动力平衡',norm(g.g.reduce(add,zero())),1e-12)
  check('转动力矩平衡',norm(g.g.reduce((sum,f,i)=>add(sum,cross(points[i],f)),zero())),1e-12)
  const grid=regularSheet(.5,.4,4,5,0),law={E:1e6,nu:.31,rho:900,t:.003},m=sheet(grid.nodes,grid.faces,law)
  const R=expQ(unit([.6,-1,.5]),2.8)
  const x=grid.nodes.map(p=>plus(rotate(R,p),[1,1,-1],.75))
  const rules=[...m.rules,...m.folds]
  check('刚体旋转下零变形',Math.max(...rules.map(r=>Math.abs(r.get(x).value))),1e-12)
  const y=grid.nodes.map(p=>scale(p,1.01)),E=.5*(1.01**2-1)
  const work=rules.reduce((z,c)=>z+.5*c.get(y).value**2/c.compliance,0)
  check('等双轴膜能相对误差',relative(work,.2*law.t*law.E*E*E/(1-law.nu)),1e-11)
  const ball:V[]=[[-1,0,-1],[0,0,1],[1,0,-1],[.1,.091,0]],s=new Particles(ball,[1,1,1,.2])
  s.rules.push(sphereTriangle(3,.1,[0,1,2]))
  s.step(.01,zero(),1)
  check('球面与三节点总动量',norm(s.v.reduce((z,v,i)=>plus(z,v,s.m[i]),zero())),1e-12)
  check('球面与三节点总角动量',norm(s.v.reduce((z,v,i)=>plus(z,cross(s.x[i],v),s.m[i]),zero())),1e-12)
  return {work,angle:g.value}
 })
 experiment(4,'柔性膜冲击的步长敏感性与能量界',check=>{
  const rows=[.65,.325,.2].map(cfl=>{
   const lab=new Lab(trampoline,{cfl}),init=lab.read()
   let max=0,excess=0
   for(let i=0;i<84;i++){
    lab.step();const v=lab.read();max=Math.max(max,v.tip);excess=Math.max(excess,v.total-init.total)
   }
   return {cfl,max,excess,...lab.read()}
  })
  const ref=rows.at(-1)! as Record<string,number>,a=rows[0] as Record<string,number>
  check('最大下挠相对差',relative(a.max,ref.max),.01)
  check('4.167 ms 平均法向力峰值差',relative(a.meanPeak,ref.meanPeak),.065)
  check('总法向冲量差',relative(a.impulse,ref.impulse),.03)
  check('超出初始机械能',Math.max(...rows.map(r=>r.excess)),1e-8,'J')
  check('接触约束最大残差',a.penetration,.01,'mm')
  return {rows,instantForceRelative:relative(a.peak,ref.peak),status:'Instantaneous peak is not converged.'}
 })
 experiment(4,'场数据、回放与 VTK/JSON 拓扑',check=>{
  for(const d of [...structural,trampoline]){
   const l=new Lab(d)
   for(let i=0;i<3;i++)l.step()
   const f=l.frame(),g=l.rig.grid!
   validField(g,f.field!)
   const text=vtk(f,g),archive=JSON.parse(json(l.recipe(),[f],g))
   check(d.name+' 点数',Math.abs(archive.frames[0].field.x.length/3-g.count),0)
   const replay=Lab.restore(d,archive.recipe).frame()
   check(d.name+' VTK 回放差异',+(text!==vtk(replay,g)),0)
   if(d===compliant)check('实体单元数',+!text.includes('CELL_TYPES 192\n10\n'),0)
  }
 })
}
