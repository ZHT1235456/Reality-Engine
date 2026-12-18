import {strict as assert} from 'node:assert'
import {experiment} from './harness.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {captureWater,sectionOfWater,probeColumn,sectionCsv,type WaterSnapshot} from '../src/geometry/water-section.ts'
import {Lab,type Recipe} from '../src/experiments/lab.ts'
import {counterpart,studySection} from '../src/experiments/cross-section.ts'
import {tank} from '../src/experiments/tank.ts'
import {twoPhase} from '../src/experiments/vof.ts'
import {gateFlow} from '../src/experiments/gate.ts'

export function testSections(){
 experiment(9,'水槽剖面 · 三层液体、气袋、干列与玻璃极限',check=>{
  const net=new PolyLiquid({size:[.6,.5,.3],lo:[-.31,.031,-.12],pitch:.1,plic:[6,5,3]})
  const f=new Float32Array(90),n=new Float32Array(270)
  for(let i=0;i<90;i++){
   if(i%6!==3)f[i]=[.25,0,1,0,.5][Math.floor(i/6)%5]
   n[3*i+1]=1
  }
  net.update(f,n)
  const snap=captureWater(net,'plic','VOF')
  let open=0,layerError=0,area=0,wet=0,thickness=0,bad=0
  for(const z of [0,.03,.1,.19,.2,.3]){
   const s=sectionOfWater(snap,z)
   area=Math.max(area,Math.abs(s.area-.5*.175))
   wet=Math.max(wet,Math.abs(s.wetLength-.5))
   for(const x of [0,.075,.15,.299,.35,.401,.47,.6]){
    const p=probeColumn(s,x)
    if(!p.closed)open++
    if(x===.35){
     if(p.gap!==null||p.layers.length!==0||p.depth!==0)bad++
     continue
    }
    if(p.layers.length!==3){bad++;continue}
    const limits=[0,.025,.2,.3,.4,.45]
    layerError=Math.max(layerError,...p.layers.flat().map((v,k)=>Math.abs(v-limits[k])))
    thickness=Math.max(thickness,Math.abs(p.depth-.175))
   }
  }
  check('共面极限处未闭合',open,0)
  check('干列或层数错误',bad,0)
  check('水层端点误差',layerError,1e-7,'m')
  check('累计穿水距离误差',thickness,1e-7,'m')
  check('贴底区间并集误差',wet,1e-7,'m')
  check('剖面面积误差',area,1e-7,'m²')
  const s=sectionOfWater(snap,.05)
  assert.equal(probeColumn({...s,lines:s.lines.filter(l=>l[4]!==-2)},.25).closed,false)
  const csv=sectionCsv([s],0,.35,.01)
  const rows=csv.trimEnd().split('\r\n').map(v=>v.split(','))
  const clips=rows.filter(r=>r[5]==='1')
  assert.equal(clips.length,1)
  assert.equal(clips[0][6],'dry')
  assert.equal(clips[0][11],'')
  assert.throws(()=>sectionOfWater(snap,.31))
  assert.throws(()=>probeColumn(s,-.1))
  return {columns:48,csvLines:rows.length}
 })
 experiment(9,'两套水槽同帧剖面 · 激励记录重放与范围保护',check=>{
  const lab=new Lab(tank,{n:5,g:4,shake:25,seed:1,rho:1000,frequency:.45},120)
  lab.step();lab.act('frequency',1.55)
  lab.step();lab.act('shake',32)
  lab.step();lab.act('g',8)
  lab.step()
  const rec=lab.recipe(),orig=lab.frame(),snap:WaterSnapshot[]=[]
  let peer:Recipe|undefined
  studySection({recipe:rec,display:lab.rig.grid!.liquid!,sample:orig.field!},r=>{
   if(r.kind==='mesh'){snap.push(...r.data);peer=r.peer}
  })
  assert.ok(peer)
  assert.deepEqual(rec,lab.recipe())
  assert.deepEqual(orig.field!.x,lab.frame().field!.x)
  assert.deepEqual(peer.actions,rec.actions)
  assert.equal(peer.hz,rec.hz);assert.equal(peer.tick,rec.tick)
  for(const k of ['g','seed','n','rho','nu','shake','frequency'])assert.equal(rec.values[k],peer.values[k])
  const other=Lab.restore(twoPhase,peer)
  check('外加惯性加速度重放误差',Math.abs(lab.read().base-other.read().base),1e-12,'m/s²')
  check('分析时原状态修改',Math.abs(lab.w.tick-4),0)
  check('剖面种类不足',Math.abs(snap.length-3),0)
  check('对照帧体积误差',Math.abs(snap[2].volume-other.read().volume*.001),3e-8,'m³')
  const noPair=[new Lab(tank,{nu:4000}),new Lab(tank,{sigma:72}),new Lab(twoPhase,{n:4}),new Lab(twoPhase,{n:9}),new Lab(gateFlow)]
  check('不兼容条件被错误接受',noPair.filter(l=>counterpart(l.recipe()).peer).length,0)
  const reverse=counterpart(peer)
  assert.ok(reverse.peer)
  assert.equal(reverse.peer.scene,'fluid')
  assert.deepEqual(reverse.peer.actions,peer.actions)
  return {rec,peer,models:snap.map(x=>x.id)}
 })
}
