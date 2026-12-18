import {strict as assert} from 'node:assert'
import * as T from 'three'
import {dot,cross,unit,norm,scale,sub,plus,type V} from '../src/math/linear.ts'
import {bondedWindow,withoutSeatTop} from '../src/radiance/bonds.ts'
import {frameCamera,triangleMesh,sliced,transferable} from '../src/radiance/snapshot.ts'
import {cameraRay,packMaterials,packedShot,paint,studio,diffuseLight,lightSample,halton,baseSeed,type Quality} from '../src/radiance/stage.ts'
import {scatter,lobe,evaluate,powerWeight} from '../src/radiance/scattering.ts'
import {checkQuality,resolve,tonemap} from '../src/radiance/frame.ts'
import {indices} from '../src/tracing/interface.ts'
import {buildScene} from '../src/tracing/scene.ts'
import {projectedSolidAngle,rimPanel} from '../src/view/emitter.ts'
import {tankSeat,tankFrame} from '../src/geometry/tank-frame.ts'
import {glassMesh} from '../src/tracing/mesh.ts'
import {RayIndex} from '../src/tracing/ray.ts'
import {experiment} from './harness.ts'

export function testRadiance(){
 experiment(9,'薄透镜 · 离轴视锥、焦平面、针孔与像素方向',check=>{
  const c=new T.PerspectiveCamera(32,16/9,.001,1000)
  c.position.set(1.18,2.39,-2.42)
  const pivot:V=[.372,.185,.6]
  c.lookAt(...pivot)
  c.setViewOffset(1280,720,93,-28,1280,720)
  const lens=frameCamera(c,pivot,2.47,1.4)
  const ray=new T.Raycaster()
  let focal=0,angle=0
  for(let j=0;j<61;j++)for(let k=0;k<79;k++){
   const u=(k+.5)/79,v=(j+.5)/61,a=cameraRay(lens,u,v)
   ray.setFromCamera(new T.Vector2(2*u-1,1-2*v),c)
   angle=Math.max(angle,norm(sub(a.dir,ray.ray.direction.toArray() as V)))
   const b=cameraRay(lens,u,v,.7,-.45)
   const sample=(r:typeof a)=>plus(r.origin,r.dir,lens.focus/dot(r.dir,lens.forward))
   focal=Math.max(focal,norm(sub(sample(a),sample(b))))
  }
  const q:Quality={width:1280,height:720,lens,depth:4,segments:512,seed:baseSeed,light:'polar'}
  checkQuality(q)
  assert.throws(()=>checkQuality({...q,width:5000}))
  const p=packedShot(q,6,2048,64),words=new Uint32Array(p.buffer)
  assert.equal(p.byteLength,416)
  assert.equal(words[27],512)
  assert.throws(()=>checkQuality({...q,segments:2049}))
  assert.deepEqual(Array.from(words.slice(0,8)),[1280,720,2048,64,6,4,baseSeed,3])
  check('与相机逆投影方向差',angle,2e-12)
  check('孔径不同的焦点差',focal,2e-14,'m')
  return {lens}
 })
 experiment(9,'快照 · 有效绘制区间、剖切、材质与缓冲区所有权',check=>{
  const g=new T.PlaneGeometry(2,2)
  const count=g.getIndex()!.count
  g.setDrawRange(0,3)
  assert.equal(triangleMesh(g)!.index.length,3)
  assert.ok(!triangleMesh(g,3,3))
  g.setDrawRange(0,count)
  const p=triangleMesh(g)!,r=sliced(p,new T.Plane(new T.Vector3(1,0,0),-.3))!
  let area=0,uv=0
  for(let i=0;i<r.index.length;i+=3){
   const q=r.position,a=r.index[i]*3,b=r.index[i+1]*3,c=r.index[i+2]*3
   area+=.5*((q[b]-q[a])*(q[c+1]-q[a+1])-(q[c]-q[a])*(q[b+1]-q[a+1]))
  }
  for(let j=0;j<r.position.length/3;j++){
   const x=r.position[j*3]
   assert.ok(x>=.3-1e-7)
   uv=Math.max(uv,Math.abs((1+x)/2-r.uv![2*j]))
  }
  const m=paint([.9,.6,.1])
  const buf=packMaterials([m])
  assert.equal(buf.byteLength,96)
  const lens=frameCamera(new T.PerspectiveCamera(),[0,0,0],1,0)
  const stage={placements:[{mesh:p,material:0},{mesh:p,material:0}],maps:[],films:[m],optics:indices(),size:1,anchor:[0,0,0] as V,lens,
   span:1,info:[],water:'none' as const}
  const moved=structuredClone(stage,{transfer:transferable(stage)})
  assert.equal(p.position.length,0)
  assert.ok(g.getAttribute('position').array.byteLength>0)
  assert.ok(moved.placements[0].mesh===moved.placements[1].mesh)
  check('截后有向面积',Math.abs(area-1.4),1e-7,'m²')
  check('插值坐标',uv,1e-7)
  return {area,uv}
 })

 experiment(9,'棚灯 · 立体角概率密度与逐面二重积分',check=>{
  const measurements:Record<string,unknown>={}
  let worst=0,mis=0
  for(const name of ['polar','warm','diffuse','sun'] as const){
   const s=studio(name),n:V=[0,1,0],N=8192
   let sum:V=[0,0,0]
   for(let j=1;j<=N;j++){
    const {d,pdf,radiance}=lightSample(s,halton(j,2),halton(j,3),halton(j,5))
    const w=Math.max(0,d[1])/Math.PI
    sum=plus(sum,radiance,w/(N*pdf))
    mis=Math.max(mis,Math.abs(powerWeight(w,pdf)+powerWeight(pdf,w)-1))
   }
   const ref=diffuseLight(s,n,160),err=norm(sub(sum,ref))/norm(ref)
   measurements[name]={ref,sum,err}
   worst=Math.max(worst,err)
  }
  check('多重重要性权重和误差',mis,4e-16)
  check('余弦加权辐照度最大相对差',worst,5e-4)
  return measurements
 })
 experiment(9,'各向异性 GGX 和透明涂层 · 互易、反照率与可见法向采样',check=>{
  const finishes=[paint([1,1,1]),{...paint([.95,.92,.85],.44,.63),coat:.61,coatRough:.42,anisotropy:.52}]
  const N=32768,results=[]
  let reciprocal=0,delta=0,excess=0,coverage=0
  for(const s of finishes)for(const v of [[0,0,1] as V,unit([.7,-.2,.7]),unit([.99,0,.03])]){
   const b=lobe(s)
   let radiance:V=[0,0,0],quad:V=[0,0,0],npdf=0,hits=0
   for(let i=1;i<=N;i++){
    const q=halton(i,2),p=halton(i,3),r=halton(i,5)
    const L=scatter(b,v,r,q,p)
    if(L[2]>0){
     const {f,pdf}=evaluate(b,v,L)
     radiance=plus(radiance,f,L[2]/pdf)
     hits++
    }
    const l:V=[Math.sqrt(1-q*q)*Math.cos(2*Math.PI*p),Math.sqrt(1-q*q)*Math.sin(2*Math.PI*p),q]
    const {f,pdf}=evaluate(b,v,l)
    quad=plus(quad,f,2*Math.PI*q)
    npdf+=pdf*2*Math.PI
    reciprocal=Math.max(reciprocal,norm(sub(f,evaluate(b,l,v).f))/Math.max(1,norm(f)))
   }
   const mc=scale(radiance,1/N),reference=scale(quad,1/N)
   results.push({v,mc,reference,coverage:hits/N,pdfIntegral:npdf/N})
   delta=Math.max(delta,norm(sub(mc,reference)))
   coverage=Math.max(coverage,Math.abs(hits-npdf)/N)
   excess=Math.max(excess,...mc.map(x=>x-1))
  }
  check('双向交换最大相对误差',reciprocal,2e-14)
  check('白炉超过入射的能量比例',excess,1e-3)
  check('方向半球反射率与均匀积分差',delta,1e-3)
  check('有效采样比例与 PDF 积分差',coverage,2e-3)
  return {N,results}
 })
 experiment(9,'线性画幅 · 独立交错估计、动态范围、显示变换和拒收无效样本',check=>{
  const samples=new Float32Array([1,2,3,2,3,2,1,2,0,0,12,2,0,0,8,2])
  const {pixels,stats}=resolve(samples,4)
  assert.deepEqual([...pixels],[1,1,1,1,0,0,5,1])
  assert.equal(stats.max,5)
  assert.equal(resolve(new Float32Array([1,2,3,1,0,0,0,0]),1).stats.relative,undefined)
  assert.throws(()=>resolve(samples,3))
  for(const value of [NaN,Infinity,-100]){
   samples[0]=value
   assert.throws(()=>resolve(samples,4))
  }
  assert.deepEqual([...tonemap(pixels,0)],[232,232,232,255,0,0,253,255])
  check('两组之差与解析相对 RMS 差',Math.abs(stats.relative!-Math.sqrt(1.5/28)),1e-14)
  return stats
 })

 experiment(9,'棚灯 · 有限面积光源的轴向照度',check=>{
  const m=384
  let worst=0
  for(const [w,h] of [[rimPanel.w,rimPanel.h],[.07,.1],[.45,.9],[1.8,2.1]]){
   const o=projectedSolidAngle(w,h)
   let a=0
   for(let i=0;i<m;i++)for(let j=0;j<m;j++){
    const x=w*(2*(i+.5)/m-1),y=h*(2*(j+.5)/m-1)
    a+=1/(1+x*x+y*y)**2
   }
   worst=Math.max(worst,Math.abs(a*4*w*h/(m*m*o)-1))
   assert.ok(o>0&&o<Math.PI)
  }
  assert.throws(()=>projectedSolidAngle(0,1))
  check('解析照度与中点积分相对差',worst,1e-5)
  return {w:rimPanel.w,h:rimPanel.h,integral:projectedSolidAngle(rimPanel.w,rimPanel.h)}
 })
 experiment(9,'水槽底座 · 台座、承板与密封环尺寸闭合',check=>{
  let area=0,gap=0
  for(const [L,D,Y,small] of [[1.5,.3,.06,false],[1.4,.15,.06,false],[.036,.012,.003,true]] as const){
   const s={lo:[-L/2,Y,-D/2] as V,size:[L,.3,D] as V,pitch:.001,
    capillary:small?{nx:60,nz:20,temperature:20,rho:998}:undefined}
   const {pad,foundation,width,depth}=tankSeat(s)
   assert.ok(pad.length===4)
   let seal=0
   for(const {center:p,extent:e} of pad){
    seal+=e[0]*e[2]
    gap=Math.max(gap,Math.abs(p[1]+e[1]/2),
      Math.abs(Math.max(Math.abs(p[0])-.5*(e[0]+L),Math.abs(p[2])-.5*(e[2]+D))))
   }
   area=Math.max(area,Math.abs(seal+D*L-(D+2*width)*(L+2*width)))
   let y=-depth
   for(const {center:p,extent:e} of foundation){
    gap=Math.max(gap,Math.abs(p[1]+e[1]/2-y));y=p[1]-e[1]/2
   }
   gap=Math.max(gap,Math.abs(y+Y))
  }
  check('接合高度与净口残差',gap,1e-15,'m')
  check('底面面积分割残差',area,1e-15,'m²')
  return {gap,area}
 })
 experiment(9,'水槽夹具 · 外轮廓无交叠，垫片与外壁接触',check=>{
  let penetration=0,overlap=0,pads=0
  for(const H of [.29,.45,.9]){
   const tank={lo:[-.75,.06,-.15] as V,size:[1.5,H,.3] as V,pitch:.025}
   const fixtures=tankFrame(tank)
   for(const [j,a] of fixtures.entries()){
    const clearance=Math.max(Math.abs(a.center[0])-.759-a.extent[0]/2,Math.abs(a.center[2])-.159-a.extent[2]/2)
    penetration=Math.max(penetration,-clearance)
    if(a.finish==='gasket'){assert.ok(Math.abs(clearance)<1e-14);pads++}
    else assert.ok(clearance>=.002-1e-13)
    assert.ok(a.fillet*2<Math.min(...a.extent))
    for(const b of fixtures.slice(j+1)){
     const dx=a.center.map((x,i)=>(a.extent[i]+b.extent[i])*.5-Math.abs(x-b.center[i]))
     overlap=Math.max(overlap,Math.min(...dx))
    }
   }
  }
  assert.equal(pads,60)
  check('进入玻璃或水域',penetration,2e-15,'m')
  check('夹具零件相互穿透',overlap,2e-15,'m')
  return {pads}
 })
 experiment(9,'底角光路 · 玻璃与密封垫共享界面及垂直面先后',check=>{
  const block=triangleMesh(new T.BoxGeometry(.1,.02,.35))!
  assert.equal(withoutSeatTop(block).index.length,30)
  assert.equal(block.index.length,36)
  const s={lo:[-.75,.06,-.15] as V,size:[1.5,.9,.3] as V,pitch:.025}
  let volumeError=0
  const {glass,seal,exposed}=bondedWindow(s)
  assert.equal(glass.position,seal.position)
  assert.equal(glass.index.length+seal.index.length,glassMesh(s,24).index.length)
  const idx=new RayIndex(buildScene([glass,seal,exposed].map((mesh,material)=>({mesh,material})),1.7))
  const dir=unit([-.1603,-.27342,-.94844]),origin:V=[.59682,0,-.156]
  const tz=(Math.fround(-.159)-origin[2])/dir[2]
  for(const delta of [-2e-6,-3e-7,-1.5e-8,1.5e-8,3e-7,2e-6]){
   origin[1]=Math.fround(.06)-dir[1]*(tz+delta)
   const hit=idx.hit({origin,dir})!
   assert.equal(hit.material,delta<0?1:0)
   volumeError=Math.max(volumeError,Math.abs(hit.t-(tz+Math.min(delta,0))))
  }
  const sig=(p:number)=>Math.fround(p)
  let area=0
  for(const {position:p,index:t} of [seal,exposed])for(let j=0;j<t.length;j+=3){
   const a=t[j]*3,b=t[j+1]*3,c=t[j+2]*3
   assert.equal(p[a+1],sig(.06))
   area+=.5*((p[b+2]-p[a+2])*(p[c]-p[a])-(p[c+2]-p[a+2])*(p[b]-p[a]))
  }
  const reference=4*sig(.763)*sig(.163)-4*sig(.75)*sig(.15)
  check('真值射线与 FP64 光程差',volumeError,2e-14,'m')
  check('顶面环形区域有向面积',Math.abs(area-reference),1e-13,'m²')
  return {area,reference}
 })
 experiment(9,'玻璃接触线 · 掠射漏检与细化前后闭壳的体积和边配对',check=>{
  const s={lo:[-.75,0,-.15] as V,size:[1.5,.96,.30] as V,pitch:.02}
  const origin:V=[1.2300000190734863,1.1399999856948853,2.309999942779541]
  const dir:V=[-.24098259210586548,-.0673794373869896,-.9681877493858337]
  const tz=(Math.fround(-.1615)-origin[2])/dir[2],dy=origin[1]+tz*dir[1]-Math.fround(.968)
  assert.ok(dy>0&&dy<1e-8)
  assert.throws(()=>glassMesh(s,0))
  const volumes:number[]=[]
  for(const count of [1,4,24]){
   const mesh=glassMesh(s,count),edges=new Map<string,number>()
   const idx=new RayIndex(buildScene([{mesh,material:0}],1.5))
   assert.equal(idx.hit({origin,dir}),undefined)
   assert.ok(idx.hit({origin:[origin[0],origin[1]-.00001,origin[2]],dir}))
   const t=mesh.index
   const v=(id:number)=>Array.from(mesh.position.subarray(3*id,3*id+3)) as V
   let volume=0
   for(let j=0;j<t.length;j+=3){
    volume+=dot(v(t[j]),cross(v(t[j+1]),v(t[j+2])))/6
    for(let k=0;k<3;k++){
     const a=t[j+k],b=t[j+(k+1)%3],key=Math.min(a,b)+'/'+Math.max(a,b)
     edges.set(key,(edges.get(key)??0)+(a<b?1:-1))
    }
   }
   assert.ok([...edges.values()].every(k=>k===0))
   assert.ok(volume>0)
   volumes.push(volume)
  }
  check('细分前后体积差',Math.max(...volumes)-Math.min(...volumes),1e-13,'m³')
  return {dy,volumes}
 })
}
