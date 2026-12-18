import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {add,type V} from '../src/math/linear.ts'
import {WaveSurface} from '../src/hydro/wave-surface.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {calm,still} from '../src/hydro/sea.ts'
import {medium,surface} from '../src/tracing/interface.ts'
import {glassMesh} from '../src/tracing/mesh.ts'
import {RayIndex} from '../src/tracing/ray.ts'
import {buildScene} from '../src/tracing/scene.ts'
import {horizon,offshoreHit} from '../src/radiance/exterior.ts'
import {locatePupil} from '../src/radiance/pupil.ts'
import {experiment} from './harness.ts'

function waves(wavy=false){
 const grid=new WaveGrid(calm,wavy?{height:.12,period:1.7,direction:1}:still)
 const surf=new WaveSurface(),n=surf.count
 const p=new Float32Array(n*n*3),idx:number[]=[]
 surf.fill(grid,[0,0,0],2.7,p,new Float32Array(p.length))
 for(let k=0;k<p.length;k+=3){
  const z=-p[k+1];p[k+1]=p[k+2];p[k+2]=z
 }
 for(let i=0;i<n-1;i++)for(let j=0;j<n-1;j++){
  const k=i*n+j
  idx.push(k,k+n,k+1,k+1,k+n,k+n+1)
 }
 const input={position:p,index:new Uint32Array(idx),tag:surface.free}
 const strip=horizon(input,n,0,calm.length)
 const ocean={...strip.bounds,bottom:-2,size:99.2,material:0}
 return {mesh:strip.mesh,ocean,input,n}
}
export function testOffshore(){
 experiment(9,'水域 · 共享轮廓、正向三角形和平均水位接缝',check=>{
  const {mesh,input,n}=waves(true),p=mesh.position,t=mesh.index
  assert.deepEqual(p.subarray(0,input.position.length),input.position)
  assert.deepEqual(t.subarray(0,input.index.length),input.index)
  const edges=new Map<number,number>(),N=p.length/3
  let bad=0
  for(let i=0;i<t.length;i+=3){
   const a=3*t[i],b=3*t[i+1],c=3*t[i+2]
   if((p[b+2]-p[a+2])*(p[c]-p[a])<=(p[b]-p[a])*(p[c+2]-p[a+2]))bad++
   for(let j=0;j<3;j++){
    const l=t[i+j],r=t[i+(j+1)%3],k=Math.min(l,r)*N+Math.max(l,r)
    edges.set(k,(edges.get(k)??0)+(l<r?1:-1))
   }
  }
  let count=0,seam=0
  for(const [k,v] of edges){
   if(!v)continue
   const i=Math.floor(k/N),j=k%N
   count++
   seam=Math.max(seam,Math.abs(p[i*3+1]),Math.abs(p[j*3+1]))
  }
  check('反向或退化面',bad,0)
  check('单边计数误差',Math.abs(count-4*(n-1)),0)
  check('接缝高度误差',seam,0,'m')
  return {patch:input.index.length/3,ring:(t.length-input.index.length)/3}
 })
 experiment(9,'海床与远场 · 初次有限波面实测出界射线逐条回放',check=>{
  const f=JSON.parse(readFileSync('data/offshore-misses.json','utf-8'))
  const {mesh,ocean}=waves()
  const tree=new RayIndex(buildScene([{mesh,material:0}],3.1,f.anchor))
  let sea=0,bed=0,strip=0,miss=0,error=0
  for(const w of f.rays){
   assert.equal(w.medium,medium.water)
   const ray={origin:add(f.anchor,w.origin),dir:w.dir as V}
   const h=tree.hit(ray)
   const x=offshoreHit(ocean,ray,1e-7,h?.t)
   const q=x??h
   if(!q){miss++;continue}
   if(!x)strip++
   else if(x.tag===surface.bed)bed++
   else sea++
   const target=w.dir[1]>0?0:-2
   error=Math.max(error,Math.abs(q.point[1]-target))
  }
  check('样本数误差',Math.abs(768-f.rays.length),0)
  check('出界',miss,0)
  check('命中高度误差',error,1e-5,'m')
  return {sea,strip,bed,baseline:f.counts.open}
 })
 experiment(9,'镜头 · 水下、玻璃、远场和薄透镜半径',check=>{
  const {mesh,ocean}=waves(),pane=glassMesh({lo:[0,0,0],size:[1,1,1],pitch:.03})
  const camera=(p:V)=>locatePupil(p,[mesh],-2,ocean)
  const cases=[
   camera([.01,.2,-.1]).medium,camera([.35,-.2,.414]).medium,
   camera([74,-1,0]).medium,camera([-65,1,56]).medium,
   locatePupil([.1,1.004,.9],[pane],0).medium,
   locatePupil([.1,.72,.3],[pane],0).medium,
   locatePupil([-.005,.5,.6],[pane],0).medium]
  check('起始介质错判',cases.filter((v,i)=>v!==[0,1,1,0,2,0,2][i]).length,0)
  check('近水面光圈净空差',Math.abs(camera([3,.012,1.27]).clearance-.012),1e-8,'m')
  assert.throws(()=>camera([2,0,2]))
  return {cases}
 })
}
