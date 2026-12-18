import {checkpoints} from '../environment/apron.ts'
import type {Plan,Destination} from './plans.ts'
const at=(name:string,x:number,detail:string,work=true,z=0,y?:number):Destination=>({name,x,detail,work,z,y})
export function survey(p:Plan):Plan{
 const a=p.steps
 const make=(title:string,brief:string,steps:Destination[])=>({...p,title,brief,steps})
 switch(p.platform){
 case 'humanoid':return make('高架联锁排查','左右手分段试压 · 最短行程复检 · 复归',[
  a[0],at('联锁 B',3.45,'站稳后伸出左臂，按压左侧触板并释放'),at('末端联锁 C',7.1,'压下远端联锁，检查卸载复位'),
  at('薄弱点复检',1.6,'回访平均行程最小的触板，复核动作裕量'),
  at('近端复归',2.35,'完成复检后用左手操作近端复归板并确认释放'),a[2]])
 case 'quadruped':return make('碎石路热源定位','碎石选路 · 冷端对照 · 热点复核与撤离',[
  ...a.slice(0,3),at('冷端校核',.5,'回访最低温阀组，估算背景读数漂移'),a[3],a[4]])
 case 'usv':return make('浅滩边界反演','深浅端标定 · 二分定位半深点 · 回航闭合',[
  at('深端基准',.6,'建立深水端声测基准'),a[1],
  ...Array.from({length:5},(_,i)=>at('区间收缩 0'+(i+1),5.2,'按上次斜距判定深浅侧，向新区间中点航行')),
  at('闭合检查',.6,'返回深端，检查测深漂移'),a[3]])
 case 'ugv':return make('沙地软区追踪','全线加载 · 追踪最大沉陷 · 回测近侧梯度',[
  ...a,at('软区近缘',54,'倒车到最大沉陷站前方两米，测量承载变化'),
  at('背景对照',52,'沿回程方向再退两米，估计沉陷梯度'),at('退出测线',0,'倒车撤离并制动',false)])
 case 'uav':return {...make('航门光学复核','穿门标定 · 逆序测绘 · 最大偏差复飞',[
  ...a.slice(0,6),...checkpoints.slice().reverse().map((c,i)=>at('测绘航门 0'+(4-i),c.x-3.8,'高位后退，对准上梁两端测量投影宽度',true,c.z,2.81)),
  at('偏差复飞',0,'从较远基线复拍横向跟踪偏差最大的一道航门',true,0,2.81),...a.slice(6)]),measure:'目标投影宽度'}

 }
}
export function extreme(v:Record<string,number>,n:number,sign:number){
 let k=0
 for(let i=1;i<n;i++)if(sign*(v['mean'+i]-v['mean'+k])>0)k=i
 return k
}

export function worstGate(v:Record<string,number>){
 const error=(i:number)=>Math.abs(v['arrivalZ'+i]-checkpoints[i].z)
 return checkpoints.reduce((k,_,i)=>error(i)>error(k)?i:k,0)
}
