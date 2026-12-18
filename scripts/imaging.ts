import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {fingerprint,verifyReadings} from '../tests/calibration.ts'
import type {Quality} from '../src/radiance/stage.ts'
import type {Offshore,Pupil} from '../src/radiance/exterior.ts'
import type {Counters,Diagnostics,Frame,Ready} from '../src/radiance/frame.ts'
import type {Recipe} from '../src/experiments/lab.ts'

type Exposure={offshore?:Offshore;pupil?:Pupil;recipe:Recipe;quality:Quality;anchor:number[];ev:number;info:Ready;trace:Frame[];warning:string[];goal:number;extractionMs:number}
type Stats={n:number;stats:Diagnostics;counts:Counters;ms:number;gpu:number;timed:number;batches:number;bytes:number}
type Log=Omit<Exposure,'trace'>&{version:string;trace:Stats[]}
function extract(version:string,filename:string):Log{
 const {offshore,pupil,recipe,quality,anchor,ev,info,trace,warning,goal,extractionMs}:Exposure=JSON.parse(readFileSync(filename,'utf8'))
 if(!quality.segments)quality.segments=64
 const samples=trace.filter(f=>!(f.n&(f.n-1))||f===trace.at(-1))
 return {version,offshore,pupil,recipe,quality,anchor,ev,info,warning,goal,extractionMs,
  trace:samples.map(f=>({n:f.n,stats:f.stats,counts:f.counts,ms:f.wallMs,gpu:f.gpuMs,
   timed:f.timed,batches:f.batches,bytes:f.bytes}))}
}
const names=['escaped','roulette','rejected','limit','order','open','invalid','bounceLimit'] as const
function check(a:Log){
 const size=a.quality.width*a.quality.height
 let n=0
 for(const r of a.trace){
  const c=r.counts
  assert.ok(Number.isSafeInteger(r.n)&&r.n>n&&r.n<=a.goal)
  assert.ok(Object.values(c).every(x=>Number.isSafeInteger(x)&&x>=0))
  assert.equal(names.reduce((t,k)=>t+c[k],0),size*r.n)
  assert.ok(c.critical<=c.interfaces&&c.interfaces<=c.hits)
  assert.ok(Number.isFinite(r.ms)&&r.ms>0&&r.stats.rms>=0&&r.stats.rgb.every(x=>x>=0))
  assert.equal(c.invalid,0)
  n=r.n
 }
 assert.ok(n>0)
}
const fmt=(x:number)=>x.toLocaleString('en-US')
const dec=(v:number,k=5)=>v.toFixed(k)
const rgb=(v:number[])=>v.map(x=>x.toFixed(6)).join(' / ')
const sci=(x:number)=>!x?'0':x.toExponential(3)
const noise=(s:Stats)=>s.stats.relative!==undefined?(s.stats.relative*100).toFixed(2)+'%':'—'
function profile(a:Log){
 const p=a.trace.at(-1)!,q=a.quality
 const c=p.counts
 const ms=p.timed===p.batches&&p.timed>0?dec(p.gpu/1000,3):'—'
 return '| '+[a.version,a.recipe.scene+' @ '+a.recipe.tick,q.width+'×'+q.height,p.n,q.segments,fmt(c.order),fmt(c.open),fmt(c.limit),noise(p),dec(p.ms/1000,3),ms].join(' | ')+' |'
}
const hash=fingerprint()
const file='data/path-studies.json'
const args=process.argv.slice(2)
const logs:Log[]=args.includes('--new')?[]:JSON.parse(readFileSync(file,'utf8'))
for(const pair of args.filter(v=>!v.startsWith('--'))){
 const k=pair.indexOf('=')
 if(k<=0)throw Error('Supply label=exposure.json')
 const key=pair.slice(0,k),observation=extract(key,pair.slice(k+1))
 const existing=logs.findIndex(t=>t.version===key)
 if(existing>=0)logs[existing]=observation
 else logs.push(observation)
}
for(const record of logs)check(record)
if(args.length)writeFileSync(file,JSON.stringify(logs)+'\n')
const [first,repeat]=['first','repeat'].map(id=>verifyReadings('data/imaging-'+id+'.json',hash))
const scenarios=first.results
let total=0,diff=0
const rows:string[]=[]
for(const [i,x] of scenarios.entries()){
 const r=x.reading,o=repeat.results[i]
 assert.ok(x.passed&&o.passed,r.id)
 assert.deepEqual(r.counts,o.reading.counts)
 const n=r.quality.width*r.quality.height*r.n
 total+=n
 diff=Math.max(diff,...r.stats.rgb.map((v,k)=>Math.abs(v-o.reading.stats.rgb[k])))
 rows.push('| '+[x.name,fmt(n),rgb(x.target),rgb(r.stats.rgb),sci(x.error),sci(x.tolerance),x.passed?'通过':'异常'].join(' | ')+' |')
}
const tests=JSON.parse(readFileSync('data/tank-edge.json','utf8')) as {records:{mean:number;peak:number;lower:number;profile:number[][];above4:number;surface:number[]}[]}
const average=(a:number[])=>a.reduce((x,y)=>x+y,0)/a.length
const versions=['初始装配 / 平行光','密封底座 / 平行光','密封底座 / 轴向宽灯板','密封底座 / 侧后灯板','实体底板 / 侧后灯板']
const edge=tests.records.map((a,i)=>{
 assert.equal(a.profile.length,435)
 assert.equal(Math.max(...a.profile.map(q=>q[3])),a.peak)
 assert.ok(Math.abs(average(a.profile.map(q=>q[2]))-a.mean)<1e-10)
 assert.ok(Math.abs(average(a.profile.map(q=>q[4]))-a.lower)<1e-10)
 return '| '+[versions[i],dec(a.peak),dec(a.mean),a.above4,dec(a.lower),rgb(a.surface)].join(' | ')+' |'
})
const main=logs.findLast(r=>r.recipe.scene==='fluid'&&r.quality.width===960&&r.recipe.tick===54&&r.trace.at(-1)!.n===256)!
const convergence=main.trace.map(x=>'| '+[x.n,rgb(x.stats.rgb),dec(x.stats.rms),noise(x),fmt(x.counts.limit),x.batches,
 dec(x.ms/1000,2)].join(' | ')+' |')
const out=`# 静帧光线追踪与实时光学对照

## 数值校验

在 Windows 的嵌入式浏览器上实际运行 WebGPU。设备报告 ${scenarios[0].reading.adapter}。两次各 ${fmt(total)} 条相机路径，含初始化的总耗时 ${first.elapsed.toFixed(1)} 和 ${repeat.elapsed.toFixed(1)} ms。终态和各事件计数逐项相同，分通道平均强度的最大重复差 ${sci(diff)}。

WGSL 合成源文件的 SHA-256 为 \`${hash}\`。运行 \`node scripts/imaging.ts\` 将核对该版本并从两组归档观测值重算误差。新测量在「镜头与成像 → 校验」执行，保存 JSON 可以获得每项的参数、时钟和计数。单位为相对线性 RGB。表内最大差取三个通道平均值的最大绝对差。目标值未由观测结果拟合。

| 工况 | 样本 | 参考 RGB | 实测 RGB | 最大差 | 允差 | 结果 |
|---|---:|---:|---:|---:|---:|---|
${rows.join('\n')}

- 白光的余弦加权漫反射由反照率直接确定。sRGB 贴图有硬件解码和量化误差。
- 棚灯参考将每个发光矩形划成 256² 个面元，用立体角雅可比积分。另加半球上 sqrt(cos θ) 的余弦加权平均 4/5。涂层白炉使用确定性 512 × 128 方向求积，和着色器共享理论散射式，采样方法独立。
- 玻璃和水是封闭平板，上方为吸光体，透射侧为单位白光。视锥半角小于 0.01°，法向透射参考为 (1−R)² exp(−κh)/(1−R² exp(−2κh))。水层厚 0.2 m，三个合成吸收系数为 2、0.8、0.35 m⁻¹，用于校验计算过程。
- 远场水面和水下相机均置于网格外，以等折射率的吸光海床作定标源，海床自发光 e 为 (0.6, 0.85, 0.33)，水深 h = 0.2 m。白天穹下近法向俯视参考为 R + (1−R)e exp(−κh)/n²。位于水下 d = 0.05 m 的相机向上看，参考为 (1−R)n² exp(−κd) + R e exp(−κ(2h−d))。逐条相机路径只通过一次水面。最初 GPU 除法舍入令等折射率进入了镜面采样分支。即便均值通过，因反射与出射计数不符也判失败。已先判断折射率相等再选择计算路径。
- 封闭腔具有均匀朗伯反照率 ρ 和均匀自发光 e，深度 d 的目标为 e (1−ρ^(d+1))/(1−ρ)。三次散射以后采用存活概率校正。最后一组仅有外部光，腔内目标为零，要求没有射线逸出。
- 这部分验证了给定模型的数值行为。没有相机、灯箱、折射率随波长和温度变化的实物标定，也没有对照绝对辐射单位。

## 实时水槽亮带

静水压平衡初帧，示踪色、1280 × 720、EV 0、12 次精细累积。坐标从成像平面左上角计，x 为 408 至 842，y 为 round(385 + 0.192(x−405)) 上下各 4 像素。共 3915 像素。参考带向下平移 12 像素。亮度列采用线性蓝通道。液面均值另沿上表面取 400 点。改变光源没有调整曝光和材质。

| 版本 | 亮带峰值 | 亮带均值 | 大于 4 的像素 | 参考带均值 | 液面 RGB 均值 |
|---|---:|---:|---:|---:|---:|
${edge.join('\n')}

原大槽的承板到玻璃底间隙为 0.7 mm，且角件伸入了腔体。外置夹具和同高密封垫修正的是装配。在相同轴向照度下把后侧平行光改为有限面积矩形，避免把窄镜面反射误认为空气层。宽灯板使静水上表面反光范围过大，最终选用侧后窄板。无灯板阴影，主光源仍有阴影。亮带本身不能用于判定液固接触。示踪色吸收参数仅供观察。

使用 [Heitz 等的线性变换余弦方法](https://eheitzresearch.wordpress.com/415-2/) 和 [Three.js 面光源](https://threejs.org/docs/pages/RectAreaLight.html)。测量脚本为 \`reference/tank-edge.py\`，逐列数据在 \`data/tank-edge.json\`。

## 计算成本及异常计数

以下为调试过程中从真实 UI 导出的不同版本。统计按完整相机路径，光路段上限与粗糙散射次数独立。未把不同场景、视角、负载或着色器的耗时比当作加速比。GPU 列只在所有分块都有有效时间戳时给出，计算列含 GPU、等待、统计与回读，排除构建与用户暂停。

| 版本 | 场景与步 | 像素 | 每像素 | 段上限 | 错序 | 非空气出界 | 达段上限 | 双组差 | 计算 s | GPU s |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
${logs.map(profile).join('\n')}

相机、求解配方、各次快照的终止计数、平均值和计时见 \`data/path-studies.json\`。各版均以 64 段为首轮，长路径按像素号和确定性序列单独重算。触顶的路径只保留已累积的光，故存在向下偏差。

## 海床与波面

- 初始 37.725 m 半宽的有限波面与 49.6 m 半宽的海床在远处不连续。首轮 2,073,600 条路径，89,284 条非空气出界。保留的 768 条样本中，717 条朝水面，51 条朝海床。\`data/offshore-misses.json\` 和 \`tests/offshore.ts\` 可复放全部保留射线。
- 在原网格之外补 9.6 m、4 圈三角形，波高按三次平滑过渡到零阶模态。再远处向无限水平面求交。海床与原来的平面碰撞体一致。模型忽略远场波陡、地球曲率、体积散射与海水盐度对光学参数的影响。没有更改原始水动力场。
- 横浪 120 mm、第 324 步。复查首次异常，发现航向辅助刻度覆盖实际水线。已保留 \`data/offshore-bearing.json\` 并将刻度移出光学几何。加大样本后又检出船体紧贴水面时的 7 例交线方向错误。重算保留了 3 次零弦长交点。

| 取帧 | 样本数 | 远场水面 | 海床 | 非空气出界 | 介质错序 |
|---|---:|---:|---:|---:|---:|
${logs.filter(a=>a.offshore).map(a=>{const p=a.trace.at(-1)!,c=p.counts;return '| '+a.version+' | '+[p.n*a.quality.width*a.quality.height,c.outerWater,c.seabed,c.open,c.order].map(fmt).join(' | ')+' |'}).join('\n')}

## 同一帧的收敛轨迹

版本 ${main.version}，${fmt(main.info.acceleration.drawn)} 个三角形。场景提取 ${dec(main.extractionMs,1)} ms，BVH 构建 ${dec(main.info.build,1)} ms，GPU 初始化 ${dec(main.info.setup,1)} ms。双组差为两组独立平移的半样本均值之差的一半与画面均方根之比。该统计不包含积分截断与模型偏差。

| 每像素采样 | 平均 RGB | 线性 RMS | 双组差 | 达段上限 | 分块数 | 计算 s |
|---:|---:|---:|---:|---:|---:|---:|
${convergence.join('\n')}

另用 \`reference/verify-studio.py\` 验证同名的 EXR、PNG 和 JSON 导出集，脚本会检查像素顺序、HDR、相机采样总数、线性均值、RMS 和显示曲线。个别长光路和复杂接触线还会触及浮点与段数限制。
`
writeFileSync('reports/imaging.md',out)
console.log('Illumination tests',scenarios.length,'rays per repeat',total,'repeat delta',diff,'logs',logs.length)
