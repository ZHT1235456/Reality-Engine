import {Assembly,block,plate,tube,wire,filletRect,lathe,circlePattern,type Point2} from '../geometry/assembly.ts'
import {box} from '../geometry/shapes.ts'
import {zero,X,Y,Z,expQ,rotate,fromTo,identity,add,sub,type V} from '../math/linear.ts'
import type {MemberLink} from './rover.ts'
import {fittings} from './hardware.ts'
import {outward,nose,plaque} from './finish.ts'
import {formed,type Section} from './forming.ts'

const midnight=0x21303d,iron=0x414952,blue=0x2b4351,coal=0x191e25,ivory=0xe2e1d3
const zinc=0xb5bac2,signal=0xc2e547,grip=0x272930,sand=0xbe905a,red=0xd34226
const face=expQ(X,-Math.PI/2)
const sides=[-1,1]
const front='前部防护'
const arch=[[-.154,.042],[-.128,.075],[-.086,.108],[-.051,.123],[-.032,.127],
 [.032,.127],[.051,.123],[.086,.108],[.128,.075],[.154,.042]] as const

/** Curved guards move with the chassis rather than with wheel spin.
 * The returning lip and support tubes are separate manufacturing parts. */
function wing(a:Assembly,group:string,h:V,s:number){
 const {part,strut,bolt}=fittings(a),x=h[0],z=.227*s
 const crown:Section[]=arch.map(([r,y])=>[r,y,.0045,.144-(Math.abs(r)>.14?.024:0)])
 part(group,'折弯挡泥板',formed(crown,.0018),[x,0,z],blue,'pom','paint',undefined,identity(),'cover')
 const lip=arch.map(([r,y])=>[r,y-.0065,.013,.011] as Section)
 part(group,'防割包边',formed(lip,.003),[x,0,.293*s],coal,'rubber','rubber',undefined,identity(),'cover')
 const strip=arch.slice(1,-1).map(([r,y])=>[r,y+.0027,.001,.017] as Section)
 part(group,'警戒色带',formed(strip),[x,0,.269*s],signal,'pom','paint',.003,identity(),'cover')
 part(group,'承力翼架',block(.095,.012,.127,.003),[x,.115,s*.217],iron,'pom','matte',.052,identity(),'load',true)
 for(const end of sides){
  strut(group,'斜向翼撑 '+end,[x+end*.056,.064,.166*s],[x+end*.032,.113,.223*s],.005,.0038,iron)
  for(const c of [.183,.244])bolt(group,'埋头钉 '+end+' '+c,[x+end*.031,.13,c*s],.0028)
 }
}
export function suspensionPack(a:Assembly,group:string,hub:V,i:number,links:MemberLink[]){
 const {part,bolt,strut}=fittings(a),x=hub[0],s=Math.sign(hub[2]),q=outward(s)
 const side:Point2[]=[[-.073,-.023],[-.069,-.088],[-.048,-.104],[.048,-.104],[.069,-.088],[.073,-.023]]
 const holes=[-.025,.025].map(x=>({x,z:-.065,r:.014}))
 part(group,'下摆臂座板',plate(side,.007,holes,.0006),[x,0,.129*s],midnight,'al6061','paint',undefined,face)
 for(const dx of [-.056,.056])for(const dy of [-.028,-.088]){
  part(group,'支耳衬套 '+dx+' '+dy,tube(.012,.014,.0042,16),[x+dx,dy,s*.138],coal,'rubber','rubber',undefined,q)
  bolt(group,'摆臂通销 '+dx+' '+dy,[x+dx,dy,s*.148],.005,q)
 }
 part(group,'防撞腹板',block(.13,.004,.134,.0015),[x,-.1,.067*s],iron,'al6061','brushed',undefined,identity(),'load',true)
 part(group,'减速箱底壳',formed([[-.064,-.045,.029,.104],[-.048,-.063,.061,.111],[.041,-.063,.061,.111],[.064,-.041,.018,.096]]),[x,0,s*.057],iron,'al6061','matte',.136)
 const top:V=[x,.059,s*.18],bottom:V=[x,-.093,s*.205]
 const d:V=[0,bottom[1]-top[1],bottom[2]-top[2]],along=fromTo(Y,d)
 const mount=plate([[-.027,-.013],[.027,-.013],[.019,.038],[.012,.059],[-.012,.059],[-.019,.038]],.004,[{x:0,z:.018,r:.01}],.00035)
 for(const k of sides)part(group,'减振吊耳 '+k,mount,[x+.018*k,.003,s*.172],iron,'al6061','brushed',undefined,face)
 for(const [j,u] of [.016,.024,.062].entries()){
  const p=part(group,'弹簧锁座 '+j,tube(j===2?.0125:.0178,.004,.0109,24),add(top,rotate(along,[0,u,0])),sand,'al6061','brushed',undefined,along)
  links.push({part:p.name,index:i,a:top,b:bottom,fixedLength:true})
 }
 strut(group,'减振横销',add(top,[-.029,0,0]),add(top,[.029,0,0]),.005,0,zinc,'ss304')
 // Oil reservoir and braided line terminate on the stationary damper head.
 const bypass:V=[x-.044,.033,s*.18]
 part(group,'油压储罐',tube(.011,.06,0,24),bypass,iron,'al6061','metal',.045)
 for(const k of sides)part(group,'储罐环 '+k,tube(.012,.006,0,24),add(bypass,[0,k*.025,0]),sand,'al6061','brushed',.007)
 part(group,'高压油管',wire([add(bypass,[0,.029,0]),add(bypass,[.004,.041,0]),add(top,[-.011,.017,0]),add(top,[-.008,0,0])],.0024),zero(),coal,'cable','rubber',.008)
 wing(a,group,hub,s)
}

function sideProtection(a:Assembly){
 const {part,bolt,strut}=fittings(a),group='巡检侧护'
 a.group(group)
 for(const s of sides){
  const q=outward(s)
  const cheek:Point2[]=[[-.158,.005],[-.118,.085],[.125,.085],[.15,.047],[.123,-.014],[-.113,-.014]]
  part(group,'侧舱门 '+s,plate(cheek,.005,[],.001),[0,0,.167*s],midnight,'al6061','paint',.175,face,'cover')
  part(group,'防尘胶边 '+s,block(.234,.006,.007,.002),[0,.084,.17*s],coal,'rubber','rubber',.02)
  plaque(a,group,'车辆标记 '+s,{design:'identity',width:.181,height:.054,title:'R–620',subtitle:'04  /  FIELD OPERATIONS',base:midnight,ink:ivory,signal},
   [.012,.046,.17*s],q,.0008,.002)
  for(let i=0;i<4;i++){
   const end=i%2===0?-1:1
   bolt(group,'检修紧固件 '+s+' '+i,[.111*end,i<2?.008:.071,s*.171],.0032,q)
  }
  const ends:V[]=[[-.173,-.002,s*.164],[-.142,-.023,s*.197],[-.112,-.027,s*.211],[.114,-.027,s*.211],[.143,-.023,s*.197],[.173,-.002,s*.164]]
  part(group,'防擦管 '+s,wire(ends,.0088),zero(),iron,'al6061','metal',.093)
  for(const dx of [-.109,.109])strut(group,'踏板承托 '+s+' '+dx,[dx,-.027,.158*s],[dx,-.027,.21*s],.006,.003)
  part(group,'排砂踏板 '+s,plate(filletRect(.207,.043,.006,3),.003,Array.from({length:9},(_,i)=>({x:(i-4)*.021,z:0,r:.007})),.00045),[0,-.022,s*.188],coal,'al6061','metal')
  for(const end of sides){
   const x=end*.137
   part(group,'搭扣座 '+s+' '+end,block(.018,.032,.011,.003),[x,.073,.169*s],iron,'al6061','metal')
   part(group,'舱盖扳扣 '+s+' '+end,block(.014,.021,.004,.002),[x,.077,.176*s],zinc,'ss304','brushed',.007)
   part(group,'系带孔 '+s+' '+end,tube(.006,.008,.003,16),[x,.06,s*.177],grip,'rubber','rubber',undefined,q)
  }
 }
}

function forward(a:Assembly,links:MemberLink[]){
 const {part,strut,bolt}=fittings(a)
 const g='巡检车鼻',q=nose(),through=fromTo(Y,Z)
 a.group(g)
 // Bellows share their telescoping strain with the two pairs of crush
 // rails. Stops are in the guide solver, not in the render animation.
 for(const s of sides){
  const A:V=[.377,.006,.107*s],B:V=[.455,.006,.107*s]
  const rows:Section[]=Array.from({length:15},(_,k)=>[(k-7)*.078/14,0,k%2?.063:.055,k%2?.056:.048])
  const p=part(g,'防尘波纹套 '+s,formed(rows,.008),[.416,.006,.107*s],grip,'rubber','rubber',.038)
  links.push({part:p.name,index:4,a:A,b:B})
  part(g,'前舱锁座 '+s,block(.033,.027,.024,.005),[.342,.111,.118*s],midnight,'pom','matte',.014)
  bolt(g,'锁座压紧螺钉 '+s,[.343,.126,.118*s],.004)
  // Guard-mounted D rings, kept inside the swept bumper envelope.
  const z=.117*s
  const shackle:V[]=[[.514,-.033,z-.022],[.531,-.036,z-.022],[.541,-.048,z-.014],
   [.542,-.055,z],[.541,-.048,z+.014],[.531,-.036,z+.022],[.514,-.033,z+.022]]
  const center:V=[.528,-.044,z]
  part(front,'救援卸扣 '+s,wire(shackle.map(p=>sub(p,center)),.005),center,red,'c1020','paint',undefined,identity(),'load',box(.036,.031,.054))
  part(front,'牵引耳 '+s,block(.039,.024,.016,.003),[.509,-.03,z],iron,'al6061','metal',.029)
  part(front,'卸扣横销 '+s,tube(.006,.058,0,16),[.515,-.032,z],zinc,'ss304','brushed',undefined,through)
  part(front,'端部护角 '+s,formed([[-.022,.003,.075,.042],[0,.006,.083,.042],[.019,.008,.072,.03]]),[.499,0,s*.17],coal,'rubber','rubber',.063)
  for(const j of sides)bolt(front,'护角锁紧 '+s+' '+j,[.516,.006+j*.023,.168*s],.0033,q)
  const cage:V[]=[[.501,.015,s*.173],[.509,.074,s*.175],[.502,.093,s*.156],
   [.493,.096,s*.057],[.504,.085,s*.04],[.51,.02,s*.034]]
  part(front,'灯组防护杆 '+s,wire(cage,.0055),zero(),midnight,'al6061','paint',.039)
  const z0=.1*s
  part(front,'工作灯遮光板 '+s,block(.044,.004,.096,.0018),[.493,.077,z0],iron,'al6061','metal',.018)
  for(let j=0;j<5;j++){
   const p:V=[.518,.059,z0+.015*(j-2)]
   part(front,'反射杯 '+s+' '+j,tube(.0071,.006,.0056,12),p,zinc,'al6061','brushed',.001,q)
   part(front,'透镜 '+s+' '+j,tube(.0056,.003,0,14),add(p,[.001,0,0]),0xeaf2ed,'glass','glass',.0003,q)
  }
  strut(g,'机盖拉手 '+s,[.235,.114,s*.14],[.309,.114,s*.14],.004,.0027,iron)
  for(const dx of [.235,.309])part(g,'拉手支承 '+s+' '+dx,block(.01,.016,.01,.002),[dx,.108,s*.14],blue,'al6061','paint')
 }
 // Separate contact proxy for the front arch, plus a vented skid pan.
 part(front,'斜切防撞梁',formed([[-.012,0,.048,.295],[.002,0,.055,.31],[.014,0,.036,.28]],.009),[.525,.004,0],iron,'al6061','paint',.17,identity(),'load',box(.026,.05,.305))
 plaque(a,front,'导风网',{design:'grid',width:.186,height:.029,base:0x2d3538,ink:0x080d0e},[.5395,.004,0],q,.0006,.003)
 const lower:Section[]=[[-.053,-.011,.005,.192],[-.01,-.011,.005,.25],[.022,.003,.006,.216],[.027,.024,.006,.172]]
 part(front,'前下护板',formed(lower),[.497,-.039,0],zinc,'al6061','brushed',.14,identity(),'load',box(.08,.026,.22))
 for(const z of [-.068,0,.068])part(front,'下护板加强压筋 '+z,block(.039,.004,.014,.0018),[.502,-.046,z],zinc,'al6061','brushed',.005,expQ(Z,.36))
 part(front,'前视测距座',formed([[-.026,0,.063,.078],[.009,0,.063,.078],[.023,-.003,.05,.066]],.009),[.482,.068,0],midnight,'pom','matte',.055)
 part(front,'前视密封圈',tube(.017,.006,.012,32),[.506,.066,0],coal,'rubber','rubber',.003,q)
 part(front,'前视视窗',tube(.012,.005,0,32),[.5065,.066,0],0x204353,'glass','glass',.006,q,'sensor')
 plaque(a,g,'车辆编号',{design:'plate',width:.078,height:.036,title:'RE   /   R–620',subtitle:'4WD  •  10S',signal},[.337,.104,0],expQ(Z,-.39))
}

export function expeditionKit(a:Assembly,links:MemberLink[],payload:number){
 sideProtection(a);forward(a,links)
 if(!payload)fieldCase(a)
 scanner(a)
}
function fieldCase(a:Assembly){
 const g='采集机箱',core='数据记录单元'
 a.group(g);a.group(core)
 const {part,bolt,strut,cable}=fittings(a)
 const at:V=[-.06,.178,0]
 // Separated lower shell, seal, removal handles and ribbed cap. The IMU
 // tray bolts through four isolation bobbins into the two sliding rails.
 for(const s of sides)for(const v of sides){
  const x=at[0]+.129*s,z=.104*v
  part(g,'隔振垫 '+s+' '+v,tube(.011,.009,.004,20),[x,.136,z],coal,'rubber','rubber',.003)
  bolt(g,'机箱系固 '+s+' '+v,[x,.147,z],.0052)
 }
 const lower=formed([[-.166,0,.047,.196],[-.154,0,.072,.225],[-.128,0,.074,.235],[.13,0,.074,.235],[.156,0,.062,.225],[.166,.003,.041,.201]],.012)
 part(g,'减振下壳',lower,at,midnight,'pom','matte',.39,identity(),'cover',box(.322,.073,.226))
 part(g,'迷宫密封圈',plate(filletRect(.334,.234,.018),.004),[-.06,.216,0],coal,'rubber','rubber',.038,identity(),'cover')
 const lid=formed([[-.167,-.005,.016,.195],[-.156,-.001,.025,.221],[-.138,0,.028,.231],
  [-.103,.001,.03,.231],[.101,.001,.03,.231],[.152,0,.028,.22],[.167,-.006,.015,.2]],.006)
 part(g,'上盖',lid,[-.06,.231,0],ivory,'pom','paint',.28,identity(),'cover',box(.324,.029,.23))
 for(const s of sides){
  const q=outward(s)
  part(g,'周向压条 '+s,block(.315,.007,.006,.0018),[-.06,.216,.118*s],iron,'al6061','metal',.024,identity(),'cover')
  for(const sign of sides){
   const x=at[0]+.102*sign
   part(g,'扣件底板 '+s+' '+sign,block(.032,.05,.007,.002),[x,.202,.12*s],coal,'al6061','metal',.018,identity(),'cover')
   part(g,'压扣 '+s+' '+sign,block(.021,.026,.007,.003),[x,.202,.127*s],zinc,'ss304','brushed',.016,identity(),'cover')
   part(g,'保险扣 '+s+' '+sign,block(.011,.008,.008,.001),[x,.194,.13*s],red,'pom','paint',.001,identity(),'cover')
   for(const y of [.182,.222])bolt(g,'压紧螺钉 '+s+' '+sign+' '+y,[x,y,.124*s],.0025,q)
  }
  for(let k=-4;k<=4;k++){
   const x=at[0]+k*.012
   part(g,'散热百叶 '+s+' '+k,block(.006,.024,.003,.0008),[x,.183,.118*s],iron,'al6061','metal',.001,expQ(Z,-.32),'cover')
  }
  plaque(a,g,'箱体导向条 '+s,{design:'hazard',width:.094,height:.009,base:ivory,signal:midnight},[-.06,.233,s*.116],q,.0006)
  for(const edge of sides){
   const x=at[0]+edge*.145
   const strap=formed([[-.008,-.011,.008,.209],[-.005,-.005,.016,.23],[.005,-.005,.016,.23],[.008,-.01,.009,.212]])
   part(g,'防撞包边 '+s+' '+edge,strap,[x+.009*s,.245,0],grip,'rubber','rubber',.036,identity(),'cover')
  }
  for(const edge of sides){
   const u=at[0]+.167*s
   strut(g,'把手铰轴 '+s+' '+edge,[u,.198,edge*.068],[u+s*.019,.198,edge*.068],.006,.002,iron)
  }
  const x=at[0]+s*.184
  part(g,'机箱提手 '+s,wire([[x,.198,-.068],[x,.227,-.063],[x,.232,-.045],[x,.232,.045],[x,.227,.063],[x,.198,.068]],.005),zero(),iron,'al6061','metal',.021,identity(),'cover')
  part(g,'握把 '+s,tube(.008,.09,.005,16),[x,.232,0],coal,'rubber','rubber',.008,fromTo(Y,Z),'cover')
 }
 for(let i=0;i<5;i++){
  const x=at[0]+(i-2)*.042
  part(g,'顶盖折筋 '+i,block(.014,.006,.099,.002),[x,.248,-.047],0xc3c8c0,'pom','matte',.012,identity(),'cover')
 }
 plaque(a,g,'记录器铭牌',{design:'identity',width:.128,height:.041,title:'DATA  /  04',subtitle:'REALITY     SYSTEMS',base:blue,signal},[-.096,.247,.056],identity(),.00085,.004)
 plaque(a,g,'电源警告',{design:'warning',width:.057,height:.036,title:'DC   36 V',subtitle:'ISOLATE',signal},[.026,.247,.054])
 const plate0=plate(filletRect(.279,.186,.009),.004,[-.128,.128].flatMap(x=>[-.081,.081].map(z=>({x,z,r:.0035}))),.0005)
 part(core,'安装托板',plate0,[-.06,.152,0],iron,'al6061','brushed')
 part(core,'工业主机',block(.136,.047,.14,.004),[-.117,.178,0],zinc,'inverter','metal',.59,identity(),'inner')
 for(let j=0;j<13;j++)part(core,'翅片 '+j,block(.13,.009,.003),[-.117,.205,(j-6)*.01],iron,'al6061','metal',undefined,identity(),'inner')
 part(core,'记录模组',block(.069,.04,.112,.003),[.025,.175,-.01],blue,'sensor','matte',.24,identity(),'sensor')
 cable(core,'光纤跳线',[[-.048,.173,.048],[-.025,.17,.066],[.012,.179,.06],[.024,.176,.042]],.0021,0xd2a630,.014)
}

function scanner(a:Assembly){
 const g='感知防护',rear='尾部控制台'
 const {part,strut,bolt}=fittings(a)
 a.group(g);a.group(rear)
 const bore=nose(),hub:V=[.221,.247,0]
 for(const s of sides){
  const name='双目 '+s+' '
  const eye:V=[.304,.171,.047*s]
  part(g,name+'防砂遮光罩',lathe([[.017,-.011],[.021,-.011],[.021,-.003],[.019,.002],[.018,.016],[.015,.016],[.014,.001],[.013,-.011]],48),eye,grip,'rubber','rubber',.013,bore,'cover')
  part(g,name+'光阑',tube(.0108,.001,0,32),add(eye,[-.001,0,0]),0x091424,'pom','matte',.002,bore,'sensor')
  part(g,name+'前组',{kind:'ball',r:.009},add(eye,[-.005,0,0]),0x1678aa,'glass','glass',.004,bore,'sensor')
  for(const x of [.299,.309,.316])part(g,name+'套圈 '+x,tube(.0198,.0016,.017,40),[x,.171,eye[2]],x===.309?sand:coal,'al6061','brushed',undefined,bore,'sensor')
  strut(g,'三角斜撑 '+s,[.175,.125,s*.062],[.223,.209,.016*s],.006,.004,iron)
  strut(g,'摄像头支架 '+s,[.233,.123,s*.061],[.265,.154,s*.062],.005,.003,zinc)
  part(g,'相机锁边 '+s,block(.042,.032,.005,.002),[.261,.171,.08*s],iron,'al6061','metal',.005,identity(),'cover')
  for(const j of sides)bolt(g,'相机锁边钉 '+s+' '+j,[.26+.014*j,.171,.083*s],.0024,outward(s))
  part(g,'走线卡座 '+s,block(.018,.012,.022,.002),[.164,.111,s*.089],coal,'pom','matte',.004)
  part(g,'防护波纹套管 '+s,wire([[.163,.111,.089*s],[.147,.137,.093*s],[.158,.164,.078*s],[.205,.168,.05*s],[.24,.177,.043*s]],.005),zero(),coal,'cable','rubber',.025)
  const x=-.273
  part(rear,'天线底座 '+s,tube(.013,.025,.003,24),[x,.118,s*.11],iron,'al6061','brushed',undefined,identity(),'sensor')
  for(const v of [-.009,-.003,.003,.009])
   part(rear,'天线弹簧 '+s+' '+v,tube(.006,.0025,.003,20),[x-.004-v*.2,.141+v,s*.11],zinc,'ss304','metal',undefined,expQ(Z,.2))
  part(rear,'桅顶护帽 '+s,tube(.004,.011,0,16),[-.301,.249,s*.11],signal,'rubber','rubber',.002,expQ(Z,.2))
  part(rear,'尾灯护栅 '+s,wire([[-.412,.021,s*.05],[-.434,.047,s*.052],[-.435,.081,s*.062],[-.432,.081,s*.139],[-.426,.067,.149*s],[-.424,.024,s*.15]],.0047),zero(),iron,'al6061','metal',.021)
  for(let j=0;j<4;j++)part(rear,'散热口 '+s+' '+j,block(.003,.022,.006,.001),[-.451,.003,s*(.091+j*.01)],coal,'pom','matte',.001)
 }
 const radar=plate(filletRect(.104,.104,.052,12),.003,[{x:0,z:0,r:.022},...circlePattern(6,.041,.002)],.0004)
 part(g,'扫描头法兰',radar,add(hub,[0,-.032,0]),zinc,'al6061','brushed')
 for(let i=0;i<6;i++){
  const alpha=i*Math.PI/3
  bolt(g,'扫描头螺钉 '+i,add(hub,[.041*Math.cos(alpha),.0365,.041*Math.sin(alpha)]),.002)
 }
 for(let i=0;i<4;i++)part(g,'消光环 '+i,tube(.0505,.0024,.0478,56),add(hub,[0,-.027+.0048*i,0]),grip,'pom','matte')
 for(const s of sides)part(g,'耐冲击保护箍 '+s,tube(.0506,.0034,.0478,64),add(hub,[0,.002+s*.018,0]),s>0?signal:zinc,'al6061','paint')
 part(g,'顶盖嵌件',tube(.037,.003,0,48),add(hub,[0,.037,0]),iron,'al6061','brushed',.015)
 plaque(a,g,'光学模组标识',{design:'brand',width:.035,height:.025,base:iron,signal},add(hub,[0,.0389,0]))
 plaque(a,g,'扫描器警示',{design:'warning',width:.045,height:.02,title:'LASER',subtitle:'SCAN',base:midnight,signal},[.291,.172,0],bore)
 // Emergency isolator and connector block aft of the rear cargo rail.
 const base:V=[-.354,.103,0],axis=expQ(Z,.39)
 const high=(y:number)=>add(base,rotate(axis,[0,y,0]))
 part(rear,'急停安装板',plate(filletRect(.062,.139,.012,3),.006),base,iron,'al6061','metal',undefined,axis)
 part(rear,'急停底圈',tube(.029,.006,.009,36),high(.006),0xfbd33f,'pom','paint',.013,axis)
 part(rear,'常闭开关',tube(.013,.02,0,32),high(.014),midnight,'pom','matte',.026,axis)
 part(rear,'急停开关帽',tube(.021,.011,0,36),high(.026),red,'pom','paint',.013,axis)
 for(const s of sides){
  const p=add(high(.007),[0,0,.049*s])
  part(rear,'防水接头座 '+s,tube(.012,.011,.004,12),p,zinc,'al6061','metal',undefined,axis)
  part(rear,'防水接头帽 '+s,tube(.013,.01,0,16),add(p,rotate(axis,[0,.01,0])),grip,'rubber','rubber',.005,axis)
 }
 plaque(a,rear,'资产编号',{design:'plate',width:.126,height:.034,base:midnight,title:'REALITY   /   TEST   VEHICLE',subtitle:'04   R620   4WD',signal},[-.45,.003,0],nose(-1))
}
