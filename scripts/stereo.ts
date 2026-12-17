import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {referenceStereo} from '../src/sensors/stereo.ts'
import {evaluate} from '../reference/stereo.ts'
const study=[]
for(const p1 of [4,8,12,16])for(const p2 of [40,64,96,144])study.push(evaluate('cones',{...referenceStereo,p1,p2}))
study.sort((a,b)=>a.common.rejectedOrBad-b.common.rejectedOrBad)
const best=study[0]
if(JSON.stringify(best.settings)!==JSON.stringify(referenceStereo))throw Error('Recheck regularization before looking at holdout')
const hold=evaluate('teddy',best.settings)
const four=evaluate('teddy',{...best.settings,directions:4})
const hashes=['cones','teddy'].map(scene=>({scene,sha256:createHash('sha256').update(readFileSync('.local/'+scene+'.zip')).digest('hex')}))
const doc=['# 双目测深前端 · Middlebury 2003 实景对照','',
 '按 [Middlebury 2003 数据说明](https://vision.middlebury.edu/stereo/data/scenes2003/) 下载 Cones 和 Teddy 的校正双目图，450 × 375。Daniel Scharstein、Alexander Vandenberg-Rodes、Rick Szeliski 提供的结构光真值。左右视图为 im2 / im6。真值为灰度值的 1/4 像素，零代表未知。复算命令 `python reference/middlebury.py`，输入压缩包的 SHA256 及每项分母见 [JSON](stereo.json)。','',
 '代价由 9 × 7 中心对称 Census 的汉明距离与截断亮度差构成，按 [Hirschmüller 等，2012，第 2.1 节](https://isprs-annals.copernicus.org/articles/I-3/371/2012/isprsannals-I-3-371-2012.pdf) 的递推对路径累积。按亮度梯度降低跨层惩罚。匹配后以抛物线作亚像素细化，检测左右不一致，剔除小连通区。保留空洞。','',
 '## 惩罚项选择','',
 '仅在 Cones 上扫描，采用左右参考视差差值不超过 1 px 的同名像素近似共同可见区。以无输出或绝对误差 > 1 px 占全部共同像素的比例排序。此掩模由两张参考图构造，不是竞赛官方掩模。','',
 '| P1 | P2 | 覆盖率 % | 不可用或超差 % | MAE px |','|---:|---:|---:|---:|---:|',
 ...study.map(r=>'| '+[r.settings.p1,r.settings.p2,(r.common.coverage*100).toFixed(3),(r.common.rejectedOrBad*100).toFixed(3),r.common.mae.toFixed(4)].join(' | ')+' |'),'',
 '## 固定参数与留出','',
 '超差率以成功返回的视差为分母，合并损失以区域内有真值的总数为分母。置信度是最佳与次优匹配的相对代价差，排除相邻候选。时间为单次 Node '+process.version+' 墙钟，含代价、路径与过滤。误差单位 px。','',
 '| 用途 | 场景 | 方向 | 区域 | 样本 | 覆盖 % | 超差 % | 合并损失 % | 中位 | P95 | MAE | RMSE | 最大 | ms |',
 '|---|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for(const r of [best,hold,four]){
 for(const k of ['known','common','confident'] as const){
  const v=r[k]
  doc.push('| '+[r===best?'调参':'留出',r.scene,r.settings.directions,{known:'全部已知',common:'共同可见近似',confident:'已知且置信 ≥ 128/255'}[k],v.truth,
   ...[100*v.coverage,100*v.bad,100*v.rejectedOrBad,v.median,v.p95,v.mae,v.rmse,v.max,r.ms].map(x=>x.toFixed(3))].join(' | ')+' |')
 }
}
doc.push('','同一套采集系统的跨场景留出。只检验图像匹配和滤除逻辑，未检验本项目镜头、光照、天气或虚拟平台的真实公制深度。','')
writeFileSync('reports/stereo.json',JSON.stringify({hashes,study,hold,four},null,2)+'\n')
writeFileSync('reports/stereo.md',doc.join('\n'))
console.log(doc.slice(-12).join('\n'))
