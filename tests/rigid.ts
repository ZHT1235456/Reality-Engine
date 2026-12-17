import {experiment,relative,errorStats} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {drop,projectile,elastic,stack,rotor,wall,incline} from '../src/experiments/rigid.ts'
import {World} from '../src/dynamics/world.ts'
import {sphere,box,collider,plane,vertices,boxFaces,part,polyMass} from '../src/geometry/shapes.ts'
import {X,Y,Z,zero,norm,sub,dot,mv,rotate,qnorm,rotation,madd,transform,diag,principal,mm,transpose,type V} from '../src/math/linear.ts'
import {symplecticEuler,verlet,rk4,backwardEuler} from '../src/math/integrate.ts'

export function measureBounce(h:number,mass:number,e:number,g:number,r=.16,hz=240){
 const l=new Lab(drop,{h,mass,e,g,r},hz)
 const b=l.rig.primary
 let time=-1,pre=0,post=0,peak=0
 for(let i=0;i<30*hz;i++){
  l.step()
  const c=l.w.events.find(evt=>evt.impact)
  if(c){
   if(time>=0)break
   time=c.time;pre=Math.abs(c.before);post=c.after
  }
  if(time>=0){peak=Math.max(peak,b.p[1]-r);if(b.v[1]<=0)break}
 }
 const measured={time,pre,post,peak,e:post/pre}
 const analytic={time:Math.sqrt(2*h/g),pre:Math.sqrt(2*g*h),post:e*Math.sqrt(2*g*h),peak:h*e*e,e}
 const errors={time:relative(time,analytic.time),speed:relative(pre,analytic.pre),peak:e?relative(peak,analytic.peak):Math.abs(peak),e:e?relative(post/pre,e):Math.abs(post/pre)}
 return {h,mass,e,g,r,hz,measured,analytic,errors}
}
export function testRigid(){
 experiment(1,'多点支撑微间隙 · 排除虚假自由落体细分',check=>{
  const gaps=[1.1e-8,2e-8,1e-7,2e-6,8e-6]
  let splits=0,speed=0,unsupported=0,jump=0
  for(const gap of gaps){
   const w=new World({iterations:60})
   w.add({id:'floor',mass:0,shape:plane(),surface:{friction:0,staticFriction:0}})
   const r=.01
   const b=w.add({id:'base',mass:1,inertia:diag(.012),p:[0,.1,0],colliders:[
    ...[0,1,2].map(j=>collider(sphere(r),[.12*Math.cos(j*2*Math.PI/3),r-.1,.12*Math.sin(j*2*Math.PI/3)])),
    collider(sphere(r),[0,r-.1+gap,0],'raised')
   ]})
   for(let j=0;j<120;j++){
    w.step(1/120)
    splits+=w.stats.splits
    speed=Math.max(speed,norm(b.v));jump=Math.max(jump,Math.abs(b.p[1]-.1))
    for(const e of w.events)if(e.tagB==='raised')unsupported+=e.jn
   }
  }
  check('不重复细分',splits,0)
  check('抬起脚垫不产生冲量',unsupported,1e-9,'N·s')
  check('静止支座速度',speed,1e-9,'m/s')
  check('质心偏移',jump,1e-10,'m')
  return {gaps,splits,speed,jump,unsupported}
 })
 experiment(1,'线性代数、姿态与体积分',check=>{
  const q=qnorm([.3,.7,1.4,.8]),x:V=[.25,-.2,.8]
  check('四元数与旋转矩阵',norm(sub(mv(rotation(q),x),rotate(q,x))),1e-13)
  const A=transform(diag(1,3,8),q),e=principal(A)
  check('主轴重构残差',Math.max(...madd(A,mm(mm(e.vectors,diag(...e.values)),transpose(e.vectors)),-1).map(Math.abs)),1e-12)
  const s=box(1,2,3),p=polyMass({kind:'hull',vertices:vertices(s),faces:boxFaces},7),ref=part(s,42)
  check('多面体质量',Math.abs(p.mass-42),1e-12,'kg')
  check('惯性张量',Math.max(...madd(p.inertia,ref.inertia,-1).map(Math.abs)),1e-12,'kg·m²')
 })
 experiment(1,'自由落体与反弹参数扫描',check=>{
  const table=[measureBounce(2,1,.8,9.81),measureBounce(.25,.03,.4,1.62,.012),measureBounce(7,9,.9,3.71,.42),measureBounce(1,2,1,9.81),measureBounce(3,.2,0,12.3),measureBounce(.5,.1,.6,24,.04,480)]
  check('首次接触时刻最大相对误差',Math.max(...table.map(r=>r.errors.time)),.005)
  check('入射速率最大相对误差',Math.max(...table.map(r=>r.errors.speed)),.005)
  check('恢复系数最大误差',Math.max(...table.map(r=>r.errors.e)),.01)
  check('首次反弹净高度最大误差',Math.max(...table.map(r=>r.errors.peak)),.005)
  const l=new Lab(drop),h:number[]=[],v:number[]=[],refH:number[]=[],refV:number[]=[]
  for(let i=0;i<150;i++){
   l.step();const b=l.rig.primary,t=l.w.time
   h.push(2.16-b.p[1]);v.push(-b.v[1]);refH.push(9.81*t*t/2);refV.push(9.81*t)
  }
  const ds=errorStats(h,refH),vs=errorStats(v,refV)
  check('下降位移相对误差',ds.max/refH.at(-1)!,0.005);check('下降速度相对误差',vs.max/refV.at(-1)!,0.005)
  const lunar=new Lab(drop,{h:.5,mass:.12,g:1.62,e:.5})
  for(let i=0;i<720;i++)lunar.step()
  check('低重力多次反弹后残余间隙',Math.abs(lunar.read().clearance),1e-7,'m')
  return {table,displacement:ds,velocity:vs}
 })
 experiment(1,'三维抛体轨迹',check=>{
  const l=new Lab(projectile),b=l.rig.primary,p=b.p,v=b.v,d=[]
  for(let i=0;i<312;i++){
   l.step();const t=l.w.time
   d.push(norm(sub(b.p,[p[0]+v[0]*t,p[1]+v[1]*t-4.905*t*t,p[2]+v[2]*t])))
  }
  const stats=errorStats(d,d.map(()=>0))
  check('最大空间偏差 / 末端位移',stats.max/norm(sub(b.p,p)),.01)
  return stats
 })
 experiment(1,'双球完全弹性碰撞与守恒',check=>{
  const l=new Lab(elastic),initial=l.w.diagnostics()
  let collision=0
  for(let i=0;i<480;i++){l.step();collision+=l.w.events.filter(e=>e.impact).length}
  const end=l.w.diagnostics()
  check('碰撞次数偏差',Math.abs(collision-1),0)
  check('动量残差 / 初始各球动量模之和',norm(sub(end.linear,initial.linear))/(2+1.2),.001)
  check('动能相对误差',relative(end.kinetic,initial.kinetic),.01)
  check('反向速度误差',Math.abs(l.rig.primary.v[0]-(2-2*2*(2+.6)/3)),1e-12,'m/s')
  return {initial,end}
 })
 experiment(1,'八层堆叠稳定性',check=>{
  const rows=[]
  for(const gap of [0,5]){
   const l=new Lab(stack,{gap}),top=l.rig.primary
   let maxDepth=0,maxSpeed=0,drift=0,lo=Infinity,hi=-Infinity
   for(let i=0;i<1200;i++){
    l.step()
    if(i>=960){
     maxDepth=Math.max(maxDepth,l.w.stats.maxDepth);maxSpeed=Math.max(maxSpeed,...l.w.bodies.map(b=>norm(b.v)))
     drift=Math.max(drift,Math.hypot(top.p[0],top.p[2]))
     lo=Math.min(lo,top.p[1]);hi=Math.max(hi,top.p[1])
    }
   }
   const label='初始间隙 '+gap+' mm，末秒'
   check(label+'最大穿透',maxDepth*1000,.25,'mm')
   check(label+'最大速率',maxSpeed*1000,1,'mm/s')
   check(label+'顶层横向漂移',drift*1000,3,'mm')
   check(label+'顶层高度极差',(hi-lo)*1000,.1,'mm')
   rows.push({gap_mm:gap,maxDepth,maxSpeed,drift,lo,hi})
  }
  return {rows}
 })
 experiment(1,'薄壁扫掠、斜入射与边角近失',check=>{
  const table=[]
  for(const speed of [20,180,500,1200,2000])for(const width of [.2,1,5,20])for(const angle of [0,12,35,60]){
   const l=new Lab(wall,{speed,width,angle},60),a=angle*Math.PI/180
   for(let i=0;i<12&&l.read().toi<0;i++)l.step()
   const toi=l.read().toi/1000,ref=(2-(.09+width/2000)/Math.cos(a))/speed
   table.push({speed,width,angle,toi,ref,rel:relative(toi,ref)})
  }
  const l=new Lab(wall,{angle:0,speed:1000},60)
  l.rig.primary.p=[-2,1.58,.83];l.step()
  check('漏检次数',table.filter(x=>x.toi<0).length,0)
  check('最大 TOI 相对误差',Math.max(...table.map(x=>x.rel)),1e-5)
  check('圆角近失误报',l.w.events.length,0)
  return {table}
 })
 experiment(1,'无矩自由旋转与偏心冲量',check=>{
  const l=new Lab(rotor),s=l.w.diagnostics(),b=l.rig.primary
  let maxEnergy=0
  for(let i=0;i<4800;i++){l.step();maxEnergy=Math.max(maxEnergy,relative(b.energy(),s.kinetic))}
  check('角动量残差',norm(sub(l.w.diagnostics().angular,s.angular)),1e-11,'N·m·s')
  check('十秒最大动能漂移',maxEnergy,.002)
  const w=new World({gravity:zero()}),c=w.add({id:'ball',shape:sphere(.2),mass:2})
  c.impulse(Y,X)
  check('偏心冲量',norm(sub(c.L,Z)),1e-12,'N·m·s')
  return {maxEnergy,initial:s,end:l.w.diagnostics()}
 })
 experiment(1,'斜面静摩擦与动摩擦',check=>{
  const l=new Lab(incline,{angle:25,mu:.3}),s=new Lab(incline,{angle:10,mu:.5})
  const start=s.rig.primary.p
  for(let i=0;i<240;i++){l.step();s.step()}
  const a=25*Math.PI/180,ref=9.81*(Math.sin(a)-.3*Math.cos(a))
  const measured=dot(l.rig.primary.v,[Math.cos(a),-Math.sin(a),0])
  check('滑移速度相对误差',relative(measured,ref),.01)
  check('静止块位移',norm(sub(s.rig.primary.p,start)),.0005,'m')
  return {measured,ref}
 })
 experiment(1,'确定性重放与快照',check=>{
  const l=new Lab(drop)
  for(let i=0;i<500;i++){if(i===90)l.act('g',7.5);l.step()}
  const rerun=Lab.restore(drop,JSON.parse(JSON.stringify(l.recipe())))
  check('重演不同字段标记',Number(JSON.stringify(rerun.frame())!==JSON.stringify(l.frame())),0)
  const s=new Lab(stack,{count:4})
  for(let i=0;i<100;i++)s.step()
  const snapshot=s.w.save()
  for(let i=0;i<50;i++)s.step()
  const expected=JSON.stringify(s.w.save())
  s.w.restore(JSON.parse(JSON.stringify(snapshot)))
  for(let i=0;i<50;i++)s.step()
  check('状态恢复与连续运行差异标记',Number(expected!==JSON.stringify(s.w.save())),0)
 })
 experiment(1,'弹簧积分器与时间步收敛',check=>{
  const rows=[]
  for(const n of [40,80,160,320])for(const method of ['semi','verlet','rk4','implicit']){
   const h=1/n,f=(_:number,[x,v]:number[])=>[v,-16*x]
   let x=1,v=0
   const start=performance.now()
   for(let i=0;i<n;i++){
    if(method==='rk4'||method==='implicit')[x,v]=(method==='rk4'?rk4:backwardEuler)(f,i*h,[x,v],h)
    else{
     const r=method==='semi'?symplecticEuler([x],[v],h,[-16*x]):verlet([x],[v],h,([a])=>[-16*a])
     x=r[0][0];v=r[1][0]
    }
   }
   rows.push({method,n,x,v,error:Math.hypot(x-Math.cos(4),v/4+Math.sin(4)),drift:Math.abs(x*x+v*v/16-1),ms:performance.now()-start})
  }
  for(const [i,limit] of [.8,.3,.08,.8].entries())check(rows[i].method+' 误差比 Δt/2',rows[12+i].error/rows[8+i].error,limit)
  const stiff=backwardEuler((_,[x])=>[-1000*x],0,[1],.1)
  check('刚性衰减隐式解误差',Math.abs(stiff[0]-1/101),1e-11)
  return {rows}
 })
}
