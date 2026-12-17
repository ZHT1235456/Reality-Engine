import {MLS,block} from '../soft/mpm.ts'
import {fieldRig,structureGroup} from './structure.ts'
import {flat} from '../fem/tetra.ts'
import {param,gravity,channel,type Experiment} from './lab.ts'
import {scalar} from './fields.ts'
import type {V} from '../math/linear.ts'

export const materialPoints:Experiment={
 id:'mpm',name:'材料点跌落',stage:4,category:structureGroup,duration:.6,hz:120,
 description:'三维 MLS-MPM · Neo-Hookean · 单元材料点位置 · 网格接触',
 inputs:[param('n','每边材料点数','',6,4,12,1),param('height','底面高度','m',.13,.02,.3,.005),
  param('E','杨氏模量','kPa',68,40,240,1),param('nu','泊松比','',.3,.1,.42,.01),
  param('rho','密度','kg/m³',900,600,1200,10),param('vx','初始横速','m/s',.18,-1,1,.02),
  param('cfl','波传播步长比','',.28,.1,.4,.01),param('mu','地面摩擦系数','',.45,0,1,.01,true),gravity],
 channels:[channel('y','材料质心高度','m',5),channel('minJ','最小体积比','',5),channel('stress','峰值等效应力','kPa'),channel('force','平均支承力','N'),
  channel('mass','总质量','kg',5),channel('kinetic','动能含仿射项','J',5),channel('elastic','弹性能','J',5),channel('wallWork','地面冲量功','J',5),channel('transfer','网格传递耗散','J',5),channel('stressWork','应力做功','J',5),channel('gravityWork','重力做功','J',5),
  channel('residual','数值能量差','J',6),channel('steps','内部步数','',0),channel('nodes','稀疏网格节点','',0)],
 camera:p=>({eye:[.33,.31+p.height/2,.49+p.height*.5],look:[0,.07+p.height*.47,0],span:.44+p.height}),
 setup(p){
  const side=.12,d=side/p.n,points=block([-side/2,p.height,-side/2],[side,side,side],[p.n,p.n,p.n],p.rho,[p.vx,0,0])
  const m=new MLS(points,2*d,{E:p.E*1000,nu:p.nu}),a=():V=>[0,-p.g,0]
  let state=m.state(a()),data=m.data(),force=0,steps=0,reference=state.total,lastG=p.g
  const rig=fieldRig('超弹性材料点',{type:'particles',count:points.length,radius:d*.46,
    scalars:[scalar('vm','等效应力','kPa',.001),scalar('J','体积比','',1,[.7,1.3],true),scalar('speed','速率','m/s'),scalar('energy','弹性能密度','kJ/m³',.001)],
    glyphs:[{key:'v',label:'材料点速度',unit:'m/s',scale:.6}],defaultMode:'field:J'},
    ()=>({x:flat(points.map(v=>v.x)),scalars:data,vectors:{v:flat(points.map(v=>v.v))}}))
  return {...rig,before(h){
   reference+=state.mass*(p.g-lastG)*state.center[1];lastG=p.g
   steps=0;force=0
   for(let remain=h;remain>1e-14;){
    const dt=Math.min(remain,m.h*p.cfl/(m.wave+m.topSpeed()))
    m.step(dt,a(),{level:0,mu:p.mu})
    remain-=dt;steps++;force+=m.impulse[1]/h
    if(steps>4096)throw Error('Material-point substep limit')
   }
   state=m.state(a());data=m.data()
  },read:()=>({x:state.center[0],y:state.center[1],z:state.center[2],force,steps,nodes:m.grid.id.size,wallWork:m.wallWork,transfer:m.transferLoss,gravityWork:m.bodyWork,stressWork:m.stressWork,
    mass:state.mass,kinetic:state.kinetic,elastic:state.elastic,total:state.total,potential:state.potential,vy:state.P[1]/state.mass,
    minJ:Math.min(...data.J),stress:Math.max(...data.vm)*.001,residual:state.total+m.transferLoss-m.wallWork-reference})}
 }
}
