import * as T from 'three'
import {CadBank,CadView} from '../src/view/cad.ts'
import {compare8} from '../src/view/image-audit.ts'
import {Instances,instanceSafe} from '../src/view/instances.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {Lab} from '../src/experiments/lab.ts'
import {Swell} from '../src/native/swell.ts'
import {WaveSurface} from '../src/hydro/wave-surface.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {calm} from '../src/hydro/sea.ts'
import type {V} from '../src/math/linear.ts'
import {experiment} from './harness.ts'

export function testInstances(){
 experiment(9,'近岸与实验池 · Rust SIMD 与 TypeScript 双精度波面逐点核对',check=>{
  let total=0,frequency=0,bad=0,worst=0
  for(const [n,band,chop] of [[64,0,0],[128,9,0],[128,24,.01],[256,14,.028],[256,64,.05]]){
   const spec={...calm,band,current:[-.7,0,.88] as V}
   const wave={height:.094,period:1.15,direction:-1.73,chop}
   const g=new WaveGrid(spec,wave,n),h=new WaveGrid(spec,wave,n)
   const s=n===256?new WaveSurface(132,96,2.36):new WaveSurface()
   new Swell(h,s.count)
   const p=new Float32Array(3*s.count*s.count),q=p.slice(),a=p.slice(),b=p.slice()
   for(const t of [0,1.13,6.791,15.98]){
    const x:V=[1.42*t-.34,-.2,2.73*t-.61]
    const source=Float32Array.from({length:4*g.m.length+1},(_,j)=>.0004*Math.sin(t+39*j))
    h.reconstruct(source);g.reconstruct(source)
    for(const field of ['height','padding','dx','dz'] as const){
     const u=g[field],v=h[field]
     for(let j=0;j<u.length;j++){
      worst=Math.max(worst,Math.abs(u[j]-v[j]));frequency++
     }
    }
    s.fill(g,x,t,p,a);s.fill(h,x,t,q,b)
    for(let j=0;j<p.length;j++)if(p[j]!==q[j]||a[j]!==b[j])bad++
    total+=p.length/3
   }
  }
  check('FP64 频域重建最大绝对差',worst,0)
  check('FP32 位置与法线分量差异数',bad,0)
  return {frequency,total,bad,worst}
 })
 experiment(9,'同帧对照 · RGB 通道、图像方向与阈值',check=>{
  const a=new Uint8Array(4*5*3),b=new Uint8Array(a.length)
  a[8]=20;a[14]=8;b[21]=3;b[31]=255
  const c=compare8(a,b,5)
  check('行列重建',Number(c.at?.[0]!==2||c.at?.[1]!==2),0)
  check('像素统计',Math.abs(c.changed-3)+Math.abs(c.above-1)+Math.abs(c.max-20),0)
  check('RGB 误差',Math.abs(c.mae-31/45)+Math.abs(c.rmse-Math.sqrt(473/45)),1e-14)
  check('相同帧返回伪极值坐标',Number(compare8(b,b,5).at!==null),0)
  return c
 })
 experiment(9,'波面重建 · 两轴相位分解与逐点入射波',check=>{
  const s=new WaveSurface(),a=new Float32Array(3*s.count**2),n=new Float32Array(a.length)
  let mismatch=0,eta=0,height=0,rounding=0,normal=0,total=0
  for(const band of [0,10,24])for(const direction of [0,.34,-1.57,2.1]){
   const spec={...calm,current:[-.74,0,.32] as V,band}
   const g=new WaveGrid(spec,{height:band?.12:0,direction,period:1.19})
   const state=Float32Array.from({length:4*g.m.length+1},(_,k)=>.0002*Math.sin(k*1.234))
   g.reconstruct(state)
   for(const t of [0,5.127,15.931]){
    const d=g.step,c:V=[-2+1.2*t,.3,.34-1.07*t]
    s.fill(g,c,t,a,n)
    const ix=Math.round((c[0]-spec.current[0]*t)/d),iz=Math.round((c[2]-spec.current[2]*t)/d)
    let k=0
    for(const j of s.indices)for(const i of s.indices){
     const {p,grad}=g.sample(i+ix,j+iz,t)
     mismatch+=Number(a[k]!==Math.fround(p[0])||a[k+1]!==Math.fround(-p[2]))
     eta=Math.max(eta,Math.abs(a[k+2]-p[1]))
     height=Math.max(height,Math.abs(p[1]))
     rounding=Math.max(rounding,Math.abs(a[k+2]-Math.fround(p[1])))
     const u=1/Math.sqrt(1+grad[0]**2+grad[2]**2)
     normal=Math.max(normal,Math.abs(n[k]+grad[0]*u),Math.abs(n[k+1]-grad[2]*u),Math.abs(n[k+2]-u))
     k+=3;total++
    }
   }
  }
  check('网格水平位置变化',mismatch,0)
  check('高程超出相应二进制区间半 ULP',Math.max(0,eta-2**(Math.floor(Math.log2(height))-24)),1e-13,'m')
  check('对逐点 Float32 高程的差',rounding,2e-12,'m')
  check('单精度单位法向分量差',normal,4e-8)
  return {total,eta,height,rounding,normal}
 })
 experiment(9,'外场装配 · 同材质合批后的顶点、可见性、子件变换与回退',check=>{
  const l=new Lab(getExperiment('usv'),entryParameters('usv'))
  const root=new T.Group(),unit=new T.Group(),shell=new T.Group(),bank=new CadBank()
  root.add(unit);unit.add(shell)
  bank.coating=p=>new T.MeshStandardMaterial({color:p.color,transparent:p.finish==='glass'})
  const cad=new CadView(shell,l.rig.assemblies!.ship,bank)
  const meshes=cad.entries.map(e=>e.mesh)
  const batch=new Instances(root,meshes,unit.position,15,true),tmp=new T.Matrix4()
  const before=batch.families.length
  let transformed=0,lost=0,peak=0,covered=0
  batch.multi=true
  for(const tick of [0,1,2,3]){
   const f=l.frame(),b=f.bodies.ship
   unit.position.set(...b.p);unit.quaternion.set(...b.q)
   cad.update(0,new Set(tick===1?meshes.filter((_,i)=>!(i%3)).map(x=>x.name):[]),false,l.rig.motion!('ship',f.extra))
   const shown=new Set(meshes.filter(m=>m.visible))
   root.updateMatrixWorld(true)
   const combined=new Set<T.Mesh>()
   batch.present(()=>{
    batch.root.updateMatrixWorld(true)
    for(const {batch:b,members} of batch.active){
     if(!(b instanceof T.BatchedMesh))continue
     for(const [j,{object:o,shape}] of members.entries()){
      if(b.getVisibleAt(j)!==shown.has(o))lost++
      if(!shown.has(o))continue
      if(o.visible||combined.has(o))lost++
      combined.add(o)
      b.getMatrixAt(j,tmp);tmp.premultiply(b.matrixWorld)
      const id=b.getGeometryIdAt(j),range=b.getGeometryRangeAt(id)
      const src=shape.getAttribute('position'),dst=b.geometry.getAttribute('position')
      if(src.count!==range.vertexCount)lost++
      for(const i of [0,src.count-1]){
       const p=new T.Vector3().fromBufferAttribute(src,i).applyMatrix4(o.matrixWorld)
       const q=new T.Vector3().fromBufferAttribute(dst,i+range.vertexStart).applyMatrix4(tmp)
       peak=Math.max(peak,p.distanceTo(q));transformed++
      }
     }
    }
   })
   if(meshes.some(m=>shown.has(m)!==m.visible))lost++
   covered+=combined.size
   batch.multi=false
   batch.present(()=>{if(batch.families.some(t=>t.batch.visible))lost++})
   batch.multi=true
   l.step()
  }
  check('提前分配多重绘制几何',before,0)
  check('丢失或重复绘制',lost,0)
  check('跨件覆盖不足',+(covered<400),0)
  check('合批顶点最大误差',peak,2e-7,'m')
  batch.dispose()
  return {transformed,covered,peak}
 })
 experiment(9,'实例绘制 · 七套实物尺度装配的关节位姿、面法向和拾取',check=>{
  let spatial=0,normal=0,lost=0,picks=0,positions=0,sorting=0,direct=0,instanced=0
  const records=[]
  const point=new T.Vector3(),w=new T.Vector3(),y=new T.Vector3(),mc=new T.Matrix4()
  const na=new T.Matrix3(),nb=new T.Matrix3()
  for(const id of ['uav','ugv','usv','quadruped','humanoid','landing','workcell']){
   const l=new Lab(getExperiment(id)),root=new T.Group()
   root.position.set(422,1234,-240)
   root.rotation.set(.12,.79,-.321)
   const bank=new CadBank()
   bank.coating=p=>new T.MeshStandardMaterial({color:p.color,transparent:p.finish==='glass'})
   const rig=Object.entries(l.rig.assemblies!).map(([key,model])=>{
    const unit=new T.Group(),shell=new T.Group()
    root.add(unit);unit.add(shell)
    const c=new CadView(shell,model,bank)
    return {key,c,unit,shell}
   })
   const anchor=rig[0].unit.position
   const members=rig.flatMap(m=>m.c.entries.map(e=>e.mesh))
   const b=new Instances(root,members,anchor,16)
   if(l.rig.ocean)b.reflectionY=2000
   let n=0
   for(const tick of [0,4,16,41]){
    while(l.w.tick<tick)l.step()
    const f=l.frame()
    const hidden=new Set<string>()
    for(const [i,m] of members.entries())if(tick===16&&i%7===0)hidden.add(m.name)
    for(const {key,c,unit,shell} of rig){
     const body=f.bodies[key]
     unit.position.set(...body.p).add(new T.Vector3(1000,2000,-2000));unit.quaternion.set(...body.q)
     const off=l.rig.frameOffset?.(key,f.extra)
     if(off)shell.position.set(...off)
     c.update(0,hidden,tick===41,l.rig.motion?.(key,f.extra))
     unit.visible=tick!==4||key===rig[0].key
    }
    root.updateMatrixWorld(true)
    const old=members.map(p=>p.visible)
    const visible=(m:T.Mesh)=>m.visible&&m.parent!.visible&&m.parent!.parent!.visible
    const shown=new Set(members.filter(visible))
    if(!tick){
     const first=b.clusters[0]?.members[0].object
     if(first){
      first.geometry.computeBoundingSphere()
      const s=first.geometry.boundingSphere!.clone().applyMatrix4(first.matrixWorld)
      const ray=new T.Raycaster(s.center.clone().add(new T.Vector3(1,2,3)),new T.Vector3(-1,-2,-3).normalize())
      const before=ray.intersectObjects(members,false)
      b.present(()=>{})
      const after=ray.intersectObjects(members,false)
      picks+=before.length
      if(before.length!==after.length||before.some((h,k)=>h.distance!==after[k].distance||h.object!==after[k].object))lost++
     }
    }
    b.present(()=>{
     b.root.updateMatrixWorld(true)
     const copies=new Set<T.Mesh>()
     for(const {batch,members:items} of b.clusters){
      let j=0
      for(const {object:o} of items){
       if(!shown.has(o)||o.visible)continue
       if(copies.has(o)||o.material!==batch.material||o.geometry!==batch.geometry)lost++
       copies.add(o)
       if((o.material as T.Material).transparent)sorting++
       batch.getMatrixAt(j++,mc)
       mc.premultiply(batch.matrixWorld)
       na.getNormalMatrix(o.matrixWorld);nb.getNormalMatrix(mc)
       const p=o.geometry.getAttribute('position'),q=o.geometry.getAttribute('normal')
       for(let i=0;i<p.count;i+=Math.max(1,Math.floor(p.count/20))){
        point.fromBufferAttribute(p,i)
        spatial=Math.max(spatial,w.copy(point).applyMatrix4(mc).distanceTo(y.copy(point).applyMatrix4(o.matrixWorld)))
        point.fromBufferAttribute(q,i)
        normal=Math.max(normal,w.copy(point).applyNormalMatrix(na).distanceTo(y.copy(point).applyNormalMatrix(nb)))
        positions++
       }
      }
      if(j!==batch.count||!!j!==batch.visible)lost++
     }
     if(members.filter(visible).length+copies.size!==shown.size)lost++
     direct+=shown.size;instanced+=copies.size
     if(!tick)n=copies.size
    })
    if(b.root.visible||members.some((m,i)=>m.visible!==old[i]))lost++
    try{b.present(()=>{throw Error('synthetic exception')})}catch{/* restore after renderer failure */}
    if(b.root.visible||members.some((m,i)=>m.visible!==old[i]))lost++
   }
   records.push({id,parts:members.length,clusters:b.clusters.length,instanced:n})
   b.dispose()
  }
  check('顶点最大世界坐标偏差',spatial,4e-7,'m')
  check('法向量二范数误差',normal,2e-7)
  check('可见性、选中对象与异常恢复',lost,0)
  check('参与实例排序的半透明件',sorting,0)
  check('拾取非空',Number(!picks),0)
  check('转换覆盖率过低',Math.max(0,.45-instanced/direct),0)
  check('反射或剪切误用',Number(instanceSafe(new T.Matrix4().makeScale(1,-1,1)))+Number(instanceSafe(new T.Matrix4().makeShear(.1,0,0,0,0,0))),0)
  return {positions,picks,direct,instanced,records}
 })
}
