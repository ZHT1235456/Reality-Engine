import {experiment} from './harness.ts'
import {vec} from '../src/math/sparse.ts'
import {Factor} from '../src/math/dense.ts'
import {Random} from '../src/sensors/sample.ts'
import {advanceAirframe,imuSequence} from '../reference/strapdown.ts'
import {type V,expQ,rotation,scale,add,sub,norm,unrotate,rotate,zero,unit,identity} from '../src/math/linear.ts'
import {differenceImu,injectImu,inertialMap,imuRest,correctInertial,estimateInitial,inertialSize as N,InertialFilter,inertialNoise,observeInertial,rightJacobian,type InertialPacket,type InertialFix} from '../src/sensors/inertial.ts'

const maxGap=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.max(...Array.from(a,(x,i)=>Math.abs(x-b[i])))
export function testInertial(){
 experiment(8,'ESKF · 旋转中点映射的 15 × 15 离散雅可比',check=>{
  const r=new Random(22526),v=(s=1):V=>[r.gaussian()*s,r.gaussian()*s,r.gaussian()*s]
  const eps=1e-5
  let worst=0,nullRate=0
  for(let i=0;i<85;i++){
   const x={p:v(3),v:v(3),q:expQ(v(2)),bg:v(.03),ba:v(.15)}
   const u={gyro:i===0?x.bg:v(6),accel:v(12)},g=v(10),h=.0002+.055*r.uniform()
   const {next,F}=inertialMap(x,u,g,h)
   for(let j=0;j<N;j++){
    const col=(sign:number)=>{
     const e=vec(N);e[j]=eps*sign
     return differenceImu(inertialMap(injectImu(x,e),u,g,h).next,next)
    }
    const a=col(1),b=col(-1)
    for(let k=0;k<N;k++)worst=Math.max(worst,Math.abs((a[k]-b[k])/(2*eps)-F[k*N+j]))
   }
   if(i===0)nullRate=maxGap(next.q,x.q)
  }
  check('状态转移中心差分绝对差',worst,3e-9)
  check('角速率为零',nullRate,2e-15)
  check('右雅可比极限',maxGap(rightJacobian(zero()),rotation(identity())),0)
 })
 experiment(8,'ESKF · 五类观测的雅可比、杆臂与创新拒绝',check=>{
  const x={p:[1.3,.7,2] as V,v:[2,0,1] as V,q:expQ([.8,-1.3,.25]),bg:zero(),ba:zero()}
  const lever:V=[.05,-.13,.022],sigma:V=[.02,.04,.06],value:V=[-3.5,.6,.9]
  const fixes:InertialFix[]=[{type:'position',value,sigma,lever},{type:'velocity',value,sigma},{type:'field',value,sigma,field:[16,-41,5]},
   {type:'height',axis:unit([1,2,1]),value:1.3,sigma:.1,lever},{type:'distance',anchor:value,value:1.2,sigma:.01,lever}]
  const h=1e-5
  let worst=0
  for(const f of fixes){
   const {H,residual}=observeInertial(x,f)
   for(let j=0;j<N;j++){
    const column=(sign:number)=>{
     const e=vec(N);e[j]=h*sign
     return observeInertial(injectImu(x,e),f).residual
    }
    const a=column(1),b=column(-1)
    for(let k=0;k<residual.length;k++)worst=Math.max(worst,Math.abs((b[k]-a[k])/(2*h)-H[k*N+j]))
   }
  }
  check('观测方程中心差分',worst,3e-9)
  const ref=estimateInitial(x),reject=correctInertial(ref,fixes[0])
  check('离群值被采用',Math.abs(reject.rejected-1),0)
  check('离群后协方差差',maxGap(reject.P,ref.P),0)
  const pos=add(x.p,rotate(x.q,lever))
  const fix=correctInertial(ref,{type:'position',value:pos,sigma,lever})
  check('零残差引入的状态差',maxGap(differenceImu(fix,x),vec(N)),1e-14)
  check('零残差观测未降低位置方差',Number(fix.P[0]>=ref.P[0]),0)
 })
 experiment(8,'三维惯导 · 静态比力、持续旋转与采样收敛',check=>{
  const rows=imuSequence().map(c=>advanceAirframe(c))
  for(const r of rows){
   check('旋转姿态 '+r.hz,norm(r.angle),8e-12,'rad')
   check('旋转中的位置 '+r.hz,norm(r.position),3/r.hz**2,'m')
  }
  const order=Math.log2(norm(rows[0].position)/norm(rows[1].position))
  check('中点二阶偏差',Math.abs(order-2),.015)
  const g:V=[0,-9.81,0]
  const x={...imuRest(),q:expQ([.7,-.33,1.52])}
  const s=estimateInitial(x,0,undefined,{gyro:zero(),accel:unrotate(x.q,scale(g,-1))})
  const filter=new InertialFilter(s,g)
  for(let i=1;i<=500;i++)filter.step(i*.004,[{type:'imu',time:i*.004,value:s.input}])
  check('静态位置漂移',norm(filter.state.p),1e-12,'m')
  return {order,rows}
 })
 experiment(8,'三维惯导 · 延迟、协方差传输与惯性偏置',check=>{
  const g:V=[0,0,-9.81],field:V=[.34,.09,-.83],arm:V=[-.05,.13,.24]
  const u={gyro:[.001,-.006,.018] as V,accel:[.04,.08,9.69] as V}
  const b=estimateInitial(imuRest(),0,[.1,.05,.06,.05,.15],u)
  const fresh=new InertialFilter(b,g),lag=new InertialFilter(b,g,inertialNoise,.32),r=new Random(1552)
  const queue:{time:number;p:InertialPacket}[]=[],L=new Factor(N)
  let worst=Infinity,asym=0
  for(let j=0;j<=2100;j++){
   const t=j/200,x:InertialPacket[]=[]
   if(j<=2000){
    x.push({type:'imu',time:t,value:u})
    if(j%5===0)x.push({type:'field',time:t,value:field,field,sigma:[.005,.005,.005]})
    if(j%20===0)x.push({type:'position',time:t,value:arm,sigma:[.005,.005,.005],lever:arm})
    if(j%20===0)x.push({type:'velocity',time:t,value:zero(),sigma:[.03,.03,.03]})
   }
   fresh.step(t,x)
   for(const p of x)queue.push({p,time:j+Math.floor(r.uniform()*(p.type==='imu'?2:49))})
   const arrived=queue.filter(y=>y.time===j).map(y=>y.p)
   for(let k=queue.length-1;k>=0;k--)if(queue[k].time===j)queue.splice(k,1)
   const a=lag.step(t,arrived)
   L.factor(a.P)
   for(let k=0;k<N;k++){
    worst=Math.min(worst,L.L[k*N+k])
    for(let i=0;i<k;i++)asym=Math.max(asym,Math.abs(a.P[i*N+k]-a.P[k*N+i]))
   }
  }
  check('回溯与按时融合后验差',maxGap(differenceImu(fresh.state,lag.state),vec(N)),1e-11)
  check('协方差差',maxGap(fresh.state.P,lag.state.P),1e-11)
  check('协方差对称误差',asym,1e-14)
  check('正定性检查',Number(!(worst>0)),0)
  check('持续重算与历史上限',Number(lag.replays<100||lag.stored>110),0)
  check('角速率偏置差',norm(sub(lag.state.bg,u.gyro)),.0004,'rad/s')
  check('加计竖轴偏置差',Math.abs(lag.state.ba[2]+.12),.003,'m/s²')
  lag.step(10.5,[{type:'imu',time:0,value:u},{type:'imu',time:10,value:u}])
  check('两包过期',Math.abs(2-lag.stale),0)
  const a=lag.step(10.51,[{type:'imu',time:10.51,value:u},{type:'imu',time:10.51,value:u}])
  check('重复包数',Math.abs(lag.duplicates-1),0)
  return {worst,rewinds:lag.replays,bg:a.bg,ba:a.ba}
 })
}
