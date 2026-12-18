import {experiment} from './harness.ts'
import {TwoPhase} from '../src/fluid/mixture.ts'
import {cutDistance,cubeFraction,wallFraction,slabFraction} from '../src/fluid/plic.ts'
import {type V,sub,norm} from '../src/math/linear.ts'
import {Lab} from '../src/experiments/lab.ts'
import {gateFlow} from '../src/experiments/gate.ts'
import {sluice} from '../src/fluid/sluice.ts'
import {section,distance2D} from '../src/geometry/sections.ts'
import {twoPhase} from '../src/experiments/vof.ts'
import {validField,gridVtk} from '../src/experiments/fields.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {WettedPatch,wetGeometry} from '../src/geometry/wetted.ts'

const uniform=(n:number,nz=1)=>new TwoPhase({lo:[0,0,0],cells:[n,n,nz],dx:1/n},
 ([x,y])=>Math.hypot(x-.5,y-.75)<.15?1:0)
function vortex(s:TwoPhase,local=false){
 const {m}=s,n=m.nx,h=.5*m.dx
 const shape=(x:number)=>local?x<.2||x>.8?0:Math.sin(Math.PI*(x-.2)/.6)**2:Math.sin(Math.PI*x)**2
 const stream=(x:number,y:number)=>shape(x)*shape(y)/Math.PI
 for(const i of m.cells){
  const [x,y]=m.center(i)
  m.v[0][i]=n*(stream(x-h,y+h)-stream(x-h,y-h))
  m.v[1][i]=-n*(stream(x+h,y-h)-stream(x-h,y-h))
 }
}
function linear(s:TwoPhase):V{
 const {m,rho}=s
 const p:V=[0,0,0]
 for(let d=0;d<m.dim;d++)for(const i of s.solver.internal[d])
  p[d]+=.5*s.cell*(rho[i]+rho[i-m.pitch[d]])*m.v[d][i]
 return p
}
export function testMixture(){
 experiment(7,'闸门槽 · 静力平衡、止流、开启时刻和离散连续性',check=>{
  const a=sluice({dx:.01,speed:0,depth:.04,length:.60})
  a.gate!.advance(.05,[0,-9.81,0])
  const ref=.5*9.81*(a.flow.spec.water-a.flow.spec.air)*(.15**2-.04**2)
  check('单位宽度闸板压差合力',Math.abs(a.gate!.reaction-ref),5e-6,'N/m')
  check('分隔液面残余速度',a.flow.maximum(),1e-7,'m/s')
  const b=sluice({dx:.01,speed:1.5,length:.60}),{flow:s}=b,g=b.gate!
  const t=.005/1.5
  g.advance(.999*t,[0,-9.81,0])
  check('首排提前打开',g.resolved,0)
  g.advance(.002*t,[0,-9.81,0])
  check('首排开启事件误差',Math.abs(g.resolved-.01),1e-14)
  let leak=0,jump=0
  for(let k=0;k<24;k++){
   g.advance(.005,[0,-9.81,0])
   jump=Math.max(jump,Math.abs(g.aperture-g.resolved))
   for(let j=0;j<18;j++){
    if((j+.5)*.01<=g.resolved)continue
    leak=Math.max(leak,Math.abs(s.m.v[0][s.m.index(g.index,j,0)]))
   }
  }
  check('仍闭合面上的法向速度',leak,0,'m/s')
  check('离散闸底高度差',jump,.0050001,'m')
  check('开门后 X 面数',Math.abs((s.m.nx-1)*s.m.ny-s.solver.internal[0].length),0)
  check('开门前后液相体积变化',Math.abs(s.volume()-s.volume0),3e-10,'m²')
  check('全过程散度',s.maxDivergence,5e-7,'1/s')
  return {ref,pressure:a.gate!.reaction,time:s.time,steps:s.steps}
 })
 experiment(7,'湿底量水槽 · 截线、展向拉伸、过闸流量与 VTK',check=>{
  const l=new Lab(gateFlow,{bed:40}),g=l.rig.grid!,net=new PolyLiquid(g.liquid!)
  const first=l.frame(),q=first.field!,a=first.values
  validField(g,q)
  net.update(q.scalars.fraction,q.vectors!.normal)
  const ref=.15*.5*9.81*(998.2-1.204)*(.15**2-.04**2)
  const lines=section(net)
  check('初始闸力',Math.abs(a.load-ref),1e-5,'N')
  check('给定两处液高截线误差',Math.max(distance2D(-.51,.21,lines),distance2D(.11,.10,lines)),1e-7,'m')
  check('截面错误包含底板',Number(distance2D(.15,.06,lines)<.039),0)
  check('展向三维网格排水量',Math.abs(wetGeometry(net).volume*1000-a.volume),3e-5,'L')
  const vtk=gridVtk(g,q,0)
  check('展向单层厚度或顶点尺寸错误',Number(!vtk.includes('DIMENSIONS 141 25 2')||!vtk.includes('SPACING 0.01 0.01 0.15')),0)
  let integral=0
  for(let j=0;j<13;j++){l.step();integral+=l.read().discharge*l.dt}
  const final=l.frame()
  check('正向通水失败',Number(integral<=0),0)
  check('过闸流量时间积分',Math.abs(integral+a.down-final.values.down),2e-11,'L')
  check('全槽质量变化',Math.abs(a.mass-final.values.mass),2e-10,'kg')
  check('存档恢复开度误差',Math.abs(Lab.restore(gateFlow,l.recipe()).frame().field!.opening!-final.field!.opening!),0,'m')
  return {force:a.load,integral,components:lines.length,initial:a.down,final:final.values.down}
 })
 experiment(7,'PLIC · 平面截立方体、扫掠棱柱、镜像及退化维度',check=>{
  let inverse=0,split=0,axis=0,cases=0
  for(let i=1;i<=150000;i++){
   const a=i%13?Math.abs(Math.sin(i)):0,b=i%23?Math.abs(Math.cos(i)):1e-12,c=i%11?Math.abs(Math.sin(i*5)):1e-16
   if(a+b+c<1e-10)continue
   const f=.5+.5*Math.sin(i*9.8),d=cutDistance(a,b,c,f)
   inverse=Math.max(inverse,Math.abs(cubeFraction(a,b,c,d)-f))
   const r=slabFraction(a,b,c,d,.43),l=slabFraction(a,b,c,d,-.57)
   split=Math.max(split,Math.abs(r+l-f),Math.abs(slabFraction(-a,b,c,d,-.43)-r))
   cases++
  }
  for(const f of [.001,.2,.495,.7,.999]){
   axis=Math.max(axis,Math.abs(wallFraction(f,0,1,0,0,false)-f),
    Math.abs(wallFraction(f,-1,0,0,0,true)-1),Math.abs(wallFraction(f,-1,0,0,0,false)))
  }
  check('体积分数反解误差',inverse,5e-14)
  check('两相反侧扫掠片之和',split,5e-14)
  check('轴对齐墙面面积分数',axis,2e-14)
  check('对角四面体体积',Math.abs(cubeFraction(1,1,1,1)-1/6),1e-14)
  check('截半单元等分左端面',Math.abs(wallFraction(.5,0,1,-1,0,false)-.5),1e-14)
  return {cases}
 })
 experiment(7,'PLIC · 极薄液层与近轴向法线',check=>{
  let inverse=0,pair=0,invalid=0,tests=0
  for(let i=1;i<=80000;i++){
   const a=10**(-327*Math.abs(Math.sin(15*i))),b=10**(-327*Math.abs(Math.sin(i*2.3))),c=i%5===0?.519:1
   const f=i%2?.5+.5*Math.sin(i):10**(-324*Math.abs(Math.sin(i*5))),q=.5*Math.cos(i*.01)
   for(const [x,y,z] of [[c,a,b],[a,b,c]]){
    const d=cutDistance(x,y,z,f),r=cubeFraction(x,y,z,d)
    const l=slabFraction(x,y,z,d,q),h=slabFraction(x,y,z,d,q+(q<=0?1:-1))
    tests++
    if(!Number.isFinite(d+r+l+h)){invalid++;continue}
    pair=Math.max(pair,Math.abs(l+h-f))
    inverse=Math.max(inverse,Math.abs(r-f))
   }
  }
  const a=1e-175,b=3e-170,c=1,f=1e-205
  const accepted=cubeFraction(a,b,c,cutDistance(a,b,c,f))
  // Reproducer from the 12-cell transverse tank, index 22776, Z sweep.
  const n0=-6.02314220828356e-10,n1=1.3192384343e-313,n2=.9999999993976858,cell=1.906480593e-315
  const distance=cutDistance(-n0,n1,n2,cell),flux=slabFraction(n0,n1,n2,distance,3.3340750378991835e-12)
  check('横向 12 格失效面薄层通量',Math.abs(flux/cell-1),1e-8)
  check('非有限数',invalid,0)
  check('极小截距下回代相对误差',Math.abs(accepted/f-1),2e-13)
  check('逆解绝对误差',inverse,3e-14)
  check('互补条带和',pair,3e-14)
  return {tests}
 })
 experiment(7,'几何体积输运 · 可逆涡流、守恒、双控制体动量',check=>{
  const rows:{n:number;l1:number;volume:number;excursion:number;clipped:number}[]=[]
  for(const n of [16,32,64,96]){
   const s=uniform(n),{m,f,transport:a,spec:o}=s
   vortex(s)
   const initial=f.slice()
   for(let j=0;j<4*n;j++){
    if(j===2*n)for(const d of [0,1])for(const i of m.cells)m.v[d][i]*=-1
    a.advance(f,o.water,o.air,.35/n,false)
   }
   rows.push({n,l1:f.reduce((x,v,i)=>x+Math.abs(v-initial[i]),0)/n**2,volume:Math.abs(s.volume()-s.volume0),excursion:a.excursion,clipped:a.clipped})
  }
  check('形状回转面积误差',rows.at(-1)!.l1,.003,'m²')
  check('逐档加密误差未下降',rows.filter((r,i)=>i&&r.l1>=rows[i-1].l1).length,0)
  check('体积绝对误差',Math.max(...rows.map(q=>q.volume)),1e-13,'m²')
  check('分裂中间值越界',Math.max(...rows.map(q=>q.excursion)),1e-13)
  const s=uniform(23,5),{spec:o}=s
  vortex(s,true)
  const p=linear(s)
  s.transport.advance(s.f,o.water,o.air,.12/23);s.properties()
  check('内部紧支撑速度动量残差',norm(sub(p,linear(s))),2e-12,'kg m/s')
  let rejected=false
  try{s.transport.advance(s.f,o.water,o.air,1)}catch{rejected=true}
  check('超限步长未拒绝',Number(!rejected),0)
  return {rows,initial:p,final:linear(s)}
 })
 experiment(7,'水与空气 · 分层静压、随机型扰动散度和变密度投影功',check=>{
  let speed=0,pressure=0,divergence=0,work=0,drift=0
  const rows=[]
  for(const nz of [1,6,10]){
   const s=new TwoPhase({lo:[0,0,0],cells:[32,18,nz],dx:.025},x=>x[1]<.225?1:0)
   const {m}=s
   for(let j=0;j<3;j++)s.advance(.01,[0,-9.81,0])
   drift=Math.max(drift,Math.abs(s.volume()/s.volume0-1))
   speed=Math.max(speed,s.maximum())
   for(const i of m.cells){
    const y=m.center(i)[1],top=m.dx*(m.ny-.5)
    const p=9.81*(Math.max(0,.225-y)*s.spec.water+(top-Math.max(y,.225))*s.spec.air)
    pressure=Math.max(pressure,Math.abs(m.pressure[i]-p))
   }
   for(let d=0;d<m.dim;d++)for(const i of s.solver.internal[d])m.v[d][i]=Math.sin(89*i+7*d)
   const before=s.kinetic()
   const p=s.solver.project(.01,s.rho)
   divergence=Math.max(divergence,p.relative)
   work=Math.max(work,Math.abs(p.work+p.reduction),Math.abs(s.kinetic()-before-p.work))
   rows.push({nz,p})
  }
  check('分层静水最大残余速度',speed,5e-9,'m/s')
  check('顶层格心为零的压力误差',pressure,2e-5,'Pa')
  check('体积漂移',drift,1e-10)
  check('投影后相对散度',divergence,3e-10)
  check('变密度动能与压力投影功',work,1e-9,'J 或 J/m')
  return {rows}
 })
 experiment(7,'气液两相水槽 · 逐帧体积、六面湿区、功、单元导出与分支回放',check=>{
  const l=new Lab(twoPhase),g=l.rig.grid!,net=new PolyLiquid(g.liquid!),patch=new WettedPatch()
  let area=0,volume=0,drift=0,work=0,bad=0,external=0,tagged=0,div=0,symmetry=0
  const keys=['left','right','bottom','ceiling','back','near']
  const rows=[]
  for(let step=0;step<=120;step++){
   if(step)l.step()
   const {time,values:v,field:q}=l.frame()
   validField(g,q!)
   net.update(q!.scalars.fraction,q!.vectors!.normal)
   const w=wetGeometry(net)
   area=Math.max(area,...keys.map((k,i)=>Math.abs(v[k]-w.wall[i])))
   volume=Math.max(volume,Math.abs(w.volume-.001*v.volume))
   drift=Math.max(drift,Math.abs(v.mass-53.9028))
   external=Math.max(external,w.outside)
   work=Math.max(work,Math.abs(v.balance))
   div=Math.max(div,v.div)
   symmetry=Math.max(symmetry,Math.abs(v.near-v.back),Math.abs(v.z))
   bad+=w.zero+Number(net.drawIndices.subarray(0,net.length).some(i=>i>=net.drawVertices))
   if([0,10,26,54,89,120].includes(step)){
    for(const [j,k] of keys.entries()){
     patch.update(net,j+1)
     let a=0
     const p=net.xyz,ids=patch.indices,d=j>>1,e=(d+1)%3,h=(d+2)%3
     for(let i=0;i<patch.count;i+=3){
      const u=3*ids[i],b=3*ids[i+1],c=3*ids[i+2]
      a+=.5*Math.abs((p[b+e]-p[u+e])*(p[c+h]-p[u+h])-(p[c+e]-p[u+e])*(p[b+h]-p[u+h]))
     }
     tagged=Math.max(tagged,Math.abs(a-v[k]))
     bad+=Number(patch.boundary.subarray(0,patch.ends).some(i=>i>=net.drawVertices))
    }
    rows.push({step,time,bottom:v.bottom,right:v.right,ceiling:v.ceiling,volume:v.volume,total:v.total,div:v.div,steps:v.steps})
   }
   if(step===54){
    const vtk=gridVtk(g,q!,time)
    check('气液网格 VTK 格式异常',['DATASET STRUCTURED_POINTS','DIMENSIONS 31 19 7','CELL_DATA 3240','SCALARS fraction double','VECTORS normal double','VECTORS velocity double'].filter(s=>!vtk.includes(s)).length,0)
    check('受检帧底板未覆盖面积',Math.abs(.45-v.bottom),1e-8,'m²')
   }
   if(step===13){
    const recipe=JSON.parse(JSON.stringify(l.recipe()))
    const branch=Lab.restore(twoPhase,recipe)
    branch.act('shake',73)
    for(let i=0;i<6;i++)branch.step()
    const replay=Lab.restore(twoPhase,branch.recipe()).frame(),actual=branch.frame()
    check('重放时数据不一致',Number(JSON.stringify(replay)!==JSON.stringify(actual)),0)
   }
   const bufs=[q!.x,...Object.values(q!.scalars),...Object.values(q!.vectors!)].map(v=>v.buffer)
   structuredClone(q,{transfer:bufs})
  }
  check('越界、退化面或错误索引',bad,0)
  check('绘制表面超出箱体',external,5e-8,'m')
  check('动能账本残差',work,2e-9,'J')
  check('气液质量平衡中的水质量误差',drift,1e-7,'kg')
  check('最大散度',div,5e-7,'1/s')
  check('几何表面与守恒场体积差',volume,3e-8,'m³')
  check('六面接触面积误差',area,8e-8,'m²')
  check('实际亮显三角形面积误差',tagged,8e-8,'m²')
  check('展向对称残差',symmetry,1e-5,'m 或 m²')
  return {rows}
 })
}
