/** M-475 bench instrument. Dimensions in this builder are millimetres
 * and component mass allocations are grams. These are design assumptions. */
import {type V,type Q,X,Y,Z,scale,zero,identity,fromTo,expQ} from '../math/linear.ts'
import {type Link,type Project,type Entity,type Geometry,body,entity,pose,validateProject} from '../exchange/model.ts'
import {turning,type TurnSection} from '../geometry/turning.ts'
import {loft} from '../geometry/loft.ts'

const mm=(v:V)=>scale(v,.001)
const d=Math.PI/180,axle=fromTo(Y,Z),rail=fromTo(Y,X)
const ice=0xe6eced,silver=0xb5c4cd,zinc=0x657887,gun=0x2b3647,ink=0x101922,lime=0xc0fa3b,blue=0x00d7ff
type Role=Entity['role']
type Station=[number,number,number,number?,number?]
const turn=(profile:TurnSection[],n=64):Geometry=>({kind:'mesh',skin:turning(profile.map(([r,y,p])=>[.001*r,.001*y,p]),n)})
const box=(x:number,y:number,z:number):Geometry=>({kind:'box',size:mm([x,y,z])})
const shaft=(r:number,h:number):Geometry=>({kind:'cylinder',r:r*.001,length:h*.001})
function casework(profile:Station[]):Geometry{
 const rings=profile.map(([x,y,z,r=.57,mid=0])=>Array.from({length:32},(_,i)=>{
  const angle=2*Math.PI*i/32,c=(u:number)=>Math.sign(u)*Math.abs(u)**r
  return mm([x,y*c(Math.cos(angle)),mid+z*c(Math.sin(angle))])
 }))
 const s=loft(rings)
 s.faces=s.faces.flatMap(f=>Array.from({length:f.length-2},(_,i)=>[f[0],f[i+1],f[i+2]]))
 return {kind:'mesh',skin:s}
}
export function metrology():Project{
 const links:Link[]=[]
 let current:Link,group=''
 function link(name:string,parent=-1,p:V=zero(),q:Q=identity()){
  group=name
  current=body(name,parent,pose(mm(p),q))
  current.collision=[]
  links.push(current)
  return current
 }
 function join(name:string,axis:V,min:number,max:number,effort:number,speed:number,damping:number,friction:number,linear=false){
  const k=linear?.001:d
  current.joint={type:linear?'slider':'hinge',name,axis,anchor:zero(),limits:[min*k,max*k],effort,speed,damping,friction}
 }
 function put(name:string,g:Geometry,p:V,color:number,mass:number,q:Q=identity(),role:Role='load'){
  const e=entity(name,g,pose(mm(p),q),color)
  e.mass=mass*.001;e.group=group;e.role=role
  e.metal=[silver,zinc].includes(color)?.88:color===gun?.7:color===lime?.32:.18
  e.roughness=color===ice?.24:color===ink?.52:.28
  e.material=role==='actuator'?'电机总成':role==='sensor'?'测头总成':role==='fastener'?'钢制紧固件':color===ice?'涂装外壳':color===ink?'聚合物 / 密封':'机加件'
  current.visual.push(e)
 }
 function proxy(g:Geometry,p:V,q:Q=identity()){
  current.collision!.push(entity(current.name+' / '+current.collision!.length,g,pose(mm(p),q)))
 }
 function screws(n:number,r:number,b:number,h:number,p:V,vertical=false){
  const cap=turn([[0,-.5*h],[.84*b,-.5*h],[b,-.34*h],[b,.32*h],[.87*b,.5*h],[.54*b,.5*h,6],[.54*b,-.2*h,6],[0,-.2*h]],18)
  const socket=turn([[0,-.02],[.53*b,-.02,6],[.53*b,.02,6],[0,.02]],6)
  for(let i=0;i<n;i++){
   const a=(i+.5)*2*Math.PI/n,u=Math.sin(a)*r,v=Math.cos(a)*r
   const center:V=vertical?[p[0]+u,p[1],p[2]+v]:[p[0]+u,p[1]+v,p[2]]
   const s=vertical?1:Math.sign(p[2]),q=vertical?identity():expQ(X,s*Math.PI/2)
   put('内六角螺钉',cap,center,zinc,.52,q,'fastener')
   const dy=-h*.2+.03
   const hole:V=vertical?[center[0],center[1]+dy,center[2]]:[center[0],center[1],center[2]+s*dy]
   put('螺钉沉孔',socket,hole,ink,0,q,'fastener')
  }
 }
 function bearing(center:V,r:number,s:number){
  const [x,y,z]=center
  const disk=(name:string,k:number,h:number,t:number,col:number,g:number,role:Role)=>put(name,shaft(k*r,h),[x,y,z+t*s],col,g,axle,role)
  disk('谐波减速轮',1,15,1,zinc,76,'actuator')
  disk('轴封',.94,3,10,ink,3,'inner')
  disk('阳极端盖',.91,4,13,gun,16,'cover')
  disk('编码器定位圈',.72,1.6,15.4,lime,1,'sensor')
  disk('编码器',.66,3,16.5,ink,8,'sensor')
  disk('旋钮',.52,2,18,zinc,6,'cover')
  disk('转轴',.38,1.2,19,silver,3,'inner')
  screws(8,r*.82,r*.065,1.2,[x,y,z+15*s])
  put('零位标尺',box(r*.48,1.9,1.1),[x+r*.2,y,z+20*s],ink,.04,identity(),'sensor')
 }
 link('01 · 安装平台')
 put('减振底垫',shaft(80,4),[0,2,0],ink,47)
 put('固定法兰',turn([[0,-4.5],[82,-4.5],[84,-2.5],[84,3.6],[83,4.5],[0,4.5]],96),[0,8.5,0],gun,325)
 put('车削边',shaft(83,1.2),[0,13.5,0],silver,13)
 put('轴承座',turn([[51,-17],[55,-17],[55,12],[53,17],[51,17]]),[0,30,0],zinc,350)
 put('伺服定子',shaft(50,39),[0,31,0],gun,242,identity(),'actuator')
 put('基座外罩',turn([[62,-18],[66,-17],[67,-14],[67,-10],[63,10],[61,14],[58,16],[55,17],[51,17],[51,15],[55,14],[59,12],[61,9],[65,-10],[65,-14],[62,-16]],96),[0,32,0],ice,92,identity(),'cover')
 put('回转轴承',shaft(55,5),[0,51.5,0],ink,106)
 put('限位环',shaft(57.5,3),[0,55,0],lime,9)
 put('转台油封',shaft(55.5,5),[0,59,0],gun,16)
 screws(8,74,3.75,3,[0,15.5,0],true)
 for(const z of [-14,14]){
  put('电缆座',shaft(10,15),[-64,32,z],gun,11,rail,'inner')
  put('锁线螺母',shaft(8,7),[-73,32,z],silver,6,rail,'fastener')
  put('接头密封',shaft(5.6,3),[-78,32,z],ink,1,rail,'inner')
 }
 proxy(shaft(84,15),[0,7.5,0]);proxy(shaft(66,47),[0,38,0])
 link('02 · 旋转肩座',0,[0,62,0])
 join('J1 回转',Y,-162,162,4.8,2.4,.085,.037)
 put('回转台',shaft(57,12),[0,5,0],zinc,209)
 put('方向指示',box(4,7,10),[56.5,6,0],lime,.4)
 put('肩座底梁',casework([[-45,7,43],[-37,13,47],[24,13,47],[42,10,45],[46,6,36]]),[0,24,0],gun,141)
 for(const s of [-1,1]){
  put('肩座支撑肋',casework([[-31,35,8],[-25,38,10],[14,32,10],[42,29,10],[55,23,8],[64,10,6]]),[-3,58,39*s],ice,86,expQ(Z,86*d),'cover')
  put('减速机加强垫',shaft(33,23),[0,100,40*s],silver,39,axle,'inner')
  put('肩关节外侧支架',shaft(36,12),[0,100,45*s],ice,33,axle,'cover')
  bearing([0,100,49*s],32,s)
  proxy(box(62,96,20),[-4,68,40*s])
 }
 proxy(shaft(55,34),[0,17,0])
 link('03 · 上臂',1,[0,100,0],expQ(Z,63*d))
 join('J2 肩摆',Z,-91,65,15,2.25,.14,.058)
 put('肩轴电机',shaft(33,58),zero(),gun,310,axle,'actuator')
 put('肘关节电机',shaft(28,48),[218,0,0],gun,175,axle,'actuator')
 put('主梁',box(188,24,23),[109,0,0],zinc,135,identity(),'inner')
 put('主梁整流罩',casework([[9,29,20,.78],[18,32,24,.73],[40,28,23],[82,24,19],[142,21,16],[178,22,17],[199,26,20],[220,24,21,.86],[238,15,16,.9],[244,4,8]]),[0,0,0],ice,97,identity(),'cover')
 for(const z of [-1,1]){
  const panel=(x:number,y:number,h:number,t:number):Station=>[x,y,h,.38,t*z]
  put('侧板',casework([panel(48,2,.55,22.6),panel(52,7,1.25,22.35),panel(61,11,1.64,21.51),panel(82,11,1.65,19.73),panel(142,8,1.44,16.66),panel(171,4,1.21,17.34),panel(180,1,.56,17.45)]),zero(),gun,6,identity(),'cover')
  for(let j=0;j<5;j++)put('散热槽',box(3.8,12-j*.65,1.2),[84+j*8,0,(21.32-j*.43)*z],ink,.01,expQ(Z,-21*d),'cover')
  put('调校标线',box(21,2,1.3),[148,0,18.12*z],lime,.02,identity(),'cover')
 }
 group='肘部传动'
 bearing([218,0,-23],28,-1)
 put('传动轴',shaft(18,22),[218,0,33],silver,77,axle,'actuator')
 put('轴套',shaft(25,8),[218,0,28],lime,6,axle,'inner')
 proxy(box(195,49,44),[112,0,0]);proxy(shaft(33,58),zero(),axle);proxy(shaft(28,60),[218,0,0],axle)
 link('04 · 前臂',2,[218,0,49],expQ(Z,-103*d))
 join('J3 肘摆',Z,-56,125,7,3.2,.082,.034)
 put('输出法兰',shaft(30,36),[0,0,0],ice,70,axle,'cover')
 bearing([0,0,18],26,1)
 put('导轨底架',box(136,21,20),[94,0,0],gun,83)
 put('伸缩伺服',shaft(13.8,62),[114,0,0],silver,78,rail,'actuator')
 put('前臂外罩',casework([[6,27,17,.8],[28,26,19],[55,22,17],[82,19,16],[113,19,15],[153,17,15],[159,14,13]]),zero(),ice,58,identity(),'cover')
 put('滑台密封圈',shaft(19,6),[159,0,0],ink,7,rail)
 put('滑台标识环',shaft(19.5,4),[164,0,0],lime,4,rail)
 put('滑台限位器',shaft(18,9),[170,0,0],zinc,18,rail)
 for(const s of [-1,1]){
  put('润滑导槽',shaft(2.7,90),[101,10,16.9*s],zinc,4,rail)
  for(const x of [67,132])put('定位卡座',box(9,8,6),[x,10,17.3*s],gun,1.5,identity(),'fastener')
 }
 proxy(shaft(31,46),[0,0,5],axle);proxy(box(142,39,36),[103,0,0])
 link('05 · 接触测头',3,[168,0,0])
 join('J4 直线',X,-9,42,38,.19,2.5,.25,true)
 put('直线测杆',shaft(11,92),[0,0,0],silver,46,rail)
 put('力传感器',shaft(14,18),[41,0,0],gun,33,rail,'sensor')
 put('测量基准环',shaft(13.5,2),[51,0,0],blue,2,rail,'sensor')
 put('夹头',shaft(10,8),[56,0,0],zinc,11,rail)
 put('探针',shaft(2.1,25),[72,0,0],silver,3,rail,'sensor')
 put('测量球',{kind:'sphere',r:.004},[85,0,0],blue,1.1,identity(),'sensor')
 proxy(shaft(14,68),[26,0,0],rail)
 proxy({kind:'sphere',r:.004},[85,0,0])
 return validateProject({version:1,format:'RE',name:'四轴测量臂',links,basis:'Y',tool:{link:4,point:[.085,0,0]},
  defaultFixed:true,notes:['M-475 · 设计样机，各件克重、关节限幅、滞后与摩擦均为设计分配，未实测。',
   '工具坐标取测量球球心。减速机、电机和罩壳的惯量按各自分配质量和简化实体积分。']})
}
