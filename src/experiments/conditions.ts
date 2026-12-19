import {solo} from './solo.ts'
import type {Values,Experiment} from './lab.ts'
import {fieldTrials} from './trials.ts'
import {parameters} from './lab.ts'

type Condition=[string,Values]
const flight:Condition[]=[['定点悬停',{}],['稳定侧风 · 5 m/s',{wind:5}],['水平移位 · 1 m',{goalX:1}],['偏载 · 20 mm',{shift:20}],['有噪声观测',{noise:1}]]
export const conditions:Record<string,Condition[]>={
 fleet:[['交错岛礁 · 联合反馈',{}],['静水跟航 · 联合反馈',{chart:0,wave:0,shortSea:0}],
  ['静水跟航 · 关闭反馈',{chart:0,wave:0,shortSea:0,interaction:0}],
  ['静水跟航 · 仅兴波',{chart:0,wave:0,shortSea:0,interaction:1}],
  ['静水跟航 · 仅射流',{chart:0,wave:0,shortSea:0,interaction:2}],
  ['礁岸 · 长涌浪',{wave:.14,shortSea:0}],['礁岸 · 交叉风浪',{wave:.16,shortSea:45,windDir:152}]],
 clearance:[['孔缘擦碰',{}],['中心通孔',{offsetX:0}],['中心 · 外包对照',{offsetX:0,proxy:1}],
  ['键槽通行',{offsetX:14,radius:2.5}],['窄边阻挡',{offsetX:-14,radius:2.5}],['沉孔 · 穿过',{offsetX:39.72682,offsetZ:-16.45539,radius:2.7}],
  ['沉孔 · 台阶阻挡',{offsetX:39.72682,offsetZ:-16.45539,radius:4}],['高速薄板',{offsetX:30,radius:2.5,speed:25}],
  ['过盈碰撞',{offsetX:0,radius:13.5}],['切向旋转',{offsetX:0,offsetZ:20,side:-.2,spin:35}]],
 workcell:[['测头定位',{}],['反向回转',{xGoal:230,yGoal:312,zGoal:240}],['越界目标',{xGoal:485,yGoal:430,zGoal:-150}],['驱动力不足',{authority:8}],['编码延迟 35 ms',{latency:35}],['断电下落',{drive:0}],['自由跌落',{drive:0,fixed:0,clearance:120}]],
 trail:[['起伏 · 双传感器',{}],['机载里程计 · 起伏',{odometry:1}],['点接触里程计',{odometry:2}],['平面控制对照',{vision:0}],['主动测距 · 仅相机',{source:1}],['扇扫 · 仅雷达',{source:2}],
  ['碎石 · 24 mm',{bump:0,stones:24}],['连续上阶 · 30 mm',{bump:0,rise:30,policy:1}],['上坡 · 12%',{bump:0,grade:12}],
  ['湿路 · 横风',{rain:40,film:.62,wind:4,gust:.8}],['光学丢帧 80%',{loss:80}],['强衰减 · 停步',{visibility:.42}]],
 stair:[['感知上阶 · 30 mm',{}],['跨距与限速',{guarded:1}],['独立里程计',{odometry:1,guarded:1}],['原站姿对照',{lower:0}],['平面控制对照',{vision:0}],['下阶 · 30 mm',{rise:-30}],['上阶 · 40 mm',{rise:40}],['下阶 · 40 mm',{rise:-40}],
  ['上阶 · 60 mm',{rise:60}],['仅相机',{source:1}],['仅扇扫',{source:2}],['完全失去测距',{loss:100}],
  ['光学延迟 · 250 ms',{latency:250}],['负载 · 1 kg',{payload:1}]],
 absorber:[['双臂 · 8 Hz',{}],['单梁 · 8 Hz',{twin:0}],['单梁 · 自由衰减',{twin:0,amplitude:0,pull:12}],['双臂 · 自由衰减',{amplitude:0,pull:12}],['低阶受迫 · 5.85 Hz',{frequency:5.85}],['高阶受迫 · 10.25 Hz',{frequency:10.25}],['接头内移 · 80 mm',{inset:80}],['弹性接头 · 20 kN/m',{stiffness:20}],['配重内移 · 35 mm',{arm:215}]],
 spin:[['接近一阶共振',{}],['原长机臂 · 158 mm',{length:158}],['平衡转子',{offset:0}],['高阻尼 · 6%',{damping:6}],['缓升速过共振',{rate:980,rpm:6300}],['迅速升速',{rate:22000,rpm:6300}],['仪器削顶 · 8 g',{range:8}],['越过小挠度边界',{damping:.5,offset:36,rpm:5200}]],
 thermal:[['恒流放电 · 20 A',{}],['恒功率 · 420 W',{mode:1,watts:420}],['极耳接触异常',{tab:16,amps:28}],['2 号容量衰减',{capacity:63}],['热启动 · 64 °C',{initialT:64,cool:42}],['恒流充电 · 6 A',{amps:-6,initialSOC:76}],['低温 · 内阻敏感性',{reading:1,initialT:-8,ambient:-8}],['粗网格对照',{resolution:1}]],
 endurance:[['额定供电',{}],['2 号电量偏低',{initialSOC:4,unbalance:3}],['限流 6 A',{bms:6}],['高温启动',{initialT:59,ambient:45}],['极耳高阻 · 载重',{payload:.42,tab:34,rFactor:4,initialSOC:25}],['电量低 · 侧风',{initialSOC:2.3,wind:4}]],
 aerial:[['联合定位',{}],['六基站 · 无卫星',{source:1}],['卫星延迟 · 300 ms',{source:0,gpsLatency:300}],
  ['卫星延迟 · 关闭回溯',{source:0,gpsLatency:300,rewind:0}],['撤去外部定位',{source:3}],
  ['双向移位 · 侧风',{goalX:1.5,goalZ:1,wind:5,gust:1.2}],['联合定位 · 丢帧 35%',{loss:35}],
  ['双目视觉 · 横移',{optics:1,goalZ:1.2}],['理想仪表',{noise:0,bias:0}]],
 survey:[['测距停车',{}],['双目视差 · 测距停车',{optics:1}],['双目 · 不筛弱纹理',{optics:1,quality:0}],['双目 · 高分辨率',{optics:2,pixels:2,scanRate:6}],['四向纹理匹配 · 静置',{optics:1,wall:2,target:0,offset:0}],
  ['湿路侧风',{film:1.5,rain:60,wind:6,gust:2}],['GNSS 延迟 · 300 ms',{gpsLatency:300}],['停用回溯',{rewind:0}],
  ['随机丢帧 · 38%',{loss:38}],['浓雾限速',{initial:3,target:4,visibility:2.1,reflectivity:.03}],
  ['浓雾 · 停用限速',{initial:3,target:4,visibility:2.1,reflectivity:.03,caution:0}],['无障碍直道',{wall:0,initial:5,visibility:16}]],
 shoal:[['风浪中探测浅滩',{}],['仅跟线 · 搁浅对照',{policy:1}],['跟踪横流 · 无浅滩',{policy:1,stream:.22,shoal:0}],
  ['平水与零噪声',{wave:0,wind:0,noise:0,stream:0}],['冷淡水 · 固定声速',{salinity:0,temperature:2,compensate:0}],
  ['冷淡水 · 声速修正',{salinity:0,temperature:2}],['码头前驻停',{shoal:0,wall:4.9}],
  ['高延迟与丢包',{dropout:26,echoLag:240,timeout:475}],['左舷进水',{breach:2,hole:35}],['动态预留与断电保护',{policy:4}]],
 usv:[['闭环巡航',{}],['静水平衡',{auto:0}],['横倾释放 · 14°',{roll:14,auto:0}],['转向 · 75°',{course:75}],
   ['恒舵回转 · 18°',{auto:0,rudder:-18,throttle:58}],['迎浪航行',{wave:.09}],['横浪 · 120 mm',{auto:0,wave:.12,waveDir:90}],
   ['面元辐射 · 横浪',{auto:0,wave:.08,waveDir:90,panels:1,band:8}],
   ['左中舱进水',{auto:0,breach:2}],['单舷进水 · 倾覆',{auto:0,breach:8,hole:45}],['全舱进水 · 沉底',{auto:0,breach:7,hole:65}],
   ['码头碰撞 · 3.4 m/s',{auto:0,initial:3.4,wall:1}],['浅滩搁浅',{depth:.55,shoal:.045,target:1.25}]],
 capwave:[['异质端壁 · 驻波释放',{}],['静止弯月面 · 无扰动',{amplitude:0}],['等深释放 · 接触线爬升',{amplitude:0,relaxed:0,left:55,right:55}],['中性壁 · 二阶驻波',{left:90,right:90,drag:0,amplitude:.25}],['小振幅 · 色散检验',{left:90,right:90,drag:0,amplitude:.02,inviscid:1}],['疏水壁 · 回落',{amplitude:0,relaxed:0,left:125,right:125}],['横向强迫 · 一阶',{amplitude:0,frequency:3.9,drive:.39,harmonic:1}],['一侧亲水 · 细网格',{left:58,right:90,mesh:2,amplitude:.22}]],
 wetting:[['两侧异质 · 缓变体力',{}],['玻璃与 PTFE · 角度对照',{left:14,right:110,temperature:27,amplitude:0}],['平直液面 · 90°',{left:90,right:90,amplitude:0}],['亲水角隅 · 55°',{walls:1,amplitude:0}],['疏水角隅 · 125°',{walls:1,angle:125,amplitude:0}],['疏水端壁 · 反向',{left:140,right:25}],['单面爬升 · 细网格',{left:18,right:90,amplitude:0,mesh:2}]],
 gate:[['薄水层 · 18 mm',{}],['深水层 · 38 mm',{bed:38}],['干底放水',{bed:0}],['慢开闸门',{speed:.5}],['关闸静压',{bed:40,speed:0}],['无门瞬时释放',{release:1}],['细网格 · 5 mm',{mesh:1}]],
 vof:[['单侧溃流',{}],['静水压平衡',{seed:1}],['两侧水柱对冲',{seed:2}],['横向晃荡 · 0.8 Hz',{seed:1,shake:62}],['溃流 · 细网格',{n:10}],['高黏液体',{nu:1800}]],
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
// Append for backwards compatibility with numbered laboratory conditions.
for(const [id,trial] of Object.entries(fieldTrials))conditions[id].push(['外场 · '+trial.label,trial.values])
conditions.uav.push(
 ['外场 · 侧风横移',{...fieldTrials.uav.values,crosswind:4,cruise:2.1}],
 ['外场 · 航门碰撞',{...fieldTrials.uav.values,trim:.94}],
 ['外场 · 定点悬停',{...fieldTrials.uav.values,cruise:0}]
)
conditions.quadruped.push(
 ['外场 · 碎石小跑',{...fieldTrials.quadruped.values,target:.78}],
 ['外场 · 缓坡穿越',{...fieldTrials.quadruped.values,grade:3,target:.55}],
 ['外场 · 越过土脊',{...fieldTrials.quadruped.values,stones:0,bump:32,width:.3,at:1.55}],
 ['外场 · 低附着巡检',{...fieldTrials.quadruped.values,grip:.16,mu:.46,target:.36}]
)
conditions.humanoid.push(
 ['外场 · 临边停步',{...fieldTrials.humanoid.values,edgeAt:1.65}],
 ['外场 · 临边无保护',{...fieldTrials.humanoid.values,edgeAt:1.65,protect:0}],
 ['外场 · 狭窄检修道',{...fieldTrials.humanoid.values,deck:.48,wind:6}],
 ['外场 · 负载作业',{...fieldTrials.humanoid.values,payload:2,target:.21}]
)
conditions.ugv.push(
 ['外场 · 无扬砂对照',{...fieldTrials.ugv.values,dust:0}],
 ['外场 · 砂坡爬升',{...fieldTrials.ugv.values,grade:14,target:3.7,initial:2.1}],
 ['外场 · 侧风扬砂 · 试验',{...fieldTrials.ugv.values,dust:5,wind:-2.6}],
 ['外场 · 标杆碰撞',{...fieldTrials.ugv.values,target:2.3,steer:18,course:0}],
 ['外场 · 胎齿压痕 · 精细',{...fieldTrials.ugv.values,target:1.5,initial:1.5,dust:0,tread:1,rutGrid:2,rate:1920,roughness:0}]
)
conditions.usv.push(
 ['外场 · 导标碰撞',{...fieldTrials.usv.values,yaw:-70,course:-70,initial:1.7,target:1.65}],
 ['外场 · 岸壁斜碰',{...fieldTrials.usv.values,yaw:58,course:58,initial:1.95,target:1.9}]
)
const taskFaults:Condition[]=[['连续两轮',{rounds:2}],['低能耗预算',{allowance:.08}],['作业信号中断',{lossRate:100}]]
conditions.airPatrol=[['航门作业',{}],['侧风巡查',{crosswind:1.8}],...taskFaults]
conditions.tideLine=[['坡面复测',{}],['短浪观测',{shortSea:28}],...taskFaults]
conditions.sandLine=[['五站停车',{}],['记忆停车点',{rounds:2,retrace:1}],['低速勘测',{pace:1.9}],...taskFaults]
conditions.relayRun=[['双站联锁',{}],['全程测距丢失',{rangeDrop:100}],...taskFaults]
conditions.valveRun=[['中段发热',{}],['近端发热',{hotValve:1}],['远端发热',{hotValve:3}],['无附加热源',{hotValve:0}],...taskFaults]
for(const id of ['airPatrol','sandLine','tideLine','relayRun','valveRun']){
 conditions[id].unshift(['单机长程 · 独立诊断',solo(id)!])
}
export function conditionIndex(def:Experiment,p:Values){
 const list=def.project?undefined:conditions[def.id]
 if(!list)return -1
 return list.findIndex(([,params])=>Object.entries(parameters(def,params)).every(([k,v])=>v===p[k]))
}
