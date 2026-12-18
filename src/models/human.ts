import {rescueHarness,rescueHelmet} from './field-kit.ts'
import {Assembly,block,tube,plate,lathe,ball,filletRect,axisZ} from '../geometry/assembly.ts'
import {X,Y,Z,zero,identity,add,fromTo,expQ,type V} from '../math/linear.ts'
import {addTerrainHead} from './terrain-head.ts'
import {RobotBuilder} from '../robotics/anatomy.ts'
import {fittings} from './hardware.ts'
import {servo,lensPair,signAxis} from './servo.ts'

const sideName=['左','右']
function pelvis(){
 const group='骨盆基座',a=new Assembly().group(group),{part,c,bolt}=fittings(a)
 part(group,'髋梁',plate(filletRect(.124,.288,.035),.038,[],.004),[0,.079,0],c.gun,'al6061','brushed',1.42)
 part(group,'前部包覆',block(.055,.071,.19,.021),[.05,.062,0],c.frost,'pom','paint',.168,identity(),'cover')
 part(group,'IMU',block(.042,.034,.062,.006),[0,.042,0],c.bus,'gfrp','matte',.114,identity(),'sensor')
 for(let i=0;i<2;i++)for(let j=0;j<2;j++)bolt(group,'上支架 '+i+j,[(i-.5)*.081,.1,(j-.5)*.215],.006)
 return a.build()
}
function drive(label:string,axis:V,r:number,L:number,mass:number,offset=zero()){
 const a=new Assembly().group(label)
 servo(a,label,axis,r,L,mass,offset)
 return a.build()
}
function torso(field:boolean){
 const label='主脊架',shell='胸甲',pack='供电与控制'
 const a=new Assembly().group(label).group(shell).group(pack),{part,c,bolt,cable,strut}=fittings(a)
 servo(a,label,Z,.055,.09,1.19)
 part(label,'背梁',block(.055,.269,.092,.012),[-.027,.159,0],c.gun,'al6061','metal',1.65)
 part(label,'肩带框架',block(.095,.077,.318,.026),[0,.279,0],c.silver,'al6061','brushed',1.47)
 part(pack,'主电源',block(.061,.199,.17,.013),[-.072,.161,0],c.graphite,'pom','matte',3.82,identity(),'inner')
 part(pack,'主机',block(.059,.174,.128,.012),[.036,.155,0],c.bus,'gfrp','matte',.792,identity(),'inner')
 part(shell,'上舱盖',block(.082,.202,.239,.038),[.055,.195,0],c.frost,'pom','paint',.437,identity(),'cover')
 part(shell,'电池盖',block(.029,.212,.19,.014),[-.099,.16,0],c.gun,'pom','matte',.223,identity(),'cover')
 for(const side of [-1,1]){
  strut(label,'肋条 '+side,[.005,.039,.038*side],[.017,.258,side*.12],.016,.011)
  cable(pack,'导线套 '+side,[[-.084,.197,side*.06],[-.072,.197,side*.097],[-.045,.097,side*.094],[0,.054,side*.053]],.006,c.graphite,.021)
  part(shell,'侧护板 '+side,block(.129,.168,.035,.015),[-.005,.193,side*.118],c.frost,'pom','paint',.148,identity(),'cover')
  for(let j=0;j<4;j++){
   part(shell,'网格 '+side+' '+j,block(.004,.005,.052,.001),[.096,.226-j*.012,side*.053],c.dark,'pom','matte',.002,identity(),'cover')
   bolt(label,'锁定销 '+side+' '+j,[(j%2-.5)*.042,j<2?.087:.229,side*.136],.005,axisZ)
  }
 }
 if(field)rescueHarness(a)
 part(shell,'石墨色中脊',block(.005,.061,.013,.002),[.096,.203,0],c.dark,'pom','paint',.003,identity(),'cover')
 part(shell,'灯带 1 心跳',block(.006,.017,.017,.003),[.097,.257,0],0xa1ffef,'glass','led',.004,identity(),'sensor')
 return a.build()
}
function head(scout:boolean,field:boolean){
 const label='云台',shell='头盔',vision='立体视觉'
 const a=new Assembly().group(label).group(shell).group(vision),{part,c}=fittings(a)
 servo(a,label,Z,.038,.08,.356)
 const profile:[number,number][]=[[.067,-.016],[.075,-.016],[.091,.012],[.091,.066],[.084,.092],[.063,.114],[.031,.123],[0,.125],[0,.119],[.032,.118],[.06,.109],[.079,.089],[.085,.064],[.085,.013]]
 part(shell,'头部整流罩',lathe(profile),[-.004,.046,0],c.frost,'pom','paint',.314,identity(),'cover')
 part(shell,'雷达视窗',block(.063,.087,.163,.031),[.058,.078,0],c.dark,'pom','matte',.106,identity(),'cover')
 if(field)rescueHelmet(a)
 if(scout)addTerrainHead(a,true)
 else lensPair(a,vision,.077,.077,.119)
 for(const s of [-1,1]){
  part(label,'听觉阵列 '+s,tube(.037,.013,.019),[-.012,.063,.09*s],c.gun,'al6061','metal',.04,axisZ,'sensor')
  part(label,'标识环 '+s,tube(.032,.003,.028),[-.012,.063,.098*s],c.silver,'al6061','brushed',.006,axisZ,'sensor')
 }
 return a.build()
}
function limb(label:string,length:number,side:number,upper:boolean,leg:boolean){
 const a=new Assembly().group(label),{part,strut,bolt,cable,c}=fittings(a)
 const r=leg?(upper?.057:.051):(upper?.041:.036)
 const w=leg?.043:.031
 servo(a,label,signAxis(upper?side:-side),r,w*1.45,leg?(upper?1.31:1.09):.465,[0,0,upper?side*w*.59:0])
 for(const z of [-1,1]){
  strut(label,'侧梁 '+z,[-r*.42,-r*.5,w*z*.67],[0,-length+.026,w*z*.48],w*.29,w*.19,c.carbon,'cfrp')
  bolt(label,'结构销 '+z,[0,-length+.037,w*.74*z],.004,axisZ)
 }
 const profile:[number,number][]=[[.53,.04],[.67,.04],[.85,.24],[1,.59],[.93,.77],[.85,.8],[.71,.79],[.82,.58],[.72,.25]]
 part(label,'侧护板',lathe(profile.map(([x,y])=>[x*r,(-1+y)*length]),32),[.003,0,0],upper?c.frost:c.gun,'pom','paint',leg?.374:.175,identity(),'cover')
 part(label,'下叉',block(r*1.24,r*.96,1.29*w,.009),[0,-length+r*.45,0],c.gun,'al6061','brushed',leg?.28:.142)
 part(label,'外侧标识环',tube(.814*r,.014,.7*r),[.003,-length*.87,0],c.silver,'pom','paint',.027,identity(),'cover')
 cable(label,'控制总线',[[-r*.82,-.023,0],[-r*1.05,-length*.45,0],[-r*.83,-length*.81,0],[-.022,-length+.032,0]],.004,c.dark,.021)
 return a.build()
}
function hand(label:string,payload:number){
 const a=new Assembly().group(label),{part,c}=fittings(a)
 servo(a,label,Y,.031,.038,.185)
 part(label,'掌板',block(.072,.073,.038,.012),[0,-.049,0],c.gun,'al6061','metal',.118)
 for(let i=0;i<4;i++){
  const x=(i-1.5)*.016,L=.053-.007*Math.abs(i-1.5)
  part(label,'夹指 '+i,block(.013,L,.024,.006),[x,-.078-L*.5,0],c.graphite,'pom','matte',.027,identity(),'actuator')
  part(label,'指垫 '+i,block(.012,.02,.005,.002),[x,-.078-L+.009,.012],c.rubber,'rubber','rubber',.004)
 }
 part(label,'拇指',block(.014,.053,.026,.006),[.04,-.067,.014],c.silver,'al6061','brushed',.043,expQ(Z,.48))
 if(payload>0){
  part(label,'把手',tube(.013,.113),[.019,-.103,.021],c.gun,'al6061','metal',payload*.09,fromTo(Y,X))
  for(const s of [-1,1])part(label,'负重盘 '+s,tube(.053,.019,.011),[.019+.055*s,-.103,.021],c.dark,'ss304','metal',payload*.455,fromTo(Y,X))
 }
 return a.build()
}
function shoe(label:string){
 const a=new Assembly().group(label),{part,c,bolt}=fittings(a)
 servo(a,label,X,.033,.084,.46)
 part(label,'足底框架',plate(filletRect(.258,.125,.027),.021,[],.003),[0,-.045,0],c.gun,'al6061','brushed',.396)
 part(label,'趾罩',block(.114,.056,.113,.026),[.058,-.029,0],c.frost,'pom','paint',.092,identity(),'cover')
 for(const i of [-1,1])for(const z of [-1,1]){
  const p:V=[.103*i,-.068,.044*z]
  part(label,'柔性脚垫 '+i+' '+z,ball(.022),p,c.rubber,'rubber','rubber',.04)
  part(label,'测力座 '+i+' '+z,tube(.022,.012),add(p,[0,.013,0]),c.gun,'ss304','metal',.033,identity(),'sensor')
  bolt(label,'紧固 '+i+' '+z,add(p,[0,.035,0]),.004)
 }
 return a.build()
}
export function buildHuman(payload=0,shaftScale=1,scout=false,field=false){
 const b=new RobotBuilder(),height=.748,a=.347,d=.355
 const root=b.link('骨盆',-1,zero(),zero(),pelvis())
 for(const side of [-1,1])b.pad(root,[0,.046,side*.072],.071,0,undefined,92000,380)
 for(let i=0;i<2;i++){
  const name=sideName[i],side=i?1:-1,hip:V=[0,0,side*.096],chain=i+1
  const yaw=b.link(name+'髋回旋',root,Y,hip,drive(name+'髋回旋',Y,.047,.046,.924,[0,.034,0]),-.91,.91,true)
  const roll=b.link(name+'髋外展',yaw,X,zero(),drive(name+'髋外展',X,.047,.053,.993,[-.043,0,0]),-.87,.87,true)
  const pitch=b.link(name+'髋屈伸',roll,Z,zero(),limb(name+'大腿',a,side,true,true),-1.54,2.19,true)
  const knee=b.link(name+'膝关节',pitch,Z,[0,-a,0],limb(name+'小腿',d,side,false,true),-2.6,-.045,true,i===0?shaftScale:1)
  const ankle=b.link(name+'踝屈伸',knee,Z,[0,-d,0],drive(name+'踝屈伸',Z,.042,.069,.789),-1.04,1.04,true)
  const end=b.link(name+'踝侧倾',ankle,X,zero(),shoe(name+'足'),-.61,.61,true)
  b.pad(pitch,[0,-a*.53,0],.054,chain,undefined,72000,270)
  b.pad(knee,zero(),.055,chain,undefined,72000,270)
  b.pad(knee,[0,-d*.47,0],.051,chain)
  b.pad(ankle,zero(),.04,chain)
  const pads:number[]=[]
  for(const x of [-1,1])for(const z of [-1,1])pads.push(b.pad(end,[.103*x,-.068,.044*z],.022,chain,i,46200,169,.00145))
  b.legs.push({name:name+'足',side,hip,width:0,a,b:d,bend:-1,yaw,roll,pitch,knee,ankle,ankleRoll:end,end,sole:[0,-.09,0],stance:[0,-height,hip[2]],pads})
 }
 const waist=b.link('腰回旋',root,Y,[0,.114,0],drive('腰回旋',Y,.063,.039,1.1),-.8,.8,true)
 const chest=b.torso=b.link('腰俯仰',waist,Z,[0,.056,0],torso(field),-.71,.58,true)
 b.joints[waist-1].group=b.joints[chest-1].group='waist'
 for(const y of [.106,.232])for(const s of [-1,1])b.pad(chest,[0,y,s*.058],.091,0,undefined,110000,430)
 for(let i=0;i<2;i++){
  const side=i?1:-1,name=sideName[i],chain=i+3
  const shoulder=b.link(name+'肩外展',chest,X,[0,.278,.178*side],drive(name+'三角肌',X,.044,.074,.532),-1.75,1.75,false,1,-.16*side)
  const arm=b.link(name+'肩屈伸',shoulder,Z,[0,0,.026*side],limb(name+'上臂',.259,side,true,false),-1.2,2.88,false,1,-.087)
  const elbow=b.link(name+'肘屈伸',arm,Z,[0,-.259,0],limb(name+'前臂',.236,side,false,false),.025,2.45,false,1,payload?.79:.31)
  const wrist=b.link(name+'腕回旋',elbow,Y,[0,-.236,0],hand(name+'手',payload*.5),-1.62,1.62)
  for(const j of [shoulder,arm,elbow])b.joints[j-1].group='arm'
  b.joints[wrist-1].group='distal'
  b.pad(arm,[0,-.068,0],.046,chain);b.pad(elbow,zero(),.043,chain);b.pad(elbow,[0,-.128,0],.039,chain)
  b.pad(wrist,[0,-.052,0],.041,chain);b.pad(wrist,[.018,-.1,.015],payload?.063:.029,chain)
 }
 const neck=b.link('颈回旋',chest,Y,[0,.344,0],drive('颈回旋',Y,.043,.07,.398),-1.45,1.45)
 const skull=b.link('头俯仰',neck,Z,[0,.043,0],head(scout,field),-.63,.55)
 b.joints[neck-1].group=b.joints[skull-1].group='distal'
 if(field)b.pad(chest,[-.1,.172,0],.055,0)
 if(scout){b.pad(skull,[.108,.064,0],.039,0);b.pad(skull,[.078,.147,0],.037,0)}
 b.pad(skull,[0,.082,0],.094,0)
 return b.build('human',height,.088,.206)
}
