import {Lab} from '../src/experiments/lab.ts'
import {tank} from '../src/experiments/tank.ts'
import {Liquid,freshwater} from '../src/fluid/liquid.ts'
import {PairRemap} from '../src/fluid/remap.ts'
import {WettedPatch,wetGeometry} from '../src/geometry/wetted.ts'
import {LiquidSurface} from '../src/geometry/liquid-surface.ts'
import {type V,norm,sub,zero} from '../src/math/linear.ts'
import {validField,gridVtk} from '../src/experiments/fields.ts'
import {experiment,relative} from './harness.ts'

const gravity:V=[0,-9.81,0]
function volume(s:LiquidSurface){
 const ids=s.indices,p=s.xyz
 let v=0
 for(let i=0;i<s.length;i+=3){
  const a=3*ids[i],b=3*ids[i+1],c=3*ids[i+2]
  for(let k=0;k<3;k++){
   const y=(k+1)%3,z=(k+2)%3
   v+=p[a+k]*(p[b+y]*p[c+z]-p[b+z]*p[c+y])/6
  }
 }
 return v
}
export function testWallMesh(){
 experiment(7,'内壁接触 · 静水直角、六面面积、显示法线与真实气隙',check=>{
  const rows=[]
  let gap=0,area=0,bottom=0,normal=0,split=0,invalid=0,contour=0
  const patch=new WettedPatch()
  for(const method of [0,3])for(const n of [5,6,7,8]){
   const l=new Lab(tank,{method,n,seed:1,kernel:0})
   const surf=new LiquidSurface(l.rig.grid!.liquid!)
   const x=l.frame().field!.x
   const initial=x.slice()
   surf.update(x)
   const g=wetGeometry(surf)
   gap=Math.max(gap,g.outside,...g.edge,...g.corner)
   area=Math.max(area,Math.abs(g.wet-1.53))
   bottom=Math.max(bottom,Math.abs(g.wall[2]-.45))
   let sums=0
   for(let face=1;face<=6;face++){
    patch.update(surf,face);sums+=patch.area
    if(face===3)contour=Math.max(contour,Math.abs(patch.ends-4*((surf.dims[0]-2*surf.pad)+(surf.dims[2]-2*surf.pad))))
    if(face===4&&(patch.count||patch.ends||patch.area))invalid++
    for(let k=0;k<patch.count;k++){
     const a=3*patch.indices[k]
     for(let d=0;d<3;d++){
      const target=d===((face-1)>>1)?(face%2?-1:1):0
      normal=Math.max(normal,Math.abs(surf.normals[a+d]-target))
     }
    }
   }
   patch.update(surf,0);area=Math.max(area,Math.abs(sums-patch.area))
   for(let k=0;k<surf.length;k++){
    const a=3*surf.indices[k],b=3*surf.drawIndices[k]
    for(let j=0;j<3;j++)if(surf.xyz[a+j]!==surf.xyz[b+j])split++
   }
   if(x.some((v,i)=>v!==initial[i])||g.zero||surf.drawIndices.subarray(0,surf.length).some(i=>i>=surf.drawVertices))invalid++
   rows.push({method,n,corner:Math.max(...g.corner),wet:g.wet,bottom:g.wall[2],volume:g.volume})
  }
  // The wall constraint must not extend a detached block or stale patch.
  const box={lo:[-.2,.1,-.2] as V,size:[.4,.4,.4] as V,pitch:.02}
  const net=new LiquidSurface(box),a=[]
  for(let i=0;i<10;i++)for(let j=0;j<10;j++)for(let k=0;k<10;k++)a.push(-.09+i*.02,.11+j*.02,-.09+k*.02)
  net.update(a);patch.update(net,0)
  const near=patch.area
  net.update(a.map((v,i)=>v+(i%3===1?.08:0)));patch.update(net,0)
  const dry=patch.area+patch.count+patch.ends
  const {xyz:p,vertices:count}=net
  let clearance=Infinity
  for(let i=0;i<count;i++)clearance=Math.min(clearance,p[3*i+1]-.1)
  check('底边、角点或越界距离',gap,1e-7,'m')
  check('贴底面积误差',bottom,2e-7,'m²')
  check('全部贴壁面积误差',area,5e-5,'m²')
  check('贴壁法线与开缝错误',normal+split+invalid,0)
  check('底板轮廓内部边残留',contour,0)
  check('离底 80 mm 后虚假接触',dry+Number(near<=.03),0)
  check('气隙重建误差',Math.abs(clearance-.08),.0015,'m')
  return {rows,near,clearance}
 })
}
export function testTank(){
 testWallMesh()
 experiment(7,'粒子对重采样 · 质心、动量、轨道角动量及动能差',check=>{
  const box={lo:zero(),cells:[5,4,3] as V,dx:.1},s=new Liquid(box,freshwater,()=>true)
  for(let i=0;i<s.x.length;i++){
   s.x[i]+=.021*Math.cos(i*.856)
   s.v[i]=Math.sin(i*.977)
  }
  const read=()=>{
   const L=zero()
   for(let i=0;i<s.x.length;i+=3)for(let k=0;k<3;k++){
    const a=i+(k+1)%3,b=i+(k+2)%3
    L[k]+=s.particleMass*(s.x[a]*s.v[b]-s.x[b]*s.v[a])
   }
   return {...s.state(gravity),L}
  }
  const m=new PairRemap(box,s.count,.05),a=read()
  for(let j=0;j<10;j++)m.run(s.x,s.v,s.particleMass,.84,.5)
  const b=read()
  check('重采样实际运行',+(m.count<100),0)
  check('质心变化',norm(sub(a.p,b.p)),1e-12,'m')
  check('线动量变化',norm(sub(a.linear,b.linear)),1e-12,'kg m/s')
  check('轨道角动量变化',norm(sub(a.L,b.L)),1e-12,'kg m²/s')
  check('能量差扣除累计耗散',Math.abs(b.total+m.loss-a.total),1e-11,'J')
  return {pairs:m.count,loss:m.loss,max:m.max,before:a,after:b}
 })
 experiment(7,'三维水槽 · 占积误差、可视网格误差和重采样开销',check=>{
  const rows=[0,.72,.84,.90,1].map(spacing=>{
   const spec={lo:zero(),cells:[30,18,6] as V,dx:.05}
   const m=new Liquid(spec,{...freshwater,spacing},(x,y)=>x<.3&&y<.6)
   const net=new LiquidSurface({lo:zero(),size:[1.5,.9,.3],pitch:.025})
   const a=m.state(gravity)
   const samples=[]
   let peak=0,time=0,first=0
   for(let j=0;j<=60;j++){
    if(j){
     const t=performance.now()
     m.advance(1/60,gravity)
     time+=performance.now()-t
    }
    const b=m.state(gravity)
    if(!first&&b.front>=1.5-1e-9)first=m.time
    peak=Math.max(peak,b.total/a.total-1)
    if([0,15,27,43,60].includes(j)){
     m.mark();net.update(m.x)
     samples.push({tick:j,occupied:m.volumeEstimate/m.volume,visual:volume(net)/m.volume,total:b.total,front:b.front})
    }
   }
   return {spacing,first,peak,time,loss:m.remap?.loss??0,pairs:m.remap?.count??0,failed:m.failed,samples}
  })
  check('初始显示体积相对误差',Math.abs(rows[2].samples[0].visual-1),.02)
  check('重采样后末帧截断占积误差',Math.abs(rows[2].samples.at(-1)!.occupied-1),.08)
  check('重采样前后首达帧差',Math.abs(rows[2].first-rows[0].first),1/60,'s')
  check('有无重采样的全程能量相对超量',Math.max(...rows.map(r=>r.peak)),.002)
  return {rows}
 })
 experiment(7,'液面水槽 · 五种求解、快照、外部激励回放与 VTK',check=>{
  const rows=[0,1,2,3,4].map(method=>{
   const l=new Lab(tank,{method,n:5})
   const initial=l.frame(),grid=l.rig.grid!,h=initial.field!.x.slice()
   for(let j=0;j<12;j++){if(j===4)l.act('shake',50);l.step()}
   const f=l.frame(),replay=Lab.restore(tank,l.recipe()).frame()
   validField(grid,f.field!)
   const vtk=gridVtk(grid,f.field!,f.time)
   const shape=new LiquidSurface(grid.liquid!)
   shape.update(f.field!.x)
   return {method,points:grid.count,error:relative(f.values.mass,53.9028),volume:volume(shape),
     changed:initial.field!.x.some((x,i)=>x!==h[i]),missing:!vtk.includes('VECTORS v double')||!vtk.includes('SCALARS curl double')||!vtk.includes('SCALARS pressure double'),
     mismatch:replay.field!.x.some((v,i)=>v!==f.field!.x[i])||replay.values.energy!==f.values.energy,
     speed:f.values.speed,pressure:f.values.press,front:f.values.front,failures:f.values.failures}
  })
  check('初始质量误差',Math.max(...rows.map(r=>r.error)),1e-12)
  check('非法快照、回放不一致或字段缺失',rows.filter(r=>r.changed||r.missing||r.mismatch).length,0)
  check('重建网格绕序或测量异常',rows.filter(r=>!(r.volume>0&&r.front>.3&&r.pressure>0&&r.speed>0)).length,0)
  return {rows}
 })
}
