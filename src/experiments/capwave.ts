import {type V} from '../math/linear.ts'
import {WaveChannel,type WaveCase} from '../fluid/wave-channel.ts'
import {capillaryWater} from '../fluid/meniscus.ts'
import {phaseField} from '../fluid/phase-readout.ts'
import {type Experiment,param,channel,type Values} from './lab.ts'
import {scalar} from './fields.ts'
import {fieldRig} from './structure.ts'
import {waterGroup} from './tank.ts'

export function waveCase(p:Values):WaveCase{
 const f=capillaryWater(20,p.g)
 return {length:.036,height:.024,depth:p.height*.001,nx:[18,36,54,72][p.mesh],liquid:f.rho,gas:f.gas,
  nu:p.inviscid?0:1.004e-6,airNu:p.inviscid?0:15e-6,sigma:f.sigma,g:p.g,left:p.left,right:p.right,
  advection:(['height','youngs','edge'] as const)[p.normal],friction:p.drag*.001,amplitude:p.amplitude*.001,mode:p.harmonic,relaxed:!!p.relaxed}
}

const mm=(k:string,label:string)=>channel(k,label,'mm',4)
const uj=(k:string,label:string)=>channel(k,label,'µJ',6)
export const capwave:Experiment={
 id:'capwave',stage:7,category:waterGroup,hz:240,rates:[120,240,480],duration:.8,speed:.25,
 name:'毛细波与接触线',description:'密闭水槽 · 二维水气两相流 · 沿深度均匀',
 inputs:[
  param('left','左壁平衡角','°',58,45,135,.5),
  param('right','右壁平衡角','°',112,45,135,.5),
  param('drag','接触线阻尼','mPa·s',42,0,120,1),
  param('amplitude','初始波幅','mm',.64,0,1,.01),
  {...param('relaxed','初始基面','',1,0,1,1),choices:['等深水柱','平衡弯月面']},
  param('harmonic','初始驻波阶数','',2,1,4,1),
  param('height','平均液深','mm',10,8,14,.1),
  param('drive','横向体力幅值','m/s²',0,0,.9,.01,true),
  param('frequency','激励频率','Hz',3.6,.5,12,.05,true),
  param('g','重力加速度','m/s²',9.81,8,15,.01),
  {...param('inviscid','流体黏性','',0,0,1,1),choices:['水与空气','无黏性']},
  {...param('normal','输运界面法线','',0,0,2,1),choices:['水柱斜率','镜像梯度','端壁角度']},
  {...param('mesh','双相网格','',1,0,3,1),choices:['18 × 12','36 × 24','54 × 36','72 × 48']}
 ],
 channels:[
  mm('upLeft','左壁相对液位'),mm('upRight','右壁相对液位'),mm('modal','指定模态幅值'),channel('speed','液相峰值速率','mm/s',2),
  channel('actualLeft','左壁动态角','°',3),channel('actualRight','右壁动态角','°',3),
  channel('vl','左端柱高变化率','mm/s',3),channel('vr','右端柱高变化率','mm/s',3),
  channel('peak','液相最高表压','Pa',3),channel('kappa','最大绝对曲率','1/m',5),mm('crest','最大水深'),mm('bottom','最小水深'),
  channel('volume','液体体积','mL',7),channel('drift','体积相对漂移','ppm',9),channel('columnError','重建逐列水量差','pL',7),
  uj('kinetic','两相动能'),uj('potential','相对重力势能'),uj('surface','相对表面能'),uj('wetting','相对润湿能'),uj('total','相对机械能'),
  uj('lineLoss','接触线耗散'),uj('viscous','黏性耗散'),uj('transport','输运动能变化'),uj('numerical','动能分步收支残差'),
  channel('div','最大散度','1/s',9),channel('steps','内部步数','',0),channel('iterations','压力总迭代','',0),
  channel('base','横向体加速度','m/s²',4),channel('limited','动态角限幅次数','',0),channel('inversion','最大列内倒置','%',6)
 ],
 camera:()=>({eye:[.023,.033,.071],look:[-.00165,.0123,0],span:.040}),
 setup(p){
  const spec=waveCase(p)
  const w=new WaveChannel(spec),s=w.flow,m=s.m
  const {length:L,height:H,depth}=spec,D=.012,dx=m.dx
  const lo:V=[-L/2,.003,-D/2],size:V=[L,H,D]
  const samples=3
  const capillary={nx:m.nx*samples,nz:1,rho:spec.liquid,temperature:20,column:true}
  let line=w.profile(samples),base=0,phase=0
  const rig=fieldRig('毛细波量槽',{type:'particles',count:m.cells.length,radius:.355*dx,defaultMode:'solid',
   liquid:{lo,size,pitch:dx,capillary,plic:m.spec.cells},
   scalars:[scalar('fraction','液相体积分数','%',100,[0,1]),scalar('pressure','两相表压','Pa',1,undefined,true),
    scalar('speed','两相速率','mm/s',1000),scalar('density','混合密度','kg/m³')],
   glyphs:[{key:'velocity',label:'两相速度场',unit:'m/s',scale:21}]},()=>{
   const a=phaseField(s)
   for(let j=0;j<a.x.length;j+=3){a.x[j]+=lo[0];a.x[j+1]+=lo[1];a.x[j+2]=0}
   return {...a,waterline:line.slice()}
  })
  return {...rig,before(dt){
   const step=2*Math.PI*p.frequency*dt
   base=p.drive*Math.sin(phase+.5*step)
   phase+=step
   w.step(dt,base)
   line=w.profile(samples)
  },read(){
   let peak=-Infinity,speed=0,error=0
   for(const i of m.cells)if(s.f[i]>=.5){
    peak=Math.max(peak,m.pressure[i])
    const u=.5*(m.v[0][i]+m.v[0][i+1]),v=.5*(m.v[1][i]+m.v[1][i+m.pitch[1]])
    speed=Math.max(speed,Math.sqrt(u*u+v*v))
   }
   for(let i=0;i<m.nx;i++){
    let a=0
    for(let j=i*samples;j<(i+1)*samples;j++)a+=.5*(line[j]+line[j+1])/samples
    error=Math.max(error,Math.abs(a-w.h[i])*dx*D)
   }
   const e=w.energy(),[a,b]=w.angles(),volume=s.volume(),factor=1e6*D
   return {upLeft:1e3*(line[0]-depth),upRight:1e3*(line[line.length-1]-depth),modal:w.mode()*1e3,speed:1e3*speed,
    actualLeft:a,actualRight:b,vl:1e3*w.velocity[0],vr:1e3*w.velocity[1],peak,kappa:Math.max(...w.curvature.map(Math.abs)),
    crest:1e3*Math.max(...line),bottom:1e3*Math.min(...line),volume:1e6*volume*D,drift:1e6*(volume/s.volume0-1),columnError:error*1e15,
    kinetic:e.kinetic*factor,potential:e.gravity*factor,surface:e.surface*factor,wetting:e.wetting*factor,total:e.total*factor,
    lineLoss:w.contactLoss*factor,viscous:s.viscousLoss*factor,transport:s.transportWork*factor,
    numerical:(e.kinetic-s.initialEnergy-s.bodyWork-s.pressureWork+s.viscousLoss-s.transportWork)*factor,
    div:s.maxDivergence,steps:s.steps,iterations:s.iterations,base,limited:w.limited,inversion:100*w.maxInversion}
  }}
 }
}
