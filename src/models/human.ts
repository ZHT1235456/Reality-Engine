import {humanLimb as limb,humanHand as hand,humanShoe as shoe,soleRadius,solePoints} from './human-limb.ts'
import {guard,socket,slats,trim as t} from './robot-trim.ts'
import {plaque,nose,outward} from './finish.ts'
import {rescueHarness,rescueHelmet} from './field-kit.ts'
import {Assembly,block,tube,plate,filletRect,axisZ} from '../geometry/assembly.ts'
import {X,Y,Z,zero,identity,scale,type V} from '../math/linear.ts'
import {addTerrainHead,installStereo} from './terrain-head.ts'
import {RobotBuilder} from '../robotics/anatomy.ts'
import {fittings} from './hardware.ts'
import {servo} from './servo.ts'

const sideName=['左','右']
function pelvis(){
 const group='骨盆基座',a=new Assembly().group(group),{part,c,bolt}=fittings(a)
 part(group,'髋梁',plate(filletRect(.124,.288,.035),.038,[],.004),[0,.079,0],c.gun,'al6061','brushed',1.42)
 const shell='髋部护具'
 a.group(shell)
 guard(a,shell,'髋部前甲',[[.104,0,.056,.116],[.09,0,.078,.151],[.063,.003,.084,.148],[.041,.009,.074,.097],[.031,.014,.061,.072]],
  .003,[-110,110],t.ceramic,.10,28,.55)
 guard(a,shell,'腰侧缓冲',[[.103,0,.063,.118],[.09,0,.081,.154],[.076,0,.085,.156]],.0034,[51,309],t.basalt,.046,28,.55,'rubber')
 part(shell,'主锁扣',plate(filletRect(.092,.036,.009),.011,[],.001),[.088,.068,0],t.black,'al6061','paint',.015,nose(),'cover')
 for(const s of [-1,1]){
  socket(a,shell,'锁销 '+s,[.094,.068,s*.034],X,.0031,.0008)
  part(shell,'卡扣 '+s,block(.005,.018,.007,.001),[.095,.068,s*.023],t.ember,'al6061','paint',.0027,identity(),'cover')
 }
 plaque(a,shell,'定位标',{design:'brand',width:.032,height:.021,base:t.black,signal:t.ceramic},[.094,.068,0],nose())
 part(group,'IMU',block(.042,.034,.062,.006),[0,.042,0],c.bus,'gfrp','matte',.114,identity(),'sensor')
 for(let i=0;i<2;i++)for(let j=0;j<2;j++)bolt(group,'上支架 '+i+j,[(i-.5)*.081,.1,(j-.5)*.215],.006)
 return a.build()
}
function drive(label:string,axis:V,r:number,L:number,mass:number,offset=zero(),shoulder=0){
 const a=new Assembly().group(label)
 const {part}=fittings(a)
 // Retain the drive-unit mass budget when replacing a plain housing
 // by an external collar or impact shield.
 if(shoulder){
  const z=shoulder
  const sleeve=label+' · 肩部防撞罩'
  a.group(sleeve)
  guard(a,sleeve,'三角肌上罩',[[.059,.001,.023,.021,.027*z],[.054,.001,.043,.038,.027*z],
   [.041,.001,.055,.05,.027*z],[.022,.001,.061,.058,.027*z],[.009,.002,.06,.058,.027*z]],
   .0028,[-180,180],t.ceramic,.037,28,.694)
  part(sleeve,'上罩压盖',plate(filletRect(.051,.049,.018),.006,[],.001),[0,.057,.027*z],t.ceramic,'pom','paint',.01,identity(),'cover')
  guard(a,sleeve,'肩罩缓冲唇',[[.016,.002,.061,.059,.027*z],[.009,.002,.062,.059,.027*z],[.004,.002,.058,.056,.027*z]],
   .0027,[-180,180],t.ember,.007,28,.694,'rubber')
  for(const s of [-1,1])socket(a,sleeve,'锁销 '+s,[s*.015,.0605,.027*z],Y,.003,.0007)
  mass-=.0554
 }else if(label==='颈回旋'){
  guard(a,label,'颈部密封套',[[-.034,0,.064,.074],[-.022,0,.07,.081],[-.016,0,.065,.071],[-.009,0,.056,.061],[.023,0,.048,.051]],
   .003,[-180,180],t.basalt,.025,32,.89,'rubber')
  for(let i=0;i<3;i++){
   const rho=.056-i*.003
   part(label,'软防护褶 '+i,tube(rho,.005,rho-.008,32),[0,-.004+.009*i,0],i===0?t.satin:t.black,'rubber','rubber',.004,identity(),'cover')
  }
  mass-=.037
 }else if(label==='腰回旋'){
  guard(a,label,'腰封',[[-.015,0,.073,.1],[-.009,0,.079,.105],[.007,0,.078,.093],[.018,0,.073,.079]],
   .003,[-180,180],t.basalt,.031,32,.755,'rubber')
  part(label,'回转支座',tube(.072,.009,.06,40),[0,.013,0],t.satin,'al6061','brushed',.024)
  mass-=.055
 }
 servo(a,label,axis,r,L,mass,offset)
 return a.build()
}
function torso(field:boolean){
 const label='主脊架',shell='胸甲',pack='供电与控制'
 const a=new Assembly().group(label).group(shell).group(pack),{part,c,cable,strut}=fittings(a)
 servo(a,label,Z,.055,.09,1.19)
 part(label,'背梁',block(.055,.269,.092,.012),[-.027,.159,0],c.gun,'al6061','metal',1.65)
 part(label,'肩带框架',block(.095,.077,.318,.026),[0,.279,0],c.silver,'al6061','brushed',1.47)
 part(pack,'主电源',block(.061,.199,.17,.013),[-.072,.161,0],c.graphite,'pom','matte',3.82,identity(),'inner')
 part(pack,'主机',block(.059,.174,.128,.012),[.036,.155,0],c.bus,'gfrp','matte',.792,identity(),'inner')
 // Narrow lower trunk, broad shoulder yoke. Both pieces are open to
 // the longitudinal frame and removable from the CAD hierarchy.
 guard(a,shell,'锁骨整流壳',[[.322,.001,.053,.079],[.309,.003,.074,.127],[.285,.007,.088,.15],
  [.246,.009,.1,.149],[.215,.008,.099,.141],[.172,.005,.095,.134],[.16,.004,.092,.131]],
  .0032,[-96,96],t.ceramic,.302,32,.60)
 guard(a,shell,'肋侧护片',[[.156,.004,.091,.129],[.13,.004,.092,.123],[.092,.002,.079,.111],[.079,.001,.076,.104]],
  .0031,[-99,99],t.pearl,.108,32,.58)
 guard(a,shell,'下腹隔振裙',[[.123,.002,.08,.113],[.091,0,.079,.105],[.061,0,.073,.088],
  [.042,0,.068,.077],[.023,0,.061,.058]],.0036,[-100,100],t.black,.060,26,.65,'rubber')
 for(let j=0;j<3;j++){
  const y=.036+.018*j
  guard(a,shell,'风琴褶 '+j,[[y+.009,0,.07+j*.005,.073+.012*j],[y+.004,0,.074+j*.005,.076+.012*j],[y,0,.068+j*.005,.071+.012*j]],
   .002,[-93,93],t.basalt,.008,18,.63,'rubber')
 }
 guard(a,shell,'电池后盖',[[.293,-.018,.057,.116],[.259,-.025,.092,.132],[.192,-.028,.09,.132],
  [.115,-.028,.09,.114],[.068,-.026,.09,.101],[.056,-.019,.082,.096]],.003,[77,283],t.basalt,.213,32,.52)
 // Power distribution and heat sinks sit on the structural spine.
 for(const side of [-1,1]){
  strut(label,'肋条 '+side,[.005,.039,.038*side],[.017,.258,side*.12],.016,.011)
  cable(pack,'导线套 '+side,[[-.084,.197,side*.06],[-.072,.197,side*.097],[-.045,.097,side*.094],[0,.054,side*.053]],.006,c.graphite,.021)
  const z=side*.10
  part(pack,'配电板 '+side,block(.066,.118,.011,.003),[.016,.173,z],c.bus,'gfrp','matte',.042,identity(),'inner')
  for(let j=0;j<3;j++){
   part(pack,'电源模块 '+side+j,block(.039,.021,.012,.002),[.014,.137+.033*j,side*.11],t.black,'pom','matte',.009,identity(),'inner')
   cable(pack,'动力线 '+side+j,[[.034,.14+j*.033,side*.105],[.051,.136+j*.031,side*.091],[.058,.111+j*.029,side*.059]],.0025,j===0?t.ember:t.black,.0026)
  }
  const window:V=[.005,.197,.136*side]
  part(shell,'进风罩 '+side,plate(filletRect(.093,.092,.019),.014,[],.0016),window,t.basalt,'al6061','paint',.033,outward(side),'cover')
  slats(a,shell,[.005,.211,.1434*side],side,.066,.039,5,'肋侧 '+side,.012)
  for(const j of [-1,1])socket(a,shell,'肩扣 '+side+' '+j,[j*.022,.236,.1437*side],scale(Z,side),.0034,.0012)
 }
 // Raised instrument bay with two banks of air intakes.
 part(shell,'前胸嵌件',plate([[-.084,-.028],[-.079,-.034],[.079,-.034],[.084,-.028],[.068,.013],[.026,.031],[-.026,.031],[-.068,.013]],
  .013,[],.0013),[.105,.239,0],t.basalt,'al6061','paint',.048,nose(),'cover')
 for(const side of [-1,1]){
  for(let j=0;j<4;j++)part(shell,'前胸进风栅 '+side+' '+j,block(.003,.0048,.049-.006*j),
   [.112,.26-j*.012,side*(.05-.002*j)],t.alloy,'al6061','brushed',.0013,identity(),'cover')
 }
 part(pack,'胸前状态窗',block(.012,.047,.029,.005),[.111,.241,0],t.black,'pom','matte',.014,identity(),'sensor')
 part(pack,'电源灯',block(.002,.0042,.018,.0008),[.117,.253,0],t.lamp,'glass','led',.001,identity(),'sensor')
 plaque(a,shell,'胸标',{design:'brand',width:.024,height:.02,base:t.black,signal:t.ceramic},[.1173,.236,0],nose())
 part(shell,'工号板底托',plate(filletRect(.156,.064,.01),.018,[],.001),[.094,.14,0],t.black,'al6061','paint',.031,nose(),'cover')
 if(field)rescueHarness(a)
 else plaque(a,shell,'胸甲编号',{design:'identity',width:.144,height:.055,title:'H–24',subtitle:'DYNAMICS    /    06',base:t.black,signal:t.ember},[.1035,.14,0],nose(),.001,.006)
 return a.build()
}
function head(scout:boolean,field:boolean,eyeTrim:number){
 const label='云台',shell='头盔',vision='立体视觉'
 const a=new Assembly().group(label).group(shell),{part,c}=fittings(a)
 servo(a,label,Z,.038,.08,.356)
 guard(a,shell,'后脑盔壳',[[.169,-.009,.021,.028],[.166,-.009,.043,.052],[.155,-.014,.059,.071],
  [.129,-.014,.076,.087],[.086,-.01,.084,.093],[.061,-.008,.079,.087],[.036,-.006,.066,.071],[.021,-.008,.048,.058]],
  .0036,[45,315],t.ceramic,.173,34,.793)
 guard(a,shell,'额部遮阳檐',[[.169,-.009,.022,.029],[.166,-.009,.046,.055],[.158,-.009,.071,.074],[.136,-.004,.088,.088],
  [.119,.003,.09,.09],[.113,.005,.091,.09]],.003,[-73,73],t.ceramic,.041,24,.696)
 part(shell,'顶盖',plate(filletRect(.057,.057,.02),.004,[],.0006),[-.009,.168,0],t.pearl,'pom','paint',.007,identity(),'cover')
 guard(a,shell,'视窗支座',[[.115,.005,.089,.089],[.107,.006,.094,.092],[.071,.009,.089,.089],
  [.048,.009,.076,.082],[.037,.011,.066,.068]],.004,[-92,92],t.black,.074,30,.64,'matte')
 guard(a,shell,'防眩曲面视窗',[[.112,.006,.094,.091],[.106,.006,.097,.095],[.077,.009,.094,.091],[.061,.01,.088,.086]],
  .0024,[-76,76],t.optic,.034,28,.64,'paint')
 guard(a,shell,'下颌护甲',[[.049,.006,.079,.08],[.031,.014,.067,.067],[.017,.009,.054,.052]],
  .003,[-77,77],t.pearl,.027,24,.72)
 for(let i=-2;i<=2;i++)part(shell,'下颌进气 '+i,block(.004,.016,.004,.001),[.08,.037,.008*i],t.black,'pom','matte',.001,identity(),'cover')
 for(const s of [-1,1]){
  part(label,'灯眉 '+s,block(.006,.0036,.03,.0012),[.1035,.105,.032*s],t.lamp,'glass','led',.0015,identity(),'sensor')
  part(label,'侧向承托 '+s,plate([[-.03,-.028],[.007,-.036],[.047,-.025],[.057,.009],[.022,.037],[-.013,.024]],.008,[],.001),
   [0,.072,.082*s],t.basalt,'al6061','brushed',.024,axisZ)
  for(const y of [-1,1])socket(a,label,'枕部紧固 '+s+' '+y,[-.045,.094+.014*y,s*.083],scale(Z,s),.003,.001)
 }
 if(field)rescueHelmet(a)
 if(scout)addTerrainHead(a,true,eyeTrim)
 else installStereo(a,vision,true,eyeTrim)
 for(const s of [-1,1]){
  for(let j=0;j<4;j++){
   const angle=(j+.5)*Math.PI*.5
   socket(a,label,'阵列紧固 '+s+j,[-.012+.024*Math.cos(angle),.063+.024*Math.sin(angle),s*.097],scale(Z,s),.0025,.00048)
  }
  part(label,'听觉阵列 '+s,tube(.037,.013,.019),[-.012,.063,.09*s],c.gun,'al6061','metal',.03808,axisZ,'sensor')
  part(label,'标识环 '+s,tube(.032,.003,.028),[-.012,.063,.098*s],c.silver,'al6061','brushed',.006,axisZ,'sensor')
 }
 return a.build()
}
export function buildHuman(payload=0,shaftScale=1,scout=false,field=false,eyeTrim=0){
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
  const end=b.link(name+'踝侧倾',ankle,X,zero(),shoe(name+'足',side),-.61,.61,true)
  b.pad(pitch,[0,-a*.53,0],.054,chain,undefined,72000,270)
  b.pad(knee,zero(),.055,chain,undefined,72000,270)
  b.pad(knee,[0,-d*.47,0],.051,chain)
  b.pad(ankle,zero(),.04,chain)
  const pads:number[]=[]
  for(const p of solePoints)pads.push(b.pad(end,[...p],soleRadius,chain,i,46200,169,.00145))
  b.legs.push({name:name+'足',side,hip,width:0,a,b:d,bend:-1,yaw,roll,pitch,knee,ankle,ankleRoll:end,end,sole:[0,-.09,0],stance:[0,-height,hip[2]],pads})
 }
 const waist=b.link('腰回旋',root,Y,[0,.114,0],drive('腰回旋',Y,.063,.039,1.1),-.8,.8,true)
 const chest=b.torso=b.link('腰俯仰',waist,Z,[0,.056,0],torso(field),-.71,.58,true)
 b.joints[waist-1].group=b.joints[chest-1].group='waist'
 for(const y of [.106,.232])for(const s of [-1,1])b.pad(chest,[0,y,s*.058],.091,0,undefined,110000,430)
 for(let i=0;i<2;i++){
  const side=i?1:-1,name=sideName[i],chain=i+3
  const shoulder=b.link(name+'肩外展',chest,X,[0,.278,.178*side],drive(name+'三角肌',X,.044,.074,.532,zero(),side),-1.75,1.75,false,1,-.16*side)
  const arm=b.link(name+'肩屈伸',shoulder,Z,[0,0,.026*side],limb(name+'上臂',.259,side,true,false),-1.2,2.88,false,1,-.087)
  const elbow=b.link(name+'肘屈伸',arm,Z,[0,-.259,0],limb(name+'前臂',.236,side,false,false),.025,2.45,false,1,payload?.79:.31)
  const wrist=b.link(name+'腕回旋',elbow,Y,[0,-.236,0],hand(name+'手',payload*.5,side),-1.62,1.62)
  for(const j of [shoulder,arm,elbow])b.joints[j-1].group='arm'
  b.joints[wrist-1].group='distal'
  b.pad(arm,[0,-.068,0],.046,chain);b.pad(elbow,zero(),.043,chain);b.pad(elbow,[0,-.128,0],.039,chain)
  b.pad(wrist,[0,-.052,0],.041,chain);b.pad(wrist,[0,-.099,-.018*side],payload?.063:.029,chain)
 }
 const neck=b.link('颈回旋',chest,Y,[0,.344,0],drive('颈回旋',Y,.043,.07,.398),-1.45,1.45)
 const skull=b.link('头俯仰',neck,Z,[0,.043,0],head(scout,field,eyeTrim),-.63,.55)
 b.joints[neck-1].group=b.joints[skull-1].group='distal'
 if(field)b.pad(chest,[-.1,.172,0],.055,0)
 if(scout){b.pad(skull,[.108,.064,0],.039,0);b.pad(skull,[.078,.147,0],.037,0)}
 b.pad(skull,[0,.082,0],.094,0)
 return b.build('human',height,.088,.206)
}
