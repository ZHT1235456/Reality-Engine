import type {V} from '../math/linear.ts'
import {capillaryWater,Meniscus,plateMean,type WetLoad} from '../fluid/meniscus.ts'
import {type Experiment,param,channel} from './lab.ts'
import {scalar} from './fields.ts'
import {fieldRig} from './structure.ts'
import {waterGroup} from './tank.ts'

/** A sealed quantity of water open to air. An imposed slowly varying
 * transverse body force changes the static equilibrium. No time-dependent
 * contact angle or inertial capillary motion is inferred from this test. */
export const wetting:Experiment={
 id:'wetting',name:'壁面润湿与弯月面',stage:7,category:waterGroup,hz:30,rates:[30,60,120],duration:8,
 description:'36 × 12 mm 量槽 · 准静态 Young–Laplace 平衡 · 定容',
 inputs:[
  {...param('walls','壁面设置','',0,0,1,1),choices:['独立端壁','四壁相同']},
  {...param('left','左壁接触角','°',28,12,168,.5),active:p=>!p.walls},
  {...param('right','右壁接触角','°',122,12,168,.5),active:p=>!p.walls},
  {...param('angle','四壁接触角','°',55,49,131,.5),active:p=>!!p.walls},
  param('height','平均液深','mm',10,8,14,.1),
  param('temperature','水温','°C',20,15,27,.1),
  param('amplitude','横向体力幅值','m/s²',.65,0,1,.01,true),
  param('frequency','缓变频率','Hz',.125,.05,.25,.005,true),
  param('g','重力加速度','m/s²',9.81,8,15,.01,true),
  {...param('mesh','水平网格','',1,0,2,1),choices:['36 × 12','60 × 20','108 × 36']}
 ],
 channels:[
  channel('upLeft','左壁相对液位','mm',3),channel('upRight','右壁相对液位','mm',3),channel('range','液位极差','mm',3),
  channel('capillary','毛细长度','mm',4),channel('top','最高液面','mm',4),channel('low','最低液面','mm',4),
  channel('edge','前壁相对液位','mm',4),channel('middle','中心相对液位','mm',4),channel('offset','等效连通液柱','mm',4),
  channel('pressure','槽心平均面压差','Pa',5),channel('force','壁面毛细合力','mN',6),channel('sigma','表面张力','mN/m',4),
  channel('rho','水密度','kg/m³',3),channel('volume','液体体积','mL',6),channel('area','自由液面面积','mm²',4),
  channel('drive','横向体加速度','m/s²',5),channel('work','相对平面势能','µJ',6),
  channel('convergence','平衡残余力','nN',6),channel('massError','定容残差','nL',8),channel('newton','牛顿步数','',0)
 ],
 camera:()=>({eye:[.023,.0325,.071],look:[-.00165,.0121,0],span:.040}),
 setup(p){
  const L=.036,D=.012,H=.023,bottom=.003,depth=p.height*.001
  const lo:V=[-.5*L,bottom,-.5*D],size:V=[L,H,D]
  const nz=[12,20,36][p.mesh],nx=3*nz
  const film=new Meniscus({L,D,nx,nz})
  const fluid=capillaryWater(p.temperature,p.g)
  const angles:WetLoad['angles']=p.walls?[p.angle,p.angle,p.angle,p.angle]:[p.left,p.right,90,90]
  const fields={...fluid,angles}
  const capillary={nx,nz,rho:fluid.rho,temperature:p.temperature}
  const frames=()=>film.surface(bottom+depth,fields)
  let report=film.solve(fields),phase=0
  const base=fieldRig('定容弯月面',{type:'surface',count:film.n+nx*nz,faces:film.triangles,liquid:{lo,size,pitch:L/nx,capillary},
   scalars:[scalar('elevation','相对平均面高度','mm',1000,undefined,true),scalar('pressure','界面液气压差','Pa',1,undefined,true)],
   defaultMode:'solid'},frames)
  return {...base,before(dt){
   phase+=2*Math.PI*dt*p.frequency
   fields.ax=p.amplitude*Math.sin(phase)
   fields.g=p.g
   report=film.solve(fields)
  },read(){
   const h=film.y,s=report
   let low=Infinity,top=-Infinity
   for(const v of h){low=Math.min(low,v);top=Math.max(top,v)}
   if(depth+low<0||depth+top>H)throw Error('接触线超出量槽，当前高度图模型不支持露底或溢流')
   const mm=(i:number,j:number)=>1e3*h[film.id(i,j)]
   return {upLeft:mm(0,nz/2),upRight:mm(nx,nz/2),edge:mm(nx/2,nz),middle:mm(nx/2,nz/2),
    range:1e3*(top-low),capillary:1e3*Math.sqrt(fluid.sigma/(fluid.delta*p.g)),offset:1e3*plateMean(fields,L,D),
    pressure:s.pressure,force:s.contact*1e3,sigma:fluid.sigma*1000,rho:fluid.rho,volume:1e6*L*D*(depth+s.mean),
    area:s.area*1e6,drive:fields.ax,work:s.energy*1e6,low:1e3*(depth+low),top:1e3*(depth+top),
    convergence:s.force*1e9,massError:1e12*s.volumeError,newton:s.iterations}
  }}
 }
}
