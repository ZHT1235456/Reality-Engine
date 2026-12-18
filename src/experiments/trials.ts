import type {Input,Values} from './lab.ts'

export type Venue='harbour'|'dunes'|'apron'|'plant'|'viaduct'
export type Trial={site:Venue;label:string;title:string;description:string;values:Values}
export const groundTrial=(label:string):Input=>({
 key:'site',label:'试验场地',unit:'',initial:0,min:0,max:1,step:1,choices:['实验室',label]
})
export const fieldTrials:Record<string,Trial>={
 usv:{site:'harbour',label:'近岸巡航',title:'双体无人艇',description:'双桨巡航 · 方向风浪 · 六个水密舱',
  values:{site:1,outfit:1,initial:1.05,target:1.45,wave:.045,period:1.75,waveDir:130,shortSea:28,windDir:158,band:14,spread:95,noise:.3}},
}
export function entryParameters(id:string):Values{
 return Object.hasOwn(fieldTrials,id)?{...fieldTrials[id].values}:{}
}
