import {Assembly,lathe,plate,filletRect,block,tube,circlePattern,axisZ,skin} from '../geometry/assembly.ts'
import {add,X,Y,Z,zero,identity,mul,expQ,fromTo,type V} from '../math/linear.ts'
import {coastalOutfit,bridgeFittings} from './coast-kit.ts'
import {outward,label} from './finish.ts'
import {fittings} from './hardware.ts'
import {envelope} from '../geometry/envelope.ts'
import {box} from '../geometry/shapes.ts'
import {loft,shell} from '../geometry/loft.ts'
import {hulls,mountProxies,sideZ,sideName,deck,hullT} from './hulls.ts'

export const motorPosition=(i:number):V=>[-.61,-.049,sideZ(i)]
export const rudderPivot=(i:number):V=>[-.727,-.005,sideZ(i)]
export const fanGroup=(i:number)=>sideName[i]+'推进转子'
export const rudderGroup=(i:number)=>sideName[i]+'舵面'
export const motorHand=(i:number)=>i===0?1:-1
export const rudderArea=.124*.070

function drive(a:Assembly,side:number){
 const {part,c,strut,cable,bolt}=fittings(a),hand=motorHand(side),o=motorPosition(side),r=rudderPivot(side)
 const body=sideName[side]+'推进舱',fan=fanGroup(side),helm=rudderGroup(side)
 a.group(body,o);a.group(fan,o);a.group(helm,r)
 const axis=fromTo(Y,X)
 const guard=envelope([-.0565,.0565].flatMap(y=>Array.from({length:12},(_,i):V=>
   [.050*Math.cos(i*Math.PI/6),y,.050*Math.sin(i*Math.PI/6)])))
 // Design mass allocation totals 427 g for the shrouded thruster including leads.
 part(body,'导流环',lathe([[.043,-.0565],[.046,-.0565],[.05,-.028],[.049,.035],[.046,.055],[.043,.0565],[.040,.053],[.039,.026],[.039,-.026],[.041,-.049]]),
  zero(),c.graphite,'pom','matte',.104,axis,'actuator',guard)
 part(body,'无刷定子',lathe([[0,-.032],[.017,-.032],[.019,.022],[.018,.04],[.011,.052],[0,.056]]),
  zero(),c.gun,'ss304','metal',.157,axis,'actuator')
 part(body,'轴套',tube(.007,.024),[-.041,0,0],c.chrome,'ss304','brushed',.009,axis,'actuator')
 for(let k=0;k<4;k++){
  const t=k*Math.PI/2
  part(body,'导流支板 '+k,block(.026,.023,.004,.0015),[.03,.029*Math.cos(t),.029*Math.sin(t)],c.gun,'pom','matte',.004,expQ(X,t),'actuator')
 }
 part(fan,'转子毂',tube(.0195,.035),[-.014,0,0],c.gun,'ss304','metal',.071,axis,'actuator')
 part(fan,'螺旋桨锁帽',tube(.009,.006,0,6),[-.052,0,0],c.silver,'ss304','metal',.007,axis,'actuator')
 for(let i=0;i<3;i++)part(fan,'桨叶 '+(i+1),{kind:'blade',hand,thickness:.14,
  sections:[[.014,.018,1.06],[.021,.023,.87],[.029,.027,.73],[.035,.022,.61],[.038,.013,.57]]},[-.018,0,0],
  0x668398,'pom','paint',.005,mul(expQ(X,2*i*Math.PI/3),axis),'actuator')
 cable(body,'电源线',[[.046,.012,0],[.06,.048,0],[.062,.13,0],[.044,.174,0],[.178,.195,0]],.0036,c.rubber,.048)
 part(body,'艉架',block(.048,.037,.027,.003),[0,.065,0],c.silver,'al6061','metal')
 part(body,'底座',block(.096,.006,.054,.002),[0,.058,0],c.gun)
 for(const i of [-1,1])for(const j of [-1,1])bolt(body,'底座 M3 '+i+' / '+j,[i*.032,.053,j*.019],.003)
 const act=sideName[side]+'舵机'
 a.group(act,r)
 part(act,'舵机箱',block(.057,.055,.033,.006),[.081,.165,0],c.rubber,'pom','matte',.068,identity(),'inner')
 part(act,'法兰轴承',tube(.012,.041,.005),[0,.142,0],c.silver,'ss304')
 part(act,'舵座',block(.044,.023,.055,.004),[.015,.15,0],c.gun)
 strut(act,'支撑杆',[0,.122,0],[.05,.064,0],.005)
 part(act,'输出臂',block(.025,.005,.043,.002),[.081,.199,0],c.silver)
 part(helm,'舵轴',tube(.0048,.238),[0,.08,0],c.chrome,'ss304')
 part(helm,'舵柄',block(.016,.006,.045,.002),[0,.198,0],c.gun)
 const outline=filletRect(.07,.012,.005)
 part(helm,'平衡舵',plate(outline,.124,[],.0015),[-.024,-.024,0],c.graphite,'pom','matte',.085,identity(),'actuator',true)
 strut(helm,'连杆销',[0,.195,.019],[0,.212,.019],.0025)
 const link=sideName[side]+'舵连杆'
 a.group(link,r)
 part(link,'推拉杆',tube(.0022,.081),[.0405,.207,.019],c.silver,'ss304','brushed',undefined,axis)
}

function internals(a:Assembly,side:number){
 const {part,c,cable,bolt}=fittings(a),z=sideZ(side),group=sideName[side]+'舷电气系统'
 a.group(group,[0,0,z])
 part(group,'低位安装板',block(.387,.006,.121,.003),[.002,.053,0],c.silver,'al6061','brushed',undefined,identity(),'inner')
 part(group,'蓄电池箱',block(.278,.086,.115,.009),[.012,.101,0],c.rubber,'pom','matte',.45,identity(),'inner')
 for(let k=0;k<8;k++){
  const x=-.098+.0315*k
  part(group,'储能单元 '+k,block(.03,.073,.095,.003),[x,.101,0],0x28707e,'cell','paint',.406,identity(),'inner')
  part(group,'连接铜排 '+k,block(.027,.003,.015),[x,.146,.024*(k%2?1:-1)],0xdca46f,'ss304','metal',.013,identity(),'inner')
 }
 for(const i of [-1,1]){
  const x=i*.118
  part(group,'电池箍 '+i,block(.019,.006,.13,.003),[x,.151,0],c.silver,'al6061','brushed',undefined,identity(),'inner')
  for(const j of [-1,1])bolt(group,'电池箍 M4 '+i+' / '+j,[x,.155,j*.059],.004)
 }
 part(group,'水下电调',block(.114,.038,.065,.008),[-.365,.142,0],0x2f3f4d,'electronics','matte',.16,identity(),'inner')
 for(let i=0;i<9;i++)part(group,'散热肋 '+i,block(.002,.007,.061),[-.415+i*.012,.163,0],c.gun,'al6061','brushed',undefined,identity(),'inner')
 cable(group,'主供电线',[[-.09,.149,.025],[-.166,.17,.026],[-.266,.177,.026],[-.333,.155,.014]],.004,c.rubber,.024)
 cable(group,'回路',[[-.11,.147,-.025],[-.18,.162,-.025],[-.27,.162,-.026],[-.333,.155,-.02]],.0036,0xd7483d,.02)
}

function bridge(a:Assembly,payload:number,shift:number,coast=false){
 const {c,part,cable,strut,bolt}=fittings(a)
 const beams='甲板桥架'
 a.group(beams)
 for(const x of [-.292,.29]){
  const key=x<0?'后':'前'
  const position:V=[x,deck+.047,0]
  part(beams,key+'横梁',tube(.021,.578,.018),position,c.carbon,'cfrp','carbon',undefined,axisZ)
  part(beams,key+'上导轨',block(.04,.009,.495,.004),[x,deck+.070,0],c.gun,'al6061','metal')
  for(const side of [0,1]){
   const id=sideName[side]+key,z=sideZ(side)
   part(beams,id+'基板',plate(filletRect(.103,.134,.019),.009,[],.001),[x,deck+.004,z],c.gun)
   part(beams,id+'支座',block(.063,.046,.062,.009),[x,deck+.027,z],c.silver)
   part(beams,id+'端部导流罩',tube(.029,.016),[x,position[1],z*1.13],c.gun,'pom','matte',undefined,axisZ)
   part(beams,id+'轴盖',tube(.018,.017),[x,position[1],z*1.136],c.gun,'al6061','metal',undefined,axisZ)
   const shape=plate(filletRect(.081,.074,.009),.009,[],.001)
   part(beams,id+'压块',shape,[x,deck+.078,z],c.graphite,'al6061','metal')
   for(const i of [-1,1])for(const j of [-1,1]){
    bolt(beams,id+'紧固 '+i+' / '+j,[x+i*.033,deck+.011,z+j*.05])
    bolt(beams,id+'锁紧 '+i+' / '+j,[x+i*.029,deck+.084,z+j*.027])
   }
   const r=side?1:-1
   part(beams,id+'航行灯',tube(.011,.016),[x,deck+.092,z],x<0?0xffede1:r===1?0x4de99c:0xf0766f,'pom','led',.004)
   if(x<0)cable(beams,sideName[side]+'控制总线',[[x+.07,deck+.004,z],[x+.055,deck+.086,z],[x+.03,.306,z*.75],[-.18,.312,z*.4]],.007,c.rubber,.068)
  }
 }
 const g='自主导航舱'
 a.group(g)
 const stations:[number,number,number][]=[[-.318,.09,.339],[-.29,.122,.384],[-.206,.131,.425],[.086,.131,.417],[.247,.112,.364],[.32,.063,.322]]
 function shape(shrink:number){
  return loft(stations.map(([x,w,top],i):V[]=>{
   const W=w-shrink,Y=top-shrink,h=.296+shrink,U=x+(i===0?shrink:i===stations.length-1?-shrink:0)
   return [[h,-.88*W],[h+.008,-W],[Y-.012,-W],[Y,-W*.83],[Y,W*.83],[Y-.012,W],[h+.008,W],[h,.88*W]].map(([y,z])=>[U,y,z])
  }))
 }
 const shellOuter=shape(0)
 const hood=part(g,'整流外壳 · 上盖',skin(shell(shellOuter,shape(.0028))),zero(),coast?0xe9edee:0xd2d8dc,'pom','paint',undefined,identity(),'cover',coast&&envelope(shellOuter.vertices))
 if(coast)hood.pbr={roughness:.32,metal:.12}
 part(g,'密封圈',plate(filletRect(.603,.235,.044),.009,[],.001),[0,.296,0],c.rubber,'rubber','rubber',.124,identity(),'cover')
 part(g,'基底承载板',plate(filletRect(.618,.245,.053),.005,[],.001),[0,.291,0],c.carbon,'cfrp','carbon',undefined,identity(),'load',true)
 part(g,'主机',block(.155,.047,.094,.006),[.105,.332,0],c.gun,'electronics','brushed',.58,identity(),'inner')
 part(g,'惯导',block(.061,.028,.082,.006),[-.043,.328,0],c.bus,'electronics','matte',.158,identity(),'sensor')
 part(g,'相机',block(.053,.031,.062,.007),[.238,.337,0],c.rubber,'electronics','matte',.087,identity(),'sensor')
 for(const s of [-1,1]){
  const z=s*.132
  if(coast){
   label(part(g,'巡检舱铭牌 '+s,block(.235,.005,.039,.002),[-.065,.378,z],0x142334,'pom','matte',.051,outward(s),'cover'),
    {design:'identity',width:.235,height:.039,base:0x142334,signal:0x30d8ca,title:'R E A L I T Y',subtitle:'A U T O N O M O U S    M A R I N E'})
  }else{
  part(g,'舷窗 '+s,block(.235,.039,.005,.002),[-.065,.378,z],c.graphite,'pom','matte',.047,identity(),'cover')
  part(g,'锁紧箍 '+s,block(.174,.008,.006,.002),[-.074,.378,z+s*.002],0xabdb5a,'pom','paint',.004,identity(),'cover')
  }
  for(let i=0;i<4;i++)part(g,'排气格 '+s+' / '+i,block(.006,.028,.006,.0015),[.073+.012*i,.359,z],c.gun,'pom','matte',.003,expQ(Z,-.22),'cover')
  const point:V=[.245,.354,s*.071]
  part(g,'前照灯 '+s,block(.021,.019,.051,.006),point,c.gun,'pom','matte',.03,expQ(Z,-.34),'cover')
  part(g,'灯带 1 / '+s,block(.006,.008,.037,.003),add(point,[.01,.005,0]),0xd8f2ff,'float','led',.007,expQ(Z,-.34),'sensor')
 }
 const m='观测桅杆'
 a.group(m,[-.129,.425,0])
 part(m,'法兰',plate(filletRect(.104,.135,.02),.01,circlePattern(4,.043,.004,Math.PI/4),.001),zero(),c.silver)
 part(m,'主杆',tube(.018,.184,.015),[0,.091,0],c.graphite,'cfrp','carbon')
 part(m,'雷达座',tube(.044,.015),[0,.185,0],c.gun,'al6061','brushed')
 part(m,'雷达视窗',tube(.042,.047),[0,.21,0],c.lens,'pom','glass',.28,identity(),'sensor',box(.077,.054,.077))
 part(m,'雷达防尘盖',lathe([[0,-.006],[.045,-.006],[.042,.001],[.037,.006],[0,.006]]),[0,.237,0],c.frost,'pom','paint',.053)
 part(m,'信号环',tube(.0425,.003,.041),[0,.19,0],0xaaeeff,'pom','led',.006)
 for(const s of [-1,1]){
  strut(m,'撑杆 '+s,[-.042,.008,.05*s],[0,.118,0],.004)
  strut(m,'支臂 '+s,[0,.099,.01*s],[0,.099,.168*s],.009,.006)
  part(m,'GNSS '+s,lathe([[0,-.014],[.035,-.014],[.04,-.008],[.04,.004],[.029,.014],[0,.017]]),[0,.117,s*.153],c.frost,'pom','paint',.091,identity(),'sensor')
  part(m,'无线天线 '+s,tube(.004,.13),[-.017,.162,s*.077],c.graphite,'pom','rubber',.02,expQ(X,s*.145),'sensor',true)
  for(const j of [-1,1])bolt(m,'法兰螺母 '+s+' / '+j,[j*.0304,.007,s*.0304])
 }
 part(m,'线缆套',tube(.005,.147),[.021,.0735,.007],c.rubber,'rubber','rubber',.016)
 if(payload>0){
  a.group('任务载荷',[shift,.216,0])
  part('任务载荷','试验配重',block(.154,.08,.203,.01),zero(),c.gun,'c1020','brushed',payload)
  for(const s of [-1,1])strut('任务载荷','固定杆 '+s,[-.059,.032,.073*s],[-.059,.077,.073*s],.006)
 }
}
export const pingFace:V=[.29,-.064,0],antennaCenter:V=[-.129,.542,0]
export const bowLenses:V=[.36,.348,-.04],sweepAxis:V=[-.129,.635,0]

function bathymetry(a:Assembly){
 const {part,c,bolt,cable}=fittings(a)
 const s='声学测深阵列',g='前视立体相机'
 a.group(s,pingFace)
 part(s,'收发阵面',plate(filletRect(.076,.103,.013),.006,[],.0015),[0,.003,0],c.rubber,'electronics','rubber',.086,identity(),'sensor',true)
 part(s,'密封主机',plate(filletRect(.088,.118,.017),.035,[],.003),[0,.0235,0],c.graphite,'al6061','matte',.247,identity(),'sensor',true)
 part(s,'端盖',plate(filletRect(.084,.111,.017),.004),[0,.043,0],c.gun)
 part(s,'支管',tube(.014,.252,.012),[0,.171,0],c.carbon,'cfrp','carbon',undefined,identity(),'load',true)
 part(s,'支管座',tube(.026,.018,.014),[0,.054,0],c.silver)
 part(s,'夹箍',tube(.026,.085,.021),[0,.326,0],c.gun,'al6061','brushed',undefined,axisZ)
 part(s,'套筒',tube(.019,.023,.014),[0,.291,0],c.silver)
 for(const h of [-1,1]){
  for(const j of [-1,1])bolt(s,'M3 / '+h+' / '+j,[.031*h,.047,.044*j],.003)
  part(s,'密封胶条 '+h,block(.049,.002,.001),[0,.029,.0595*h],0xd2fb65,'rubber','rubber',.00011)
 }
 cable(s,'数据总线',[[0,.045,0],[0,.29,0],[.032,.32,.021],[.028,.359,.028],[0,.373,.028]],.003,c.rubber,.043)
 a.group(g,[.316,.348,0])
 part(g,'安装支架',block(.037,.034,.083,.004),[-.003,-.016,0],c.gun)
 part(g,'隔水壳',plate(filletRect(.033,.133,.01),.042,[],.003),[.018,0,0],c.frost,'pom','paint',.135,identity(),'sensor',true)
 for(const h of [-1,1]){
  const q=fromTo(Y,X)
  part(g,'镜筒 '+h,tube(.016,.009),[.039,0,.04*h],c.rubber,'pom','matte',.014,q,'sensor')
  part(g,'物镜 '+h,tube(.012,.002),[.043,0,.04*h],c.lens,'electronics','glass',.007,q,'sensor')
  bolt(g,'安装螺栓 '+h,[.036,0,.018*h],.0028,q)
 }
}
export function catamaran(payload=0,shift=0,thickness=hullT,survey=false,coast=false){
 const a=new Assembly(),cells=hulls(a,thickness)
 for(const side of [0,1]){drive(a,side);internals(a,side)}
 bridge(a,payload,shift,coast)
 if(coast){coastalOutfit(a);bridgeFittings(a)}
 if(survey)bathymetry(a)
 const model=a.build()
 model.colliders.push(...mountProxies(cells,model.props.center))
 return {model,cells}
}
