import {Assembly,block,plate,tube,lathe,filletRect,circlePattern,type Point2} from '../geometry/assembly.ts'
import {box,sphere} from '../geometry/shapes.ts'
import {zero,X,Y,Z,expQ,mul,rotate,fromTo,identity,add,type V} from '../math/linear.ts'
import {expeditionKit,suspensionPack} from './dune-kit.ts'
import {expeditionWheel,steeringUpright} from './dune-wheel.ts'
import {fittings} from './hardware.ts'
import {treadRadius} from '../vehicle/tread.ts'

export const wheelbase=.62,track=.54,hubHeight=-.079
export const corners=['左前','右前','左后','右后']
export const corner=(i:number):V=>[i<2?wheelbase/2:-wheelbase/2,hubHeight,(i%2?1:-1)*track/2]
export const radius=treadRadius
const zTurn=fromTo(Y,Z),xTurn=fromTo(Y,X)
export function buildWheel(i:number){
 const a=new Assembly(),{part,bolt,c}=fittings(a)
 const side=corners[i],tire=side+'轮胎',hub=side+'轮组',brake=side+'制动'
 for(const name of [tire,hub,brake])a.group(name)
 // Meridional section in metres, revolved around the axle.
 const profile:Point2[]=[[.073,-.033],[.081,-.04],[.099,-.0425],[.117,-.04],[.125,-.033],[.129,-.025],[.129,.025],
  [.125,.033],[.117,.04],[.099,.0425],[.081,.04],[.073,.033],[.073,.024],[.086,.028],[.111,.028],[.12,.021],[.12,-.021],[.111,-.028],[.086,-.028],[.073,-.024]]
 part(tire,'胎体与胎圈',lathe(profile),zero(),c.rubber,'rubber','rubber',.78,zTurn,'load',sphere(radius))
 for(let k=0;k<24;k++){
  for(const sign of [-1,1]){
   const q=expQ(Z,(k+sign*.16)*Math.PI/12)
   part(tire,'块纹 '+k+' '+sign,block(.019,.006,.036,.0015),rotate(q,[0,.13075,.018*sign]),0x25272a,'rubber','rubber',.0029,mul(q,expQ(Y,sign*.44)))
  }
 }
 part(hub,'双肩轮辋',lathe([[.069,-.036],[.076,-.036],[.076,-.031],[.072,-.028],[.072,.028],[.076,.031],[.076,.036],[.069,.036],[.067,.027],[.067,-.027]]),zero(),c.gun,'al6061','brushed',undefined,zTurn)
 part(hub,'花键轴套',tube(.024,.063,.009),zero(),c.silver,'al6061','brushed',undefined,zTurn)
 for(let k=0;k<6;k++){
  const q=expQ(Z,k*Math.PI/3)
  part(hub,'辐条 '+k,block(.013,.051,.018,.003),rotate(q,[0,.045,0]),c.silver,'al6061','brushed',undefined,mul(q,expQ(Z,.18)))
  for(const sign of [-1,1])bolt(hub,'轮毂螺母 '+k+' '+sign,rotate(q,[0,.017,sign*.033]),.0042,zTurn)
 }
 for(const sign of [-1,1]){
  part(hub,'轴承 '+sign,tube(.016,.007,.009),[0,0,.027*sign],c.graphite,'ss304','metal',undefined,zTurn,'inner')
  part(tire,'侧壁筋 '+sign,tube(.101,.001,.097),[0,0,.0423*sign],0x3b3e41,'rubber','rubber',undefined,zTurn)
  part(brake,'通风盘 '+sign,plate(filletRect(.104,.104,.052,10),.0024,[{x:0,z:0,r:.025},...circlePattern(12,.041,.004)],.00035),[0,0,.017*sign],c.gun,'ss304','metal',undefined,zTurn)
 }
 return a.build()
}
export type MemberLink={part:string;index:number;a:V;b:V;fixedLength?:boolean}
export function buildRover(payload=0,shift=0,expedition=false){
 const a=new Assembly(),{part,bolt,strut,coil,cable,c}=fittings(a),links:MemberLink[]=[]
 const keel='承载车架',battery='电源与逆变',body='车身护板',deck='载荷平台',sense='感知桅杆',nose='后部防护',front='前部防护',drive='驱动与差速'
 for(const name of [keel,battery,body,deck,sense,nose,front,drive])a.group(name)
 const holes=[-.32,-.22,-.12,0,.12,.22,.32].flatMap(x=>[-.142,.142].map(z=>({x,z,r:.0032})))
 part(keel,'底板',plate(filletRect(.813,.318,.038),.005,holes,.0007),[0,-.032,0],c.gun,'al6061','brushed',undefined,identity(),'load',box(.798,.014,.308))
 for(const s of [-1,1]){
  part(keel,'纵梁 '+s,block(.778,.043,.021,.003),[0,-.007,s*.144],c.graphite,'al6061','brushed',.62)
  for(let j=0;j<3;j++)part(keel,'加强筋 '+s+' '+j,block(.744,.004,.006,.001),[0,-.016+.011*j,s*.155],c.silver,'al6061','brushed')
  const panel=plate([[-.384,-.015],[.38,-.015],[.345,.061],[.27,.104],[-.31,.104],[-.379,.072]],.004,[],.0007)
  part(body,'侧护板 '+s,panel,[0,0,s*.163],c.frost,'al6061','paint',.54,expQ(X,-Math.PI/2),'cover')
  part(body,'防擦胶条 '+s,block(.706,.016,.01,.003),[0,.003,s*.168],c.graphite,'rubber','rubber',.14)
  for(let j=0;j<9;j++)part(body,'散热栅 '+s+' '+j,block(.008,.035,.004,.001),[-.243+.016*j,.055,s*.166],c.dark,'pom','matte',.001,expQ(Z,-.33),'cover')
  for(let k=0;k<5;k++)bolt(body,'侧盖螺栓 '+s+' '+k,[-.29+.145*k,.087,s*.166],.0032,zTurn)
  part(keel,'减速桥梁 '+s,block(.07,.024,.371,.003),[s*.31,-.016,0],c.silver,'al6061','brushed',.46)
  part(drive,'行星减速机 '+s,tube(.04,.084),[s*.306,.03,0],c.gun,'reducer','metal',.83,zTurn,'actuator')
  part(drive,'永磁电机 '+s,tube(.039,.089),[s*.306,.03,.091*s],c.silver,'motor','brushed',1.03,zTurn,'actuator')
  for(let i=0;i<5;i++)part(drive,'散热片 '+s+' '+i,tube(.042,.003,.038),[s*.306,.03,s*(.059+i*.015)],c.dark,'al6061','metal',undefined,zTurn,'inner')
  const guard=s>0?front:nose,extension=s>0?.076:0
  part(guard,'缓冲器 '+s,block(.067,.077,.349,.014),[s*.407+extension,.006,0],c.graphite,'pom','matte',.55,identity(),'load',true)
  part(guard,'铝合金护杠 '+s,block(.013,.038,.29,.006),[s*.443+extension,.003,0],c.gun,'al6061','brushed',.21,identity(),'load',true)
  for(const side of [-1,1]){
   if(s>0)for(const row of [-1,1]){
    const base:V=[.377,.006+.016*row,.107*side],end=add(base,[.078,0,0])
    const shape=part(keel,'吸能盒 '+side+' '+row,block(.078,.0036,.021,.0007),[.416,base[1],base[2]],c.silver,'al6061','brushed')
    links.push({part:shape.name,index:4,a:base,b:end})
   }
   part(guard,'大灯壳 '+s+' '+side,block(.024,.037,.091,.008),[s*.421+extension,.057,side*.101],c.dark,'pom','matte',.046)
   part(guard,'灯带 '+s+' '+side,block(.009,.009,.076,.004),[s*.435+extension,.06,side*.101],s>0?0xfff6e2:0xaf3435,'glass','led',.009,identity(),'sensor')
   bolt(guard,'拖钩销 '+s+' '+side,[s*.45+extension,-.004,side*.13],.005,xTurn)
  }
  part(body,'端部导流罩 '+s,block(.092,.034,.325,.013),[s*.354,.077,0],c.frost,'pom','paint',.39,expQ(Z,-s*.39),'cover',true)
  part(battery,'磷酸铁锂模块 '+s,block(.32,.083,.103,.007),[0,.018,s*.064],c.graphite,'pack','matte',3.8,identity(),'inner')
  for(const end of [-1,1]){
   part(battery,'极柱 '+s+' '+end,tube(.009,.01),[end*.133,.064,s*.072],end<0?c.silver:c.bronze,'copper','metal',.014,identity(),'inner')
   cable(battery,'直流母线 '+s+' '+end,[[end*.133,.07,s*.072],[end*.16,.075,s*.095],[end*.214,.054,s*.068],[end*.297,.061,s*.062]],.0035,s>0?0x762925:0x1f2528,.046)
  }
  part(battery,'电机驱动器 '+s,block(.062,.063,.127,.004),[s*.207,.012,0],c.silver,'inverter','brushed',.49,identity(),'inner')
 }
 part(keel,'转向机',block(.038,.026,.244,.004),[.253,-.051,0],c.gun,'servo','brushed',.34,identity(),'actuator')
 part(body,'上舱盖',plate(filletRect(.63,.33,.024),.012,[],.002),[0,.1,0],c.frost,'pom','paint',.92,identity(),'cover',box(.608,.126,.32))
 part(deck,'载荷导轨底座',plate(filletRect(.408,.264,.022),.009,[-1,1].flatMap(s=>[-1,1].map(k=>({x:.18*s,z:.113*k,r:.004}))),.001),[-.055,.113,0],c.gun,'al6061','brushed',.85)
 for(const s of [-1,1]){
  part(deck,'滑轨 '+s,block(.4,.017,.019,.0025),[-.055,.123,s*.104],c.silver,'al6061','metal')
  for(let k=0;k<6;k++)bolt(deck,'锁销 '+s+' '+k,[-.224+.067*k,.133,s*.104],.003)
 }
 if(payload>0)part(deck,'附加载荷',block(.157,.106,.166,.01),[shift,.173,0],c.bronze,'payload','matte',payload,identity(),'load',true)
 part(sense,'三角支座',block(.104,.026,.146,.008),[.221,.12,0],c.dark,'al6061','brushed',.18)
 part(sense,'雷达柱',tube(.024,.118,.019),[.221,.182,0],c.silver,'al6061','brushed',undefined,identity(),'load',true)
 part(sense,'激光雷达壳体',tube(.048,.063),[.221,.247,0],c.gun,'sensor','metal',.36,identity(),'sensor',true)
 part(sense,'雷达视窗',tube(.049,.03,.047),[.221,.249,0],c.lens,'glass','glass',.035,identity(),'sensor')
 part(sense,'雷达防尘盖',tube(.047,.007),[.221,.28,0],c.frost,'pom','paint',.03)
 part(sense,'双目壳体',block(.058,.045,.16,.009),[.261,.171,0],c.graphite,'pom','matte',.13,identity(),'sensor')
 for(const sign of [-1,1]){
  part(sense,'镜头座 '+sign,tube(.019,.017,.011),[.294,.171,.047*sign],c.silver,'al6061','brushed',undefined,xTurn,'sensor')
  part(sense,'镜片 '+sign,tube(.012,.006),[.302,.171,.047*sign],c.lens,'glass','glass',.012,xTurn,'sensor')
  part(sense,'无线天线 '+sign,tube(.003,.145),[-.287,.181,.11*sign],c.graphite,'rubber','rubber',.021,expQ(Z,.2),'sensor')
 }
 for(let i=0;i<4;i++){
  const group=corners[i]+'悬架',hub=corner(i),x=hub[0],s=Math.sign(hub[2])
  a.group(group)
  const link=(name:string,A:V,B:V,r:number,m:number,color:number)=>{
   const piece=strut(group,name,A,B,r,r*.6,color,'al6061',m)
   links.push({part:piece.name,index:i,a:A,b:B})
  }
  const mid=add(hub,[0,0,-s*.054])
  for(const side of [-1,1])for(const height of [-1,1]){
   const base:V=[x+.056*side,hubHeight+.03*height+.021,s*.138]
   const end=add(mid,[0,.028*height,0])
   link('摆臂 '+height+' '+side,base,end,.007,.039,c.silver)
   part(group,'内铰 '+height+' '+side,tube(.011,.016,.004),base,c.gun,'ss304','brushed',undefined,xTurn,'fastener')
  }
  const top:V=[x,.059,s*.18],bottom:V=[x,-.093,s*.205]
  link('减振芯杆',top,bottom,.005,.054,c.chrome)
  const oil=strut(group,'油缸',top,add(top,[0,-.072,s*.012]),.011,.005,c.gun,'al6061',.086)
  const spring=coil(group,'螺旋弹簧',top,bottom,.029,.0023,9)
  if(expedition){
   links.push({part:oil.name,index:i,a:top,b:bottom,fixedLength:true})
   spring.color=0xe0c359
   suspensionPack(a,group,hub,i,links)
  }
  links.push({part:spring.name,index:i,a:top,b:bottom})
  link('半轴',[x,-.043,s*.075],hub,.008,.122,c.gun)
  link('横拉杆',[x-.045,-.055,s*.118],add(mid,[-.036,.001,0]),.0045,.059,c.silver)
  part(group,'支架',block(.043,.023,.03,.004),top,c.graphite,'al6061','metal',.055)
  bolt(group,'调节螺母',add(top,[0,.013,0]),.008)
 }
 if(expedition)expeditionKit(a,links,payload)
 const model=a.build(c=>c.group!==front),guard=a.build(c=>c.group===front)
 // Enclose the battery bay from the lower rails to the top skin.
 const bay=model.colliders.find(c=>c.tag.endsWith('上舱盖'))!
 bay.offset[1]=.043-model.props.center[1]
 const uprights=expedition?corners.map((name,i)=>steeringUpright(name,Math.sign(corner(i)[2]))):[]
 return {model,guard,uprights,wheels:corners.map((name,i)=>expedition?expeditionWheel(name,Math.sign(corner(i)[2])):buildWheel(i)),links}
}
