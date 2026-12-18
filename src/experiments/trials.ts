import type {Input,Values} from './lab.ts'

export type Venue='harbour'|'dunes'|'apron'|'plant'|'viaduct'
export type Trial={site:Venue;label:string;title:string;description:string;values:Values}
export const groundTrial=(label:string):Input=>({
 key:'site',label:'试验场地',unit:'',initial:0,min:0,max:1,step:1,choices:['实验室',label]
})
export const fieldTrials:Record<string,Trial>={
 uav:{site:'apron',label:'低空穿越',title:'四旋翼无人机',description:'交错航门 · 速度引导 · 四桨闭环',
  values:{site:1,cruise:2.3,altitude:1.13,noise:.2,crosswind:-.6}},
 quadruped:{site:'plant',label:'山谷越野',title:'四足巡检机器人',description:'低丘起伏 · 密集碎石 · 四足小跑',
  values:{site:1,target:.72,stones:12,noise:.2,delay:1,grip:.76}},
 humanoid:{site:'viaduct',label:'高架作业',title:'人形机器人',description:'架空检修道 · 真实临边 · 全身平衡',
  values:{site:1,target:.28,noise:.1,wind:1.5,grip:.83}},
 ugv:{site:'dunes',label:'沙丘越野',title:'四驱无人车',description:'四轮独立悬架 · 干砂剪切 · 压密车辙',
  values:{site:1,outfit:1,initial:1.8,target:6.5,course:1,bump:0,soil:1540.077,rolling:.024,dust:3,grip:1,noise:.3,rate:960}},
 usv:{site:'harbour',label:'近岸巡航',title:'双体无人艇',description:'双桨巡航 · 方向风浪 · 六个水密舱',
  values:{site:1,outfit:1,initial:1.05,target:1.45,wave:.045,period:1.75,waveDir:130,shortSea:28,windDir:158,band:14,spread:95,noise:.3}},
}
export function entryParameters(id:string):Values{
 return Object.hasOwn(fieldTrials,id)?{...fieldTrials[id].values}:{}
}
