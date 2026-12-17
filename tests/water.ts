import {readFileSync,writeFileSync} from 'node:fs'
import {experiment,errorStats} from './harness.ts'
import {water,soundSpeed} from '../src/environment/water.ts'

type Case={t:number;s:number;rho:number;c:number[];mu?:number}
export function testWater(){
 experiment(8,'浅水介质 · 密度、声速、黏度独立物性对照',check=>{
  const s=JSON.parse(readFileSync('data/water.json','utf8')) as {gsw:string;coolprop:string;pressure_dbar:number[];cases:Case[]}
  const rows=s.cases.map(v=>{
   const w=water(v.t,v.s)
   return {t:v.t,s:v.s,density:w.rho,speed:w.c,mu:w.mu,refDensity:v.rho,refSpeed:v.c,refMu:v.mu,
    c:s.pressure_dbar.map(p=>soundSpeed(v.t,v.s,p*1e4))}
  })
  const summarize=(x:number[],y:number[])=>({...errorStats(x,y),maxPPM:1e6*Math.max(...x.map((v,i)=>Math.abs(v/y[i]-1)))})
  const density=summarize(rows.map(r=>r.density),rows.map(r=>r.refDensity))
  const speed=summarize(rows.flatMap(r=>r.c),rows.flatMap(r=>r.refSpeed))
  const a=rows.filter(r=>r.refMu)
  const mu=summarize(a.map(r=>r.mu),a.map(r=>r.refMu!))
  check('参考数量',Math.abs(density.n-72)+Math.abs(speed.n-288)+Math.abs(mu.n-8),0)
  check('密度最大相对差',density.maxPPM,15,'ppm')
  check('声速最大绝对差',speed.max,.25,'m/s')
  check('淡水动力黏度最大相对差',mu.maxPPM,400,'ppm')
  let guard=0
  for(const [a,b,c] of [[-1,3,0],[0,-.1,0],[5,40.1,0],[22,12,-1],[37,24,0]])try{soundSpeed(a,b,c)}catch{guard++}
  check('拒绝外推',5-guard,0)
  const report=['# 浅水物性对照','',
   '工程计算用 [EOS-80 常压密度](https://www.jodc.go.jp/info/ioc_doc120810/UNESCO_tech/047363eb.pdf#page=22)、[Wong 与 Zhu 修订的 Chen–Millero 声速](https://resource.npl.co.uk/acoustics/techguides/soundseawater/underlying-phys.html) 和 [Sharqawy 等的黏度公式](https://web.mit.edu/lienhard/www/papers/journal/Thermophysical_properties_of_seawater-DWT-16-354-2010.pdf#page=11)。温度为 ITS-90，密度式转换到 IPTS-68，黏度式以参考组成的盐质量分数计算。界面范围仅限浅水，忽略层化和折射。','',
   '独立参考来自 GSW '+s.gsw+' 的 [原位密度](https://teos-10.org/pubs/gsw/html/gsw_rho_t_exact.html)和[声速](https://teos-10.org/pubs/gsw/html/gsw_sound_speed_t_exact.html)。使用标准组成，不指定经纬度盐度异常。淡水黏度对照 CoolProp '+s.coolprop+'，101325 Pa。其 0 °C 输入略低于软件给出的熔点，该项不作黏度比较。海水黏度未获独立验证。对照为两套经验物性模型之间的差异，不等于实测不确定度。','',
   '|变量|样本|MAE|RMSE|最大绝对差|最大相对差 ppm|','|---|---:|---:|---:|---:|---:|',
   ...[density,speed,mu].map((a,i)=>'| '+[['密度 kg/m³','声速 m/s','淡水黏度 Pa·s'][i],a.n,a.mae.toPrecision(6),a.rmse.toPrecision(6),a.max.toPrecision(6),a.maxPPM.toFixed(3)].join(' | ')+' |'),'',
   '表压依次为 '+s.pressure_dbar.join('、')+' dbar，密度和黏度取常压。依次运行 `python reference/water.py` 和 `npm.cmd test -- 8`。见 [JSON 全表](water.json)。','',
   '|T °C|实用盐度|密度 kg/m³|密度差 kg/m³|声速 m/s|声速差 m/s · 常压|黏度 mPa·s|',
   '|---:|---:|---:|---:|---:|---:|---:|',
   ...rows.map(r=>'| '+[r.t,r.s,r.density.toFixed(5),(r.density-r.refDensity).toFixed(6),r.speed.toFixed(4),(r.speed-r.refSpeed[0]).toFixed(5),(1e3*r.mu).toFixed(5)].join(' | ')+' |')]
  writeFileSync('reports/water.json',JSON.stringify({density,speed,mu,pressure_dbar:s.pressure_dbar,rows},null,2)+'\n')
  writeFileSync('reports/water.md',report.join('\n')+'\n')
  return {density,speed,mu}
 })
}
