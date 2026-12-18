import {patrolPack} from './field-kit.ts'
import {Assembly,block,plate,tube,axisZ,filletRect} from '../geometry/assembly.ts'
import {X,Z,Y,expQ,zero,identity,fromTo,type V} from '../math/linear.ts'
import {addTerrainHead} from './terrain-head.ts'
import {RobotBuilder} from '../robotics/anatomy.ts'
import {fittings} from './hardware.ts'
import {servo,lensPair,footPad,signAxis} from './servo.ts'
const radii={ankle:.027,hip:.041,knee:.035}
const names=['左前','右前','左后','右后']
function core(payload:number,scout:boolean,field:boolean){
 const a=new Assembly(),{part,c,bolt,strut,cable}=fittings(a)
 const spine='主承力框架',energy='能源单元',skin='机身包覆',sight='双目测距',compute='控制与通讯'
 for(const g of [spine,energy,skin,sight,compute])a.group(g)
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
  part(skin,'侧护板 '+side,block(.265,.111,.014,.0065),[-.006,0,.081*side],c.frost,'pom','paint',.114,identity(),'cover')
  part(skin,'石墨色中脊 '+side,block(.186,.009,.003,.001),[-.028,.018,.088*side],c.graphite,'pom','paint',.003,identity(),'cover')
  for(let i=0;i<5;i++)part(skin,'进风口 '+side+' '+i,block(.006,.027,.003,.001),[.054+i*.012,-.012,side*.088],c.dark,'pom','matte',.001,expQ(Z,-.29),'cover')
  cable(compute,'电源线 '+side,[[.074,.024,z],[.087,.015,z],[.12,0,z]],.003,c.graphite,.018)
  const q=fromTo(Y,X)
  part(skin,'尾部反光 '+side,tube(.012,.009,0),[-.211,0,.043*side],0xe44948,'pom','led',.004,q,'cover')
 }
 part(skin,'上舱盖',plate(filletRect(.397,.153,.035),.022,[],.004),[-.006,.059,0],c.frost,'pom','paint',.216,identity(),'cover')
 for(let i=0;i<8;i++)part(skin,'散热片 '+i,block(.006,.006,.092,.001),[-.118+i*.012,.071,0],c.gun,'al6061','brushed',.008,identity(),'cover')
 part(skin,'尾罩',block(.053,.102,.146,.021),[-.183,.004,0],c.graphite,'pom','matte',.119,identity(),'cover')
 part(skin,'鼻罩',block(.071,.119,.149,.027),[.178,.008,0],c.frost,'pom','paint',.143,identity(),'cover')
 for(const side of [-1,1])strut(spine,'底部缓冲 '+side,[-.169,-.061,.055*side],[.169,-.061,.055*side],.007,0,c.rubber,'rubber')
 if(field)patrolPack(a,!!payload)
 if(scout)addTerrainHead(a,false)
 else lensPair(a,sight,.218,.008,.123)
 if(payload>0){
  a.group('负载托盘')
  part('负载托盘','配重',block(.18,.069,.119,.013),[.034,.112,0],c.gun,'ss304','metal',payload)
 }
 return a.build()
}
function fork(label:string,side:number,width:number){
 const a=new Assembly().group(label),{part,c,bolt}=fittings(a)
 servo(a,label,X,radii.hip,.051,.497,[0,0,.027*side])
 part(label,'横向导架',block(.048,.059,.068,.012),[0,0,.059*side],c.graphite,'al6061','metal',.084)
 part(label,'支承轴套',tube(.032,.018,.014),[0,0,width-.014*side],c.gun,'al6061','brushed',.046,axisZ)
 for(const y of [-1,1])bolt(label,'锁止 '+y,[.025,.021*y,side*.071],.003,fromTo(Y,X))
 return a.build()
}
function femur(label:string,side:number,length:number){
 const a=new Assembly().group(label),{part,c,bolt,cable}=fittings(a)
 servo(a,label,signAxis(side),radii.hip,.048,.529)
 const outline:[number,number][]=[[-.032,.006],[-.036,-.041],[-.021,-length+.009],[-.013,-length-.016],[.02,-length-.017],[.034,-length+.019],[.029,-.024],[.021,.008]]
 for(const d of [-1,1]){
  const z=d*.018
  part(label,'结构肋 '+d,plate(outline,.006,[{x:0,z:-.09,r:.012},{x:0,z:-.136,r:.009}],.001),[0,0,z],c.gun,'al6061','brushed',.089,expQ(X,-Math.PI/2))
  for(const i of [0,1])bolt(label,'支承销 '+d+' '+i,[.016*(i*2-1),-.05,z+d*.005],.003,axisZ)
 }
 part(label,'侧护板',block(.061,.123,.029,.012),[-.001,-.11,0],c.frost,'pom','paint',.049,identity(),'cover')
 part(label,'防擦胶条',block(.012,.101,.005,.002),[-.017,-.116,side*.022],c.rubber,'rubber','rubber',.006,identity(),'cover')
 cable(label,'膝部总线',[[.029,-.022,0],[.037,-.078,0],[.036,-.145,0],[.027,-.194,0]],.0035,c.dark,.019)
 return a.build()
}
function shank(label:string,side:number,length:number){
 const a=new Assembly().group(label),{part,c,strut}=fittings(a)
 servo(a,label,signAxis(-side),radii.knee,.047,.364)
 const x:V=[-.013,-.048,0],y:V=[0,-length+.022,0]
 part(label,'膝下套',block(.049,.062,.035,.01),[-.006,-.036,0],c.gun,'al6061','brushed',.05)
 strut(label,'胫管',x,y,.016,.013,c.carbon,'cfrp')
 strut(label,'胫骨前撑',[.018,-.023,0],[.008,-length+.047,0],.006,.004,c.gun,'al6061')
 part(label,'胫管标识环',tube(.0168,.012,.016),[-.009,-.092,0],c.silver,'pom','paint',.003,expQ(Z,.08))
 footPad(a,label,[0,-length,0],radii.ankle)
 return a.build()
}
export function buildDog(payload=0,shaftScale=1,scout=false,field=false){
 const b=new RobotBuilder(),height=.384,r=radii.ankle
 const root=b.link('躯干',-1,zero(),zero(),core(payload,scout,field))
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
