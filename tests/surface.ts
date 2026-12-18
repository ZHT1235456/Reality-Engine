import {experiment,relative} from './harness.ts'
import {type V,zero,identity,norm,dot,sub,plus,scale} from '../src/math/linear.ts'
import {roots01} from '../src/math/roots.ts'
import {type Skin} from '../src/geometry/loft.ts'
import {sphere,box,plane,collider} from '../src/geometry/shapes.ts'
import {crossedFaces,findIntersection} from '../src/geometry/intersections.ts'
import {triangleTree,shareSurface} from '../src/geometry/triangle-tree.ts'
import {analyzeSkin} from '../src/exchange/topology.ts'
import {sphereTriangleTOI,convexBoundary,ballSurfaceTOI} from '../src/collision/surface-sweep.ts'
import {narrow} from '../src/collision/narrow.ts'
import {World} from '../src/dynamics/world.ts'
import {Lab} from '../src/experiments/lab.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {clearance} from '../src/experiments/clearance.ts'
import {flangeSkin} from '../src/models/flange.ts'

const patch:Skin={vertices:[[-1,0,-1],[1,0,-1],[1,0,1],[-1,0,1]],faces:[[0,2,1],[2,0,3]]}
const sheet={...collider(box(2,1e-8,2)),refinement:patch}
const single:Skin={vertices:[[0,0,0],[1,0,0],[0,0,1]],faces:[[0,2,1]]}
export function testSurface(){
 experiment(9,'封闭壳 · 交叉、共面、顶点扇区与空腔',check=>{
  const adjacent=(p:V,q:V)=>crossedFaces({vertices:[...single.vertices,p,q],faces:[[0,1,2],[0,3,4]]},0,1)
  check('共享一点但分离',+adjacent([-.2,0,0],[.1,.1,-.1]),0)
  check('共享一点且切入',+!adjacent([.3,1,.3],[.2,-1,.2]),0)
  check('共面部分重叠',+!adjacent([-.2,0,.3],[1,0,.2]),0)
  const b=convexBoundary(box(1,1,1))
  const pair=(d:V,k:number):Skin=>({vertices:[...b.vertices,...b.vertices.map(v=>plus(d,v,k))],faces:[...b.faces,...b.faces.map(f=>f.map(i=>i+8))]})
  const pinch=analyzeSkin(pair([1,1,1],1))
  const cross=analyzeSkin(pair([.9,.1,.1],1))
  const inside=analyzeSkin(pair([.1,.1,.1],.4))
  const separate=analyzeSkin(pair([1.05,.2,.2],1))
  check('针点连接被赋质量',+(!!pinch.properties||!pinch.report.nonmanifold),0)
  check('交叠实体被赋质量',+(!!cross.properties||!cross.report.crossing),0)
  check('同向内壳翻转后的体积',Math.abs((inside.properties?.mass??0)-(1-.4**3)),1e-12,'m³')
  check('独立两块体积',Math.abs((separate.properties?.mass??0)-2),1e-12,'m³')
  check('面比较耗尽未报告',+!findIntersection(b,1).over,0)
  const near={vertices:[...patch.vertices,[0,1e-28,0] as V],faces:[[0,2,1],[0,2,4]]}
  check('极近非共面误判',+crossedFaces(near,0,1),0)
  return {pinch:pinch.warning,cross:cross.warning}
 })
 experiment(9,'三角树 · 范围与半空间裁剪不漏面',check=>{
  const mesh=shareSurface(flangeSkin(2)),tree=triangleTree(mesh)
  check('索引未共享',+(tree!==triangleTree(mesh)||!Object.isFrozen(mesh.vertices[0])),0)
  let miss=0,tested=0
  for(let i=0;i<27;i++){
   const p:V=[.044*Math.sin(i),.001*i,.046*Math.cos(i)],a:V=[1,2*Math.cos(i),Math.sin(i)],d=.002+.00027*i
   const overlap=new Set<number>(),below=new Set<number>()
   tree.query(sub(p,[d,d,d]),plus(p,[d,d,d],1),j=>{overlap.add(j)})
   tree.below(a,d,j=>{below.add(j)})
   for(let j=0;j<mesh.faces.length;j++){
    const f=mesh.faces[j],v=mesh.vertices
    if(f.some(k=>dot(v[k],a)<=d)&&!below.has(j))miss++
    let inside=true
    for(let m=0;m<3;m++)if(f.every(k=>v[k][m]>p[m]+d)||f.every(k=>v[k][m]<p[m]-d))inside=false
    if(inside!==overlap.has(j))miss++
    tested++
   }
  }
  check('与逐面穷举不一致',miss,0)
  return {tested,nodes:tree.nodes}
 })
 experiment(9,'连续检测 · 四次根和面、边、顶点的加速掠碰',check=>{
  let worst=0,rootError=0,miss=0,early=0,count=0
  for(const exact of [[0,.21,.73,1],[.01,.33,.34,.35],[.125,.25,.5,.875],[.27,.63,.97]]){
   let c=[1]
   for(const x of exact)c=[0,...c].map((y,i)=>y-x*(c[i]??0))
   const roots=roots01(c)
   miss+=Math.abs(roots.length-exact.length)
   for(const r of exact)rootError=Math.max(rootError,Math.min(...roots.map(v=>Math.abs(r-v))))
  }
  const cases:[V,number][]=[[[.1,.05,.1],.05],[[.3,.03,-.04],.05],[[-.03,.12,-.04],.13],[[.16,-.05,.68],.05]]
  for(const [hit,r] of cases)for(const s of [.035,.24,3,19,130,2000]){
   for(const gf of [0,.016,.74]){
    const t=.17/s,v:V=[0,-Math.sign(hit[1])*s,0],a=scale(v,gf/t)
    const from=plus(plus(hit,v,-t),a,.5*t*t),launch=plus(v,a,-t)
    const run=(factor:number)=>sphereTriangleTOI(single,from,launch,a,r,t*factor)
    if(Number.isFinite(run(.999999)))early++
    const found=run(1.43)
    if(!Number.isFinite(found))miss++
    else worst=Math.max(worst,relative(found,t))
    count++
   }
  }
  check('多项式根误差',rootError,2e-10)
  check('相对接触时间误差',worst,1e-9)
  check('漏检或根数错误',miss,0)
  check('提前触发',early,0)
  check('无接近速度的相切误报',+Number.isFinite(sphereTriangleTOI(single,[-1,.1,0],[2,0,0],zero(),.1,1)),0)
  return {count}
 })
 experiment(9,'旋转曲面与偏心测球 · 运动学扫掠',check=>{
  let phase=0,early=0
  for(const w of [.2,8,260,2400])for(const offset of [true,false]){
   const world=new World({gravity:zero()})
   const r=.07
   world.add({id:'ball',mass:1,colliders:[collider(sphere(r),offset?[.6,0,0]:zero())],p:offset?[0,.4,0]:[.6,.25,0],w:offset?[0,0,-w]:zero(),inertia:[1,0,0,0,1,0,0,0,1]})
   world.add({id:'mesh',mass:1,colliders:[sheet],inertia:[1,0,0,0,1,0,0,0,1],w:offset?zero():[0,0,w]})
   const [a,b]=world.broad.proxies(world.bodies)
   const theta=offset?Math.asin((.4-r)/.6):Math.atan2(.25,.6)-Math.asin(r/.65)
   phase=Math.max(phase,Math.abs(w*ballSurfaceTOI(a,b,zero(),.96/w)-theta))
   if(Number.isFinite(ballSurfaceTOI(a,b,zero(),.999*theta/w)))early++
  }
  check('相角差',phase,1e-8,'rad')
  check('根前误触',early,0)
 })
 experiment(9,'表面滑行与网格地面 · 消除内边伪接触',check=>{
  let extra=0,tilt=0
  for(let i=-60;i<=60;i++){
   const center:V=[.2+i*1e-5,.02,.2]
   const hits=narrow({...collider(sphere(.02)),p:center,q:identity()},{...sheet,p:zero(),q:identity()},.001)
   extra+=Math.abs(hits.length-1)
   for(const h of hits)tilt=Math.max(tilt,norm(sub(h.n,[0,-1,0])))
  }
  check('多点或缺点',extra,0)
  check('法向偏差',tilt,1e-10)
  const w=new World({gravity:zero()}),surface={friction:0,staticFriction:0,restitution:1}
  w.add({id:'plate',mass:0,colliders:[sheet],surface})
  const b=w.add({id:'ball',mass:1,shape:sphere(.02),p:[-.7,.02,0],v:[1,0,0],surface})
  for(let i=0;i<120;i++)w.step(1/100)
  check('匀速滑过内边速度变化',norm(sub(b.v,[1,0,0])),1e-10,'m/s')
  const convergence=[]
  for(const iterations of [4,8,12,18,24,30,36,42]){
  const g=new World({gravity:zero(),sweepPlanes:true,iterations})
  g.add({id:'floor',shape:plane(),mass:0,surface})
  const x=g.add({id:'skin',colliders:[{...collider(box(1,.4,1)),refinement:convexBoundary(box(1,.1,1))}],mass:1,
    inertia:[1,0,0,0,1,0,0,0,1],p:[0,1.05,0],v:[0,-180,0],surface})
  g.step(.01)
  check('外包面与导入表面分离时的接触时间',Math.abs((g.events[0]?.time??0)-1/180),1e-10,'s')
  convergence.push({iterations,error:Math.abs(x.v[1]-180),spin:norm(x.w),energy:g.diagnostics().total/(.5*180**2)-1})
  }
  const fine=convergence.at(-1)!
  check('弹性碰后速度',fine.error,1e-7,'m/s')
  check('收敛后角速度',fine.spin,1e-8,'rad/s')
  check('24 到 42 轮速度残差比',fine.error/Math.max(1e-30,convergence[4].error),1e-3)
  return {convergence}
 })
 experiment(9,'F-116 · 键槽、孔隙、台阶与持续支撑',check=>{
  const results=[]
  for(const [i,[name,p]] of conditions.clearance.entries()){
   const lab=new Lab(clearance,p)
   let gain=0
   const initial=lab.w.diagnostics().total
   for(let j=0;j<312;j++){
    lab.step()
    gain=Math.max(gain,lab.w.diagnostics().total/initial-1)
   }
   const {height,speed,first,incidence,forceTime,impacts,points,depth,splits}=lab.read()
   const free=[1,3,5].includes(i)
   check(name+' · 通行分类',+((impacts===0)!==free),0)
   check(name+' · 产生额外机械能',gain,1e-6)
   check(name+' · 峰值穿透',depth,25,'μm')
   if([1,2,3,4,5,6,8].includes(i))check(name+' · 末速',speed,1e-6,'m/s')
   if(free)check(name+' · 实验地面稳定高度',Math.abs(height-lab.p.radius),1e-4,'mm')
   if(i===2)check('外包对照首碰时差',Math.abs(first-1e3*Math.sqrt(.056/9.81)),1e-5,'ms')
   if(i===6)check('沉孔台阶高度与光滑圆孔解偏差',Math.abs(height-(54+Math.sqrt(16-3.2**2))),.025,'mm')
   results.push({name,height,speed,first,incidence,forceTime,impacts,points,depth,splits})
  }
  return {results}
 })
 experiment(9,'F-116 · 平面、薄壁和凸包高速弹性法向反弹',check=>{
  let worst=0,penetration=0,rebound=0,n=0
  for(const v of [1,25,100,250])for(const hz of [120,480])for(const mesh of [0,1,2])for(const proxy of [0,1]){
   const l=new Lab(clearance,{offsetX:30,speed:v,g:0,e:1,mu:0,radius:1,mesh,proxy},hz)
   const t=(.028+(proxy?0:.018))/v
   while(l.w.time<=t+.001&&!l.w.events.length)l.step()
   const event=l.w.events[0]
   if(!event)throw Error('漏检 '+v+' / '+hz+' / '+mesh+' / '+proxy)
   const b=l.w.get('probe')
   // A 26-direction envelope slopes down outside the hub.
   if(!proxy)worst=Math.max(worst,Math.abs(event.time-t))
   penetration=Math.max(penetration,l.w.stats.maxDepth)
   rebound=Math.max(rebound,Math.abs(norm(b.v)/v-1))
   n++
  }
  check('三角面首碰时间差',worst,2e-9,'s')
  check('最大穿透',penetration,2e-9,'m')
  check('速率相对误差',rebound,1e-9)
  return {n}
 })
}
