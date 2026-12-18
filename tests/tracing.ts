import {strict as assert} from 'node:assert'
import {experiment} from './harness.ts'
import {type V,type M,diag,unit,norm,sub,scale,plus,dot,cross} from '../src/math/linear.ts'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {sectionSources} from '../src/experiments/cross-section.ts'
import {surface,plateIndex,indices,interfaceRays} from '../src/tracing/interface.ts'
import {buildScene,encodeNormal,decodeNormal,type Placement} from '../src/tracing/scene.ts'
import {glassMesh,plateDimensions,type TraceMesh} from '../src/tracing/mesh.ts'
import {fromWater} from '../src/tracing/vessel.ts'
import {beamLimit,detailedLimit,longPaths,contactRaster,detectorCPU,detectorGPU,detectorRays,entranceRay,parallax,retryDetector,unpack} from '../src/diagnostics/glass.ts'
import {RayIndex,probe} from '../src/tracing/ray.ts'

export function testTracing(){
 experiment(9,'折射定律 · 双向平板、能量分配与全反射',check=>{
  const {index}=indices()
  let snell=0,inverse=0,reflectance=0,critical=0,oct=0
  for(const n of index)for(const m of index)for(let i=0;i<=899;i++){
   const theta=i*Math.PI/1800
   const ray:V=[Math.sin(theta),-Math.cos(theta),0],normal:V=[0,1,0]
   const x=interfaceRays(ray,normal,n,m)
   assert.ok(x.R>=0&&x.R<=1)
   if(i===0)reflectance=Math.max(reflectance,Math.abs(x.R-((n-m)/(n+m))**2))
   assert.ok(Math.abs(dot(x.reflected,normal)-x.ci)<1e-14)
   if(n*Math.sin(theta)>=m){assert.equal(x.R,1);assert.equal(x.transmitted,undefined);critical++;continue}
   assert.ok(x.transmitted)
   snell=Math.max(snell,Math.abs(n*Math.sin(theta)-m*x.transmitted[0]))
   const back=interfaceRays(scale(x.transmitted,-1),normal,m,n)
   assert.ok(back.transmitted)
   inverse=Math.max(inverse,norm(plus(back.transmitted,ray,1)),Math.abs(back.R-x.R))
  }
  for(let j=0;j<12000;j++){
   const h=2*(j+.5)/12000-1,r=Math.sqrt(1-h*h),a=j*2.39996322973
   const n:V=[r*Math.cos(a),r*Math.sin(a),h]
   const other=decodeNormal(encodeNormal(...n))
   oct=Math.max(oct,norm(sub(n,other)))
  }
  check('斯涅尔残差',snell,5e-13)
  check('逆向与正向的最大差',inverse,5e-11)
  check('垂直入射反射率',reflectance,1e-14)
  check('八面体法向压缩误差',oct,7e-5)
  assert.ok(critical>50)
  return {index,critical}
 })
 experiment(9,'两层 BVH · 仿射、共享边、距离裁剪与退化质心',check=>{
  const tile:TraceMesh={position:new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),
   index:new Uint32Array([0,1,2,2,3,0])}
  const placement:Placement[]=[]
  const linear:M=[.33,.16,0,0,.29,0,.2,0,.7]
  for(let j=0;j<11;j++)for(let i=0;i<13;i++){
   placement.push({mesh:tile,material:i+j*13,translation:[1001+i,1090+j,-4000],linear})
  }
  const scene=buildScene(placement,20,[1000,1090,-4000])
  const index=new RayIndex(scene)
  assert.equal(scene.stats.primitives,2)
  let error=0,dist=0,miss=0
  for(const o of placement)for(const x of [-.75,.25,.65])for(const y of [-.75,.25,.65]){
   const p=o.translation!
   const origin:V=[p[0]+.33*x+.16*y,p[1]+.29*y,p[2]+1]
   const ray={origin,dir:[0,0,-1] as V}
   const hit=index.hit(ray)
   if(!hit){miss++;continue}
   assert.equal(hit.material,o.material)
   assert.equal(index.hit(ray,0,.3),undefined)
   assert.equal(index.hit(ray,2),undefined)
   const normal=unit([-.2*.29,.16*.2,.33*.29])
   error=Math.max(error,norm(sub(normal,hit.normal)))
   dist=Math.max(dist,Math.abs(hit.t-1+.2*x))
  }
  const repeated:Array<Placement>=Array.from({length:193},()=>({mesh:tile,linear:diag(1),material:0}))
  const shared=new RayIndex(buildScene(repeated,3))
  for(let i=0;i<101;i++){
   const s=2*i/100-1
   if(!shared.hit({origin:[s,s,1],dir:[0,0,-1]}))miss++
  }
  assert.throws(()=>buildScene([{mesh:tile,material:0,linear:diag(1,1,0)}],1))
  check('共享边漏交',miss,0)
  check('法向逆转置误差',error,2e-7)
  check('仿射距离差',dist,2e-6,'m')
  return scene.stats
 })
 experiment(9,'玻璃壳 · 量槽、密闭槽与闸板狭缝的体积、流形和方向',check=>{
  let rel=0,open=0
  const records=[]
  for(const id of ['fluid','wetting','capwave','gate']){
   const s=new Lab(getExperiment(id)).rig.grid!.liquid!
   const {index:f,position:p}=glassMesh(s),[L,H,D]=s.size
   const {overX,overZ,wall:w,top,slot}=plateDimensions(s)
   const v=H*((L+2*w)*(D+2*w)-L*D)+top*(L+2*overX-2*slot)*(D+2*overZ)
   const edges=new Map<number,number>(),n=p.length/3
   const point=(i:number):V=>[p[3*i],p[3*i+1],p[3*i+2]]
   let actual=0
   for(let i=0;i<f.length;i+=3){
    const a=point(f[i]),b=point(f[i+1]),c=point(f[i+2])
    actual+=dot(a,cross(b,c))/6
    for(let k=0;k<3;k++){
     const key=n*f[i+k]+f[i+(k+1)%3]
     edges.set(key,(edges.get(key)??0)+1)
    }
   }
   for(const [key,count] of edges)if(count!==1||edges.get(key%n*n+Math.floor(key/n))!==1)open++
   rel=Math.max(rel,Math.abs(actual/v-1))
   records.push({id,v,actual,triangles:f.length/3})
  }
  check('不成对边',open,0)
  check('单精度玻璃体积相对差',rel,8e-6)
  return {records}
 })
 experiment(9,'玻璃与水贴壁 · 多介质斜射和平行板解析解',check=>{
  const lab=new Lab(getExperiment('vof'),{seed:1})
  const s=lab.rig.grid!.liquid!
  const [snapshot]=sectionSources({display:s,sample:lab.frame().field!,recipe:lab.recipe()})
  const bvh=new RayIndex(fromWater(snapshot)),opt=indices(s)
  let thickness=0,angle=0,shift=0,wet=0,dry=0,tir=0
  const examples=[]
  for(const liquid of [true,false])for(let deg=-60;deg<=60;deg++){
   const theta=deg*Math.PI/180,sin=Math.sin(theta)
   const ray={origin:[0,liquid?.187:.548,.166] as V,dir:[sin,0,-Math.cos(theta)] as V}
   const path=probe(bvh,ray,opt)
   assert.equal(path.where,'escaped')
   assert.deepEqual(path.segments.map(x=>x.tag),[surface.glass,liquid?surface.wet:surface.glass,liquid?surface.wet:surface.glass,surface.glass])
   const glass=Math.asin(sin/plateIndex),inside=liquid?Math.asin(sin/opt.index[1]):theta
   const x=.007*Math.tan(theta)+.018*Math.tan(glass)+.30*Math.tan(inside)
   const water=liquid?.3/Math.cos(inside):0
   shift=Math.max(shift,Math.abs(x-path.exit.origin[0]))
   angle=Math.max(angle,norm(sub(ray.dir,path.exit.dir)))
   thickness=Math.max(thickness,Math.abs(path.lengths[1]-water),Math.abs(path.lengths[2]-.018/Math.cos(glass)))
   if(liquid)wet++;else dry++
   if(deg===45||deg===0)examples.push({liquid,deg,x,power:path.power,lengths:path.lengths})
  }
  for(let i=0;i<10;i++){
   const q=probe(bvh,{origin:[.011*i,.365,.174],dir:unit([.05,-.47,-1])},opt)
   tir+=q.segments.filter(z=>z.critical).length
  }
  check('穿越厚度绝对差',thickness,8e-8,'m')
  check('出射方向差',angle,8e-14)
  check('出射位置差',shift,1.5e-7,'m')
  return {examples,wet,dry,tir}
 })
 experiment(9,'玻璃前视 · 正入射接触投影、横移和长光程的异常恢复',check=>{
  const lab=new Lab(getExperiment('vof'),{seed:1})
  const s=lab.rig.grid!.liquid!
  const [snapshot]=sectionSources({display:s,sample:lab.frame().field!,recipe:lab.recipe()})
  const index=new RayIndex(fromWater(snapshot)),opt=indices(s)
  let changed=0,samples=0,area=0
  for(const side of [0,1,2,3,4] as const){
   const settings={side,width:127,height:91,yaw:0,tilt:0}
   const ref=contactRaster(snapshot,settings)
   const detected=detectorCPU(detectorRays(s,settings),index,opt)
   area=Math.max(area,Math.abs(ref.area-[.45,.45,.09,.09,0][side]))
   for(let i=0;i<ref.mask.length;i++)if(ref.mask[i]!==detected.values[4*i+1])changed++
   samples+=ref.mask.length
  }
  const e={side:0 as const,u:.23,v:.24,yaw:45,tilt:0}
  const path=probe(index,entranceRay(s,e),opt)
  const expected=.009*Math.tan(Math.asin(Math.SQRT1_2/plateIndex))
  const p=parallax(path,s,e.side)!
  const rays=detectorRays(s,{...e,width:3,height:2})
  const data=new Float32Array(6*16)
  const trial=[1,255,256,298,beamLimit,detailedLimit]
  for(let i=0;i<6;i++){
   data[16*i+3]=i%2?3:4
   data[16*i+7]=trial[i]+4096*surface.wet
  }
  const values=unpack(data,[0,0,0])
  assert.deepEqual(values.map(a=>a.count),trial)
  assert.ok(values.every(a=>a.entrance===surface.wet))
  const other=values.slice()
  other[0]={...other[0],end:'limit'}
  const more=longPaths(values,other,rays)
  assert.deepEqual(more.ids,[0,1,3,5])
  for(const [k,id] of more.ids.entries())assert.deepEqual(more.data.slice(8*k,8*k+8),rays.slice(8*id,8*id+8))
  assert.throws(()=>longPaths(other,values,rays.slice(8)),/不匹配/)
  const out=detectorGPU(data)
  assert.ok(out.truncated===3&&out.mismatch===3)
  retryDetector(out,rays,index,opt)
  const ref=detectorCPU(rays,index,opt)
  assert.deepEqual(out,{...ref,retraced:6})
  check('正入射不同采样点',changed,0)
  check('接触面积绝对差',area,4e-8,'m²')
  check('玻璃横移误差',Math.abs(p.through-expected),3e-8,'m')
  check('折射与直通偏移误差',Math.abs(p.difference-(.009-expected)),3e-8,'m')
  return {samples,expected,p,trial,retraced:out.retraced}
 })
}
