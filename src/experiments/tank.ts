import {type Experiment,param,gravity,channel} from './lab.ts'
import {scalar} from './fields.ts'
import {fieldRig} from './structure.ts'
import {type V} from '../math/linear.ts'
import {Liquid,freshwater,type Transfer} from '../fluid/liquid.ts'
import {supportsParticleSIMD} from '../native/particles.ts'
import {SPH,sphWater} from '../fluid/sph.ts'

const modes:Transfer[]=['apic','flip','pic']
export const waterGroup='流体与船舶'
export const tank:Experiment={
 id:'fluid',stage:7,category:waterGroup,name:'自由液面水槽',duration:2,hz:60,
 description:'1.50 m 封闭槽 · 粒子重建液面 · 相对槽体的速度与压力',
 inputs:[
  {...param('method','求解方法','',0,0,4,1),choices:['APIC','FLIP 95%','PIC','DFSPH','WCSPH']},
  {...param('kernel','粒网内核','',supportsParticleSIMD()?1:0,0,1,1),choices:['TypeScript · FP64','WASM SIMD · FP64'],active:p=>p.method<3},
  {...param('seed','初始液体','',0,0,2,1),choices:['水柱','静水','双柱']},
  param('shake','横向激励幅值','mm',0,0,90,1,true),
  param('frequency','激励频率','Hz',.8,.2,1.8,.05,true),
  param('n','槽宽分格数','',6,5,8,1),
  {...param('spacing','重采样间距比','%',84,0,100,1),active:p=>p.method<3},
  param('rho','流体密度','kg/m³',998.2,500,1900,.1),
  param('nu','运动黏度','mm²/s',1.004,0,5000,.001),
  {...param('sigma','表面张力','mN/m',0,0,120,.1),active:p=>p.method<3},
  {...param('sound','数值声速','m/s',32,22,64,1),active:p=>p.method>=3},
  gravity],
 channels:[channel('front','前缘位置','m'),channel('speed','最大速率','m/s'),channel('press','最大表压','kPa',2),channel('kinetic','粒子动能','J',2),
  channel('level','最高点','m'),channel('cy','液体质心高度','m',5),channel('mass','总质量','kg',4),channel('points','标记点数','',0),channel('volume','质量折算体积','L',3),
  channel('resample','重采样耗散','J',5),channel('exchanges','重采样点对','',0),
  channel('energy','动能与势能','J'),channel('viscous','黏性耗散','J',6),channel('base','槽体加速度','m/s²'),
  channel('steps','累计内部步数','',0),channel('iterations','末步迭代数','',0),channel('failures','超容差次数','',0),
  channel('error','最大求解残差','',7),channel('div','最大散度或压缩率','1/s',6)],
 camera:()=>({eye:[1.23,1.14,2.31],look:[0,.426,0],span:1.65}),
 setup(p){
  if(!Number.isInteger(p.n))throw Error('分格数应为整数')
  const lo:V=[-.75,.06,-.15],size:V=[1.5,.9,.3]
  const n=p.n,dx=.3/n,rho=p.rho,nu=p.nu*1e-6
  const box={lo,dx,cells:[5*n,3*n,n] as V}
  const seed=(x:number,y:number)=>p.seed===1?y<lo[1]+.3:y<lo[1]+.6&&(x<lo[0]+.3||p.seed===2&&x>.45)
  const s=p.method<3?new Liquid(box,{...freshwater,rho,nu,method:modes[p.method],backend:p.kernel?'simd':'ts',spacing:.01*p.spacing,sigma:p.sigma*.001},seed):
   new SPH(box,{...sphWater,rho,nu,method:p.method===3?'dfsph':'wcsph',sound:p.sound},seed)
  const pitch=s instanceof SPH?dx:dx/s.spec.subdivision
  const gravity=():V=>[0,-p.g,0]
  let state=s.state(gravity()),phase=0,base=0,press=0,speed=0
  const rig=fieldRig('液体与量测槽',{type:'particles',count:s.count,radius:.39*pitch,liquid:{lo,size,pitch},
   scalars:[scalar('pressure','液体表压','kPa',.001),scalar('speed','液体速率','m/s'),scalar('curl','涡量模长','1/s')],
   glyphs:[{key:'v',label:'液体速度场',unit:'m/s',scale:.6}],defaultMode:'solid'},
   ()=>({x:Float32Array.from(s.x),scalars:{pressure:Float32Array.from(s.pressure),speed:Float32Array.from(s.speed),curl:Float32Array.from(s.curl)},vectors:{v:Float32Array.from(s.v)}}))
  return {...rig,compute:s instanceof Liquid&&s.kernel?'WASM SIMD':undefined,before(h){
   const omega=2*Math.PI*p.frequency
   base=-(omega**2)*.001*p.shake*Math.sin(phase+.5*h*omega)
   phase+=h*omega
   s.advance(h,[-base,-p.g,0])
   state=s.state(gravity())
   press=-Infinity;speed=0
   for(let i=0;i<s.count;i++){press=Math.max(press,s.pressure[i]);speed=Math.max(speed,s.speed[i])}
  },read:()=>{
   const cy=state.p[1]-lo[1],potential=cy*p.g*state.mass,energy=state.kinetic+potential
   return {x:state.p[0],y:state.p[1],z:state.p[2],vy:state.linear[1]/state.mass,cy,speed,press:press*.001,
    front:state.front-lo[0],level:Math.min(size[1],state.maxY-lo[1]+.5*pitch),mass:state.mass,points:s.count,volume:1000*s.volume,
    resample:s instanceof Liquid?s.remap?.loss??0:0,exchanges:s instanceof Liquid?s.remap?.count??0:0,
    kinetic:state.kinetic,potential,total:energy,energy,viscous:s.viscousLoss,base,steps:s.steps,error:s.maxResidual,failures:s.failed,
    iterations:s instanceof Liquid?s.projection?.iterations??0:s.compression.iterations+s.density.iterations,
    div:s instanceof Liquid?s.projection?.max??0:s.maxRate}
  }}
 }
}
