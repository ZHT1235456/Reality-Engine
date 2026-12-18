import {ThermalPack,type PackOptions} from '../thermal/pack.ts'
import {alternateFactor,type Load} from '../dynamics/series.ts'
import {batteryModel} from '../models/battery.ts'
import {World} from '../dynamics/world.ts'
import {add,sub,scale,zero,type V} from '../math/linear.ts'
import {FlightSystem,flight,flightInputs} from './flight.ts'
import {type Rig,type Values,type Experiment,channel,param} from './lab.ts'
import {scalar,type FieldFrame} from './fields.ts'

const packInputs=[
 param('initialSOC','组初电量','%',85,0,100,.1),
 param('ambient','环境温度','°C',24,-20,55,.5,true),
 param('initialT','电芯初温','°C',24,-20,76,.5),
 param('bms','电流上限','A',52,0,75,.1,true),
 param('cool','基础换热','W/m²K',9,0,75,.5,true),
 {...param('cell','调整电芯','',1,0,3,1),choices:['01 · 底层','02','03','04 · 顶层']},
 param('capacity','该片容量保持','%',100,25,100,1),param('unbalance','该片电量偏低','%',0,0,90,.1),
 param('rFactor','该片内阻倍率','×',1,.5,8,.1),param('tab','该片极耳阻值','mΩ',.75,.1,40,.05,true),
 param('biasT','测温偏差','K',0,-8,8,.1),
 {...param('reading','内阻公式输入','',0,0,1,1),choices:['Wh · 按图轴','Ah · 灵敏度']}
]
export function packOptions(p:Values):PackOptions{
 return {soc:p.initialSOC/100,initial:p.initialT,ambient:p.ambient,cooling:p.cool,limit:p.bms,index:p.cell,
  capacity:p.capacity/100,unbalance:p.unbalance/100,resistance:p.rFactor,dcScale:p.reading?alternateFactor:1,
  tab:p.tab*.001,sensorBias:p.biasT,refine:p.resolution??2,thermalPeriod:.05}
}
const packChannels=[
 channel('peak','最高温度','°C',2),channel('current','母线电流','A',2),channel('voltage','母线电压','V',3),
 channel('power','端口功率','W',2),channel('weakest','最低电量','%',2),channel('minV','最低片压','V',4),
 channel('meanT','平均温度','°C',2),channel('probeT','测温读数','°C',1),channel('delayT','读数年龄','s',3),
 channel('generated','发热功率','W',3),channel('tabPower','极耳热功率','W',3),channel('terminalWh','净输出电能','Wh',4),
 channel('heat','累计发热','J',3),channel('exported','净散热','J',3),channel('storedHeat','蓄热','J',3),channel('heatPending','待入网热量','J',5),channel('balance','能量残差','J',10),
 channel('limited','限流状态','',0),channel('limitTime','累计限流','s',3),channel('limit','可用电流上限','A',2),channel('derate','热限流系数','%',1),
 channel('trip','热保护断开','',0),channel('film','对流系数','W/m²K',2),channel('soc','平均电量','%',2),channel('peakCell','最热电芯','',0)]
for(let j=0;j<4;j++)packChannels.push(channel('cellT'+j,'电芯 0'+(j+1)+' 平均温度','°C',2),channel('cellV'+j,'电芯 0'+(j+1)+' 片压','V',4),
 channel('soc'+j,'电芯 0'+(j+1)+' 电量','%',3),channel('polar'+j,'电芯 0'+(j+1)+' 极化','V',4))

function couple(r:Rig,p:Values,stack:ThermalPack,center:V,bench:boolean){
 const g=stack.grid,read=r.read,step=r.before
 r.read=()=>({...read?.(),...stack.values()})
 r.before=h=>{
  stack.options.cooling=p.cool;stack.options.limit=p.bms
  stack.cells[p.cell].tab=p.tab*.001
  step?.(h)
 }
 r.grid={type:'volume',owner:r.primary.id,overlay:!bench,count:g.n,
  volume:{period:stack.options.thermalPeriod,dims:g.dims,size:g.size,center,layers:4,gap:bench?.018:0},
  scalars:[scalar('temperature','温度分布','°C'),scalar('watts','体积热源','kW/m³',.001),scalar('fill','电量分布','%',100,[0,1])],
  glyphs:[{key:'flow',label:'传导热流',scale:.002,unit:'W/m²'}],
  defaultMode:bench?'field:temperature':'solid'}
 let snapshot:FieldFrame|undefined
 const local=Float32Array.from(g.xyz,(v,i)=>v+center[i%3])
 r.field=()=>{
  if(snapshot?.time===g.time)return snapshot
  const fill=new Float32Array(g.n)
  for(let i=0;i<g.n;i++)fill[i]=stack.sampledCharge[Math.floor(i/g.dims[0]/(g.dims[1]/4))%4]
  return snapshot={time:g.time,x:local,scalars:{temperature:new Float32Array(g.t),watts:Float32Array.from(stack.rates,x=>x/g.volume),fill},
   vectors:{flow:new Float32Array(g.heatFlux())}}
 }
 return r
}
export const thermal:Experiment={
 id:'thermal',category:'能源与热场',stage:8,name:'电芯热场',description:'4S-33  /  四片串联 · 三维导热 · 温控保护',
 hz:1,rates:[1,2,4,8],duration:720,speed:64,
 inputs:[
  {...param('mode','负载模式','',0,0,1,1),choices:['恒电流','恒功率']},
  {...param('amps','请求电流','A',20,-6.6,72,.1,true),active:p=>!p.mode},
  {...param('watts','请求功率','W',300,-105,900,1,true),active:p=>!!p.mode},
  ...packInputs,
  {...param('resolution','热场分辨率','',2,1,4,1),choices:['12 × 8 × 4','24 × 16 × 8','36 × 24 × 12','48 × 32 × 16 · 离线']}
 ],channels:packChannels,
 commands:[{id:'cutoff',name:'断开负载',arg:1},{id:'cutoff',name:'接入负载',arg:0}],
 camera:()=>({eye:[-.103,.181,.26],look:[0,.055,0],span:.243}),
 setup(p){
  const stack=new ThermalPack(packOptions(p)),world=new World({gravity:zero()}),model=batteryModel()
  const primary=world.add({id:'pack',mass:0,colliders:[],p:add([0,.055,0],model.props.center)})
  let enabled=true
  const load=():Load=>p.mode?{type:'power',request:enabled?p.watts:0}:{type:'current',request:enabled?p.amps:0}
  return couple({world,primary,assemblies:{pack:model},visuals:[{id:'pack',label:'4S-33 电池台架',color:0x778392}],
   before:h=>{stack.advance(h,load(),p.ambient,p.cool)},read:()=>({connected:Number(enabled),mass:model.props.mass}),
   command:(_,arg)=>enabled=!arg},p,stack,scale(model.props.center,-1),true)
 }
}
export const endurance:Experiment={
 id:'endurance',category:thermal.category,stage:8,name:'限功率飞行',description:'Q-470  /  电热耦合 · 电调限流 · 升力反馈',
 hz:240,minHz:240,duration:24,follow:true,commands:flight.commands,camera:p=>({...flight.camera(p),followOffset:[0,-.012,0]}),
 inputs:[packInputs[0],packInputs[3],flightInputs[0],...packInputs.filter(f=>!['initialSOC','bms'].includes(f.key)),...flightInputs.slice(1),param('compensate','地效前馈','',1,0,1,1)],
 channels:[...flight.channels.filter(c=>!['gates','passed','margin','targetZ'].includes(c.key)&&!packChannels.some(s=>s.key===c.key)),channel('driveGain','电调电流比例','%',2),...packChannels],
 setup(p){
  const plane=new FlightSystem(p),stack=new ThermalPack(packOptions(p))
  plane.supply=stack
  plane.flight.compensateGround=!!p.compensate
  for(const rotor of plane.rotors)rotor.temperature=p.ambient
  return couple(plane.rig(),p,stack,sub([.001*p.shift,-.032,0],plane.design.model.props.center),false)
 }
}
