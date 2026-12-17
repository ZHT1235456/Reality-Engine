import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {Lab,type Values,type Action} from '../src/experiments/lab.ts'
import {marine} from '../src/experiments/marine.ts'
import {validField,gridVtk} from '../src/experiments/fields.ts'
import {angleError} from '../src/control/course.ts'
import {experiment,relative} from './harness.ts'
type Job={id:'usv';label:string;seconds:number;params:Values;actions?:Action[]}
const jobs=JSON.parse(readFileSync('data/marine-batch.json','utf8')) as Job[]
const degree=180/Math.PI
function run(job:Job,hz=120,replay=false){
 const {params,seconds,actions=[]}=job
 const l=new Lab(marine,params,hz)
 let n=0,action=0,mass=0,outside=0,wave=0,bedStart=0,turn=0,noise=0,peak=0,depth=0,refined=0
 const initial=l.read()
 let prev=initial,patched=0
 const t=performance.now(),total=Math.round(seconds/l.dt)
 for(let i=0;i<total;i++){
  if(i===total-hz)bedStart=prev.bedImpulse
  while(actions[action]?.tick===i){
   const hit=actions[action++]
   l.apply(hit)
   if(hit.id==='patch')patched=l.read().liters
  }
  l.step()
  const a=l.read()
  if(!Object.values(a).every(Number.isFinite))throw Error('Nonfinite '+job.label+' step '+i)
  turn+=degree*angleError((a.course-prev.course)/degree)
  mass=Math.max(mass,Math.abs(a.massError))
  outside=Math.max(outside,Math.abs(a.externalError))
  wave=Math.max(wave,Math.abs(a.waveBalance))
  depth=Math.max(depth,l.w.stats.maxDepth)
  peak=Math.max(peak,a.frequency)
  noise=Math.max(noise,Math.abs(a.gnss-a.surge))
  n+=a.frequency*l.dt
  if(a.frequency>Math.max(hz,240))refined++
  prev=a
 }
 const ms=performance.now()-t
 const frame=l.frame(),grid=l.rig.grid!,v=frame.values
 validField(grid,frame.field!)
 const vtk=gridVtk(grid,frame.field!,frame.time)
 if(!vtk.includes('SCALARS head double')||!vtk.includes('VECTORS flow double'))throw Error('Field export missing channels')
 const sameRecord=!replay||JSON.stringify(frame)===JSON.stringify(Lab.restore(marine,l.recipe()).frame())
 return {job,hz,n,initial,v,ms,turn,depth,peak,noise,sameRecord,refined,mass,outside,wave,patched,
  lastBed:v.bedImpulse-bedStart,waveWorkDifference:v.hullWaveInput+v.feedbackWork}
}
type Trial=ReturnType<typeof run>
function table(rows:Trial[]){
 const f=(x:number,d=3)=>x.toFixed(d)
 return ['| 工况 | s | 子步数 | 航速 m/s | 净转角 ° | 横倾峰值 ° | 纵倾峰值 ° | 末吃水 mm | 积水 L | 残余压短 mm | 艏峰值 N | CPU 墙钟 ms |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...rows.map(({v,job,n,turn,ms})=>'| '+[job.label,job.seconds,n.toFixed(0),f(v.surge),f(turn,2),f(v.maxRoll,2),f(v.maxPitch,2),f(v.draft,2),f(v.liters),f(v.residual,2),f(v.peak,1),f(ms,0)].join(' | ')+' |')]
}
function report(rows:Trial[],crush:Trial[],free:Trial[]){
 mkdirSync('reports',{recursive:true})
 const f=(x:number,d=4)=>x.toFixed(d)
 const max=(k:'mass'|'outside'|'wave')=>Math.max(...rows.map(a=>a[k])).toExponential(3)
 const b=rows[9]
 const doc=['# M-140 六自由度无人艇 · 数值实验','',
  '复算命令 `npm test -- 7`。以下为设计模型的模拟结果。20 °C 淡水近似、主水深 2 m、16 V 总线，工况修改见 [批处理输入](../data/marine-batch.json)。[全量统计](marine.json) 保存初值、终值、动作和误差。总时间为 Node '+process.version+' 无界面主循环，逐记录步执行诊断，不含建模、VTK、回放及写盘。','',
  ...table(rows),'',
  '转角按相邻记录的最小有符号航向增量累加。吃水为艇体设计原点相对静水面的埋深。倾覆或全沉后该值只表示有向距离。峰值取单侧艏部，不计码头的普通刚性接触。','',
  '## 平衡与通量','',
  '最大内水质量差 '+max('mass')+' kg。外部零波数水量与排水变化减进水量的最大质量差 '+max('outside')+' kg。波能 + 衰减 − 输入功残差峰值 '+max('wave')+' J。该项仅适用于波场本身，整艇含带能量交换的开系统。','',
  '全舱进水触底后，最后 1 s 平均法向支承力 '+f(b.lastBed)+' N，末浮力 '+f(b.v.buoyancy)+' N，艇体与内水总重 '+f(b.v.mass*9.81)+' N。静态平衡相对差 '+relative(b.lastBed+b.v.buoyancy,b.v.mass*9.81).toExponential(3)+'。','',
  '## 运动与流固反馈的时间步收敛','',
  '密封、初始横倾 8°、前速 0.8 m/s，释放 1 s。固定 220 个实数正弦余弦模态对。波源功与艇体反馈功之和在光滑刚体运动时应随步长趋零。记录步在该组等于内部步。首阶载荷分裂是误差来源之一。','',
  '| Hz | 横倾 ° | 航速 m/s | 吃水 mm | 船体波源功 J | 反馈功 J | 和 J |',
  '|---:|---:|---:|---:|---:|---:|---:|',
  ...free.map(({hz,v,waveWorkDifference})=>'| '+[hz,f(v.roll,6),f(v.surge,6),f(v.draft,6),f(v.hullWaveInput,6),f(v.feedbackWork,6),f(waveWorkDifference,8)].join(' | ')+' |'),'',
  '## 撞击区局部细分','',
  '初始速度 3.4 m/s。非接触区 240 Hz，记录 120 Hz。在预计可触及岸壁时提前加密，压紧状态持续到卸载。离散化误差以最高接触频率为参照，其他阶段的误差仍在。塑性压缩与进水引起的波源功还包含几何、质量重分布项，不能只与刚体功相抵。','',
  ...table(crush),'',
  '## 证据边界','',
  '[T200 台架](t200.md) 只检验零来流，[FLARE](flare.md) 只检验单个通气矩形孔口。船壳、舵效、附加质量、黏性阻尼、结构折弯、破口和淹没浮态均未用同型实物校准。严禁将模拟速度、倾覆时刻和接触峰值用作安全载荷。','']
 writeFileSync('reports/marine.md',doc.join('\n'))
 writeFileSync('reports/marine.json',JSON.stringify({rows,crush,free},null,2)+'\n')
}
export function testMarine(){
 const rows:Trial[]=[]
 experiment(7,'M-140 整艇批处理 · 18 个工况与开系统通量',check=>{
  for(const job of jobs)rows.push(run(job,120,job.label==='封堵与单桨'))
  check('完成工况数差',Math.abs(rows.length-18),0)
  for(const [key,limit,unit] of [['mass',1e-8,'kg'],['outside',1e-8,'kg'],['wave',1e-8,'J']] as const){
   check(({mass:'舱内水质量',outside:'外部流体总水量',wave:'波场能量'})[key]+'残差峰值',Math.max(...rows.map(r=>r[key])),limit,unit)
  }
  check('封堵与失电动作重放差异',Number(!rows.every(r=>r.sameRecord)),0)
  return {cases:rows.map(r=>r.job.label)}
 })
 experiment(7,'密封、配重、均匀随流与小角横摇恢复',check=>{
  for(const i of [1,17]){
   const {v,initial,job}=rows[i]
   check(job.label+' · 稳态速率',v.speed,1e-9,'m/s')
   check(job.label+' · 相对排水质量',relative(v.displaced,v.mass),1e-11)
   check(job.label+' · 横倾变化',Math.abs(v.roll-initial.roll),1e-9,'°')
  }
  const {v,initial}=rows[15]
  check('随流位移误差',Math.abs(v.x-initial.x-2),1e-10,'m')
  check('随流速度误差',Math.abs(v.waterSpeed),1e-10,'m/s')
  check('随流辐射波能',v.waveEnergy,1e-15,'J')
  check('横倾释放后剩余振幅',Math.abs(rows[2].v.roll-rows[2].initial.roll+14),.08,'°')
 })
 experiment(7,'航向与航速闭环、恒舵回转、横浪与迎浪',check=>{
  const cruise=rows[0].v,turn=rows[3].v
  check('航速误差',Math.abs(cruise.surge-1),.015,'m/s')
  check('航迹偏移',Math.abs(cruise.z),.001,'m')
  check('转向稳态误差',Math.abs(turn.course-75),.4,'°')
  check('转向后航速误差',Math.abs(turn.surge-1),.015,'m/s')
  check('恒舵持续回转缺角',Math.max(0,240-rows[4].turn),0,'°')
  check('横浪以横摇为主',Number(rows[6].v.maxRoll<4*rows[6].v.maxPitch),0)
  check('迎浪以纵摇为主',Number(rows[5].v.maxPitch<4*rows[5].v.maxRoll),0)
  check('有噪声反馈未参与或发散',Number(rows[16].noise<1e-4||Math.abs(rows[16].v.course+35)>6),0)
  check('巡航输入功与波反力功差',Math.abs(rows[0].waveWorkDifference)/cruise.waveInput,.001)
 })
 experiment(7,'单舱进水、动态稳性变化、倾覆、沉底与搁浅',check=>{
  const a=rows[7],side=rows[8],bed=rows[9],ground=rows[11]
  check('单舱质量、吃水与横倾方向',Number(!(a.v.liters>5&&a.v.mass>a.initial.mass&&a.v.roll< -2&&a.v.draft>a.initial.draft)),0)
  check('自由面修正与横稳性变化',Number(!(a.v.GM<a.initial.GM&&a.v.freeCorrection>0)),0)
  check('单舷浸没后越过侧翻角',Math.max(0,90-side.v.maxRoll),0,'°')
  check('全沉条件与水底接触',Number(!(bed.v.mass>bed.v.capacity&&bed.v.bedImpulse>100)),0)
  check('沉底后垂向平衡',relative(bed.lastBed+bed.v.buoyancy,bed.v.mass*9.81),1e-6)
  check('浅滩搁浅区间',Number(ground.v.x<4.7||ground.v.x>5.9||ground.v.bedImpulse<100),0)
  check('浅滩稳定后速率',ground.v.speed,1e-7,'m/s')
  const valve=rows[12]
  check('封堵后质量漂移',Math.abs(valve.v.liters-valve.patched),1e-10,'L')
  check('左桨断电后绝对转速比例',Math.abs(valve.v.leftRpm/valve.v.rightRpm),.15)
 })
 experiment(7,'撞击与结构功能耦合 · 低速、正碰、偏航',check=>{
  const soft=rows[13].v,hard=rows[10],asym=rows[14].v
  check('低速靠岸后破口面积',soft.ruptured,0,'cm²')
  check('正碰压短与进水条件',Number(!(hard.v.residual>40&&hard.v.liters>5&&hard.v.peak>1000&&hard.v.crushWork>0)),0)
  check('壳体塑性变形质量偏差',Math.abs(hard.v.dry-hard.initial.dry),1e-10,'kg')
  check('偏航撞击破口非对称',Number(Math.abs(asym.port-asym.starboard)<1),0)
  check('撞击段子步加密',Number(hard.peak<2880||hard.refined<1||hard.n>=hard.peak*hard.job.seconds/2),0)
 })
 experiment(7,'流固功率及艏部接触时间步收敛',check=>{
  const crush=[240,480,720,1440,2880,5760].map(impactHz=>run({id:'usv',label:impactHz+' Hz',params:{...jobs[10].params,impactHz},seconds:1}))
  const free=[240,480,960].map(f=>run({id:'usv',label:'释放',params:{auto:0,roll:8,initial:.8},seconds:1},f))
  const a=crush[4].v,b=crush[5].v
  check('局部步长减半压短量变化',relative(a.residual,b.residual),.012)
  check('局部步长减半峰值力变化',relative(a.peak,b.peak),.01)
  check('波源与反馈功差衰减',Math.abs(free[2].waveWorkDifference/free[0].waveWorkDifference),.35)
  check('240 到 960 Hz 末速差',Math.abs(free[2].v.surge-free[0].v.surge),.001,'m/s')
  report(rows,crush,free)
  return {impact:crush.map(r=>[r.peak,r.v.residual,r.v.peak,r.n]),free:free.map(r=>[r.hz,r.v.surge,r.waveWorkDifference])}
 })
}
