import type {Values,Experiment} from './lab.ts'
import {parameters} from './lab.ts'

type Condition=[string,Values]
const flight:Condition[]=[['定点悬停',{}],['稳定侧风 · 5 m/s',{wind:5}],['水平移位 · 1 m',{goalX:1}],['偏载 · 20 mm',{shift:20}],['有噪声观测',{noise:1}]]
export const conditions:Record<string,Condition[]>={
 fluid:[['单侧溃流',{}],['原始 APIC · 无重采样',{spacing:0}],['静水压平衡',{seed:1}],['横向晃荡 · 0.8 Hz',{seed:1,shake:62}],['两侧水柱对冲',{seed:2}],['FLIP 溃流',{method:1}],['DFSPH · 粒子法',{method:3,n:5}],['WCSPH · 弱可压缩',{method:4,n:5}]],
 uav:[...flight,['姿态恢复 · 16°',{tilt:16}]],
 takeoff:[['垂直起飞',{}],...flight.slice(1)],
 landing:[['倾斜硬着陆',{}],['轻触 · 5 mm',{height:.005,tilt:0}],['平落 · 350 mm',{height:.35,tilt:0}],['偏斜冲击 · 1.3 m',{height:1.3,tilt:15}]],
 ugv:[['单段起伏 · 44 mm',{}],['弯道 · 16°',{bump:0,target:2,steer:16}],['全制动 · 5 m/s',{bump:0,initial:5,brake:100}],['低附着制动',{bump:0,initial:5,brake:100,grip:.3}],
  ['上坡 · 15%',{grade:15,target:2,bump:0}],['软土滑行',{bump:0,initial:3,soil:850,auto:0}],['撞壁 · 3 m/s',{initial:3,wall:1.2,auto:0,bump:0}]],
 quadruped:[['对角小跑',{}],['原地站立',{target:0}],['低附着慢走',{target:.18,gait:1,grip:.18,mu:.15}],['上坡 · 12%',{grade:12}],['碎石起伏 · 22 mm',{stones:22}],
   ['跌落 · 原轴',{drop:.28,target:0}],['跌落 · 减薄轴',{drop:.28,target:0,shaft:.54}]],
 humanoid:[['平地行走',{}],['原地站立',{target:0}],['快速步态',{target:.64,gait:2,lift:50}],['双手负载 · 2 kg',{payload:2}],
   ['连续上阶 · 40 mm',{target:.34,rise:40}],['连续下阶 · 40 mm',{target:.34,rise:-40}],
   ['失稳测试 · 60 mm',{target:.34,rise:60}],['跌落 · 减薄轴',{shaft:.54,drop:.21}]]
}
export function conditionIndex(def:Experiment,p:Values){
 const list=conditions[def.id]
 if(!list)return -1
 return list.findIndex(([,params])=>Object.entries(parameters(def,params)).every(([k,v])=>v===p[k]))
}
