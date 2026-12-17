import {experiment,relative} from './harness.ts'
import {measuredBeams} from './beam-data.ts'
import {Beam,rectangle,beamDynamics,ModalBeam} from '../src/fem/beam.ts'
import {property,isotropic} from '../src/materials/database.ts'
import {evaluate,Tetrahedra,SolidDynamics,regularBox,surface,refineInterior,flat,dofs,type Law} from '../src/fem/tetra.ts'
import {j2,mises,virgin,uniaxial,unstressed,viscoelastic,mechanicalStrain,linearStress} from '../src/materials/constitutive.ts'
import {inner,length2,vec} from '../src/math/sparse.ts'
import {diag,det,expQ,principal,rotation,mm,trace,madd,mv,sub,transpose,add,zero,norm,cross,type M,type V} from '../src/math/linear.ts'

const E=property('al6061','E'),nu=property('al6061','nu'),rho=property('al6061','rho')
export function testStructures(){
 experiment(4,'梁单元 · 悬臂、简支、屈曲与空间收敛',check=>{
  const s=rectangle(.02,.004,E,rho),L=.4,EI=E*s.I,P=2.5,q=3
  const theory=1.875104068711961**2/(2*Math.PI*L**2)*Math.sqrt(EI/(rho*s.area))
  const rows=[1,2,4,8,16,32].map(n=>{
   const b=new Beam(L,n,s),u=b.static(b.pointLoad(P)),v=b.static(b.uniformLoad(q))
   const mode=b.modes()[0],f=mode.hz!,buckling=b.modes(1,true)[0].value
   return {n,deflection:u.x[n*2],udl:v.x[2*n],rootStress:b.section(u.x,0).stress,
    f,frequencyError:relative(f,theory),eigenResidual:mode.relative,buckling,bucklingError:relative(buckling,Math.PI**2*EI/(4*L*L)),reaction:u.reactions[0]}
  })
  const r=rows.at(-1)!,b=new Beam(L,16,s,'pinned')
  check('悬臂集中力挠度',relative(r.deflection,P*L**3/(3*EI)),1e-8)
  check('均布载荷挠度',relative(r.udl,q*L**4/(8*EI)),1e-8)
  check('固支端反力',relative(r.reaction,-P),1e-8)
  check('外纤维正应力',relative(r.rootStress,-P*L*s.fiber/s.I),1e-8)
  check('简支中点挠度',relative(b.static(b.pointLoad(P,L/2)).x[b.n],P*L**3/(48*EI)),1e-8)
  check('铰铰临界载荷',relative(b.modes(1,true)[0].value,Math.PI**2*EI/L**2),5e-6)
  check('固自由临界载荷',r.bucklingError,1e-6)
  check('一阶频率',r.frequencyError,1e-6)
  check('未见四阶收敛',Math.abs(Math.log2(rows[3].frequencyError/rows[4].frequencyError)-4),.2)
  return {theory,rows}
 })
 experiment(4,'一致质量矩阵 · 振动、内能、瑞利阻尼与降阶',check=>{
  const b=new Beam(.4,12,rectangle(.02,.004,E,rho)),m=b.modes(3)
  const crossMass=Math.abs(inner(m[0].shape,b.M.mul(m[1].shape)))
  check('模态正交性',crossMass,1e-12)
  const frequency=m[0].hz!,w=frequency*2*Math.PI,top=m[0].shape[2*b.n]
  const u0=m[0].shape.map(x=>x/top*.002)
  const results=[480,960,1920,3840].map(hz=>{
   const dt=1/hz,system=beamDynamics(b,dt)
   system.reset(b.reduce(u0))
   const e0=system.energy(),cycles:number[]=[],f=vec(b.free.length)
   let drift=0
   for(let i=0;i<hz;i++){
    const before=system.u.at(-2)!
    system.step(f)
    const v=system.u.at(-2)!
    if(v>0&&before<=0)cycles.push((i-before/(v-before))/hz)
    drift=Math.max(drift,relative(system.energy(),e0))
   }
   const observed=(cycles.length-1)/(cycles.at(-1)!-cycles[0])
   return {hz,drift,observed,error:relative(observed,frequency)}
  })
  check('动态频率',results.at(-1)!.error,.0002)
  check('最大无阻尼能量漂移',Math.max(...results.map(r=>r.drift)),2e-8)
  check('时间收敛阶偏差',Math.abs(Math.log2(results[1].error/results[2].error)-2),.08)
  const h=1/2400,alpha=.02*w,beta=.02/w,full=beamDynamics(b,h,alpha,beta),rom=new ModalBeam(b,2,h,alpha,beta)
  full.reset(b.reduce(u0));rom.reset(u0)
  const e0=full.energy()
  let maxDiff=0
  const f=vec(b.size)
  for(let i=0;i<2400;i++){
   full.step(b.reduce(f))
   const y=rom.step(f)
   maxDiff=Math.max(maxDiff,Math.abs(full.u.at(-2)!-y.at(-2)!))
  }
  check('阻尼耗散加剩余能量',relative(full.energy()+full.dissipation,e0),1e-8)
  check('两模态重构纯一阶初值误差',maxDiff,1e-8,'m')
  check('1 s 后能量比',full.energy()/e0,.01)
  return {frequency,w,results,crossMass,alpha,beta,remaining:full.energy()/e0}
 })
 experiment(4,'公开梁端附载测振 · 变长试件留出',check=>{
  const data=measuredBeams()
  for(const a of data){
   check(a.proxy+' 初始代理留出误差',a.raw.mape,3,'%')
   check(a.proxy+' 等效模量留出误差',a.fitted.mape,3,'%')
  }
  return {data}
 })

 experiment(4,'材料 · 弹塑性返回映射、卸载与粘弹松弛',check=>{
  const y=property('al6061','yield'),law={E,nu,yield:y,H:1.5e9}
  const ea=.012,a=uniaxial(ea,unstressed(),E,y,law.H),u=uniaxial(a.state.ep,a.state,E,y,law.H)
  check('硬化本构',relative(a.stress,y+law.H*a.state.p),1e-13)
  check('自由卸载残余应变',relative(u.state.ep,(E*ea-y)/(E+law.H)),1e-13)
  check('卸载后应力',Math.abs(u.stress),1e-6,'Pa')
  const lateral=-nu*a.stress/E-a.state.ep*.5,r=j2(diag(ea,lateral,lateral),virgin(),law)
  check('J2 与单轴返回',relative(r.stress[0],a.stress),1e-12)
  check('塑性不可压缩性',Math.abs(trace(r.state.eps)),1e-13)
  check('屈服面一致性',relative(mises(r.stress),y+law.H*r.state.p),1e-12)
  const unload=j2(r.state.eps,r.state,law)
  check('卸载耗散变化',Math.abs(unload.state.heat-y*a.state.ep),1e-7,'J/m³')
  check('静水应力下塑性增量',j2(diag(.1),virgin(),law).plasticIncrement,0)
  const alpha=property('al6061','alpha'),T=25
  const stress=linearStress(mechanicalStrain(diag(0),alpha,T),law)
  check('三向约束热应力',relative(stress[0],-alpha*E*T/(1-2*nu)),1e-12)
  let state={strain:.03,branch:9e4},heat=0
  for(let i=0;i<100;i++){
   const z=viscoelastic(.03,state,.01,1e6,3e6,.25)
   heat+=z.heat;state=z.state
  }
  check('Maxwell 松弛',relative(state.branch,9e4*Math.exp(-4)),1e-12)
  check('松弛耗散能',relative(heat,(9e4**2-state.branch**2)/(6e6)),1e-12)
  return {plastic:a,unload:u,stress:r.stress,relaxation:state.branch}
 })
 experiment(4,'共旋与超弹性 · 客观性、能量梯度和角动量',check=>{
  const R=rotation(expQ([1,-1,.7],1.34)),F:M=[1.033,.02,.004,.005,.989,.002,0,.02,1.003]
  const {G,K}=isotropic(E,nu)
  const laws:Law[]=[{kind:'neo',E,nu},{kind:'mooney',c1:G*.35,c2:G*.15,bulk:K},{kind:'corotated',E,nu},
   {kind:'plastic',E,nu,yield:276e6,H:1e9},
   {kind:'orthotropic',axes:expQ([1,0,1],.8),properties:{E1:E,E2:E/4,E3:E/6,nu12:.27,nu13:.2,nu23:.17,G12:G/2,G13:G/3,G23:G/5}}]
  const stats=laws.map(l=>{
   const z=evaluate(R,l),a=evaluate(F,l),b=evaluate(mm(R,F),l)
   const grad=diag(0)
   for(let i=0;i<9;i++){
    const h=1e-6,p=[...F] as M,m=[...F] as M;p[i]+=h;m[i]-=h
    const r=evaluate(p,l),s=evaluate(m,l)
    grad[i]=(r.energy+r.state.heat-s.energy-s.state.heat)/(2*h)
   }
   const d=madd(grad,a.P,-1),obj=madd(b.P,mm(R,a.P),-1),skew=madd(a.stress,transpose(a.stress),-1)
   return {kind:l.kind,rigid:length2(z.P)/E,gradient:length2(d)/length2(a.P),obj:length2(obj)/length2(a.P),skew:length2(skew)/length2(a.stress)}
  })
  check('纯转动虚假应力 / E',Math.max(...stats.map(s=>s.rigid)),1e-12)
  check('有限差分能量梯度',Math.max(...stats.map(s=>s.gradient)),3e-7)
  check('左乘刚体旋转应力残差',Math.max(...stats.map(s=>s.obj)),1e-11)
  check('Cauchy 对称性',Math.max(...stats.map(s=>s.skew)),1e-11)
  let throws=false
  try{evaluate(diag(-1,1,1),laws[0])}catch{throws=true}
  check('反转单元未拒绝',Number(!throws),0)
  return {stats}
 })
 experiment(4,'四面体仿射补片、静态拉压与非线性平衡',check=>{
  const mesh=regularBox([.08,.02,.02],[4,2,2]),tet=new Tetrahedra(mesh,rho),A=.02**2
  const refined=refineInterior(mesh,new Set([0,2,5])),detail=new Tetrahedra(refined,rho)
  check('剖分体积',relative(tet.volume,A*.08),1e-13)
  check('局部加密质量守恒',relative(detail.volume,tet.volume),1e-13)
  check('加密边界拓扑变化',Math.abs(surface(refined).length-surface(mesh).length),0)
  const test=[.001,-.001].map(strain=>{
   const bc=new Map<number,number>()
   mesh.nodes.forEach(([x,y,z],i)=>{
    if(x===0||x===.08)bc.set(3*i,x*strain)
    if(!y)bc.set(3*i+1,0)
    if(!z)bc.set(3*i+2,0)
   })
   const f=vec(tet.size),r=tet.linear(f,bc,{E,nu})
   const reaction=mesh.nodes.reduce((s,v,i)=>s+(v[0]===.08?r.reactions[i*3]:0),0)
   const max=Math.max(...r.field.results.map(v=>relative(v.stress[0],E*strain)))
   check('截面反力相对误差 '+strain,relative(reaction,strain*E*A),1e-8)
   check('单元应力偏差 '+strain,max,1e-7)
   check('能量与边界功 '+strain,relative(r.field.energy,.5*strain*strain*E*tet.volume),1e-9)
   check('迭代残差 '+strain,r.residual,1e-9)
   const neo=tet.equilibrium(f,bc,{kind:'neo',E,nu},{E,nu})
   check('Neo-Hookean 迭代残差 '+strain,neo.relative,1e-7)
   return {reaction,max,iterations:r.iterations,nonlinear:neo.iterations}
  })
  const B:M=[1.01,.008,-.003,.001,1.03,0,.012,.002,.995]
  const u=flat(mesh.nodes.map(x=>sub(add(mv(B,x),[.01,.003,-.02]),x)))
  const state=tet.response(u,{kind:'neo',E,nu}),a=state.results[0]
  const sum=mesh.nodes.reduce((s,i,k)=>add(s,Array.from(state.gradient.slice(k*3,k*3+3)) as V),zero())
  const ang=state.x.reduce((s,x,i)=>add(s,cross(x,Array.from(state.gradient.slice(i*3,i*3+3)) as V)),zero())
  check('体积比',relative(a.J,det(B)),1e-12)
  check('内力平衡',norm(sum)/length2(state.gradient),1e-12)
  check('内力矩平衡',norm(ang)/(.08*length2(state.gradient)),1e-12)
  const p=tet.recover(state)[0],j=principal(a.stress)
  check('主应力恢复',relative(p.first,Math.max(...j.values)),1e-12)
  return {test,volume:tet.volume,cellCount:tet.elements.length}
 })
 experiment(4,'实体动力学 · 平动不变性与隐式数值耗散',check=>{
  const tet=new Tetrahedra(regularBox([.1,.025,.025],[2,1,1]),1000),tangent={E:1e6,nu:.32},law:Law={...tangent,kind:'corotated'}
  const free=new SolidDynamics(tet,law,tangent),h=.0001,f=vec(tet.size)
  for(let i=0;i<tet.mass.length;i++)free.v[3*i]=.2
  for(let it=0;it<50;it++)free.step(h,f)
  check('平移相对位置变化',Math.abs(free.u[0]-.001),1e-12,'m')
  const fixed=dofs(tet.mesh.nodes.flatMap(([x],i)=>x===0?[i]:[])),c=new SolidDynamics(tet,law,tangent,fixed)
  for(let i=0;i<tet.mass.length;i++)if(tet.mesh.nodes[i][0]===.1)c.v[3*i+1]=-.1
  let energy=.5*inner(c.v,c.M.mul(c.v)),maxRise=0
  const initial=energy
  for(let it=0;it<100;it++){
   const e=c.step(h,f,1,.0001).energy
   maxRise=Math.max(maxRise,e-energy);energy=e
  }
  check('无外力受阻尼能量上升',maxRise/initial,1e-6)
  check('能量未耗散',Number(energy>=initial),0)
  check('固支漂移',length2(fixed.map(i=>c.u[i])),1e-14)
  return {initial,energy,maxRise}
 })
}
