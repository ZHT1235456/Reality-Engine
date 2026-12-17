import {readFileSync,writeFileSync} from 'node:fs'
import {moistAir,Film,standardAir,WindField,extinction,diffuseReturn,transmittance} from '../src/environment/air.ts'
import {Camera,lens,project,unproject,frameDepth,type CameraSpec} from '../src/sensors/camera.ts'
import {OpticalWorld,Transport,frameOf,type RangeSpec,sampleDistance} from '../src/sensors/optics.ts'
import {matchStereo,referenceStereo} from '../src/sensors/stereo.ts'
import {Scanner,lidarPoint,sampleTime,type LaserSpec} from '../src/sensors/lidar.ts'
import {Random} from '../src/sensors/sample.ts'
import {RayScene} from '../src/geometry/rays.ts'
import {type V,X,Y,Z,add,unit,rotate,expQ,scale,dot} from '../src/math/linear.ts'
import {box,sphere,plane,collider,boxFaces,vertices} from '../src/geometry/shapes.ts'
import {experiment,relative,errorStats} from './harness.ts'
const origin=frameOf([0,0,0])
const clean:RangeSpec={near:.12,far:24,threshold:0,sigma:0,bias:0,resolution:0,miss:0}
const camera:CameraSpec={mount:origin,baseline:.1,hz:10,latency:.028,drop:0,range:clean,intrinsics:lens(160,90,Math.PI/2),drift:0,exposure:1,noise:0}
const scanner:LaserSpec={mount:origin,hz:10,latency:.015,drop:0,range:clean,columns:360,angles:[-.15,0,.15],drift:0}
function panelScene(){
 const s=new OpticalWorld()
 s.shape({...frameOf([2.05,.8,0]),...collider(box(.1,1.4,3))},{color:0x445566,infrared:.4,name:'panel',mark:'concrete'})
 s.shape({...origin,...collider(plane())},{color:0x3e4563,infrared:.3,name:'road',mark:'road'})
 return s
}
export function testAir(){
 experiment(8,'湿空气状态方程 · CIPM-2007 与 CoolProp 独立对照',check=>{
  type Case={t:number;p:number;h:number;density:number}
  const ref=JSON.parse(readFileSync('data/air.json','utf8')) as {coolprop:string;cases:Case[]}
  const rows=ref.cases.map(q=>{
   const our=moistAir(q.t,q.p,q.h)
   return {...q,calc:our.density,delta:our.density-q.density,ppm:1e6*(our.density/q.density-1)}
  })
  const stats=errorStats(rows.map(a=>a.calc),rows.map(a=>a.density))
  check('工况数量差',Math.abs(rows.length-48),0)
  check('密度最大相对偏差',Math.max(...rows.map(r=>Math.abs(r.ppm))),50,'ppm')
  check('湿度单调性',Number(moistAir(20,101325,1).density>=moistAir(20,101325,0).density),0)
  let guards=0
  for(const x of [[14,101325,.5],[20,55000,.5],[18,100000,1.2]] as V[])try{moistAir(...x)}catch{guards++}
  check('外推保护',3-guards,0)
  const f=(x:number)=>x.toFixed(7)
  const lines=['# 湿空气密度 · 两种状态方程','',
   '[CIPM-2007 式 4 与附录 A](https://www.nist.gov/system/files/documents/calibrations/CIPM-2007.pdf) 取干空气 CO₂ 400 ppm。以 [CoolProp '+ref.coolprop+' 湿空气库](https://coolprop.org/fluid_properties/HumidAir.html) 的 1/Vha 为独立参考。湿度为相对湿度，压力为绝对压力，密度 kg/m³。复建命令 `python reference/air.py` 和 `npm test -- 8`。','',
   'MAE '+f(stats.mae)+'，RMSE '+f(stats.rmse)+'，最大绝对差 '+f(stats.max)+' kg/m³。两个模型的组分与常数来源不同。残差反映模型差异，未测量本地实验室空气密度。','',
   '| °C | Pa | 湿度 % | CIPM | CoolProp | 差值 ppm |','|---:|---:|---:|---:|---:|---:|',
   ...rows.map(a=>'| '+[a.t,a.p,a.h*100,f(a.calc),f(a.density),a.ppm.toFixed(3)].join(' | ')+' |'),'']
  writeFileSync('reports/air.md',lines.join('\n'))
  return {stats,rows}
 })
 experiment(8,'路面水量 · 排水、溢流、停雨及干燥',check=>{
  const f=new Film(.0006),rain=80
  for(let j=0;j<9600;j++)f.step(1/120,rain)
  const ideal=rain*f.tau/3.6e6
  check('连续降雨与线性排水解析解',Math.abs(f.height-ideal-(f.initial-ideal)*Math.exp(-80/f.tau)),1e-14,'m')
  const wet=f.grip
  for(let j=0;j<1200;j++)f.step(.1,1200,.00002)
  check('溢流后容量',Math.abs(f.height-.003),1e-12,'m')
  f.step(300,1,.0001)
  check('干燥后残水',Math.abs(f.height),1e-14,'m')
  check('水量平衡',Math.abs(f.balance),1e-12,'m')
  check('干燥后附着恢复',Number(!(f.grip===1&&wet<1)),0)
  return {wet,f}
 })
 experiment(8,'时变风 · 离散平稳分布、时间相关性与可重演性',check=>{
  const a=new WindField(442),b=new WindField(442)
  const config={...standardAir(),wind:2,direction:Math.PI/2,gust:1.1}
  let sum=0,square=0,lag=0,last=a.velocity(config)[2]-2,diff=0
  const dt=.25,n=120000
  for(let i=0;i<n;i++){
   const u=a.step(dt,config)[2]-2,v=b.step(dt,config)[2]-2
   sum+=u;square+=u*u;lag+=u*last;last=u;diff=Math.max(diff,Math.abs(u-v))
  }
  check('均值偏差',Math.abs(sum/n),.04,'m/s')
  check('方差相对偏差',relative(square/n-(sum/n)**2,config.gust**2),.04)
  check('滞后一阶相关系数',Math.abs(lag/square-Math.exp(-dt/a.tau[2])),.01)
  check('相同随机种子重演偏差',diff,0)
  return {mean:sum/n,variance:square/n-(sum/n)**2,correlation:lag/square}
 })
}
export function testOptics(){
 experiment(8,'光学射线 · 解析面、三角网格、定向盒、凸壳与 BVH',check=>{
  const scene=new RayScene(),rng=new Random(145),s=box(.6,.8,.4),q=expQ(unit([.3,.71,.42]),.39),center:V=[1,2,3]
  scene.add(1,{...origin,...collider(plane())})
  scene.add(2,{...collider(s),...frameOf(center,q)})
  scene.add(3,{...frameOf([4,1,0]),...collider(sphere(.5))})
  scene.triangle(4,{a:[0,0,-2],b:[0,1,-2],c:[2,0,-2]})
  const hull=new RayScene()
  hull.add(2,{...collider({kind:'hull',faces:boxFaces,vertices:vertices(s)}),...frameOf(center,q)})
  const v=rotate(q,X)
  check('内部出射',Math.abs(scene.query(center,v).t-.3),1e-12,'m')
  check('平行方向与近表面',Math.abs(scene.query([0,1,0],X).t-3.5),1e-12,'m')
  check('三角线段双侧',Math.abs(scene.query([.25,.25,-3],Z).t-1),1e-12,'m')
  check('地面交点',Math.abs(scene.query([0,3,-1],scale(Y,-1)).t-3),1e-12,'m')
  check('近裁限之外未命中',scene.query([0,1,0],X,3).id,0)
  for(let i=0;i<75;i++)scene.add(5+i,{...collider(i%2?s:sphere(.27)),...frameOf([4*rng.gaussian(),2*rng.uniform()+.5,4*rng.gaussian()],expQ([rng.gaussian(),rng.gaussian(),rng.gaussian()]))})
  let dif=0,b=0,z=0
  for(let i=0;i<4000;i++){
   const d=unit([rng.gaussian(),rng.gaussian(),rng.gaussian()])
   const p:V=[rng.gaussian(),1,rng.gaussian()]
   const h=scene.query(p,d,14),r=scene.query(p,d,14,true)
   if(h.id!==r.id)dif++
   b=Math.max(b,Math.abs(h.t-r.t))
   const e=add(center,rotate(q,[1,d[1]*.2,d[2]*.18]))
   const hit=hull.query(e,scale(v,-1))
   z=Math.max(z,Math.abs(hit.t-.7),Math.abs(dot(hit.n,v)-1))
  }
  check('与遍历结果不同的命中',dif,0)
  check('与遍历结果的最大距离差',b,1e-10,'m')
  check('凸壳距离和法向误差',z,1e-10)
  return {rays:4000,surfaces:scene.size}
 })

 experiment(8,'针孔成像、畸变反演、测距与立体视差',check=>{
  const r=new Random(33),c={...camera.intrinsics,k1:-.08,k2:.02,p1:.002,p2:-.001}
  let err=0
  for(let j=0;j<1500;j++){
   const d=r.uniform()*20+.1,u=r.uniform()*159,v=r.uniform()*89
   const z=project(c,unproject(c,u,v,d),)!
   err=Math.max(err,Math.abs(u-z.u),Math.abs(v-z.v))
  }
  check('含径向和切向畸变的重投影',err,2e-10,'px')
  const scene=panelScene(),p=frameOf([0,.8,0])
  const direct=new Camera(camera,10).expose(scene,p,0,0)
  const stereo=new Camera({...camera,matcher:{...referenceStereo,directions:4,disparities:20}},10).expose(scene,p,0,0)
  const order=stereo.objects
  let n=0,max=0
  const result:number[]=[]
  for(let i=0;i<order.length;i++){
   if(order[i]!==1)continue
   n++
   if(!direct.depth[i])throw Error('Missing visible point')
   max=Math.max(max,Math.abs(frameDepth(direct,camera.intrinsics,i)![0]-2))
   if(stereo.depth[i])result.push(stereo.depth[i])
  }
  const s=errorStats(result,result.map(()=>2))
  check('平板轴向深度',max,1e-6,'m')
  check('双目无效像素比例',1-s.n/n,.025)
  check('双目绝对深度均差',s.mae,.05,'m')
  const generated=matchStereo(stereo.rgb,stereo.right!,160,90,{...referenceStereo,directions:4,disparities:20})
  check('离开仿真真值后重新计算的视差差异',Number(!generated.disparity.every((x,i)=>x===stereo.disparity![i])),0)
  const flat=new Uint8Array(64*48*3).fill(170)
  check('无纹理图像错误接受数',matchStereo(flat,flat,64,48).disparity.filter(x=>x>0).length,0)
  return {s,n}
 })
 experiment(8,'旋转式扫描 · 发射时钟、运动畸变与原始点云',check=>{
  const s=panelScene(),l=new Scanner(scanner,315)
  const pose=(t:number)=>frameOf([2*t,.8,.22*t],expQ(Y,.36*t))
  let received=-1
  for(let k=0;k<=32;k++){
   const t0=Math.max(0,(k-1)/240),t=k/240
   l.advance(s,t0,t,pose(t0),pose(t))
   if(l.stream.packet(t))received=t
  }
  const f=l.stream.latest!
  let wall=0,err=0,raw=0,y=0
  for(let i=0;i<f.range.length;i++){
   const p=lidarPoint(f,scanner,i),q=lidarPoint(f,scanner,i,false,false)
   if(!p||!q)continue
   if(f.objects[i]===1){
    err=Math.max(err,Math.abs(p[0]-2));raw=Math.max(raw,Math.abs(q[0]-2));wall++
    const j=Math.floor(i/3)*7
    y=Math.max(y,Math.abs(f.poses[j]-2*sampleTime(f,scanner,i)))
   }
  }
  check('采样时间与插值位置',y,2e-13,'m')
  check('使用采样真值位姿配准平面后的最大偏离',err,2e-6,'m')
  check('整圈单一姿态引起的几何误差至少 75 mm',Math.max(0,.075-raw),0,'m')
  check('有效墙面点不足',Math.max(0,130-wall),0)
  check('传输时延向上取整至记录步',Math.abs(received-28/240),1e-10,'s')
  return {wall,err,raw,received}
 })
 experiment(8,'能见度、回波、噪声、时延及丢帧',check=>{
  const alpha=extinction(20)
  check('20 m 气象光学距离透过率',Math.abs(transmittance(alpha,20)-.05),1e-14)
  check('光学双程衰减',Math.abs(diffuseReturn(.8,.5,alpha,20)/diffuseReturn(.8,.5,0,20)-.05**2),1e-14)
  check('离轴漫反射距离平方律',Math.abs(diffuseReturn(.8,.4,0,4)/diffuseReturn(.8,.8,0,2)-.125),1e-14)
  const r=new Random(1234)
  check('低信号无效',sampleDistance(5,.001,{...clean,threshold:.005},r),0)
  const s={...clean,bias:.007,sigma:.021,resolution:.002}
  let a=0,b=0,q=0
  const n=50000
  for(let i=0;i<n;i++){
   const z=sampleDistance(1,1,s,r)-1
   a+=z;b+=z*z;q=Math.max(q,Math.abs(z/s.resolution-Math.round(z/s.resolution)))
  }
  const sigma=Math.sqrt(b/n-(a/n)**2)
  check('量化台阶',q,2e-13)
  check('测距偏置复测',Math.abs(a/n-s.bias),.0004,'m')
  check('标准差复测',Math.abs(sigma-s.sigma),.0004,'m')
  const t=new Transport({hz:20,latency:.05,drop:.25},561)
  for(let i=0;i<n;i++){
   t.enqueue({id:i,start:i/20,end:i/20,available:(i+1)/20})
   t.update(i/20)
   if(t.latest&&t.latest.id>=i)throw Error('Future measurement')
  }
  t.update(n/20)
  check('丢帧率与预期差',Math.abs(t.dropped/n-.25),.007)
  check('包数量守恒',Math.abs(t.dropped+t.delivered-n),0)
  return {sigma,bias:a/n,dropped:t.dropped}
 })
}
