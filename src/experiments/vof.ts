import type {V} from '../math/linear.ts'
import {TwoPhase} from '../fluid/mixture.ts'
import {phaseField,phaseState} from '../fluid/phase-readout.ts'
import {type Experiment,param,gravity,channel} from './lab.ts'
import {scalar} from './fields.ts'
import {fieldRig} from './structure.ts'
import {tank,waterGroup} from './tank.ts'

export const twoPhase:Experiment={
 id:'vof',category:waterGroup,stage:7,name:'气液两相水槽',duration:2,hz:60,
 description:'守恒体积分数 · 液气分界面与玻璃逐面求交',
 inputs:[
  {...param('seed','初始液体','',0,0,2,1),choices:['水柱','静水','双柱']},
  param('n','槽宽分格数','',6,4,12,1),
  param('shake','横向激励幅值','mm',0,0,90,1,true),
  param('frequency','激励频率','Hz',.8,.2,1.8,.05,true),
  param('rho','液相密度','kg/m³',998.2,500,1900,.1),
  param('air','气相密度','kg/m³',1.204,.4,50,.001),
  param('nu','液相运动黏度','mm²/s',1.004,0,3000,.001),
  param('airNu','气相运动黏度','mm²/s',15,0,200,.01),
  param('cfl','最大输运 CFL','',.32,.1,.45,.01),
  gravity
 ],
 channels:[
  channel('floor','底板覆盖率','%',2),channel('right','右壁接触面积','m²',4),channel('front','前缘位置','m'),channel('level','液面最高点','m'),
  channel('volume','液相体积','L',6),channel('loss','体积相对漂移','ppm',6),channel('ceiling','顶盖接触面积','m²',5),
  channel('left','左壁接触面积','m²',5),channel('back','后壁接触面积','m²',5),channel('near','前壁接触面积','m²',5),
  channel('bottom','底板接触面积','m²',5),channel('area','总贴壁面积','m²',5),channel('mass','液体质量','kg',5),
  channel('cy','液相质心高度','m',5),channel('speed','液相格心最大速率','m/s'),channel('fast','两相最大面速分量','m/s'),
  channel('press','液相最高表压','kPa',3),channel('kinetic','两相动能','J',4),channel('total','两相机械能','J',4),
  channel('balance','动能收支残差','J',10),channel('mixLoss','输运动能变化','J',5),channel('viscous','黏性耗散','J',6),
  channel('pWork','投影动能变化','J',6),channel('gravityWork','体力步动能变化','J',6),channel('base','槽体加速度','m/s²'),
  channel('mixed','混相格数','',0),channel('div','最大散度','1/s',9),channel('steps','内部步数','',0),channel('iterations','累计压力迭代','',0),
  channel('courant','峰值 CFL','',5),channel('clip','累计截断体积','mm³',9)
 ],
 camera:tank.camera,
 setup(p){
  const n=p.n
  if(!Number.isInteger(n))throw Error('槽宽分格数须为整数')
  const dx=.3/n,cells:V=[5*n,3*n,n],lo:V=[-.75,.06,-.15],size:V=[1.5,.9,.3]
  const s=new TwoPhase({dx,lo,cells},([x,y])=>Number(p.seed===1?y<lo[1]+.3:y<lo[1]+.6&&(x<lo[0]+.3||p.seed===2&&x>.45)),
   {water:p.rho,air:p.air,nu:1e-6*p.nu,airNu:1e-6*p.airNu,cfl:p.cfl})
  let phase=0,base=0,state=phaseState(s)
  const g=fieldRig('两相测量槽',{type:'particles',count:s.m.cells.length,radius:.25*dx,liquid:{lo,size,pitch:dx,plic:cells},defaultMode:'solid',
   scalars:[scalar('fraction','液相体积分数','%',100,[0,1]),scalar('pressure','两相表压','kPa',.001,undefined,true),
    scalar('speed','两相速率','m/s'),scalar('density','混合密度','kg/m³')],glyphs:[{key:'velocity',label:'两相速度场',unit:'m/s',scale:.75}]},()=>phaseField(s))
  return {...g,before(h){
   const omega=2*Math.PI*p.frequency
   base=-(omega**2)*.001*p.shake*Math.sin(phase+.5*h*omega)
   phase+=h*omega
   s.advance(h,[-base,-p.g,0])
   state=phaseState(s)
  },read:()=>{
   const {position:[x,y,z],velocity,level,front,volume,wall,mixed,speed,peak}=state
   const [left,right,bottom,ceiling,back,near]=wall
   const cy=y-lo[1],mass=volume*p.rho,kinetic=s.kinetic()
   const potential=p.g*((p.rho-p.air)*volume*cy+p.air*size[0]*size[1]*size[2]*.5*size[1])
   return {x,y,z,vy:velocity[1],speed,level,front,volume:volume*1e3,loss:(volume/s.volume0-1)*1e6,mass,cy,mixed,base,fast:s.maxSpeed,
    left,right,bottom,ceiling,back,near,area:wall.reduce((a,b)=>a+b),floor:bottom*100/(size[0]*size[2]),press:peak*.001,
    kinetic,potential,total:kinetic+potential,balance:kinetic-s.initialEnergy-s.bodyWork-s.pressureWork+s.viscousLoss-s.transportWork,
    mixLoss:s.transportWork,viscous:s.viscousLoss,pWork:s.pressureWork,gravityWork:s.bodyWork,
    div:s.maxDivergence,steps:s.steps,iterations:s.iterations,courant:s.transport.maxCfl,clip:s.transport.clipped*s.cell*1e9}
  }}
 }
}
