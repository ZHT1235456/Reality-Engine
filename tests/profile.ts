import {experiment} from './harness.ts'
import {FrameRun,distribution,frameCSV,summarize} from '../src/diagnostics/frames.ts'
import {sceneResources} from '../src/view/resources-audit.ts'
import * as T from 'three'

function rejected(f:()=>unknown){try{f();return 0}catch{return 1}}
export function testProfile(){
 experiment(9,'交互计时 · 批量步进、延迟 GPU 查询、漏帧与分位数',check=>{
  const r=new FrameRun(1000,120,4,210,100)
  const add=(id:number,tick:number,at:number)=>r.draw({id,tick,at,mainMs:1.5,renderMs:1.1,calls:30,triangles:900})
  const gpu=(id:number,ms:number,generation=4,still=false)=>r.gpu({id,ms,generation,still})
  add(1,100,218);r.work(10,9);add(2,110,220)
  let t=220,tick=110
  for(let j=1;j<=20;j++){
   if(j%2){r.work(j,2);tick+=j}
   t+=j
   add(2+j,tick,t)
   gpu(2+j,99,4,true)
   gpu(2+j,99,3)
   gpu(2+j,j===1?NaN:0)
   if(j===3)gpu(4,1)
  }
  gpu(4,30);gpu(22,4);gpu(21,3);gpu(1,1)
  r.work(10,43);add(23,220,500)
  const s=r.score
  check('FPS',Math.abs(s.fps-20/.21),1e-10)
  check('实时因子',Math.abs(s.rtf-10/21),1e-12)
  check('求解均值，含空帧',Math.abs(s.msPerStep!-.2),1e-12,'ms')
  check('完整间隔、去掉预热、区间末端',Math.abs(s.frame.count-20)+Math.abs(s.startTick-110)+Math.abs(s.endTick-210)+Math.abs(s.seconds*1000-210)+Math.abs(r.warmup!-100),1e-10)
  check('零基索引分位数',Math.abs(s.frame.p95-19)+Math.abs(s.frame.median-10)+Math.abs(s.frame.p99-20),0)
  check('GPU 延迟、丢失与重复',Math.abs(r.pending-17)+Math.abs(s.gpu!.count-3)+Math.abs(s.gpu!.mean-8/3),1e-12)
  check('CSV 空值与行数',Number(!frameCSV(r.rows).includes(',1.1,,30,900\r\n'))+Math.abs(frameCSV(r.rows).trim().split('\n').length-21),0)
  check('停止与预热边界',Number(!r.complete||r.due(429)||!r.due(430)),0)
  const corrupt={...r.rows[0]}
  const bad=[{steps:1.5},{id:999},{tick:0},{workerMs:-1},{dt:0},{gpuMs:0},{renderMs:60}]
  check('损坏记录未拒绝',bad.length-bad.reduce((n,b)=>n+rejected(()=>summarize([{...corrupt,...b},...r.rows.slice(1)],r.hz)),0),0)
  check('无数据不当作零',Number(distribution([])!==null||!rejected(()=>summarize([],240))),0)
  return {summary:s}
 })
 experiment(9,'资源清点 · 共用几何、交错缓冲、实例与 mip 层',check=>{
  const grid=new T.Scene()
  const group=new T.BufferGeometry()
  const inter=new T.InterleavedBuffer(new Float32Array(3*6),6)
  group.setAttribute('position',new T.InterleavedBufferAttribute(inter,3,0))
  group.setAttribute('normal',new T.InterleavedBufferAttribute(inter,3,3))
  group.setIndex([0,1,2])
  const texture=new T.DataTexture(new Uint8Array(64),4,4)
  texture.generateMipmaps=true
  const m=new T.MeshStandardMaterial({map:texture,roughnessMap:texture})
  grid.add(new T.InstancedMesh(group,m,5),new T.Mesh(group,m))
  const light=new T.DirectionalLight()
  const rt=light.shadow.map=new T.WebGLRenderTarget(16,16,{depthTexture:new T.DepthTexture(16,16,T.UnsignedIntType)})
  grid.add(light)
  const a=sceneResources(grid)
  check('实例与索引字节',Math.abs(a.geometry-72-6-5*64),0,'B')
  check('含 mip 的共享贴图字节',Math.abs(a.textures-4*(16+4+1)),0,'B')
  check('阴影颜色与深度',Math.abs(a.shadows-16*16*8),0,'B')
  check('未统计贴图',a.omitted,0)
  rt.dispose();texture.dispose();m.dispose();group.dispose()
  return a
 })
}
