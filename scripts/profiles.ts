/** Recompute all interactive benchmark summaries from the archived individual
 * frames, even on a host without GPU support. Use --collect locally to add
 * a named set of exported runs. Never collect imported models or commands. */
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {deepStrictEqual,ok} from 'node:assert/strict'
import {distribution,summarize,type Sections} from '../src/diagnostics/frames.ts'
import type {RunRecord} from '../src/ui/run-report.ts'
const series=process.argv[2]??'initial'
if(!/^[a-z0-9-]+$/.test(series))throw Error('Invalid series name')
const target='reports/frames-'+series
const source=target+'.json.gz'
const number=(x:number|null|undefined,n=2)=>x==null?'—':x.toFixed(n)
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
type Archive=Record<string,RunRecord>
if(process.argv[3]==='--collect'){
 const out:Archive={}
 for(const f of process.argv.slice(4)){
  ok(/^[a-z0-9-]+$/.test(f)&&!(f in out))
  const r=out[f]=JSON.parse(readFileSync('reports/runs/frames/'+f+'.json','utf8')) as RunRecord
  ok(r.version===1&&!r.config.imported&&r.config.start===0&&!r.config.actions.length&&r.config.view==='solid')
  deepStrictEqual(summarize(r.rows,r.config.hz),r.score)
 }
 ok(Object.keys(out).length)
 writeFileSync(source,gzipSync(JSON.stringify(out),{level:9}),{flag:'wx'})
}
const data=readFileSync(source),runs=JSON.parse(gunzipSync(data).toString()) as Archive
const fields:(keyof Sections)[]=['poseMs','gaugesMs','timelineMs','infoMs','plotMs','labelsMs']
const a:string[]=[],b:string[]=[],c:string[]=[]
const results=[]
const device=Object.values(runs)[0].config.device
let count=0,ngpu=0
for(const [name,r] of Object.entries(runs)){
 const cfg=r.config,m=r.memory,x=summarize(r.rows,cfg.hz)
 deepStrictEqual(cfg.device,device)
 deepStrictEqual(r.score,x)
 ok(r.reason==='complete'&&r.warmupMs>=500&&x.seconds*1000>=cfg.durationMs&&cfg.speed===1)
 ok(r.rows.every(f=>!f.sections||Object.values(f.sections).every(n=>n>=0&&Number.isFinite(n))))
 const sec=Object.fromEntries(fields.map(k=>[k,distribution(r.rows.flatMap(f=>f.sections?[f.sections[k]]:[]))]))
 const average=fields.map(k=>number(sec[k]?.mean))
 const fmt=(v:number|null)=>number(v&&(v/1048576),1)
 a.push('| '+[name,cfg.hz,x.startTick+' – '+x.endTick,x.frame.count,number(x.seconds,3),number(x.fps),number(x.frame.p95),number(x.rtf,3),number(x.msPerStep,3),number(x.main!.mean),number(x.render!.mean),number(x.gpu?.mean),number(x.gpu?.p95)].join(' | ')+' |')
 b.push('| '+[name,...average].join(' | ')+' |')
 c.push('| '+[name,number(x.calls!.mean,0),number(x.triangles!.mean,0),...([m.assets.geometry,m.assets.textures,m.assets.shadows,m.film,m.estimatedBytes,m.jsHeapBytes].map(fmt)),m.assets.omitted].join(' | ')+' |')
 count+=x.frame.count;ngpu+=x.gpu?.count??0
 results.push({name,summary:x,sections:sec,memory:m,config:cfg,warmup:r.warmupMs})
}
const lines=['# 交互逐帧记录 · '+series,'',
 '同组设备与视口核对通过。显卡标识 '+device.gpu+'。WebGL 2，'+device.width+' × '+device.height+'，像素比 '+device.pixelRatio+'，MSAA '+device.samples+'，'+device.hardwareConcurrency+' 个逻辑处理器。'+Object.keys(runs).length+' 次交互运行，'+count+' 个画面间隔，'+ngpu+' 个有效 GPU 计时结果。','',
 (results.some(r=>r.config.compute)?'各次计算路径见下表，完整实验参数保留在 JSON 内。':'各次保持默认实验参数。')+'使用仿真视图，正常速度，起点为第零步，预热至少 0.5 s。独立测得的步骤进度因主线程、Worker 调度和窗口长度而有别。报告区间从预热后的首张实际绘制帧起计算。设备未与系统其他负载隔离。','',
 ...results.some(r=>r.config.compute)?['| 文件 | 实验 | 内核 | 实例绘制 |','|---|---|---|---|',
 ...results.map(r=>'| '+[r.name,r.config.name,r.config.compute??'未标注',r.config.instances?'开':'关'].join(' | ')+' |'),'']:[],
 '| 文件 | Hz | 步区间 | 间隔数 | 秒 | FPS | 帧 P95 | RTF | 求解/步 | 主线程 | 绘制提交 | GPU | GPU P95 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',...a,'',
 '除另注外，耗时为毫秒平均值。求解含 Worker 快照准备，主线程包括画面更新、绘制提交和标注。绘制提交包含标注，排除浏览器合成。GPU 时间用异步查询，三者有并行区间。RTF 取物理时间增量除以墙钟时间。当前方法不能测量显示器呈现时刻。','',
 '| 文件 | 姿态与场 | 仪表 | 时间轴 | 通道 | 分析图 | 标注 |',
 '|---|---:|---:|---:|---:|---:|---:|',...b,'',
 '| 文件 | 调用 | 三角形 | 几何 | 贴图 | 阴影 | 成像 | 逻辑合计 | JS 堆 | 未计贴图数 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',...c,'',
 '内存单位 MiB。包括所引用的隐藏几何，成像缓冲大小取决于启动测量前是否已定格。逻辑合计不含默认交换缓冲、额外渲染附件、驱动与程序对象，不代表物理显存占用。JS 堆由浏览器报告。调用数和三角形按渲染器计数。'+(series==='initial'?'有嵌套反射绘制时应注意计数重置。':'本组按整个场景重置，包含阴影与嵌套反射绘制。'),'',
 '执行 `node scripts/profiles.ts '+series+'` 从[源记录](frames-'+series+'.json.gz)重建各项，核对场景 tick 连续性、各次统计量和整组硬件信息。[完整分位数与参数](frames-'+series+'.json)。源数据 SHA-256 为 `'+hash(data)+'`。']
writeFileSync(target+'.md',lines.join('\n')+'\n')
writeFileSync(target+'.json',JSON.stringify({series,sha256:hash(data),count,ngpu,results},null,2)+'\n')
console.log(count,'frames,',ngpu,'matched GPU queries',source)
