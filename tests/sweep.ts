import {experiment} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {World} from '../src/dynamics/world.ts'
import {type V,add,plus,expQ,diag,mul,zero,norm,sub} from '../src/math/linear.ts'
import {box,collider,sphere,plane,bounds,worldShape} from '../src/geometry/shapes.ts'
import {firstTOI} from '../src/collision/ccd.ts'
import {sweptBounds,sweptCandidates} from '../src/collision/swept-pairs.ts'
import {pairSweep} from '../src/multibody/sweep.ts'
import {Connection} from '../src/multibody/joints.ts'

function make(seed:number){
 let state=seed
 const rand=()=>(state=(Math.imul(state,1103515245)+12345)>>>0)/2**32
 const v=(r:number):V=>[(2*rand()-1)*r,(2*rand()-1)*r,(2*rand()-1)*r]
 return {rand,v}
}
export function testSweep(){
 experiment(9,'关节快速迭代 · 角动量、加速度、冲击和约束状态逐步一致',check=>{
  const jobs:[string,number,Record<string,number>][]=[
   ['pendulum',180,{}],['gears',180,{}],['spring',180,{}],['double',180,{}],
   ['workcell',48,{}],['workcell',64,{drive:0,fixed:0,clearance:80}],
  ]
  const records=[]
  for(const [id,steps,p] of jobs){
   const ref=new Lab(getExperiment(id),p),next=new Lab(getExperiment(id),p)
   ref.w.options.fastJoints=false;next.w.options.fastJoints=true
   let errors=0,states=0,events=0
   for(let i=0;i<steps;i++){
    ref.step();next.step()
    for(const [j,a] of ref.w.bodies.entries()){
     const b=next.w.bodies[j]
     for(const key of ['p','q','v','L','w','a','alpha'] as const){
      if(a[key].some((x,k)=>!Object.is(x,b[key][k])))errors++
      states+=a[key].length
     }
    }
    if(JSON.stringify(ref.w.events)!==JSON.stringify(next.w.events))errors++
    if(JSON.stringify(ref.read())!==JSON.stringify(next.read()))errors++
    events+=ref.w.events.length
   }
   check(id+' '+steps+' 步不同状态数',errors,0)
   records.push({id,p,steps,states,events})
  }
  const w=new World({gravity:zero()}),b=w.add({id:'a',shape:box(.1,.2,.3),mass:1,v:[.1,.2,.3]}),c=w.add({id:'b',shape:sphere(.1),mass:2})
  const j=new Connection(b,c,{type:'fixed',anchor:[.1,.2,.3]});j.prepare(.01)
  const saved=b.v
  check('未进入快速路径',+!pairSweep([j],[],12),0)
  check('修改了持有的外部状态',norm(sub(saved,[.1,.2,.3])),0)
  check('替换定制约束',+pairSweep([j,{solve(){}}],[],12),0)
  return {records}
 })
 experiment(9,'扫掠外包 · 偏心旋转和步内折返的包围保证',check=>{
  const {v,rand}=make(5)
  let error=0,count=0
  for(let j=0;j<180;j++){
   const w=new World(),g=collider(j%3?box(.003,.06,.07):sphere(.03),v(.18),'',expQ(v(3)))
   const h=.001+.012*rand(),a=v(800)
   const b=w.add({id:'a',mass:1,p:v(2),v:v(6),w:v(150),q:expQ(v(4)),inertia:diag(1),colliders:[g]})
   const s=w.broad.proxies([b])[0],b0=sweptBounds(s,a,h)
   for(let i=0;i<=64;i++){
    const t=h*i/64
    const p=plus(plus(b.p,b.v,t),a,.5*t*t),q=mul(expQ(b.w,t),b.q)
    const b1=bounds(worldShape({p,q},g))
    for(let k=0;k<3;k++)error=Math.max(error,b0.lo[k]-b1.lo[k],b1.hi[k]-b0.hi[k])
    count++
   }
  }
  const w=new World(),o=w.add({id:'b',mass:1,p:[-1,0,0],shape:sphere(.1),v:[8,0,0]})
  const bound=sweptBounds(w.broad.proxies([o])[0],[-32,0,0],.5)
  check('中途速度反号被丢弃',Math.max(0,.1-bound.hi[0]),0)
  check('采样实面落到预测包围区外',error,0,'m')
  return {count}
 })
 experiment(9,'大场景扫掠排序 · 保持逐对穷举的首碰根与次序',check=>{
  const {v,rand}=make(127)
  let loss=0,order=0,hits=0,candidates=0,full=0,peak=0
  for(let trial=0;trial<40;trial++){
   const w=new World(),acc=new Map()
   const n=42+trial
   const h=.001+.011*rand()
   for(let i=0;i<n;i++){
    const p=add(v(2),[0,2.1,0])
    const shape=i%3===0?box(.09,.23,.3):sphere(.065+.085*rand())
    const b=w.add({id:'s'+i,mass:i%8?1:0,p,v:v(25),w:i%5?zero():v(45),inertia:diag(.01),colliders:[collider(shape,i%7?zero():v(.22))]})
    if(b.invMass)acc.set(b,v(180))
   }
   w.add({id:'floor',shape:plane(),mass:0,q:expQ([.02,0,-.02])})
   w.disablePair(w.bodies[1],w.bodies[4])
   const p=w.broad.proxies(w.bodies)
   const keys=sweptCandidates(p,acc,h,true)!
   for(let i=1;i<keys.length;i++)if(keys[i]<=keys[i-1])order++
   candidates+=keys.length;full+=p.length*(p.length-1)/2
   const run=(fast:boolean)=>firstTOI(p,acc,h,w.disabled,.0004,.06,true,undefined,true,undefined,fast)
   const a=run(false),b=run(true)
   if(a<h)hits++
   if(a!==b)loss++
   peak=Math.max(peak,Math.abs(a-b))
  }
  const w=new World()
  for(let i=0;i<70;i++)w.add({id:String(i),shape:sphere(1),mass:1})
  check('密集场景错误截断',+(sweptCandidates(w.broad.proxies(w.bodies),new Map(),.01,false,200)!==undefined),0)
  check('有效冲击样本不足',Math.max(0,12-hits),0)
  check('漏检或时间根不一致',loss,0)
  check('顺序颠倒或重复',order,0)
  check('候选对占比',candidates/full,.08)
  return {n:40,hits,candidates,full,peak}
 })
}
