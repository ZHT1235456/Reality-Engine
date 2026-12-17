import {readFileSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
import {PouchSurface,type PouchModel,type ElectricalHistory} from '../src/thermal/pouch.ts'

const bytes=readFileSync('data/pouch-model.json')
const config:PouchModel&{calibration:string[];holdout:string[];sha256:string}=JSON.parse(bytes.toString('utf8'))
const hash=createHash('sha256').update(bytes.toString('utf8').replaceAll('\r\n','\n')).digest('hex')
const root='.local/pouch/'
const {nx,ny}=config
class Errors{
 n=0;sq=0;abs=0;max=0;bias=0
 add(x:number){
  if(!Number.isFinite(x))throw Error('Nonfinite score')
  this.n++;this.sq+=x*x;this.abs+=Math.abs(x);this.max=Math.max(this.max,Math.abs(x));this.bias+=x
 }
 out(){if(!this.n)throw Error('No measurements');return {n:this.n,rmse:Math.sqrt(this.sq/this.n),mae:this.abs/this.n,max:this.max,bias:this.bias/this.n}}
}
function as64(path:string){
 const b=readFileSync(path)
 return new Float64Array(b.buffer,b.byteOffset,b.byteLength/8)
}
const rounded=(x:number)=>Math.round(x*1e3)/1e3
export function trial(name:string,fine=true){
 const file=root+name
 const r:ElectricalHistory&{x:number[];y:number[]}=JSON.parse(readFileSync(file+'.json','utf8'))
 const nx0=r.x.length,ny0=r.y.length,pixels=nx0*ny0
 const raw=readFileSync(file+'.f32')
 const actual=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4)
 const spectral=as64(file+'-spectral.f64'),basic=as64(file+'-baseline.f64')
 if(spectral.length!==nx*ny*(r.time.length-1)||basic.length!==r.time.length-1||actual.length!==pixels*r.time.length)throw RangeError('Record length')
 const grid=new PouchSurface(config,r),refined=fine?new PouchSurface(config,r,2,2):undefined
 const global=new Errors(),centered=new Errors(),flat=new Errors(),baseline=new Errors(),mean=new Errors(),reference=new Errors(),difference=new Errors(),refine=new Errors()
 let missing=0
 const frames=[]
 const start=performance.now()
 for(let j=0;j<r.time.length;j++){
  if(j){
   grid.next();refined?.next()
   for(let k=0;k<nx*ny;k++)reference.add(grid.surface[k]-spectral[(j-1)*nx*ny+k])
  }
  const count=new Uint32Array(nx*ny),truth=new Float64Array(nx*ny),meas=actual.subarray(j*pixels,(j+1)*pixels)
  const a=new Float64Array(pixels),per=new Errors()
  let predicted=0,measured=0,n=0
  for(let k=0;k<pixels;k++){
   const T=meas[k]
   if(!Number.isFinite(T)){if(j)missing++;continue}
   const ix=k%nx0,iy=Math.floor(k/nx0)
   const ibin=Math.floor((iy+.5)*ny/ny0)*nx+Math.floor((ix+.5)*nx/nx0)
   truth[ibin]+=T;count[ibin]++
   const x=r.x[ix],y=r.y[iy],v=grid.at(x,y)
   a[k]=v;measured+=T;predicted+=v;n++
   per.add(v-T)
   if(j){
    global.add(v-T)
    if(refined){
     const w=refined.at(x,y)
     difference.add(w-v);refine.add(w-T)
    }
   }
  }
  predicted/=n;measured/=n
  if(j){
   mean.add(predicted-measured)
   baseline.add(basic[j-1]-measured)
   for(let k=0;k<pixels;k++)if(Number.isFinite(meas[k])){
    centered.add(a[k]-predicted-(meas[k]-measured));flat.add(meas[k]-measured)
   }
  }
  frames.push({time:r.time[j],I:r.current[j],V:r.voltage[j],z:grid.soc,measured,predicted,rmse:per.out().rmse,
   temperature:Array.from(grid.surface,rounded),observed:Array.from(truth,(t,i)=>count[i]?rounded(t/count[i]):null)})
 }
 const out={name,width:r.width,height:r.height,initial:r.initial,nx0,ny0,frames,missing,profile:config.holdout.includes(name)?'留出':'校准',
  pixels:global.out(),centered:centered.out(),flat:flat.out(),mean:mean.out(),baseline:baseline.out(),
  spectral:reference.out(),stepSensitivity:fine?difference.out():undefined,refined:fine?refine.out():undefined,
  balance:grid.grid.balance,elapsed:performance.now()-start}
 if(out.spectral.max>1e-7||Math.abs(out.balance)>1e-5)throw Error('Numerical mismatch '+name)
 console.log(name,'n',out.pixels.n,'pixel',out.pixels.rmse.toFixed(4),'centered',out.centered.rmse.toFixed(4),'uniform',out.flat.rmse.toFixed(4),'mean',out.mean.rmse.toFixed(4),'fine',out.refined?.rmse.toFixed(4))
 return out
}
const train=process.argv.includes('--train')
const names=train?config.calibration:[...config.calibration,...config.holdout]
const rows=names.map(n=>trial(n))
const report={profile:'d7813b9',modelHash:hash,inputHash:config.sha256,node:process.version,nx,ny,rows}
if(!train){
 writeFileSync('reports/pouch.json',JSON.stringify(report)+'\n')
 const f=(x:number)=>x.toFixed(4)
 const lines=['# 包覆电芯表面测温与热模型复算','',
  '原始记录来自 López Bonilla、Graichen、Beyrau、Boye 和 Fond 的 [75 Ah NMC / 石墨软包电芯试验](https://doi.org/10.5281/zenodo.17938718)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名使用。做了坐标重排、筛除非有限值、分箱与预测比较。结果为本项目独立计算。见 [拟合和评分协议](../reference/POUCH_PROTOCOL.md)、[参数](../data/pouch-model.json)和 [逐帧结果](pouch.json)。',
  '',
  '## 与测量比较','',
  '所有温差用 K。各组首帧只用于初始均温，不计入统计。每个原始有限像素等权。均温 RMSE 对每个后续测量时刻等权。空间 RMSE 对每帧的实测、预测分别去均值再比较，均匀基线为实测温度在每帧内的起伏。只用电流列比较早期基线的均温误差。主模型使用电流、电压和初始均温，后续温度仅在校准或评分时读取。','',
  '| 分组 | 记录 | 有效样本 | 缺测 | 像素 MAE | 像素 RMSE | 最大差 | 均温 RMSE | 空间 RMSE | 均匀基线 | 只用电流 |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
 for(const r of rows)lines.push('| '+[r.profile,r.name,r.pixels.n,r.missing,...[r.pixels.mae,r.pixels.rmse,r.pixels.max,r.mean.rmse,r.centered.rmse,r.flat.rmse,r.baseline.rmse].map(f)].join(' | ')+' |')
 lines.push('','## 数值对照与敏感性','',
 '参考解使用两个一维算子的特征分解，独立于 TypeScript 的热流面组装与预条件共轭梯度。加密组同时把单元数从 16 × 17 改为 32 × 34、最大分段从 9 s 改为 4.5 s。联合差异不能用来推断单独的时间或空间阶。','','| 记录 | 稀疏解与参考最大差 / K | 能量残差 / J | 加密前后预测 RMS 差 / K | 加密后像素 RMSE / K |','|---|---:|---:|---:|---:|')
 for(const r of rows)lines.push('| '+[r.name,r.spectral.max.toExponential(2),r.balance.toExponential(2),f(r.stepSensitivity!.rmse),f(r.refined!.rmse)].join(' | ')+' |')
 lines.push('','## 解释与复算','')
 for(const r of rows.filter(x=>x.profile==='留出')){
  lines.push(r.name+' 的像素均方根误差为 '+f(r.pixels.rmse)+' K，去均值空间误差为均匀场的 '+(r.centered.rmse/r.flat.rmse*100).toFixed(1)+'%。均温偏差按计算减实测为 '+f(r.mean.bias)+' K。','')
 }
 lines.push('参数和计分方案固定于版本 d7813b9。电压是外部输入，若需要在没有电压记录的条件下预测温升，应独立标定电化学动力学。保留观测异常值。临近充放电转折时，约一分钟一次的电压电流采样会影响积分。单层模型没有测量电芯的内部热点和厚向梯度，也不代表飞行器电池。','',
 '复算使用 `python reference/pouch.py --holdout` 与 `node scripts/pouch.ts`。原始文件 SHA-256 为 `'+config.sha256+'`。本次模型 SHA-256 为 `'+hash+'`，文件按 UTF-8 与 LF 归一。')
 const fixture={source:'Derived from López Bonilla et al. 2025, https://doi.org/10.5281/zenodo.17938718, CC BY 4.0. Electrical input, averaged temperature and independent spectral checks.',checks:rows.map(r=>{
  const v=as64(root+r.name+'-spectral.f64')
  return {name:r.name,width:r.width,height:r.height,initial:r.initial,current:r.frames.map(f=>f.I),voltage:r.frames.map(f=>f.V),time:r.frames.map(f=>f.time),mean:r.frames.map(f=>f.measured),
   points:r.frames.slice(1).map((_,j)=>[0,138,nx*ny-1].map(i=>v[j*nx*ny+i]))}
 })}
 writeFileSync('data/pouch-checks.json',JSON.stringify(fixture)+'\n')
 const code=stripTypeScriptTypes(readFileSync('src/ui/pouch-chart.ts','utf8')).replace('export function showPouch','function showPouch').replace(/[ \t]+$/gm,'').trim()
 const css=readFileSync('src/ui/pouch.css','utf8')
 const html='<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reality Engine · 软包电芯热场实测对照</title><style>body{background:radial-gradient(ellipse at 45% 0,#19324a 0,transparent 70%),#07101d;margin:0;min-height:100vh;color-scheme:dark;padding:clamp(12px,2.4vh,30px) 2vw;box-sizing:border-box}main{max-width:min(1080px,130vh);border-radius:24px;background:#101c2bee;box-shadow:0 24px 100px #0107136b;padding:clamp(14px,2.6vw,30px);border:1px solid #2a4054;margin:auto}'+css+'</style><main></main><script type="module">'+code+'\nshowPouch(document.querySelector("main"),'+JSON.stringify(report).replaceAll('<','\\u003c')+')</script></html>'
 writeFileSync('reports/pouch.html',html)
 lines.splice(2,0,'[打开离线交互温度图](pouch.html) 或在桌面程序右上角的文件菜单选择电芯实测对照。','')
 writeFileSync('reports/pouch.md',lines.join('\n')+'\n')
}
