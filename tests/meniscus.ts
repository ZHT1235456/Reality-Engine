import {strict as assert} from 'node:assert'
import {experiment,relative} from './harness.ts'
import {inner,length2} from '../src/math/sparse.ts'
import {cross,dot,sub,unit,type V} from '../src/math/linear.ts'
import {Meniscus,capillaryWater,plateMean,farFieldRise,type WetLoad} from '../src/fluid/meniscus.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {wetting} from '../src/experiments/wetting.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {gridVtk,validField} from '../src/experiments/fields.ts'
import {MeniscusSurface} from '../src/geometry/meniscus-surface.ts'
import {MeniscusPath} from '../src/geometry/meniscus-path.ts'
import {WettedPatch,wetGeometry} from '../src/geometry/wetted.ts'
import {captureWater,sectionOfWater,probeColumn,sectionCsv} from '../src/geometry/water-section.ts'
import {waterPacket} from '../src/diagnostics/water.ts'
import {comparePlates,capillaryData} from '../src/diagnostics/capillary.ts'

export function testMeniscus(){
 experiment(7,'毛细平衡 · 势能、残余力与一致切线',check=>{
  const w=capillaryWater(20)
  const mesh={nx:11,nz:6,L:.016,D:.012},m=new Meniscus(mesh)
  const p:WetLoad={...w,ax:.68,az:-.24,angles:[43,111,67,86]}
  const h=Float64Array.from(m.y,(_,i)=>.0003*Math.sin(i*.72))
  const d=h.map((_,i)=>Math.cos(i*1.1))
  const eps=2e-9
  m.linearize(p,h)
  const k=m.hessian.mul(d),s=inner(m.residual,d)
  const a=m.linearize(p,h.map((x,i)=>x+eps*d[i])),r=m.residual.slice()
  const b=m.linearize(p,h.map((x,i)=>x-eps*d[i]))
  const diff=r.map((x,i)=>(x-m.residual[i])/(2*eps)-k[i])
  check('力 · 方向导数',relative((a-b)/(2*eps),s),1e-7)
  check('切线 · 方向导数',length2(diff)/length2(k),1e-7)
  assert.ok(inner(d,k)>0)
  const sol=m.solve(p)
  check('定容量槽的总力',Math.abs(sol.pressure*mesh.L*mesh.D+sol.contact),1e-13,'N')
  check('定容量槽的平均液位',Math.abs(sol.mean),1e-13,'m')
  check('牛顿能量回升',Math.max(0,...sol.path.slice(1).map((v,i)=>v-sol.path[i])),1e-17,'J')
  const z=m.y.slice(),offset=plateMean(p,mesh.L,mesh.D)
  const bath=m.solve({...p,bath:true})
  check('外接水浴平移差',Math.max(...z.map((x,i)=>Math.abs(x+offset-m.y[i]))),1e-10,'m')
  check('外接水浴平均液位',Math.abs(bath.mean-offset),1e-13,'m')
  for(const v of [{g:0},{delta:-1},{angles:[40,90,40,90]},{sigma:NaN},{angles:[0,90,90,90]}]){
   assert.throws(()=>m.solve({...p,...v} as WetLoad),RangeError)
  }
  return {sol,bath,offset}
 })
 experiment(7,'单端壁 · 全曲率解析极限与互补润湿角',check=>{
  const w=capillaryWater(20)
  const p:WetLoad={...w,angles:[14,90,90,90],bath:true}
  const exact=farFieldRise(w,14),rows=[]
  for(const nx of [45,90,180,360]){
   const m=new Meniscus({nx,nz:1,L:.036,D:.0015})
   const s=m.solve(p)
   const h=m.y[0]
   rows.push({nx,um:1e6*Math.abs(h-exact),force:s.force})
  }
  check('细网格壁高差',rows.at(-1)!.um,1,'μm')
  check('末次加密误差比',rows[3].um/rows[2].um,.32)
  const m=new Meniscus({nx:36,nz:12,L:.036,D:.012})
  m.solve({...p,bath:false,angles:[55,55,55,55]})
  const h=m.y.slice()
  assert.ok(h[0]>h[m.id(0,6)]&&h[m.id(0,6)]>0&&h[m.id(18,6)]<0)
  m.solve({...p,bath:false,angles:[125,125,125,125]})
  check('互补角高度和',Math.max(...h.map((v,i)=>Math.abs(v+m.y[i]))),2e-10,'m')
  m.solve({...p,bath:false,angles:[90,90,90,90]})
  check('中性四壁静水',Math.max(...m.y.map(Math.abs)),1e-10,'m')
  return {exact,rows}
 })
 experiment(7,'异质平行板 · 图读数据回归与平均高度合力解',check=>{
  const values=comparePlates()
  assert.equal(values.rows.length,5)
  assert.equal(values.within.n,4)
  assert.equal(capillaryData.calibration_points,0)
  const series=[32,64,128,180,360].flatMap(n=>comparePlates(14,110,n).rows)
  check('合力解最大差',Math.max(...series.map(r=>Math.abs(r.numerical_um))),1e-6,'μm')
  check('最慢牛顿迭代',Math.max(...series.map(r=>r.iterations)),12,'步')
  const measuredBias=values.rows.filter(r=>r.error_mm>0).length
  check('外部偏差记录遗漏',Math.abs(measuredBias-5),0,'项')
  return {note:'仅检验平均力平衡和偏差记录，五点均高估，未给出实物通过判定。',values}
 })
 experiment(7,'定容量槽 · 交叉载荷、极限工况与重放',check=>{
  let residual=0,low=Infinity,high=-Infinity,dv=0
  const recipe=[]
  for(const p of [{left:12,right:168,height:8},{walls:1,angle:49,height:14},{walls:1,angle:131,height:8}] as Values[]){
   const l=new Lab(wetting,{...p,mesh:0,amplitude:1,frequency:.25,temperature:15,g:8})
   for(let i=0;i<120;i++){
    if(i===51)l.act('g',14)
    if(i===54)l.act('g',8)
    l.step()
    const v=l.read()
    residual=Math.max(residual,v.convergence)
    low=Math.min(low,v.low);high=Math.max(high,v.top)
    dv=Math.max(dv,Math.abs(v.volume-.432*p.height))
   }
   recipe.push(l.recipe())
   const r=Lab.restore(wetting,l.recipe())
   assert.deepEqual(l.frame().field,r.frame().field)
  }
  check('力残差',residual,.001,'nN')
  check('液量变化',dv,1e-10,'mL')
  check('液面越界',Math.max(0,-low,high-23),0,'mm')
  return {recipe,low,high,residual}
 })
}

// Independent ray test on the actual, oriented surface triangles.
// Signed intersections accumulate layer lengths, including isolated air.
function intersections(net:MeniscusSurface){
 const {xyz:p,indices:id}=net
 const v=(k:number):V=>[p[3*id[k]],p[3*id[k]+1],p[3*id[k]+2]]
 const faces:{a:V;e:V;f:V}[]=[]
 for(let i=0;i<net.length;i+=3){
  const a=v(i),e=sub(v(i+1),a),f=sub(v(i+2),a)
  faces.push({a,e,f})
 }
 return (origin:V,ray:V)=>{
  const d=unit(ray)
  let length=0,hits=0
  for(const {a,e,f} of faces){
   const b=cross(d,f),det=dot(e,b)
   if(Math.abs(det)<1e-20)continue
   const v=sub(origin,a),u=dot(v,b)/det
   if(u<0||u>1)continue
   const q=cross(v,e),w=dot(q,d)/det
   if(w<0||u+w>1)continue
   const t=dot(q,f)/det
   if(t>1e-12){length-=Math.sign(det)*t;hits++}
  }
  return {length,hits}
 }
}

export function testMeniscusMesh(){
 experiment(9,'弯月面 · 三角网格、开口面积、极限剖面与 VTK',check=>{
  let dv=0,dA=0,dH=0,contacts=0,open=0,normal=0,excess=0
  for(const [,p] of conditions.wetting){
   const l=new Lab(wetting,p),grid=l.rig.grid!,f=l.frame().field!,spec=grid.liquid!,s=l.read()
   const {nx,nz}=spec.capillary!
   const text=gridVtk(grid,f,0)
   assert.ok(text.includes('CELLS '+nx*nz*4+' '+nx*nz*16+'\n'))
   assert.throws(()=>validField({...grid,faces:[]},f))
   const n=new MeniscusSurface(spec);n.update(f.x)
   const w=wetGeometry(n),patch=new WettedPatch()
   patch.update(n,0)
   dA=Math.max(dA,Math.abs(patch.total*1e6-2640),Math.abs(w.wall[2]*1e6-432),Math.abs(w.free*1e6-s.area))
   if(!s.range)dA=Math.max(dA,Math.abs(patch.area*1e6-1392))
   patch.update(n,4)
   assert.equal(patch.total,0);assert.equal(patch.area,0)
   const topo=new Map<number,number>()
   for(let i=0;i<n.length;i+=3){
    for(let j=0;j<3;j++){
     const a=n.indices[i+j],b=n.indices[i+(j+1)%3]
     const k=Math.min(a,b)*n.vertices+Math.max(a,b)
     topo.set(k,(topo.get(k)??0)+Math.sign(a-b))
    }
   }
   for(const a of topo.values())open+=Number(a!==0)
   for(let i=0;i<n.drawVertices;i++)normal=Math.max(normal,Math.abs(Math.hypot(n.normals[3*i],n.normals[3*i+1],n.normals[3*i+2])-1))
   dv=Math.max(dv,Math.abs(w.volume-s.volume*1e-6)*1e12)
   excess=Math.max(excess,w.outside)
   const snap=captureWater(n,'meniscus','FEM')
   for(const z of [0,.002325,.006,.01053,.012]){
    const a=sectionOfWater(snap,z)
    for(let i=0;i<=96;i++){
     const x=spec.size[0]*i/96,q=probeColumn(a,x)
     if(q.gap!==0||q.layers.length!==1||!q.closed)contacts++
     dH=Math.max(dH,Math.abs(n.height(x,z)-q.depth))
    }
    assert.equal(sectionCsv([a],0,.01234,.0001).trim().split('\n').length,363)
   }
  }
  check('闭合网格水量绝对差',dv,.4,'nL')
  check('三角面积最大差',dA,.001,'mm²')
  check('非流形有向边余额',open,0,'条')
  check('剖面漏水或离底',contacts,0,'列')
  check('剖面与液面插值高度差',dH,1e-8,'m')
  check('边界超出',excess,2e-9,'m')
  check('单位法线偏差',normal,2e-6)
 })
 experiment(9,'弯月面 · 斜穿光线与有向三角网格独立对照',check=>{
  let worst=0,hits=0,n=0,multiple=0,sum=0
  for(const p of [{left:14,right:110},{walls:1,angle:49},{walls:1,angle:131}] as Values[]){
   const l=new Lab(wetting,{...p,mesh:0}),net=new MeniscusSurface(l.rig.grid!.liquid!)
   net.update(l.frame().field!.x)
   const trace=intersections(net)
   const path=new MeniscusPath(net);path.load(net)
   const {rays,count}=waterPacket(path)
   const v=(i:number)=>Array.from(rays.subarray(4*i,4*i+3)) as V
   for(let i=count/2;i<count;i+=7){
    const origin=v(i),direction=v(i+count)
    const ref=trace(origin,direction)
    const delta=Math.abs(path.path(origin,direction)-ref.length)
    worst=Math.max(worst,delta);sum+=delta*delta;n++
    hits+=ref.hits;multiple+=Number(ref.hits>=3)
   }
  }
  assert.ok(multiple>0)
  check('穿水长度最大误差',worst*1e6,.5,'μm')
  check('均方根误差',Math.sqrt(sum/n)*1e6,.05,'μm')
  return {n,hits,multiple}
 })
}
