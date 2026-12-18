import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {Lab,type Recipe} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {studySection} from '../src/experiments/cross-section.ts'
import {probeColumn,sectionOfWater,sectionCsv,type WaterSnapshot,type Section} from '../src/geometry/water-section.ts'
import {discrepancy} from '../src/ui/section-plot.ts'

const input=process.argv[2]
const ref=input?JSON.parse(readFileSync(input+'.json','utf8')) as {recipe:Recipe;peer?:Recipe;time:number;cursor:number;sections:Section[]}:undefined
const recipe=ref?.recipe??{...new Lab(getExperiment('fluid')).recipe(),tick:54}
const lab=Lab.restore(getExperiment(recipe.scene),recipe)
const snap:WaterSnapshot[]=[]
let peer:Recipe|undefined
studySection({recipe,display:lab.rig.grid!.liquid!,sample:lab.frame().field!},r=>{
 if(r.kind==='mesh'){snap.push(...r.data);peer=r.peer}
})
const [L,,D]=snap[0].spec.size
const sections=snap.map(s=>sectionOfWater(s,ref?.sections[0].z??D/2))
const cursor=ref?.cursor??Number(((discrepancy(sections)??L*.5)*1000).toFixed(1))/1000
const time=recipe.tick/recipe.hz
const csv=sectionCsv(sections,time,cursor,snap[0].spec.capillary ? .0001 : .001)
if(ref){
 assert.equal(ref.time,time)
 assert.deepEqual(ref.peer,peer)
 assert.deepEqual(JSON.parse(JSON.stringify(sections)),ref.sections)
 assert.equal(csv,readFileSync(input+'.csv','utf8').replace(/^\uFEFF/,''))
 console.log('Matching recipes, every directed contour, every exported layer')
}
const digest=createHash('sha256').update(csv).digest('hex')
const records=snap.map((s,i)=>{
 let open=0,volume=0,layerPeak=0
 const nz=60,nx=1500
 for(let j=0;j<nz;j++){
  const q=sectionOfWater(s,(j+.5)*D/nz)
  volume+=q.area*D/nz
  for(let k=0;k<=nx;k++){
   const p=probeColumn(q,L*k/nx)
   if(!p.closed)open++
   layerPeak=Math.max(layerPeak,p.layers.length)
  }
 }
 const a=sections[i]
 return {id:s.id,model:s.model,sectionArea:a.area,wetLength:a.wetLength,floor:a.floor,probe:probeColumn(a,cursor),open,
  layerPeak,columns:nz*(nx+1),volume,reference:s.volume,err:volume-s.volume}
})
console.log(digest,records.map(x=>[x.id,x.open,x.err,x.layerPeak]))
if(!input&&recipe.scene==='fluid'&&recipe.tick===54&&recipe.hz===60&&recipe.values.seed===0&&recipe.values.n===6&&recipe.values.method===0
 &&recipe.values.shake===0&&recipe.values.g===9.81&&!recipe.actions.length&&Math.abs(cursor-.2614)<1e-8&&sections[0].z===.15){
 const m=(v:number)=>v.toFixed(6)
 const doc=['# 水槽剖面对照','',
  '单侧溃流 0.9000 s，横截面距后壁 150.0 mm，沿槽距左壁 '+(1000*cursor).toFixed(1)+' mm。光标按原始核、约束网格和独立体积分数模型之间最宽的贴底差异段定位。此处代表一种明显差异，不能外推到整个槽。','',
  '| 模型 | 重建 | 剖面贴底 m | 全底接触 m² | 探针气隙 mm | 穿水厚度 mm | 积分体积偏差 mL | 未闭合列 | 最多水层 |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...records.map(a=>'| '+[a.model,a.id,m(a.wetLength),m(a.floor),a.probe.gap===null?'—':m(1e3*a.probe.gap),m(1e3*a.probe.depth),m(1e6*a.err),a.open,a.layerPeak].join(' | ')+' |'),'',
  '在 60 个等宽条带中点切取剖面，每面量取 1,501 列，另把有向剖面面积作中点积分，与三维封闭面体积对照。误差含中点积分截断，不能解释成质量漂移。每列的干燥、水下气隙与多层液体单独编码。读数从显示网格求得，未标定为实验真值。','',
  '运行 `node scripts/sections.ts` 复算[结果与配方](sections.json)。界面在同一位置导出两种格式后，运行 `node scripts/sections.ts 路径前缀` 对比所有有向线段和 CSV 各层记录，路径前缀不带扩展名。',
  '', '当前 CSV 摘要为 `'+digest+'`。']
 writeFileSync('reports/sections.md',doc.join('\n')+'\n')
 writeFileSync('reports/sections.json',JSON.stringify({time,cursor,z:sections[0].z,recipe,peer,records,digest},null,2)+'\n')
 assert.equal(records.filter(r=>r.open>0||Math.abs(r.err)>2e-6).length,0)
}
