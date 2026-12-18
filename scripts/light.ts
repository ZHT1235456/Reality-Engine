import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
import {Lab,type Recipe} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {waterError} from '../src/diagnostics/water.ts'
import {VolumeSurface} from '../src/geometry/water-fit.ts'
import {MeniscusPath} from '../src/geometry/meniscus-path.ts'
import {MeniscusSurface} from '../src/geometry/meniscus-surface.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {OpticalCells,particleGrid} from '../src/geometry/water-path.ts'

type RecordRow={name:string;reconstruction?:string;recipe:Recipe;sha256:string;gpuDeflate:string}
const dst='data/water-audit.json',src=process.argv[2]
const data:RecordRow[]=src?[]:JSON.parse(readFileSync(dst,'utf8'))
if(src){
 for(const file of readdirSync(src).filter(x=>x.endsWith('.json')).sort()){
  const report=JSON.parse(readFileSync(src+'/'+file,'utf8'))
  const gpu=Buffer.alloc(4*report.rows.length)
  for(const v of report.rows)gpu.writeFloatLE(v.gpu,4*v.i)
  data.push({name:file.slice(0,-5),recipe:report.recipe,reconstruction:report.reconstruction,sha256:createHash('sha256').update(gpu).digest('hex'),gpuDeflate:deflateRawSync(gpu).toString('base64')})
 }
}
const curves:string[]=[]
const fmt=(x:number)=>(1000*x).toFixed(6)
for(const r of data){
 const bytes=inflateRawSync(Buffer.from(r.gpuDeflate,'base64'))
 if(r.sha256!==createHash('sha256').update(bytes).digest('hex'))throw Error(r.name+' corrupted')
 const l=Lab.restore(getExperiment(r.recipe.scene),r.recipe)
 const spec=l.rig.grid!.liquid!,f=l.frame().field!
 const net=spec.capillary?new MeniscusSurface(spec):spec.plic?new PolyLiquid(spec):new VolumeSurface(spec)
 const cells=net instanceof MeniscusSurface?new MeniscusPath(net):new OpticalCells(spec,net instanceof PolyLiquid?net.dims:particleGrid(net))
 if(net instanceof PolyLiquid)cells.fromVolume(f.scalars.fraction,f.vectors!.normal)
 else if(net instanceof MeniscusSurface){if(f.waterline)net.columns(f.waterline);else net.update(f.x);(cells as MeniscusPath).load(net)}
 else{net.fit=r.reconstruction==='fit';net.update(f.x);cells.fromParticles(net)}
 const {wet,dimensions,rms,max,p95,aboveTolerance:over}=waterError(cells,bytes)
 const s=[r.name,r.recipe.scene,(r.recipe.tick/r.recipe.hz).toFixed(3),dimensions.join('×'),wet,fmt(rms),fmt(p95),fmt(max),over].join(' | ')
 console.log(s)
 if((r.name==='v1')!==(over>0))throw Error('Unexpected optical agreement '+r.name)
 curves.push('| '+s+' |')
}
if(src)writeFileSync(dst,JSON.stringify(data,null,2)+'\n')
writeFileSync('reports/optics.md',`# 水层透射的数值检查

在本机内嵌浏览器执行实际 WebGL 2 着色器。每帧向水槽发出 3,072 条射线，六面各 512 条，每面中一半正入射，其余斜穿至相对面。直接给定入水后的方向。表内长度误差以 mm 计，超限指绝对差大于 0.05 mm。统计包含未穿水的射线。读取 FP32 位模式后在 Node 双精度重跑相同场和射线。以下不是 GPU 性能测量。

| 记录 | 场景 | 时间 s | 网格 | 非零 CPU 光线 | RMS | P95 | 最大差 | 超限条数 |
|---|---|---:|---|---:|---:|---:|---:|---:|
${curves.join('\n')}

fit 与 fluid 都是第 54 步，前者采用体积与质心重建，后者使用原始核，static 使用 PLIC。meniscus-0 是 27 °C、两端 14° 与 110° 的定容量槽，meniscus-9 是四壁 55° 的无横向激励量槽。capwave-48 是 20 °C 异质壁面驻波释放 0.2 s 的守恒水柱。对这三组沿加密网格及单元对角线分段，以线性液面直接裁剪。缺少 reconstruction 的旧记录按原始核或原始 PLIC 解释。

v1 是故意保留的失败基线。混合浮点大哨兵和下一次越界距离时可能消去第一段长度。修正后仅在不可能越界的轴上加哨兵，其余分量保留原值。static 与 v1 共用 135 L 静水状态和射线序列。表中当前版本均要求零条超限，失败基线必须能检出该问题。

## 复查方式

- 执行 \`node scripts/light.ts\`。从 [压缩显卡回读](../data/water-audit.json) 恢复每组 12,288 字节和场景参数，核对 SHA-256，运行实际物理求解器并重新计算 CPU 路径。无需显卡。无法用此项检测新驱动或新着色器错误。
- 重新采集时请在各水槽按记录中的参数与帧数运行，左下选“穿水长度”，点击“显卡校验”后导出逐条记录。将 JSON 分开命名放入同一目录，保留 v1 负对照，执行 \`node scripts/light.ts 目录\` 更新。只在用户操作时同步回读，平时没有等待成本。
- 密度重建和分片平面共用同一套光学单元。此项只验证 GPU 与 CPU 积分是否一致，不能确定真实流场、薄膜、界面位置、光谱和屏幕空间折射的误差。折射率与吸收数据参见 [原理](../PHYSICS_THEORY.md)。
`)
