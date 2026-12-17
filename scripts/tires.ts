import {readFileSync,writeFileSync} from 'node:fs'
import {tireForces,roverTire,type TireLaw} from '../src/vehicle/tire.ts'
import {errorStats} from '../tests/harness.ts'
type Test={id:number;kind:'LONG'|'SIDE'|'COMB';load:number;x:number[];a:number[];fx:number[];fy:number[]}
const {training,held,curves,sha256}=JSON.parse(readFileSync('.local/kit-evaluation.json','utf8')) as {
 training:number[];held:Test[];curves:Record<string,TireLaw & {bias:number,unaligned:TireLaw['side']}>;sha256:string}
if(held.some(t=>training.includes(t.id))||held.length!==15)throw Error('Invalid test split')
const rows=[]
for(const load of [1250,4000,6000])for(const kind of ['LONG','SIDE','COMB']){
 const tests=held.filter(t=>t.load===load&&t.kind===kind)
 for(const axis of ['fx','fy'] as const){
  if(kind==='LONG'&&axis==='fy'||kind==='SIDE'&&axis==='fx')continue
  const actual:number[]=[],unaligned:number[]=[],direction:number[]=[],raw:number[]=[],base:number[]=[],prediction:number[]=[]
  const law={...roverTire,envelope:'ellipse' as const,...curves[load]}
  for(const t of tests)for(let i=0;i<t.x.length;i++){
   // Unit reference speed algebraically reconstructs the recorded dimensionless
   // slip and angle. The law being tested has no speed dependence.
   const calc=(l:TireLaw,bias=kind==='SIDE'?law.bias:0)=>tireForces(l,load,1,1,-t.x[i],Math.tan(t.a[i]-bias))[axis]
   unaligned.push(calc({...law,side:law.unaligned,coupling:undefined},0))
   direction.push(calc({...law,coupling:undefined,envelope:'direction'}))
   actual.push(t[axis][i]);raw.push(calc(roverTire,0));base.push(calc({...law,coupling:undefined}));prediction.push(calc(law))
  }
  const fitted=errorStats(prediction,actual)
  rows.push({load,kind,axis,ids:tests.map(t=>t.id),raw:errorStats(raw,actual),unaligned:errorStats(unaligned,actual),ellipse:errorStats(base,actual),direction:errorStats(direction,actual),fitted,nrmse:fitted.rmse/load,relativeDirection:errorStats(direction,actual).rmse/load})
 }
}
const fitted=rows.map(r=>r.fitted.rmse)
if(!fitted.every(Number.isFinite))throw Error('Invalid force residuals')
const detail={sha256,training,holdout:held.map(t=>t.id),rows,curves}
const source='[KIT FAST 轮胎台架记录](https://doi.org/10.35097/p0rr2jc5wmf0drf8)，Philipp Bühler、Meng Zhang、Martin Gießler 等，2025。原数据与本次派生的参数和数据表依 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 署名、非商业、相同方式共享。只将测量数据用于离线对照。程序的车辆默认参数独立定义，未将该台架拟合参数移植到小车。'
const text=['# 轮胎力台架留出检验','',source,'',
 '205/55 R17 夏季胎，干沥青内鼓，标称胎压 2.4 bar。读取经整理的 TYDEX W 接地点通道，不重复统计 H 坐标文件或模拟绕桩。每列按文件头系数还原，LONGSLIP 从百分数换为比例，SLIPANGL 从度换为弧度，以负侧偏角输入还原力的符号。速度通道个别值与标注单位、滚动半径及轮速不自洽，直接使用报告的滑移量。纯纵向实验将接近零的标称侧偏设为零。忽略外倾角与外倾推力，排除标称非零外倾的两轮测试。','',
 '按完整试次隔离。每个垂向载荷各取一轮驱动、一轮制动与一次纯侧偏试验，分别用稳健最小二乘拟合常数 B、C、D、E。另用标称 1° 组合滑移的驱动与制动试次拟合两个交叉衰减系数及纵向权重随滑移衰减的一个系数。权重采用[余弦形式](https://lup.lub.lu.se/search/files/8475507/4499585.pdf)，两个形状因子固定为 1。纯工况留出独立重复，组合工况留出标称 5° 试次，各使用文件中实际角度。只检验同一轮胎与同一载荷下的重复性及侧偏外推能力。未标定跨载荷、路面、温度及速度效应。','',
 'SIDE 单独扫角记录的 Fy 过零点与角度零点不一致。对此，在看到首轮留出误差偏大后，以每档训练扫描中过零前后两点线性插值估计偏移，分别为 '+[1250,4000,6000].map(l=>(curves[l].bias*180/Math.PI).toFixed(4)+'°').join('、')+'。将同一偏移用于对应的 SIDE 复测。COMB 不做此平移。原因未知，不能把偏移解释成轮胎固有特性。通用列为小车默认方向加权公式。原始拟合列保留未经平移的椭圆模型，其后各列采用平移后重新估计的侧偏曲线。属于复测和诊断性比较，仍需新的盲测。','',
 '另比较一个只需纯工况参数的[滑移方向加权近似](https://documentation-be.hexagon.com/bundle/Adams_2023.2_Adams_Tire_User_Guide/raw/resource/enus/Adams_2023.2_Adams_Tire_User_Guide.pdf#page=256)。其组合工况不再需要拟合。侧偏只有一个训练角，余弦衰减拟合难以辨识随滑移的变化，外推时部分纵向结果劣于仅用椭圆。MAE、最大差和 NRMSE 均针对交叉衰减列。方向加权的归一化误差见 JSON 的 relativeDirection。小车使用方向加权，保留独立的通用系数。','',
 '拟合编号 '+training.slice().sort((a,b)=>a-b).join('、')+'。误差用牛顿。NRMSE 分母为对应垂向载荷，近零力不计算逐点百分比误差。','',
 '| Fz | 测试 | 轴 | 留出编号 | 点数 | 通用 RMSE | 原始拟合 | 仅椭圆 RMSE | 方向加权 RMSE | 交叉衰减 RMSE | MAE | 最大差 | NRMSE % |',
 '|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...rows.map(r=>'| '+[r.load,r.kind,r.axis,r.ids.join('、'),r.fitted.n,...[r.raw.rmse,r.unaligned.rmse,r.ellipse.rmse,r.direction.rmse,r.fitted.rmse,r.fitted.mae,r.fitted.max,r.nrmse*100].map(x=>x.toFixed(2))].join(' | ')+' |'),
 '','本表由 reference/kit.py 取得公开资料并拟合，scripts/tires.ts 调用引擎轮胎函数预测留出点。[复算记录](kit-tires.json)包含源压缩包 SHA-256、试次划分、参数与残差统计。原始包仅在本地缓存。']
writeFileSync('reports/kit-tires.md',text.join('\n')+'\n')
writeFileSync('reports/kit-tires.json',JSON.stringify(detail,null,2)+'\n')
console.log(text.slice(-14).join('\n'))
