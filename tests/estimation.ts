import {readFileSync} from 'node:fs'
import {TimelineEKF,type Update,transition,nState} from '../src/sensors/ekf.ts'
import {angleError} from '../src/control/course.ts'
import {bicycle,lqr,PID} from '../src/control/feedback.ts'
import {Random} from '../src/sensors/sample.ts'
import {type Vec} from '../src/math/sparse.ts'
import {experiment} from './harness.ts'
const diff=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.hypot(...Array.from(a,(v,i)=>v-b[i]))
function minPivot(P:Vec){
 const p=P.slice(),n=nState
 let d=Infinity
 for(let j=0;j<n;j++){
  d=Math.min(d,p[j*(n+1)])
  if(d<=0)break
  for(let i=j+1;i<n;i++)for(let k=j+1;k<n;k++)p[i*n+k]-=p[i*n+j]*p[j*n+k]/p[j*n+j]
 }
 return d
}
export function testEstimation(){
 experiment(8,'离散 LQR · 矩阵指数与广义舒尔分解独立复算',check=>{
  const ref=JSON.parse(readFileSync('data/bicycle.json','utf8')) as {scipy:string;cases:{speed:number;dt:number;fraction:number;matrix:number[];gain:number[];P:number[];spectralRadius:number}[]}
  let matrix=0,gain=0,P=0,rho=0
  for(const r of ref.cases){
   const v=bicycle(r.speed,r.dt,.62,r.fraction)
   const a=lqr(v)
   const d=[0,1,2].flatMap(i=>[...v.A.slice(3*i,3*i+3),v.B[i]])
   matrix=Math.max(matrix,diff(d,r.matrix))
   gain=Math.max(gain,diff(a.K,r.gain))
   P=Math.max(P,diff(a.P,r.P)/Math.hypot(...r.P))
   rho=Math.max(rho,r.spectralRadius)
  }
  check('离散化与 SciPy expm 最大差',matrix,1e-12)
  check('反馈增益与 SciPy DARE 最大差',gain,2e-8)
  check('值函数矩阵相对差',P,2e-8)
  check('闭环最大谱半径',rho,.9999)
  return {n:ref.cases.length,scipy:ref.scipy}
 })
 experiment(8,'饱和 PID · 积分反算与一阶对象追踪',check=>{
  const a=new PID(2.2,6,.09,.022,.12),dt=.002
  let x=0,peak=0,unwound=-1
  for(let j=0;j<5000;j++){
   const target=j<2000?4:.36,u=a.update(dt,target,x,0,1)
   peak=Math.max(peak,Math.abs(a.I))
   if(j>=2000&&u<1&&unwound<0)unwound=j-2000
   x=u+(x-u)*Math.exp(-dt/.2)
  }
  check('脱离饱和',unwound<0?Infinity:unwound*dt,.05,'s')
  check('最终稳态偏差',Math.abs(x-.36),1e-4)
  check('积分器有界',peak,8)
 })
 experiment(8,'平面惯导 · 8 维状态转移与解析雅可比',check=>{
  const rng=new Random(900),step=1e-5
  let e=0
  for(let k=0;k<100;k++){
   const x=Float64Array.from({length:8},()=>rng.gaussian())
   const u={ax:rng.gaussian()*8,az:rng.gaussian()*7,omega:rng.gaussian()},h=.05*rng.uniform()
   const F=transition(x.slice(),u,h)
   for(let j=0;j<nState;j++){
    const p=x.slice(),m=x.slice()
    p[j]+=step;m[j]-=step
    transition(p,u,h);transition(m,u,h)
    for(let i=0;i<nState;i++){
     const slope=(i===2?angleError(p[i]-m[i]):p[i]-m[i])/(2*step)
     e=Math.max(e,Math.abs(slope-F[i*nState+j]))
    }
   }
  }
  check('中心差分最大绝对差',e,3e-9)
 })
 experiment(8,'异步 EKF · 迟到重算、离群拒绝、过期处理与正定性',check=>{
  const filter=new TimelineEKF(),direct=new TimelineEKF()
  const rng=new Random(952),queue:{k:number;m:Update}[]=[]
  let sampleCount=0
  let v=0,p=0,worst=Infinity,asym=0
  // Test inputs are integrated independently at known zero heading.
  for(let k=0;k<2400;k++){
   const t=k/120,packets:Update[]=[]
   if(k<2280){
    const a=.62*Math.cos(t)
    packets.push({type:'imu',time:t,data:[.003,.035+a,.02],sigma:[]})
    if(k%6===0)packets.push({type:'compass',time:t,data:[rng.gaussian()*.006],sigma:[.006]})
    if(k%3===0)packets.push({type:'wheel',time:t,data:[v+.02*rng.gaussian()],sigma:[.04]})
    if(k%12===0)packets.push({type:'gps',time:t,data:[p+.01*rng.gaussian()+(k===1200?50:0),0,v,0],sigma:[.03,.03,.018,.018]})
    if(k>60&&k%12===0)sampleCount++
    p+=(v+.5*a/120)/120;v+=a/120
   }
   direct.update(t,packets)
   queue.push(...packets.map(m=>({k:k+Math.floor(1+({gps:46,imu:1,wheel:4,compass:12}[m.type])*rng.uniform()),m})))
   const arrived=queue.filter(e=>e.k===k).map(q=>q.m)
   for(let j=queue.length-1;j>=0;j--)if(queue[j].k===k)queue.splice(j,1)
   const s=filter.update(t,arrived)
   const P=s.P
   worst=Math.min(worst,minPivot(P))
   for(let i=0;i<nState;i++)for(let j=0;j<i;j++)asym=Math.max(asym,Math.abs(P[i*nState+j]-P[j*nState+i]))
  }
  const a=direct.state,b=filter.state
  check('乱序下状态差',diff(a.x,b.x),1e-10)
  check('乱序下协方差差',diff(a.P,b.P),1e-10)
  check('最小 LDL 主元为正',Number(!(worst>0)),0)
  check('协方差对称性',asym,1e-15)
  check('必须检测异常观测',Number(b.rejected===0),0)
  check('重算与有限窗口',Number(filter.rewound<60||filter.stored>220),0)
  filter.update(20,[{time:0,type:'compass',data:[1],sigma:[.03]}])
  check('拒绝过期数据',Math.abs(filter.stale-1),0)
  return {rejected:b.rejected,accepted:b.accepted,worst,rewound:filter.rewound,sampleCount}
 })
}
