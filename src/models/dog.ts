import {dogChassis} from './canine-chassis.ts'
import {guard,trim as t,collar,socket} from './robot-trim.ts'
import {outward,plaque} from './finish.ts'
import {patrolPack} from './field-kit.ts'
import {Assembly,block,plate,tube,axisZ,filletRect} from '../geometry/assembly.ts'
import {X,Z,Y,expQ,zero,identity,scale,fromTo,type V} from '../math/linear.ts'
import {addTerrainHead,installStereo} from './terrain-head.ts'
import {RobotBuilder} from '../robotics/anatomy.ts'
import {fittings} from './hardware.ts'
import {servo,footPad,signAxis} from './servo.ts'
const radii={ankle:.027,hip:.041,knee:.035}
const names=['左前','右前','左后','右后']
export const radiometer:V=[.026,.027,-.136]
function core(payload:number,scout:boolean,field:boolean,eyeTrim:number,thermal:boolean){
 const a=new Assembly(),{part,c,bolt,strut,cable}=fittings(a)
 const spine='主承力框架',energy='能源单元',skin='机身包覆',sight='双目测距',compute='控制与通讯'
 for(const g of [spine,energy,skin,compute])a.group(g)
 part(spine,'腹板',plate(filletRect(.412,.14,.022),.008,[],.001),[0,-.055,0],c.gun,'al6061','brushed')
 part(spine,'上支板',plate(filletRect(.386,.129,.022),.005,[],.0007),[0,.044,0],c.carbon,'cfrp','carbon')
 part(energy,'电池包',block(.215,.069,.09,.008),[-.024,-.005,0],c.graphite,'pom','matte',2.38,identity(),'inner')
 for(let i=-1;i<=1;i++){
  part(energy,'电芯压带 '+i,block(.017,.075,.098,.005),[i*.075-.024,-.006,0],c.gun,'ss304','metal',.025,identity(),'inner')
 }
 part(compute,'运动控制器',block(.074,.054,.087,.006),[.13,.004,0],c.bus,'gfrp','matte',.33,identity(),'sensor')
 part(compute,'IMU 减振座',block(.047,.031,.044,.005),[-.157,-.009,0],c.dark,'rubber','rubber',.13,identity(),'sensor')
 for(const side of [-1,1]){
  const z=side*.064
  strut(spine,'大梁 '+side,[-.208,.007,z],[.208,.007,z],.012,.008,c.gun)
  for(const front of [-1,1]){
   part(spine,'髋部基座 '+front+' '+side,block(.06,.1,.033,.008),[front*.168,0,z],c.silver,'al6061','brushed',.207)
   for(let i=0;i<2;i++)bolt(spine,'顶板紧固 '+[front,side,i],[front*(.145+.025*i),.049,side*.05],.004)
  }
  cable(compute,'电源线 '+side,[[.074,.024,z],[.087,.015,z],[.12,0,z]],.003,c.graphite,.018)
 }
 dogChassis(a,field)
 for(const side of [-1,1])strut(spine,'底部缓冲 '+side,[-.169,-.061,.055*side],[.169,-.061,.055*side],.007,0,c.rubber,'rubber')
 if(field)patrolPack(a,!!payload)
 if(thermal){
  const g='左舷测温组件',q=fromTo(Y,scale(Z,-1))
  a.group(g)
  part(g,'隔热底座',block(.055,.05,.018,.004),[.026,.027,-.099],t.satin,'al6061','brushed',.024)
  part(g,'测温头',tube(.019,.023,.012,24),[.026,.027,-.118],t.black,'al6061','matte',.027,q,'sensor')
  part(g,'遮光环',tube(.018,.007,.012,24),[.026,.027,-.133],t.amber,'al6061','paint',.006,q,'sensor')
  part(g,'接收窗',tube(.012,.003,0,30),[radiometer[0],radiometer[1],radiometer[2]+.0015],t.optic,'glass','glass',.004,q,'sensor')
 }
 if(scout)addTerrainHead(a,false,eyeTrim)
 else installStereo(a,sight,false,eyeTrim)
 if(payload>0){
  a.group('负载托盘')
  part('负载托盘','配重',block(.18,.069,.119,.013),[.034,.112,0],c.gun,'ss304','metal',payload)
 }
 return a.build()
}
function fork(label:string,side:number,width:number){
 const a=new Assembly().group(label),{part,bolt}=fittings(a)
 servo(a,label,X,radii.hip,.051,.497,[0,0,.027*side])
 const inside=signAxis(side)
 part(label,'横向导架',block(.048,.059,.038,.012),[0,0,.049*side],t.basalt,'al6061','brushed',.046)
 part(label,'支承轴套',tube(.032,.018,.014),[0,0,width-.027*side],t.satin,'al6061','brushed',.031,axisZ)
 part(label,'髋防尘圈',tube(.0424,.011,.039,32),[.002,0,.027*side],t.amber,'pom','paint',.014,fromTo(Y,X),'cover')
 for(const y of [-1,1]){
  part(label,'支座侧耳 '+y,block(.048,.01,.048,.004),[0,.029*y,.049*side],t.satin,'al6061','metal',.016)
  bolt(label,'锁止 '+y,[.025,.021*y,side*.056],.003,fromTo(Y,X))
  socket(a,label,'导架定位柱 '+y,[.015,.034*y,.049*side],scale(Y,y),.0035,.001)
 }
 part(label,'髋部衬垫',tube(.034,.006,.023,24),[0,0,.051*side],t.boot,'rubber','rubber',.005,fromTo(Y,inside))
 return a.build()
}
function femur(label:string,side:number,length:number){
 const a=new Assembly().group(label),{part,cable,strut}=fittings(a)
 servo(a,label,signAxis(side),radii.hip,.048,.529)
 const frame=label+' · 膝叉',g=label+' · 股部护板'
 a.group(frame).group(g)
 const L=length
 const outline:[number,number][]=[[-.028,-.028],[-.027,-.062],[-.024,-L+.066],[-.017,-L+.034],
  [.017,-L+.034],[.027,-L+.097],[.032,-.065],[.028,-.028]]
 for(const d of [-1,1]){
  const z=d*.016
  part(label,'结构肋 '+d,plate(outline,.005,[{x:.002,z:-.078,r:.013},{x:.001,z:-.122,r:.01}],.0007),
   [0,0,z],t.satin,'al6061','brushed',.052,expQ(X,-Math.PI/2))
  const q=outward(d)
  const lug:[number,number][]=[[-.022,.096],[.022,.096],[.022,.013],[.015,-.012],[0,-.018],[-.015,-.012],[-.022,.013]]
  part(frame,'膝轴叉耳 '+d,plate(lug,.005,[{x:0,z:0,r:.012}],.00072),[0,-L,d*.034],t.satin,'al6061','brushed',.022,expQ(X,-Math.PI/2))
  part(frame,'膝轴压圈 '+d,tube(.015,.004,.009,28),[0,-L,d*.037],t.alloy,'ss304','brushed',.004,q)
  part(frame,'膝轴封盖 '+d,tube(.0088,.011,0,12),[0,-L,d*.034],t.black,'al6061','metal',.004,q)
  for(const x of [-1,1])socket(a,frame,'叉耳紧固 '+d+x,[.012*x,-L+.05,.0376*d],signAxis(d),.003,.0012)
  strut(label,'端部支座 '+d,[0,-L+.077,z],[0,-L+.077,d*.032],.014,.006,t.basalt,'al6061',.006)
 }
 guard(a,g,'股部冲压外皮',[[-.032,0,.032,.022],[-.045,0,.038,.029],[-.062,.002,.039,.032],
  [-.128,.002,.031,.029],[-.163,.001,.027,.024],[-.17,.002,.024,.021]],.0021,[-180,180],t.basalt,.026,26,.575)
 guard(a,g,'前缘警示护板',[[-.041,0,.038,.028],[-.061,.002,.042,.034],[-.089,.003,.038,.033],[-.139,.003,.032,.028]],
  .0024,[-48,48],t.amber,.013,14,.575)
 // Contoured sidecar with a replaceable upper guard and recessed fasteners.
 const sh:[number,number][]=[[-.032,-.044],[-.021,-.034],[.017,-.034],[.035,-.054],[.023,-.115],
   [.004,-.131],[-.019,-.126],[-.032,-.072]]
 part(g,'股部检修盖',plate(sh,.006,[],.0011),[0,0,side*.033],t.ceramic,'pom','paint',.016,expQ(X,-Math.PI/2),'cover')
 const id=(label.includes('前')?'F':'R')+(side>0?'R':'L')
 plaque(a,g,'关节编号',{design:'identity',width:.045,height:.018,title:id+'  /  02',base:t.basalt,signal:t.amber},
  [.001,-.062,side*.0365],outward(side),.00048,.002)
 for(const x of [-1,1]){
  socket(a,g,'股盖锁销 '+x,[.015*x,-.043,side*.0368],signAxis(side),.003,.0011)
  part(g,'检修防滑纹 '+x,block(.004,.026,.002,.0007),[.006*x,-.093,side*.0365],t.satin,'pom','matte',.0007,expQ(Z,-.17),'cover')
 }
 cable(label,'膝部总线',[[-.025,-.021,0],[-.041,-.069,0],[-.035,-.137,0],[-.025,-.164,0],[-.024,-.191,0]],.0037,t.black,.016)
 cable(label,'膝部馈电线',[[-.028,-.023,-.01*side],[-.04,-.075,-.01*side],[-.032,-.137,-.01*side],[-.024,-.188,-.01*side]],.0022,t.amber,.003)
 return a.build()
}
function shank(label:string,side:number,length:number){
 const a=new Assembly().group(label),{part,strut,cable}=fittings(a)
 servo(a,label,signAxis(-side),radii.knee,.047,.364)
 const x:V=[-.013,-.048,0],y:V=[0,-length+.022,0]
 part(label,'膝下夹座',block(.045,.046,.035,.009),[-.008,-.043,0],t.basalt,'al6061','brushed',.022)
 strut(label,'复合材料胫管',x,y,.016,.013,t.carbon,'cfrp').finish='carbon'
 const p:V=[.018,-.023,0],v:V=[.008,-length+.047,0]
 strut(label,'胫骨前撑',p,v,.006,.004,t.alloy,'al6061')
 collar(a,label,'前撑调节套',p,v,.45,.0075,.017,t.satin,.002)
 collar(a,label,'上锥套',x,y,.109,.018,.024,t.satin,.004)
 collar(a,label,'下锥套',x,y,.853,.018,.016,t.satin,.004)
 collar(a,label,'防尘封',x,y,.216,.0167,.005,t.amber,.001)
 guard(a,label,'膝下前罩',[[-.024,.002,.027,.02],[-.046,.001,.029,.021],[-.067,-.005,.028,.02],[-.107,-.006,.023,.017]],
  .002,[-70,70],t.satin,.009,16,.69)
 socket(a,label,'胫骨锁紧',[-.01,-.049,side*.0185],signAxis(side),.0038,.001)
 cable(label,'足压线缆',[[-.026,-.03,.005*side],[-.03,-.066,.005*side],[-.025,-.113,.005*side],[-.02,-.159,.005*side],[-.012,-length+.026,.005*side]],.00185,t.black,.004)
 strut(label,'足端止口',[-.001,-length+.027,0],[.006,-length+.054,0],.018,.014,t.basalt,'al6061',.008)
 footPad(a,label,[0,-length,0],radii.ankle)
 return a.build()
}
export function buildDog(payload=0,shaftScale=1,scout=false,field=false,eyeTrim=0,thermal=false){
 const b=new RobotBuilder(),height=.384,r=radii.ankle
 const root=b.link('躯干',-1,zero(),zero(),core(payload,scout,field,eyeTrim,thermal))
 for(const x of [-.158,0,.158])b.pad(root,[x,0,0],.067,0)
 b.pad(root,[.209,.003,0],.034,0)
 if(scout){b.pad(root,[.229,.011,0],.035,0);b.pad(root,[.214,.095,0],.031,0)}
 if(field&&!payload)b.pad(root,[.06,.084,0],.034,0)
 if(payload)b.pad(root,[.035,.093,0],.053,0)
 for(let i=0;i<4;i++){
  const name=names[i],side=i%2?1:-1,front=i<2?1:-1,chain=i+1
  const hip:V=[front*.187,0,side*.069],width=.083*side,a=.212,d=.215
  const roll=b.link(name+'髋外展',root,X,hip,fork(name+'髋架',side,width),-.91,.91)
  const pitch=b.link(name+'髋屈伸',roll,Z,[0,0,width],femur(name+'股骨',side,a),-2.23,1.48)
  const knee=b.link(name+'膝关节',pitch,Z,[0,-a,0],shank(name+'胫骨',side,d),.058,2.78,false,i===0?shaftScale:1)
  b.pad(roll,[0,0,side*.034],.038,chain)
  b.pad(pitch,zero(),.041,chain)
  b.pad(pitch,[0,-a*.49,0],.033,chain)
  b.pad(knee,zero(),.036,chain)
  b.pad(knee,[0,-d*.56,0],.019,chain)
  const sole:V=[0,-d,0]
  const pad=b.pad(knee,sole,r,chain,i,30500,103,.0013)
  b.legs.push({name,hip,side,width,a,b:d,bend:1,roll,pitch,knee,end:knee,sole,stance:[hip[0],-height+r,hip[2]+width],pads:[pad]})
 }
 return b.build('dog',height,0,0)
}
