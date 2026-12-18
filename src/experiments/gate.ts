import type {V} from '../math/linear.ts'
import {type Experiment,param,gravity,channel} from './lab.ts'
import {fieldRig} from './structure.ts'
import {waterGroup} from './tank.ts'
import {twoPhase} from './vof.ts'
import {phaseField,phaseState} from '../fluid/phase-readout.ts'
import {sluice,wetBed} from '../fluid/sluice.ts'

export const gateFlow:Experiment={
 id:'gate',stage:7,category:waterGroup,name:'湿底闸门水槽',hz:100,duration:.6,speed:.25,
 description:'二维气液流 · 150 mm 等厚展向 · 移动闸底逐排开启',
 inputs:[param('bed','下游初始水深','mm',18,0,120,1),{...param('speed','提升速度','m/s',1.5,0,3,.05),active:p=>!p.release},
  {...param('mesh','网格间距','',0,0,1,1),choices:['10 mm','5 mm']},
  {...param('release','释放方式','',0,0,1,1),choices:['提闸','瞬时']},
  param('level','上游初始水深','mm',150,20,170,1),
  ...twoPhase.inputs.filter(a=>['rho','air','nu','airNu','cfl'].includes(a.key)),gravity],
 channels:[channel('opening','网格开度','mm',1),channel('load','闸板水平力','N',4),channel('discharge','过闸水流量','L/s',3),channel('down','下游水量','L',4),
  channel('edge','名义闸门开度','mm',2),channel('volume','总水量','L',6),channel('mass','液体质量','kg',4),
  channel('loss','体积相对漂移','ppm',6),channel('floor','底板覆盖率','%',4),channel('cy','水体质心高度','mm',3),
  channel('level','液面最高点','mm',2),channel('speed','液相格心最大速率','m/s',3),channel('press','液相最高表压','kPa',4),
  channel('kinetic','两相动能','J',4),channel('total','两相机械能','J',4),channel('steps','内部步数','',0),channel('div','最大散度','1/s',9)],
 camera:()=>({eye:[.39,.66,2.18],look:[.006,.234,0],span:1.56}),
 setup(p){
  const dx=p.mesh?.005:.01,span=.15
  const {start,length,height,vent}=wetBed
  const {flow:s,gate}=sluice({depth:.001*p.bed,upstream:.001*p.level,speed:p.speed,instant:!!p.release,dx},
   {water:p.rho,air:p.air,nu:p.nu*1e-6,airNu:p.airNu*1e-6,cfl:p.cfl})
  // At rest, take the t = 0 pressure from the initial acceleration
  // constraint. The virtual velocity is discarded before time integration.
  const {m,spec:o}=s
  for(const i of s.solver.internal[1])m.v[1][i]=-p.g
  s.solver.project(1,s.rho,o.tolerance,o.iterations)
  for(const u of m.v)u.fill(0)
  const lo:V=[-.5*length,.06,-.5*span],size:V=[length,height,span]
  const display={lo,size,pitch:dx,plic:m.spec.cells,gate:gate?{x:start,tip:vent}:undefined}
  const base=fieldRig('量水槽与闸板',{type:'particles',count:m.cells.length,radius:dx*.29,liquid:display,defaultMode:'solid',
   scalars:[{key:'fraction',label:'液相体积分数',unit:'%',factor:100,range:[0,1]},{key:'pressure',label:'两相表压',unit:'kPa',signed:true,factor:.001},
    {key:'speed',label:'两相速率',unit:'m/s'},{key:'density',label:'混合密度',unit:'kg/m³'}],
   glyphs:[{key:'velocity',label:'两相速度场',unit:'m/s',scale:.6}]},()=>{
   const q=phaseField(s)
   for(let i=0;i<q.x.length;i+=3){q.x[i]+=lo[0];q.x[i+1]+=lo[1]}
   return {...q,opening:gate?.resolved}
  })
  const water=()=>{
   let sum=0
   for(let j=0;j<m.ny;j++)for(let i=Math.round(start/dx);i<m.nx;i++)sum+=s.f[m.index(i,j,0)]
   return sum*dx*dx*span*1e3
  }
  let down=water(),discharge=0,r=phaseState(s)
  return {...base,before(dt){
   const g:V=[0,-p.g,0]
   if(gate)gate.advance(dt,g)
   else s.advance(dt,g)
   r=phaseState(s)
   const after=water()
   discharge=(after-down)/dt;down=after
  },read(){
   const volume=r.volume*span,cy=r.position[1],kinetic=s.kinetic()*span
   const potential=p.g*((p.rho-p.air)*volume*cy+p.air*length*height*span*.5*height)
   return {opening:1000*(gate?.resolved??vent),load:span*(gate?.reaction??0),edge:1000*(gate?.aperture??vent),discharge,down,
    x:r.position[0]+lo[0],y:cy+lo[1],z:0,vy:r.velocity[1],mass:volume*p.rho,volume:volume*1e3,
    loss:(r.volume/s.volume0-1)*1e6,floor:100*r.wall[2]/length,cy:cy*1e3,level:1000*r.level,speed:r.speed,press:r.peak*.001,
    kinetic,potential,total:kinetic+potential,steps:s.steps,div:s.maxDivergence}
  }}
 }
}
