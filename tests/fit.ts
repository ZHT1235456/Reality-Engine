import {strict as assert} from 'node:assert'
import {type V} from '../src/math/linear.ts'
import {VolumeSurface} from '../src/geometry/water-fit.ts'
import {wetGeometry} from '../src/geometry/wetted.ts'
import {Lab} from '../src/experiments/lab.ts'
import {tank} from '../src/experiments/tank.ts'
import {experiment} from './harness.ts'

/** Compare only meaningful prefixes. Padding capacity varies by backend. */
export function compareSurface(reference:VolumeSurface,accelerated:VolumeSurface){
 assert.equal(accelerated.usingWasm,true,accelerated.fallback)
 assert.deepEqual(accelerated.stats,reference.stats)
 assert.equal(accelerated.vertices,reference.vertices)
 assert.equal(accelerated.drawVertices,reference.drawVertices)
 assert.equal(accelerated.length,reference.length)
 assert.equal(accelerated.support.count,reference.support.count)
 const compare=(a:ArrayBufferView,b:ArrayBufferView,name:string)=>{
  const bytes=(v:ArrayBufferView)=>Buffer.from(v.buffer,v.byteOffset,v.byteLength)
  assert.equal(bytes(a).compare(bytes(b)),0,name)
  return a.byteLength
 }
 let size=0
 for(const key of ['xyz','normals'] as const)
  size+=compare(reference[key].subarray(0,3*reference.drawVertices),accelerated[key].subarray(0,3*reference.drawVertices),key)
 for(const key of ['indices','drawIndices'] as const)
  size+=compare(reference[key].subarray(0,reference.length),accelerated[key].subarray(0,reference.length),key)
 size+=compare(reference.planes.subarray(0,reference.length/6),accelerated.planes.subarray(0,reference.length/6),'wall')
 size+=compare(reference.field,accelerated.field,'optical samples')
 size+=compare(reference.density,accelerated.density,'density')
 size+=compare(reference.support.cap,accelerated.support.cap,'separation')
 return size
}

export function gapChecks(){
 const pitch=.025,s={size:[.9,.6,.3] as V,lo:[0,0,0] as V,pitch}
 const f=new VolumeSurface(s,undefined,true),rows=[]
 for(const geometry of ['horizontal','vertical','block'])for(const width of [0,1,2,3,4,6]){
  const p=[]
  for(let i=0;i<36;i++)for(let j=0;j<8;j++)for(let k=0;k<12;k++){
   if(geometry==='vertical'&&i>=17&&i<17+width)continue
   if(geometry==='block'&&(i<5||i>30||k<2||k>9))continue
   p.push((i+.5)*pitch,(j+.5+(geometry==='vertical'?0:width))*pitch,(k+.5)*pitch)
  }
  f.update(p)
  const geom=wetGeometry(f)
  let gap=Infinity
  for(let i=0;i<f.vertices;i++){
   if(geometry!=='vertical')gap=Math.min(gap,f.xyz[3*i+1])
   else if(f.xyz[3*i+1]<.135&&width)gap=Math.min(gap,2*Math.abs(f.xyz[3*i]-(17+.5*width)*pitch))
  }
  if(!width&&geometry==='vertical')gap=0
  rows.push({geometry,width:width*pitch,gap,parts:f.support.count,floor:geom.wall[2],roof:geom.wall[3],
   outside:geom.outside,relative:f.stats!.relative,offset:f.stats!.centroidError})
 }
 return rows
}

export function testFit(){
 experiment(9,'粒子液面 · 定容约束的边交点导数、体积与一阶矩形状导数',check=>{
  const s={size:[.65,.45,.3] as V,lo:[-.1,.04,-.1] as V,pitch:.025}
  const f=new VolumeSurface(s),x=[]
  for(let i=0;i<20;i++)for(let j=0;j<10+(i%2);j++)for(let k=0;k<9;k++)
   x.push(-.1+(i+.5)*s.pitch,.04+(j+.5)*s.pitch,-.1+(k+.5)*s.pitch)
  const ref:V=[.15,.17,.02],b=[.025,-.009,.0037,.015]
  f.smooth(x)
  const base=f.evaluate(ref,b),tris=f.indices.slice(0,f.length)
  const delta=1e-4,errors=[]
  for(let k=0;k<4;k++){
   const run=(h:number)=>{
    const r=f.evaluate(ref,b.map((z,j)=>z+(j===k?h:0)),false)
    assert.deepEqual(f.indices.subarray(0,f.length),tris,'Changes at a topology transition need a one-sided check')
    return [r.volume,...r.center.map((z,d)=>r.volume*(z-ref[d]))]
   }
   const plus=run(delta),minus=run(-delta)
   errors.push(plus.map((v,j)=>Math.abs((v-minus[j])/(2*delta)-base.jacobian[j][k])))
  }
  check('体积导数与中心差分',Math.max(...errors.map(r=>r[0])),1.2e-6,'m³')
  check('一阶矩导数与中心差分',Math.max(...errors.flatMap(r=>r.slice(1))),5e-7,'m⁴')
  return {jacobian:base.jacobian,delta,errors,triangles:f.length/3}
 })
 experiment(9,'重建反例 · 竖直干缝、水平气层与离壁液块',check=>{
  const rows=gapChecks()
  const vs=rows.filter(r=>r.geometry==='vertical'&&r.width)
  const h=rows.filter(r=>r.geometry!=='vertical'&&r.width)
  check('未正确分离的竖缝数',vs.filter(r=>r.parts!==2||r.gap<=0).length,0)
  check('竖缝几何误差',Math.max(...vs.map(r=>Math.abs(r.width-r.gap))),.003,'m')
  check('底部错误润湿',Math.max(...h.map(r=>r.floor)),0,'m²')
  check('底部气层几何误差',Math.max(...h.map(r=>Math.abs(r.width-r.gap))),.004,'m')
  check('顶盖错误润湿',Math.max(...rows.map(r=>r.roof)),0,'m²')
  check('越界',Math.max(...rows.map(r=>r.outside)),1e-7,'m')
  check('网格体积相对误差',Math.max(...rows.map(r=>Math.abs(r.relative))),2e-5)
  return {rows}
 })
 experiment(9,'自由液面 · 定容与质心约束、WASM 稀疏扫描及光学场逐字节复核',check=>{
  let bytes=0,worst=0,offset=0,wall=0,steps=0
  for(const method of [0,3]){
   const lab=new Lab(tank,{method,n:5})
   const s=lab.rig.grid!.liquid!,a=new VolumeSurface(s),b=new VolumeSurface(s,undefined,true)
   for(let i=0;i<=40;i++){
    if(i)lab.step()
    if(![0,1,6,18,32,40].includes(i))continue
    const x=lab.frame().field!.x,copy=x.slice()
    a.update(x);b.update(x)
    bytes+=compareSurface(a,b)
    assert.deepEqual(x,copy)
    steps++
    worst=Math.max(worst,Math.abs(b.stats!.relative))
    offset=Math.max(offset,b.stats!.centroidError)
    wall=Math.max(wall,wetGeometry(b).outside)
    b.fit=false;b.update(x)
    b.fit=true;b.update(x)
    bytes+=compareSurface(a,b)
   }
  }
  check('比较帧数偏差',Math.abs(steps-12),0)
  check('最大相对体积残差',worst,.001)
  check('最大质心距离',offset,.004,'m')
  check('越界',wall,1e-7,'m')
  return {bytes,steps}
 })
 experiment(9,'粒子液面 · 超容量自动切回同精度参考实现与坏样本拒绝',check=>{
  const s={lo:[0,0,0] as V,size:[.6,.6,.3] as V,pitch:.025}
  const a=new VolumeSurface(s,65),b=new VolumeSurface(s,65,true)
  const x=[.15,.15,.15,.4,.4,.2]
  a.update(x);b.update(x)
  assert.ok(b.fallback)
  assert.deepEqual(a.stats,b.stats)
  assert.deepEqual(a.field,b.field)
  assert.throws(()=>b.update([.1,.2]))
  assert.throws(()=>b.update([.1,.2,NaN]))
  check('未正确回退',Number(b.usingWasm),0)
  return {fallback:b.fallback}
 })
}
