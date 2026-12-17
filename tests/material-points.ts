import {writeFileSync} from 'node:fs'
import {block,MLS,weights} from '../src/soft/mpm.ts'
import {norm,sub,plus,zero,mv,type M,type V} from '../src/math/linear.ts'
import {torsion} from '../src/fem/shaft.ts'
import {property} from '../src/materials/database.ts'
import {Lab} from '../src/experiments/lab.ts'
import {materialPoints} from '../src/experiments/mpm.ts'
import {experiment,relative} from './harness.ts'

export function testPoints(){
 experiment(4,'圆轴扭转 · 三维四面体加密与截面反扭矩',check=>{
  const dims=[[8,2,12],[16,3,16],[24,4,20],[32,5,24],[40,6,28]]
  const rows=dims.map(([a,r,c])=>{
   const angle=.002,R=.025,L=.09
   const {solid,field,T,root,expected,r:result}=torsion(L,R,a,r,c,angle,{E:property('al6061','E'),nu:property('al6061','nu')},property('al6061','rho'))
   return {a,r,c,nodes:solid.size/3,cells:solid.elements.length,iterations:result.iterations,T,expected,error:relative(T,expected),imbalance:relative(-root,T),energy:relative(field.energy,.5*T*angle)}
  })
  check('最细网格扭矩相对误差',rows.at(-1)!.error,.01)
  check('加密后误差逐次下降',+rows.some((v,i)=>i>0&&v.error>=rows[i-1].error),0)
  check('最大两端力矩相对差',Math.max(...rows.map(v=>v.imbalance)),1e-8)
  check('外功与应变能差',Math.max(...rows.map(v=>v.energy)),1e-9)
  return {rows}
 })
 experiment(4,'MLS-MPM 与 APIC 传递 · 基函数矩、仿射场再现及动量',check=>{
  let error=0
  for(let j=0;j<100;j++){
   const f=.5+.01*j,w=weights(f)
   for(let k=0;k<=2;k++)error=Math.max(error,Math.abs(w.reduce((s,x,i)=>s+x*(i-f)**k,0)-[1,0,.25][k]))
  }
  check('二次样条零、一、二阶矩',error,1e-14)
  const pts=block([-.11,.14,.07],[.15,.1,.08],[5,4,3],900)
  const C:M=[.34,-.23,-1.1,-.71,.73,.6,.24,.5,-.34]
  const velocity=(p:V)=>plus([.4,-.55,1],mv(C,p),1)
  for(const p of pts){p.v=velocity(p.x);p.C=C.slice() as M}
  const s=new MLS(pts,.045,{E:130e3,nu:.3}),first=s.state()
  s.p2g(0);s.updateGrid(0,zero());s.g2p(0)
  check('仿射平移误差',Math.max(...pts.map(p=>norm(sub(p.v,velocity(p.x))))),1e-12,'m/s')
  check('仿射矩阵误差',Math.max(...pts.flatMap(p=>p.C.map((v,i)=>Math.abs(v-C[i])))),1e-12,'1/s')
  let work=0
  for(let i=0;i<70;i++){s.step(.0003,zero());work=Math.max(work,Math.abs(s.lastBalance))}
  const result=s.state()
  check('无外力线动量差',norm(sub(first.P,result.P)),1e-11,'kg·m/s')
  check('无外力角动量差含仿射项',norm(sub(first.L,result.L)),1e-11,'N·m·s')
  check('网格冲量功误差',work,1e-12,'J')
  check('传递耗散非负',Math.max(0,-s.transferLoss),1e-11,'J')
  return {first,result,work,transfer:s.transferLoss}
 })
 experiment(4,'超弹性材料点跌落 · 距离、压缩、能量与步长影响',check=>{
  const rows=[[6,.28],[6,.14],[8,.28],[10,.28]].map(([n,cfl])=>{
   const lab=new Lab(materialPoints,{n,cfl}),initial=lab.read(),h=lab.dt
   let minJ=1,center=Infinity,excess=0,peak=0,peakError=0,freeError=0,peakWorkError=0,impulse=0
   for(let i=1;i<=72;i++){
    lab.step();const v=lab.read(),t=i*h
    minJ=Math.min(minJ,v.minJ);center=Math.min(center,v.y);excess=Math.max(excess,v.total-initial.total)
    peak=Math.max(peak,v.force);peakError=Math.max(peakError,Math.abs(v.residual))
    peakWorkError=Math.max(peakWorkError,Math.abs(v.kinetic-initial.kinetic+v.transfer-v.wallWork-v.gravityWork-v.stressWork))
    if(t<.1)freeError=Math.max(freeError,Math.abs(v.y-initial.y+4.905*t*t))
    impulse+=h*v.force
   }
   const v=lab.read()
   return {n,cfl,minJ,center,excess,peak,peakError,peakWorkError,freeError,impulse,gravity:v.mass*9.81*.6,vy:v.vy,mass:v.mass,transfer:v.transfer,wallWork:v.wallWork,residual:v.residual}
  })
  check('自由下落位移绝对误差',Math.max(...rows.map(r=>r.freeError)),.00065,'m')
  check('下界体积比不小于 0.4',+(Math.min(...rows.map(r=>r.minJ))<.4),0)
  check('机械能超初始量',Math.max(...rows.map(r=>r.excess)),1e-10,'J')
  check('冲量平衡',Math.max(...rows.map(r=>Math.abs(r.impulse-r.gravity-r.vy*r.mass))),1e-10,'N·s')
  check('平动与仿射总动能账差',Math.max(...rows.map(r=>r.peakWorkError)),1e-10,'J')
  check('含弹性势能的峰值账差',Math.max(...rows.map(r=>r.peakError)),.16,'J')
  check('同网格时间步减半的最低质心相对差',relative(rows[0].center,rows[1].center),.035)
  const lines=['# 三维材料点跌落 · 分辨率敏感性','','0.12 m 合成超弹性立方体，密度 900 kg/m³，杨氏模量 68 kPa，泊松比 0.30。底面释放高度 0.13 m，横速 0.18 m/s，输出频率 120 Hz，计算 0.6 s。每轴每格初始排布两个材料点。','','| 每边点数 | 步长比 | 最低质心 m | 最低 J | 输出步平均力峰值 N | 边界功 J | 传递损失 J | 峰值能差 J | 末态能差 J |','|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
   ...rows.map(r=>'| '+[r.n,r.cfl,r.center,r.minJ,r.peak,r.wallWork,r.transfer,r.peakError,r.residual].map(x=>+x.toPrecision(6)).join(' | ')+' |'),
   '','力峰值是 1/120 s 窗口内支承冲量除以窗口长度。格点地面约束会使接触位置随网格变化，离散传递会引入耗散。步长比按照小应变波速加当前最大速度确定。含弹性势能的能差包含显式应力和变形梯度推进误差。接触力和反弹尚未做网格无关性确认。']
  writeFileSync('reports/material-points.md',lines.join('\n')+'\n')
  return {rows}
 })
}
