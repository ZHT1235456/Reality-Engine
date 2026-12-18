import {checkpoints,parkX} from '../environment/apron.ts'

export type Destination={name:string;x:number;z:number;y?:number;work?:boolean;detail:string}
export type Platform='uav'|'usv'|'ugv'|'quadruped'|'humanoid'
export type Plan={
 id:string;platform:Platform;code:string;title:string;brief:string
 measure:string;unit:string;digits:number;speed:number;range:[number,number];budget:number;duration:number
 rounds?:number;steps:Destination[]
}
const point=(name:string,x:number,detail:string,work=false,z=0,y?:number):Destination=>({name,x,z,detail,work,y})
export const panel={z:.59,y:.768,halfX:.142,halfY:.103,stroke:.027,trip:.007,release:.002,stiffness:360,damping:6}
export const chart={x:parkX+2.25,y:1.13,z:0,side:.72,width:960,height:540,fov:72*Math.PI/180}
export const valveX=[.5,5,9.5]
export const plans:Plan[]=[
 {id:'airPatrol',platform:'uav',code:'Q-470',title:'航门巡查',brief:'四道航门 · 悬停取景 · 越顶返航',measure:'标板成像宽度',unit:'px',digits:1,
  speed:2.25,range:[.7,3.2],budget:7,duration:90,steps:[
   ...checkpoints.map((c,i)=>point('穿越 '+String(i+1).padStart(2,'0'),c.x,'飞越门框，待后桨离开门面',false,c.z,1.13)),
   point('定点摄影',parkX,'稳定悬停，连续采集标板四角',true,0,1.13),
   point('净空爬升',parkX,'上升至航门上方，确认高度',false,0,3.1),
   point('高位返航',0,'从上方越过航门返回出发端',false,0,3.1),
   point('归位悬停',0,'降至观测高度，稳定保持',false,0,1.13)
  ]},
 {id:'tideLine',platform:'usv',code:'M-140',title:'浅滩复测',brief:'测深剖面 · 倒航复测 · 返回起点',measure:'换能器斜距',unit:'m',digits:3,
  speed:1,range:[.4,1.5],budget:12,duration:90,steps:[
   point('坡段测深',3.4,'在斜坡测站稳定采集声测斜距',true),
   point('滩顶测深',9.8,'进入浅水平台，测量水下余量',true),
   point('倒航复核',3.4,'保持艏向倒航，复测第一测站',true),
   point('抵达起点',0,'降速并稳定保持起点位置')
  ]},
 {id:'sandLine',platform:'ugv',code:'R-620',title:'沙地勘测',brief:'交错测线 · 停车加载 · 采集四轮沉陷',measure:'平均轮下沉陷',unit:'mm',digits:2,
  speed:3,range:[1,4.5],budget:14,duration:100,steps:[8,18,30,43,56].map((x,i)=>
   point('取样 '+String(i+1).padStart(2,'0'),x,'减速驻车，四轮承重后测量砂层沉陷',true,[.32,-.39,.44,-.36,0][i]))},
 {id:'valveRun',platform:'quadruped',code:'K-12',title:'管线热巡检',brief:'逐阀测温 · 异常复核 · 原路撤回',measure:'阀体表观温度',unit:'°C',digits:1,
  speed:.54,range:[.26,.78],budget:5,duration:110,steps:[
   ...valveX.map((x,i)=>point('阀组 0'+(i+2),x,'对正阀体，驻足采集辐射温度',true)),
   point('回程复测',5,'回到最高温测站，复核热读数',true),
   point('撤回入口',0,'沿已通过的检修道倒退，稳定站立')
  ]},
 {id:'relayRun',platform:'humanoid',code:'H-24',title:'高架联锁巡检',brief:'侧向伸臂 · 压下与复位 · 安全撤回',measure:'压板行程',unit:'mm',digits:2,
  speed:.3,range:[.16,.42],budget:5,duration:95,steps:[
   point('联锁 A',1.6,'站稳后伸出右臂，压下并释放触板',true),
   point('联锁 B',3.45,'确认第二处开关动作并收回右臂',true),
   point('撤回入口',0,'退回检修道入口并恢复站姿')
  ]}
]
export const forPlatform=(id:string)=>plans.find(p=>p.platform===id)
export const statusText=['在途','作业中','保持','已完成','已中止','未完成']
export const faults=['','人工中止','超出任务时限','超出能耗预算','导航失联','碰撞或失稳','临边保护','驱动失效','作业超时','超出测站','测量失效','触板过载','剩余预算不足下一轮','临边测距失联']

export const maxRounds=3
/** Expanding a manifest only changes goals. The plant, onboard clocks,
 * instruments, contact history and energy stores remain continuous. */
export function itinerary(plan:Plan,rounds:number):Plan{
 if(!Number.isInteger(rounds)||rounds<1||rounds>maxRounds)throw Error('连续作业轮次无效')
 if(rounds===1)return plan
 const steps:Destination[]=[]
 for(let n=0;n<rounds;n++){
  if(plan.platform==='ugv'&&n%2){
   const back=plan.steps.slice(0,-1).reverse()
   steps.push(...back.map(g=>({...g,name:g.name.replace('取样','回测'),detail:'倒车沿测线回访，测量同站轮下沉陷'})),
    point('返回入口',0,'返回起点，驻车并确认车身稳定'))
  }else steps.push(...plan.steps)
 }
 return {...plan,steps,rounds}
}
