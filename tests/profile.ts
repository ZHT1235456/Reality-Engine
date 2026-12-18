import {Playback} from '../src/experiments/playback.ts'
import {experiment} from './harness.ts'
import {FrameRun,distribution,frameCSV,summarize} from '../src/diagnostics/frames.ts'
import {sceneResources} from '../src/view/resources-audit.ts'
import * as T from 'three'

function rejected(f:()=>unknown){try{f();return 0}catch{return 1}}
export function testProfile(){
 experiment(9,'双时钟调度 · Worker 续算、慢动作与历史边界',check=>{
  let cost=0,skipped=0,drift=0,extra=0,duplicates=0,issued=0,scenarios=0
  for(const hz of [20,60,240,480,1920,24000])for(const speed of [.01,.25,1,2]){
   const s=new Playback(),dt=1/hz
   s.start(100)
   let count=0,done=Infinity,flight=0,frame=0,t=100
   const ms=Math.min(2,250/(speed*hz))
   while(t<10100){
    const present=100+frame*1000/60
    const at=Math.min(present,done)
    const raf=at===present
    if(raf)frame++
    else{s.observe(flight,ms*flight);flight=0;done=Infinity}
    t=at
    const n=s.poll(at,raf,dt,speed,flight?0:1e9)
    if(n>0){
     if(flight||!Number.isInteger(n))duplicates++
     done=at+ms*n;count+=n;issued++
     flight=n
    }
    const expected=speed*.001*(at-100)
    drift=Math.max(drift,Math.abs(count*dt+s.credit-expected))
    extra=Math.max(extra,count*dt-expected)
    if(n>96||n*ms>25+1e-12)cost++
   }
   // A 24 kHz clock can accrue more than 96 steps in the last RAF.
   // Freeze wall credit at ten seconds, then require the already-earned
   // queue to drain within one display frame with the specified costs.
   while(flight&&done<=10100+1000/60){
    s.observe(flight,ms*flight)
    flight=s.poll(done,false,dt,0,1e9)
    count+=flight;done+=ms*flight
   }
   if(flight||count!==Math.floor(speed*10*hz+1e-8))skipped++
   scenarios++
  }
  check('累计时钟误差',drift,2e-10,'s')
  check('超过应有仿真时间',extra,2e-10,'s')
  check('未追回物理步数的定速场景',skipped,0)
  check('重复请求或超出批次预算',duplicates+cost,0)
  const a=new Playback()
  a.start(0)
  const cold=a.poll(16,true,.001,1,100)
  a.observe(1,1)
  const tail=a.poll(17,false,.001,1,2),head=a.poll(17,false,.001,1,100)
  check('先计一帧且只扣历史尾部实际步数',Math.abs(cold-1)+Math.abs(tail-2)+Math.abs(head-14),0)
  a.start(200)
  check('暂停重开及旧回调清零',a.poll(199,false,.001,1,90)+a.poll(200,true,.001,1,90),0)
  const p=a.poll(220,true,.001,1,0),r=a.poll(224,false,.001,1,90)
  check('排队时保留余额，返回立即续发',p+Math.abs(r-24),0)
  check('停止绘制后防止连发请求',a.poll(330,false,.001,1,25),0)
  a.poll(6700,true,.01,1,0)
  check('挂起后不追赶整段墙钟时间',Math.abs(a.credit-.1),1e-12,'s')
  a.reset()
  check('场景更换清理耗时估计和余量',a.credit+Math.abs(a.batch-1),0)
  return {issued,scenarios}
 })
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
