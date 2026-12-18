import {strict as assert} from 'node:assert'
import * as T from 'three'
import {experiment} from './harness.ts'
import {divisions as N,sandIndices,sandGrid} from '../src/view/sites/sand-grid.ts'
import {Dunes} from '../src/view/sites/dunes.ts'
import {SandBed,sandCourse} from '../src/environment/sand.ts'
import {flatRoad,terrainHeight} from '../src/environment/terrain.ts'
import {surveyMarkers,stations,stationFeet,surveyObstacles} from '../src/environment/dune-course.ts'
import {sunProject} from '../src/view/sites/shade.ts'
import {X,Y,Z,type V,add,sub,expQ,rotate,norm,unrotate} from '../src/math/linear.ts'
import {TireDisplay,mould} from '../src/view/tread.ts'
import {LiftSurface} from '../src/view/skin-lift.ts'
import {rasterScale} from '../src/view/resolution.ts'
import {expeditionWheel} from '../src/models/dune-wheel.ts'
import {CadBank,CadView} from '../src/view/cad.ts'
import {referenceFlat,treadRadius,treadQuadrature,teeth} from '../src/vehicle/tread.ts'

export function testDunes(){
 experiment(9,'可配置实时画布 · 特定分辨率和长宽比',check=>{
  const r=rasterScale('full',1280,720,2,16384)
  check('全高清高度误差',Math.abs(720*r-1080),0,'px')
  check('全高清宽度误差',Math.abs(1280*r-1920),0,'px')
  assert.equal(rasterScale('device',1280,720,2,16384),1.75)
  assert.equal(rasterScale('balanced',3840,2160,1,16384),.5)
  assert.equal(rasterScale('balanced',1280,720,1,16384),1)
  assert.equal(rasterScale('hd',640,1280,1,16384),720/1280)
  assert.equal(rasterScale('quad',5120,1440,1,16384),.5)
  assert.equal(rasterScale('quad',1280,720,1,1024),.8)
  return {ratio:r}
 })
 experiment(9,'胎面增量法线 · 全三角面重算与包围球对照',check=>{
  let normal=0,escape=0,vertices=0
  const plane=new T.PlaneGeometry(.11,.09,47,39)
  for(const g of [plane,plane.toNonIndexed()]){
   const skin=new LiftSurface(g),geo=skin.flex
   const pos=g.getAttribute('position')
   const ids=Uint32Array.from({length:pos.count},(_,k)=>k)
   const d=new Float64Array(pos.count),weights=new Float32Array(pos.count).fill(1)
   for(let s=0;s<6;s++){
    const u=rotate(expQ(Y,.11*s),Z)
    for(let j=0;j<pos.count;j++)d[j]=Math.max(0,.012-8*((pos.getX(j)-.012*(s-2))**2+pos.getY(j)**2))
    skin.update(d,ids,weights,u)
    const ref=geo.clone(),p=geo.getAttribute('position'),n=geo.getAttribute('normal')
    ref.computeVertexNormals()
    const original=ref.getAttribute('normal'),a=new T.Vector3(),b=new T.Vector3()
    for(let i=0;i<pos.count;i++){
     normal=Math.max(normal,a.fromBufferAttribute(n,i).distanceTo(b.fromBufferAttribute(original,i)))
     escape=Math.max(escape,geo.boundingSphere!.distanceToPoint(a.fromBufferAttribute(p,i)))
     vertices++
    }
    ref.dispose()
   }
   skin.flex.dispose();g.dispose()
  }
  check('单位法线弦差',normal,5e-6)
  check('包围球外漏',escape,0,'m')
  return {vertices}
 })
 experiment(9,'轮胎变形 · 48 个方位的平板压缩、离地与装配复位',check=>{
  const wheel=expeditionWheel('左前',-1),bank=new CadBank()
  bank.coating=()=>new T.MeshStandardMaterial()
  const g=new CadView(new T.Group(),wheel,bank)
  const rubber=g.entries.filter(e=>e.part.group.endsWith('轮胎')),home=rubber.map(e=>e.mesh.geometry)
  const before=home.map(r=>r.getAttribute('position').array.slice())
  const t={road:flatRoad(),sand:sandCourse(),extent:96}
  let mismatch=0,deepest=0,recovered=0,count=0,mapping=0
  for(const level of [0,1,2]){
   const display=new TireDisplay(t,level,new Map([['wheel0',g]]))
   if(level)for(const p of treadQuadrature(level).p)
    mapping=Math.max(mapping,norm(sub(mould(p,false).column,p)))
   const h=treadRadius-referenceFlat
   for(let j=0;j<48;j++){
    const q=expQ(Z,j*.9375*2*Math.PI/teeth),p=add([0,h,0],rotate(q,wheel.props.center))
    const f={tracks:[],bodies:{wheel0:{q,p}},values:{flat0:referenceFlat}}
    display.update(f,false)
    let lo=1
    const up=unrotate(q,Y)
    for(const e of rubber){
     const pos=e.mesh.geometry.getAttribute('position')
     for(let i=0;i<pos.count;i++){
      const raw:V=[pos.getX(i),pos.getY(i),pos.getZ(i)],v=add(e.part.p,rotate(e.part.q,raw))
      lo=Math.min(lo,h+up[0]*v[0]+up[1]*v[1]+up[2]*v[2])
     }
     count+=pos.count
    }
    deepest=Math.min(deepest,lo);mismatch=Math.max(mismatch,Math.abs(lo))
    if(j===16){
     display.update(f,true)
     assert(home.every((m,i)=>m===rubber[i].mesh.geometry))
     display.update(f,false)
     assert(home.some((m,i)=>m!==rubber[i].mesh.geometry))
    }
    if(j===47){
     display.update({...f,bodies:{wheel0:{q,p:add(p,Y)}},values:{flat0:0}},false)
     recovered+=home.filter((m,i)=>m!==rubber[i].mesh.geometry).length
    }
   }
   display.dispose()
  }
  for(const [i,r] of home.entries())assert.deepEqual(r.getAttribute('position').array,before[i])
  check('材料求积点与胎面截面偏差',mapping,1e-11,'m')
  check('胎面最低顶点与平板间距',mismatch*1000,.001,'mm')
  check('离地后仍变形的零件数',recovered,0)
  return {vertices:count,parts:rubber.length,penetration_mm:-deepest*1000,phases:48}
 })
 experiment(9,'砂丘 · 全部 81 种缝合片的绕向和相邻边',check=>{
  let area=0,bad=0,count=0,seam=0
  const ranks=[1,2,4],stride=N+1,edgeCount=stride*stride
  for(const a of ranks)for(const b of ranks)for(const c of ranks)for(const d of ranks){
   const idx=sandIndices([a,b,c,d])
   let sum=0
   const edges=new Map<number,number>()
   for(let k=0;k<idx.length;k+=3){
    const p=idx[k],q=idx[k+1],r=idx[k+2]
    const x=(n:number)=>n%stride,z=(n:number)=>Math.floor(n/stride)
    const s=(z(q)-z(p))*(x(r)-x(p))-(z(r)-z(p))*(x(q)-x(p))
    if(s<=0)bad++
    sum+=s
    for(let i=0;i<3;i++){
     const m=idx[k+i],n=idx[k+(i+1)%3],key=Math.min(m,n)*edgeCount+Math.max(m,n)
     edges.set(key,(edges.get(key)??0)+(m<n?1:-1))
    }
   }
   for(const [key,v] of edges)if(v){
    const x=Math.floor(key/edgeCount),y=key%edgeCount
    const strideX=x%stride,strideY=Math.floor(x/stride)
    const side=x%stride===y%stride
    const expected=side?(strideX===0?a:strideX===N?b:0)*stride:strideY===0?c:strideY===N?d:0
    if(Math.abs(v)!==1||y-x!==expected)seam++
   }
   area=Math.max(area,Math.abs(sum*.5-N*N))
   count+=idx.length/3
  }
  check('翻面或退化',bad,0)
  check('未配对边或接缝步进不符',seam,0)
  check('水平面积差',area,0)
  return {cases:81,count}
 })
 experiment(9,'砂丘 · 自适应地表、回放倒序和光源投影',check=>{
  const spec={road:flatRoad(),sand:sandCourse(),extent:96}
  const bed=new SandBed(spec.sand),parent=new T.Group()
  const d=new Dunes(parent,spec,()=>{},new T.MeshStandardMaterial())
  const scene=[bed.snapshot()]
  for(let i=0;i<6;i++){
   const p=bed.footprint(.04*i,-.062,X,.085,.08)
   bed.response(p.nodes,200,.016,true)
   scene.push(bed.snapshot())
  }
  let mismatch=0,overshoot=0,unmatched=0
  for(const k of [0,5,6,2,3,0]){
   const z=-.05
   d.update(scene[k],[k===6?3:0,0,z],k===2)
   const where=d.probe(new T.Vector3(.08,0,z))
   if(k===0)check('首帧残留 / '+d.live.size,where.depth,0,'m')
   else assert(where.depth>0)
   for(const tile of d.live.values()){
    const a=tile.patch
    if(Math.abs(a.x)>4||Math.abs(a.z)>4)continue
    for(let i=0;i<tile.pos.count;i+=13){
     const test=d.probe(new T.Vector3().fromBufferAttribute(tile.pos,i))
     mismatch=Math.max(mismatch,Math.abs(test.height-tile.pos.getY(i)))
    }
   }
  }
  for(const size of [1,2,4,8]){
   for(const [x,z] of [[0,-.5],[22.5,-7.5],[-36.5,1.5],[91,-125]]){
    const plan=sandGrid(x,z,scene[6],true,size)
    const root=512*size
    let area=0
    const visible=new Set<string>()
    for(const {x:i,z:j,s,edges:[a,b,c,e]} of plan.values()){
     area+=s*s
     const edge=(x:number,z:number,h:number,v:boolean)=>{
      if(v?Math.abs(x)===root*N:Math.abs(z)===root*N)return
      const key=[x,z,h,v].join('/')
      if(visible.has(key))visible.delete(key)
      else visible.add(key)
     }
     for(let k=0;k<N;k++){
      if(k%a===0)edge(i*N,j*N+k*s,a*s,true)
      if(k%b===0)edge((i+s)*N,j*N+k*s,b*s,true)
      if(k%c===0)edge(i*N+k*s,j*N,c*s,false)
      if(k%e===0)edge(i*N+k*s,(j+s)*N,e*s,false)
     }
    }
    unmatched+=visible.size;overshoot+=Math.abs(area-4*root**2)
   }
  }
  check('网格与独立测点高差',mismatch,3e-7,'m')
  check('悬边',unmatched,0)
  check('场地覆盖面积差',overshoot,0)
  const atlas={x:29,z:-2,length:84,width:32,height:46,pixels:4096}
  let residual=0
  for(const sun of [new T.Vector3(-.42,.62,.7),new T.Vector3(.61,.33,-.31),new T.Vector3(0,1,0)]){
   const {uv}=sunProject(atlas,sun)
   const centre=new T.Vector3(atlas.x,0,atlas.z).applyMatrix4(uv)
   for(const s of surveyMarkers(spec)){
    const p=new T.Vector3(s.x,s.y,s.z),q=p.clone().addScaledVector(sun,1.42).applyMatrix4(uv)
    p.applyMatrix4(uv)
    assert(p.z>q.z)
    residual=Math.max(residual,Math.hypot(p.x-q.x,p.y-q.y),Math.abs(centre.x-.5),Math.abs(centre.y-.5))
   }
  }
  check('沿太阳方向的投影漂移',residual,1e-13)
  let gap=0
  for(const m of stations(spec))for(const {base:[x,y,z]} of stationFeet(spec,m))
   gap=Math.max(gap,Math.abs(y-terrainHeight(spec,x,z)))
  check('气象站支脚定位残差',gap,0,'m')
  d.dispose()
  return {lightingDirections:3,fixtures:surveyObstacles(spec).length}
 })
}
