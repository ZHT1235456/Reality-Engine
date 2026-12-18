/** All constants are SI design assumptions for this virtual installation.
 * Operator controls and hidden plant inputs are separated from field reports. */
export type Incident={
 initial:number;runoff:number;tide:number;silt:number;charge:number;fault:number;
 branch:number;seed:number;instrumentLoss:number;rake:boolean;rescue:number
}
export const baseline:Incident={initial:1.18,runoff:31,tide:.50,silt:33,charge:.92,fault:2,branch:0,seed:127,instrumentLoss:0,rake:true,rescue:0}
export const situations=[
 {name:'暴雨停机',p:{}},
 {name:'高水头 · 急流',p:{runoff:42,tide:.595,fault:3}},
 {name:'轻雨 · 清水',p:{runoff:20,tide:.32,fault:1,silt:3}},
 {name:'拦污耙卡滞',p:{silt:72,rake:false}},
 {name:'低电量出车',p:{charge:.28}},
 {name:'水尺信号中断',p:{instrumentLoss:1}},
 {name:'临界电量 · 现场选路',p:{charge:.54,branch:3}},
 {name:'断电与卡堵 · 现场处置',p:{charge:.78,branch:3,silt:72,rake:false,rescue:2}},
 {name:'卡堵抢修 · 自动减载',p:{silt:72,rake:false,rescue:1}},
 {name:'小流量 · 堰尺越界',p:{runoff:14}}
] as const
export const limits={initial:[.98,1.62],runoff:[14,68],tide:[.27,.6],silt:[0,110],charge:[.1,1],fault:[1,3],branch:[0,3],seed:[1,1e6],instrumentLoss:[0,1],rescue:[0,2]}
export function incident(values:Partial<Incident>={}):Incident{
 const spec={...baseline,...values}
 if(typeof spec.rake!=='boolean')throw Error('无效清污模式')
 for(const k of Object.keys(values))if(!Object.hasOwn(baseline,k))throw Error('未知输入 '+k)
 for(const [name,[lo,hi]] of Object.entries(limits)){
  const n=spec[name as keyof typeof limits]
  if(!Number.isFinite(n)||n<lo||n>hi||(['seed','branch','fault','rescue'].includes(name)&&!Number.isInteger(n)))throw Error('无效初始条件 '+name)
 }
 return spec
}
export const site={
 fore:39,wet:12,crest:1.88,unlock:1.04,trip:1.16,safe:.50,target:.414,min:.205,
 tideDatum:3.05,sounderCorrection:.104,ambient:24,decay:1350,base:.009,hotLimit:43,
 poleX:[1.4,2.5,3.6],enableX:4.82,resetX:4.2,releaseX:5.46,nearX:30,farX:56,
 packAh:16,nominal:51.2,packMass:7.5,limit:2700,holdProof:30
} as const
export const stations=['','A','B','C']
export const outlets=['待测','东井直排','西井低阻旁通']
export const unitKeys=['uav','usv','quadruped','ugv','humanoid'] as const
export type Unit=typeof unitKeys[number]
export const codes:Record<Unit,string>={uav:'Q-470',usv:'M-140',quadruped:'K-12',ugv:'R-620',humanoid:'H-24'}
export const roles:Record<Unit,string>={uav:'辨读水尺',usv:'测定尾水',quadruped:'定位热故障',ugv:'供电与回收',humanoid:'隔离、送电与复位'}
export const names:Record<Unit,string>={uav:'四旋翼',usv:'无人艇',quadruped:'四足机器人',ugv:'无人车',humanoid:'人形机器人'}
export type Phase='survey'|'diagnose'|'deploy'|'prime'|'recover'|'regulate'|'prove'|'success'|'failed'|'aborted'
export const phases:Record<Phase,string>={survey:'研判涨水',diagnose:'查明原因',deploy:'实施隔离',prime:'应急降水',recover:'主泵接管',regulate:'脱离外电',prove:'验证稳态',success:'恢复排涝',failed:'处置失败',aborted:'人工中止'}
export const order:Phase[]=['survey','diagnose','deploy','prime','recover','regulate','prove','success']
export type Command='east'|'west'|'pauseAux'|'resumeAux'|'clear'|'unload'|'pull'|'abort'
export type Intervention={tick:number;id:Command}
export type IncidentLog={tick:number;title:string;detail:string;tag:Unit|'station';severity:'ok'|'info'|'warn'|'error'}
export const hz=10
export function clockText(time:number,precise=false){
 const ds=Math.round(time*10),pad=(n:number)=>String(n).padStart(2,'0')
 return pad(Math.floor(ds/600))+':'+pad(Math.floor(ds/10)%60)+(precise?'.'+ds%10:'')
}
