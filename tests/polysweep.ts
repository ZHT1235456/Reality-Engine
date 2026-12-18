import {experiment} from './harness.ts'
import {World} from '../src/dynamics/world.ts'
import {type V,plus,norm,sub,diag,zero,expQ,Z} from '../src/math/linear.ts'
import {box,vertices,collider,worldShape,bounds} from '../src/geometry/shapes.ts'
import {envelope} from '../src/geometry/envelope.ts'
import {polytopeTOI,predictDrift} from '../src/collision/polytope-sweep.ts'
import {sat} from '../src/collision/narrow.ts'
import {firstTOI} from '../src/collision/ccd.ts'
import {sweptBounds,spinDerivativeBound} from '../src/collision/swept-pairs.ts'

export function testPolySweep(){
 experiment(1,'接触流形 · 三角化凸面覆盖顶点和共面分片',check=>{
  const w=new World({gravity:zero()})
  const s=envelope(vertices(box(.26,.15,.14)))
  const part=w.add({id:'moving',mass:1,shape:s,inertia:diag(.1)})
  const wall=w.add({id:'wall',mass:0,shape:envelope(vertices(box(4,.2,4))),p:[0,-.1,0]})
  let misses=0,diff=0
  const ref=worldShape(wall,wall.colliders[0])
  for(let i=0;i<64;i++){
   part.q=expQ([Math.sin(i)*1.08,.05*i,Math.sin(i*2.17)])
   part.p=[Math.cos(i),0,Math.sin(i*1.92)]
   part.p[1]=-bounds(worldShape(part,part.colliders[0])).lo[1]-5e-6
   const a=worldShape(part,part.colliders[0]),hits=sat(a,ref,.0004)
   if(!hits.length)misses++
   else diff=Math.max(diff,Math.abs(5e-6-Math.max(...hits.map(h=>h.depth))))
   if(!i)check('共面接触点不足',Math.abs(4-hits.length),0)
  }
  check('未覆盖顶点',misses,0)
  check('最深支撑点的误差',diff,2e-9,'m')
 })
 experiment(1,'连续碰撞 · 任意朝向凸壳穿越 1.2 mm 薄壁与偏心转动',check=>{
  const dt=.012
  let cases=0,maxt=0,maxDepth=0,maxv=0,miss=0
  const thickness=.0012
  for(const angle of [-.83,-.195,.22,1.01])for(const v of [37,165,320])for(const g of [0,9.81,-27]){
   const w=new World({gravity:[g,0,0],sweepHulls:true,iterations:28})
   const hull=envelope(vertices(box(.021,.018,.013)))
   const offset:V=[.002,.01,-.012]
   const u=expQ(Z,angle),a=w.add({id:'a',mass:.3,p:[-.34,0,0],v:[v,0,0],q:u,inertia:diag(.001),colliders:[collider(hull,offset)]})
   w.add({id:'b',shape:box(thickness,3,3),mass:0})
   const distance=-thickness/2-bounds(worldShape(a,a.colliders[0])).hi[0]
   const reference=2*distance/(v+Math.sqrt(v*v+2*g*distance))
   w.step(dt)
   const e=w.events[0]
   if(!e)miss++
   else{
    maxt=Math.max(maxt,Math.abs(reference-e.time))
    maxDepth=Math.max(maxDepth,Math.abs(e.depth))
    maxv=Math.max(maxv,Math.abs(e.before+v+g*reference))
   }
   cases++
  }
  check('漏检',miss,0)
  check('撞击时刻误差',maxt,1e-9,'s')
  check('首接触间隙绝对值',maxDepth,1e-8,'m')
  check('碰前法向速度误差',maxv,2e-7,'m/s')
  const w=new World({gravity:zero()})
  const L=.45,d=.03,r=.24,omega=45
  const b=w.add({id:'arm',mass:1,inertia:diag(.02),w:[0,0,omega],colliders:[
    collider(envelope(vertices(box(.10,d,.07))),[L-.05,0,0])]})
  w.add({id:'edge',mass:0,shape:box(4,.001,4),p:[0,r+.0005,0]})
  const s=w.broad.proxies(w.bodies)
  const obs=polytopeTOI(s[0],s[1],zero(),zero(),.025,.002)
  const exact=(Math.asin(r/Math.hypot(L,d*.5))-Math.atan2(.5*d,L))/omega
  check('偏心转臂首次扫碰时间',Math.abs(obs-exact),2e-9,'s')
  const before=b.state()
  const optimized=firstTOI(s,new Map(),.025,new Set(),1e-4,.002,false,undefined,false,undefined,true,true)
  check('包围盒剔除真实接触',Math.abs(optimized-obs),0,'s')
  check('预测改写实物状态',+(JSON.stringify(before)!==JSON.stringify(b.state())),0)
  return {cases,thickness,maxt,maxDepth,maxv,arm:{obs,exact}}
 })
 experiment(1,'连续碰撞 · 偏心支撑函数对独立顶点与移动薄壁二分求根',check=>{
  const h=.019
  let seed=731
  const rnd=()=>{seed=(1664525*seed+1013904223)>>>0;return (seed/2**31)-1}
  const v3=(r:number):V=>[r*rnd(),r*rnd(),r*rnd()]
  const hull=envelope(vertices(box(.091,.17,.052)))
  let missed=0,late=0,early=0,contacts=0,ghost=0,total=0
  for(let k=0;k<240;k++){
   const sim=new World({gravity:zero()})
   const u=sim.add({id:'moving',mass:1.5,p:[-.36,.11,.08],v:[20+12*rnd(),rnd(),rnd()],
    w:v3(46),q:expQ(v3(2.6)),inertia:diag(.04,.048,.061),colliders:[collider(hull,v3(.088),'cantilever',expQ(v3(2)))]})
   const c=sim.add({id:'wall',mass:8,p:[.0006,0,0],v:[2*rnd(),-.2,0],shape:box(.0012,3,3)})
   u.torque=v3(22)
   const a=v3(70),b=v3(23)
   const [a0]=sim.broad.proxies([u]),[b0]=sim.broad.proxies([c])
   const t=polytopeTOI(a0,b0,a,b,h,0)
   // The infinite slab's leading plane spans every possible witness.
   // This signed separation is independent of the query's supports and GJK.
   const gap=(s:number)=>{
    const p=predictDrift(a0,a,s),face=c.v[0]*s+.5*b[0]*s*s
    return face-bounds(p).hi[0]
   }
   let hit=Infinity
   for(let j=1;j<=96;j++)if(gap(h*j/96)<=0){
    let l=h*(j-1)/96,r=h*j/96
    for(let i=0;i<52;i++){
     const m=.5*(l+r)
     if(gap(m)>0)l=m
     else r=m
    }
    hit=r;break
   }
   if(Number.isFinite(hit)){
    contacts++
    if(!Number.isFinite(t))missed++
    else{late=Math.max(late,t-hit);early=Math.max(early,hit-t)}
   }else if(Number.isFinite(t))ghost++
   total++
  }
  check('测试覆盖薄壁撞击与分离',+(contacts<100||total-contacts<10),0)
  check('漏检',missed,0)
  check('空行程返回撞击',ghost,0)
  check('晚于二分参考',late,1e-12,'s')
  check('提前量',early,2e-8,'s')
  return {total,contacts,missed,late,early,ghost}
 })
 experiment(1,'连续碰撞 · 非球惯量、外力矩、局部安装角与自由漂移一致',check=>{
  let worst=0,escaped=0,paths=0
  const w=new World({gravity:zero()})
  const b=w.add({id:'rotor',mass:1,p:[.5,.24,.14],q:expQ([.3,.64,.85]),inertia:diag(.17,.1,.09),
   w:[-2,12,3],v:[-1.3,.03,-2],colliders:[collider(box(.7,.09,.12),[.1,-.2,.16],'wing',expQ([.1,-.8,.5]))]})
  const a:V=[-2,-9.8,7],h=.024
  for(const torque of [[.16,-.21,2],[-56,-11,3],[.1,27,154]] as V[]){
   b.torque=torque
   const original=b.state(),g=w.broad.proxies([b])[0]
   const enclosure=sweptBounds(g,a,h,2*h*spinDerivativeBound(b,h))
   for(let k=0;k<=128;k++){
    const t=h*k/128
    const next=predictDrift(g,a,t)
    b.kick(a,t*.5);b.drift(t)
    const realized=worldShape(b,b.colliders[0]),realBounds=bounds(realized)
    for(let i=0;i<3;i++)escaped=Math.max(escaped,enclosure.lo[i]-realBounds.lo[i],realBounds.hi[i]-enclosure.hi[i])
    const qerr=Math.hypot(...realized.q.map((x,j)=>x-next.q[j]))
    worst=Math.max(worst,norm(sub(next.p,realized.p)),qerr,norm(sub(plus(original.v,a,.5*t),b.v)))
    b.restore(original)
    paths++
   }
  }
  check('运动预测误差',worst,2e-13)
  check('漏包络',escaped,0,'m')
  return {paths}
 })
}
