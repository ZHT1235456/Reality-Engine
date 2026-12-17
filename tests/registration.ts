import {experiment} from './harness.ts'
import {PlaneAtlas,composePose,relativePose} from '../src/sensors/registration.ts'
import {PoseHistory,ScanOdometry,deskewReturns} from '../src/sensors/scan-motion.ts'
import {type V,norm,sub,zero,expQ,logQ} from '../src/math/linear.ts'
import {pointIn,frameOf} from '../src/sensors/optics.ts'

function surfaces(walls=true){
 const out:V[]=[]
 for(let j=0;j<57;j++)for(let i=0;i<49;i++){
  const a=.047*(i-21),b=.043*(j-28)
  out.push([a,-.34,b])
  if(walls)out.push([1.59,a+.55,b],[b,a+.52,1.41])
 }
 return out
}
export function testRegistration(){
 experiment(8,'点面配准 · 三个非平行面恢复完整刚体小运动，拒绝离群点',check=>{
  const src=surfaces(),a=new PlaneAtlas()
  a.integrate(frameOf(zero()),src)
  const pose=frameOf([.029,-.016,.024],expQ([.012,.007,-.017]))
  const cloud=src.map(p=>pointIn(pose,p))
  for(let j=0;j<300;j++)cloud.push([.01*j,1.9,2+.001*j])
  const v=a.fit(frameOf(zero()),cloud)
  const d=relativePose(pose,v.pose)
  // Non-zero priors intentionally shrink estimates in weakly observed
  // axes. Verify the unregularized limit and measure the residual separately.
  const errors=[1,.1,.01,.001].map(w=>{
   a.options.rotationPrior=9*w;a.options.translationPrior=2*w
   const e=relativePose(pose,a.fit(frameOf(zero()),cloud).pose)
   return {w,angle:norm(logQ(e.q)),position:norm(e.p)}
  })
  check('解算成功',+!v.accepted,0)
  check('平移恢复',norm(d.p),2e-4,'m')
  check('弱先验旋转恢复',errors.at(-1)!.angle,1e-6,'rad')
  check('默认正则相对旋转残差',norm(logQ(d.q))/norm(logQ(pose.q)),.02)
  check('弱先验平移恢复',errors.at(-1)!.position,1e-6,'m')
  check('减小正则权重后误差收敛',+errors.some((r,i)=>i&&r.angle>errors[i-1].angle*.15),0)
  const id=composePose(pose,relativePose(pose,frameOf(zero())))
  check('变换逆',norm(id.p)+norm(logQ(id.q)),1e-14)
  check('法向估计',Math.max(...a.patches().map(c=>1-Math.max(...c.n.map(Math.abs)))),2e-12)
  return {fit:v,size:a.size,errors}
 })
 experiment(8,'配准退化 · 仅有地面时保持平移与航向先验，无重叠时不污染地图',check=>{
  const scan=surfaces(false),a=new ScanOdometry(),origin=frameOf(zero())
  a.push(0,origin,scan);a.push(.1,origin,scan)
  const prior=frameOf([.22,.035,-.06],expQ([0,.17,0]))
  const fit=a.push(.2,prior,scan)
  check('水平先验保持',Math.hypot(fit.pose.p[0]-.22,fit.pose.p[2]+.06),1e-13,'m')
  check('绕法向的自由度保持',Math.abs(logQ(fit.pose.q)[1]-.17),1e-8,'rad')
  check('高度恢复',Math.abs(fit.pose.p[1]),5e-4,'m')
  const before=a.map.size,u=a.push(.3,prior,scan.map(p=>[p[0],5,p[2]]))
  check('无重叠拒绝',+(u.accepted||a.map.size!==before||a.rejected!==1),0)
  check('拒绝后沿相对运动外推',norm(sub(u.pose.p,fit.pose.p)),1e-14)
  return {fit,refused:u}
 })
 experiment(8,'非重复扫描 · 刚体同时平移与转动时的逐点校正和时间间断保护',check=>{
  const poses=new PoseHistory(),x:V=[1.23,.06,-.56]
  const f=(t:number)=>frameOf([.73*t,-.25*t,.1*t],expQ([.14,1.71,-.25],t))
  for(let i=0;i<=50;i++)poses.push({...f(.002*i),t:.002*i})
  const data=Array.from({length:317},(_,i)=>{
   const t=i*.1/317
   return [t,...pointIn(f(t),x)]
  }).flat()
  const a=deskewReturns(data,0,.1,poses),b=deskewReturns(data,0,.1,poses,false)
  const err=(v:V[])=>Math.max(...v.map(y=>norm(sub(pointIn(f(.1),x),y))))
  check('重投影误差',err(a),2e-9,'m')
  check('刚性整帧假设有可辨误差',+(err(b)<.15),0)
  const sparse=new PoseHistory()
  for(const t of [0,.02,.08,.1])sparse.push({t,...f(t)})
  const surviving=deskewReturns(data,0,.1,sparse)
  check('跨越丢帧剔除',Math.abs(surviving.length-127),1)
  check('缓存拒绝外推',+(!!sparse.at(-.01)||!!sparse.at(.102)),0)
  let rejected=false
  try{deskewReturns([.121,0,0,1],0,.1,poses)}catch{rejected=true}
  check('非法采样时标',+!rejected,0)
  return {first:pointIn(f(0),x),last:pointIn(f(.1),x),without:err(b),surviving:surviving.length}
 })
}
