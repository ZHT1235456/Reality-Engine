import {apronKit} from './field-kit.ts'
import {Assembly,block,tube,plate,wire,filletRect,circlePattern,type Stock,type Finish,type PartDef} from '../geometry/assembly.ts'
import {type V,type Q,zero,add,sub,scale,norm,rotate,X,Y,expQ,identity,fromTo} from '../math/linear.ts'
import {box,sphere} from '../geometry/shapes.ts'
import {stations,propMass} from '../aero/apc.ts'

export const quadColors={black:0x22252b,bronze:0xa5734d,carbon:0x55575a,silver:0xc9cbd0,white:0xd5d6d7,trim:0xc4c7c9,gun:0x555960,board:0x193d37,rubber:0x181819}
export const armGroups=(i:number)=>['机臂 '+(i+1),'电机 '+(i+1),'转子 '+(i+1),'桨叶 '+(i+1)]
export const mountRadius=.235,footY=-.137
export type QuadDesign=ReturnType<typeof buildQuad>
export const mappingMount={
 imu:[0,.025,0] as V,gnss:[-.051,.074,0] as V,laser:[.032,.085,0] as V,
 tag:[.032,.106,0] as V,camera:[.1235,-.024,0] as V,baseline:.072,
 power:11.2
}
export function buildQuad(R=mountRadius,batteryShift=0,payload=0,mapping=false,field=false){
 const a=new Assembly(),C=quadColors
 const rotors:{pivot:V;root:V;axis:V;hand:number;inertia:number;end:V}[]=[]
 const feet:{p:V;anchor:V;group:string;tag:string}[]=[]
 function addPart(group:string,name:string,stock:Stock,p:V,color:number,material:string,finish:Finish='metal',mass?:number,q:Q=identity(),role:PartDef['role']='load',collision:PartDef['collision']=false){
  return a.add({group,name:group+' · '+name,stock,p,color,material,finish,mass,q,role,collision})
 }
 function bolt(group:string,name:string,p:V,r=.0026){
  addPart(group,name+' 内六角',tube(r,.0022,.00125,6),p,C.silver,'ss304','brushed',undefined,identity(),'fastener')
  addPart(group,name+' 垫圈',tube(r*1.24,.00065,.0014),add(p,[0,-.00135,0]),C.gun,'ss304','metal',undefined,identity(),'fastener')
 }
 function tubeBetween(group:string,name:string,a:V,b:V,r:number,ri:number,color:number,material:string,finish:Finish='metal'){
  const d=sub(b,a)
  return addPart(group,name,tube(r,norm(d),ri),scale(add(a,b),.5),color,material,finish,undefined,fromTo(Y,d))
 }
 const frame='中央机架',power='电池与供电',av='飞控与导航',body='整流外壳',camera='光学组件'
 for(const group of [frame,power,av,body,camera])a.group(group)
 const mounts=[-.066,.066].flatMap(x=>[-.047,.047].map(z=>({x,z,r:.0017})))
 const pockets=[-.037,0,.037].flatMap(x=>[-.022,.022].map(z=>({x,z,r:.012})))
 for(const side of [-1,1]){
  addPart(frame,(side===1?'上':'下')+'层承力板',plate(filletRect(.172,.125,.021),.003,[...mounts,...pockets],.0003),[0,.0115*side,0],C.carbon,'cfrp','carbon',undefined,identity(),'load',side===1?box(.168,.026,.12):false)
 }
 mounts.forEach(({x,z},i)=>{
  addPart(frame,'隔柱 '+i,tube(.0045,.020,.0016,6),[x,0,z],C.trim,'al6061','metal')
  bolt(frame,'承力板 '+i,[x,.0148,z])
 })
 addPart(power,'4S 3300 mAh',block(.138,.026,.042,.0035),[batteryShift,-.032,0],C.black,'LiPo','matte',.331,identity(),'inner',true)
 addPart(power,'底托',plate(filletRect(.148,.058,.005),.002,[],.00025),[0,-.046,0],C.carbon,'cfrp','carbon')
 for(const x of [-.042,.042])addPart(power,'电池扎带 '+x,block(.012,.031,.046,.003),[x,-.032,0],C.gun,'nylon','matte',.003,identity(),'fastener')
 for(const s of [-1,1])addPart(power,'主电源线 '+s,wire([[-.067+batteryShift,-.032,s*.006],[-.092,-.026,s*.012],[-.091,-.007,s*.015],[-.051,-.006,s*.019]],.0021),zero(),s>0?0xcc3423:C.black,'copper','rubber',.006)
 addPart(power,'电源分配板',block(.072,.003,.052,.002),[0,-.006,0],C.board,'PCB','matte',.024)
 if(payload>0)addPart(power,'可拆载荷',block(.08,.032,.05,.003),[0,-.064,0],C.silver,'test-load','brushed',payload,identity(),'load',true)
 for(const x of [-.025,.025])for(const z of [-.018,.018])
  addPart(av,'减震柱 '+x+' '+z,tube(.0045,.008,.001),[x,.017,z],C.trim,'silicone','rubber')
 addPart(av,'飞控主板',plate(filletRect(.065,.047,.004),.0018,[],.0001),[0,.022,0],C.board,'PCB','matte',.018,identity(),'sensor')
 addPart(av,'IMU 惯性测量单元',block(.012,.004,.011,.0007),[0,.025,0],C.black,'IC','matte',.0012,identity(),'sensor')
 addPart(av,'微控制器',block(.014,.003,.016,.0006),[-.018,.0245,0],C.gun,'IC','matte',.0018,identity(),'inner')
 for(let i=0;i<10;i++)addPart(av,'接口针 '+i,block(.001,.006,.001),[.028,.026,(i-4.5)*.003],0xcd9441,'connector','metal',.00008,identity(),'inner')
 const mast:V=[-.051,.051,0]
 addPart(av,'导航立柱',tube(.003,.032),mast,C.black,'cfrp','carbon')
 addPart(av,'GNSS 天线座',tube(.019,.005),[-.051,.069,0],C.gun,'pom','matte',.004)
 addPart(av,'GNSS 陶瓷天线',tube(.017,.006),[-.051,.074,0],C.white,'ceramic','paint',.009,identity(),'sensor')
 for(let i=0;i<2;i++){
  const z=i===0?1:-1
  addPart(av,'遥测天线 '+i,wire([[-.067,.015,z*.032],[-.09,.025,z*.042],[-.12,.053,z*.057]],.0016),zero(),C.rubber,'antenna','rubber',.002)
 }
 const outline:[number,number][]=[[-.084,-.024],[-.071,-.046],[-.005,-.054],[.064,-.042],[.09,-.021],[.09,.021],[.064,.042],[-.005,.054],[-.071,.046],[-.084,.024]]
 addPart(body,'上盖',plate(outline,.008,[{x:-.051,z:0,r:.004}],.001),[0,.04,0],C.white,'pom','paint',.043,identity(),'cover',true)
 for(const s of [-1,1]){
  const pts=outline.map(([x,z])=>[x*.934,z*.97] as [number,number])
  const side=[...pts.slice(0,5),...pts.slice(0,5).reverse().map(([x,z])=>[x,z+.004] as [number,number])].map(([x,z])=>[x,s*z] as [number,number])
  addPart(body,'侧板 '+s,plate(side,.023,[],.0005),[0,.0245,0],C.gun,'pom','paint',.008,identity(),'cover')
  addPart(body,'检修面板 '+s,block(.073,.004,.020,.0016),[.019,.045,s*.019],C.black,'pom','matte',.002,expQ(Y,s*.07),'cover')
  for(let j=0;j<7;j++)addPart(body,'格栅 '+s+' '+j,block(.0026,.002,.017,.0005),[-.008+j*.0085,.047,s*.019],C.silver,'al6061','brushed',.00025,expQ(Y,-s*.27),'cover')
  addPart(body,'位置灯 '+s,block(.025,.004,.003,.001),[-.042,.026,s*.048],s===1?0xff501b:0x31ee97,'led','led',.0008,identity(),'cover')
  bolt(body,'锁扣 '+s,[-.048,.046,s*.029])
 }
 addPart(body,'石墨色中脊',plate(filletRect(.093,.012,.005),.004,[],.0007),[.016,.045,0],C.gun,'pom','paint',.003,identity(),'cover')
 addPart(body,'机头保险杠',block(.017,.024,.045,.006),[.082,.024,0],C.gun,'rubber','matte',.012,identity(),'cover')
 addPart(camera,'减振支架',block(.017,.038,.043,.005),[.077,-.016,0],C.gun,'pom','matte',.017,identity(),'load')
 addPart(camera,'相机外壳',block(.031,.033,.04,.006),[.094,-.024,0],C.black,'camera','matte',.034,identity(),'sensor',true)
 for(const [idx,r,len,x] of [[0,.015,.008,.11],[1,.012,.007,.117],[2,.010,.003,.122]]){
  addPart(camera,'镜头 '+idx,tube(r,len),[x,-.024,0],idx===2?0x1d4168:C.gun,'lens',idx===2?'glass':'brushed',.002,fromTo(Y,X),'sensor')
 }
 if(mapping){
  const group='扫描与定位套件',kit=mappingMount,C=quadColors
  a.group(group)
  addPart(group,'隔振座',block(.046,.008,.049,.003),[.032,.051,0],C.rubber,'silicone','rubber',.009)
  addPart(group,'激光底板',tube(.027,.005,.004),[.032,.0575,0],C.silver,'al6061','brushed')
  addPart(group,'旋转编码器',tube(.023,.013,.013),[.032,.0665,0],C.gun,'sensor','metal',.017)
  addPart(group,'测距光窗',tube(.024,.024,.021),kit.laser,0x16346b,'sensor','glass',.023,identity(),'sensor',box(.049,.047,.049))
  addPart(group,'主轴与光机',tube(.016,.031),[.032,.080,0],C.black,'sensor','matte',.043,identity(),'sensor')
  addPart(group,'防尘罩',tube(.025,.004),[.032,.099,0],C.white,'pom','paint')
  addPart(group,'UWB 天线',tube(.013,.010),kit.tag,0xd6fa57,'sensor','paint',.007,identity(),'sensor')
  for(let i=0;i<4;i++){
   const theta=i*Math.PI/2+.785
   const foot:V=[.032+.022*Math.cos(theta),.0595,.022*Math.sin(theta)]
   bolt(group,'隔振锁紧 '+i,foot,.0022)
  }
  const b=kit.baseline
  addPart(group,'双目横梁',block(.013,.012,b+.03,.002),[.073,-.027,b/2],C.carbon,'cfrp','carbon')
  addPart(group,'右目机壳',block(.031,.033,.04,.006),[.094,-.024,b],C.black,'camera','matte',.034,identity(),'sensor',true)
  for(const [idx,r,len,x] of [[0,.015,.008,.11],[1,.012,.007,.117],[2,.010,.003,.122]])
   addPart(group,'右目镜头 '+idx,tube(r,len),[x,-.024,b],idx===2?0x1d4168:C.gun,'lens',idx===2?'glass':'brushed',.002,fromTo(Y,X),'sensor')
  addPart(group,'差分数据线',wire([[.081,-.026,b],[.059,-.022,.064],[.038,-.018,.033],[.034,.019,.018]],.0014),zero(),C.black,'wire','rubber',.003)
  addPart(group,'扫描供电线',wire([[.009,.061,.012],[.003,.047,.012],[.024,.037,.013],[.031,.023,.012]],.0013),zero(),0xc64237,'wire','rubber',.0014)
 }
 for(let i=0;i<4;i++){
  const theta=Math.PI/4+i*Math.PI/2,q=expQ(Y,theta),dir=rotate(q,X),root=scale(dir,.059)
  const [arm,motor,bell,prop]=armGroups(i),hand=i%2?1:-1
  a.group(arm,zero(),q)
  const pivot=add(scale(dir,R),[0,.047,0])
  a.group(motor,scale(dir,R),q);a.group(bell,scale(dir,R),q);a.group(prop,scale(dir,R),q)
  const length=R-.047
  addPart(arm,'碳纤管',tube(.0085,length,.007),[.047+length/2,0,0],C.carbon,'cfrp','carbon',undefined,fromTo(Y,X),'load',true)
  for(const x of [.065,R-.025])addPart(arm,'锁紧箍 '+x.toFixed(3),tube(.0102,.016,.0085),[x,0,0],i===0||i===3?C.trim:C.gun,'al6061','metal',undefined,fromTo(Y,X))
  addPart(arm,'电调',block(.043,.011,.021,.002),[.119,-.0125,0],C.black,'ESC','matte',.016,identity(),'actuator')
  for(let j=0;j<3;j++)addPart(arm,'电机相线 '+j,wire([[.132,-.012,(j-1)*.004],[.16,-.01,(j-1)*.003],[R-.022,-.01,(j-1)*.004],[R,.004,(j-1)*.003]],.001),zero(),[0x7c3929,0x364355,0xafa17d][j],'wire','rubber',.0014)
  const holes=circlePattern(4,.0095,.0016,Math.PI/4)
  addPart(motor,'安装法兰',plate(filletRect(.044,.036,.01),.0038,[...holes,{x:0,z:0,r:.004}],.0003),[-.002,.0105,0],C.gun,'al6061','brushed',undefined,identity(),'load',true)
  holes.forEach((h,j)=>bolt(motor,'定子螺栓 '+j,[h.x,.008,h.z],.002))
  // 54 g excluding cables. The bell, end caps, stator and shaft share the mass.
  addPart(motor,'电机座',tube(.0135,.005,.003),[0,.015,0],C.silver,'al6061','brushed',.009,identity(),'load',box(.0275,.024,.0275))
  addPart(motor,'定子铁芯',tube(.0108,.013,.003),[0,.024,0],C.gun,'ss304','metal',.016,identity(),'actuator')
  for(let j=0;j<9;j++)addPart(motor,'定子绕组 '+j,tube(.0027,.014),rotate(expQ(Y,j*2*Math.PI/9),[.008,.0245,0]),C.bronze,'copper','metal',.012/9,identity(),'actuator')
  addPart(bell,'外转子',tube(.01375,.016,.0123),[0,.0274,0],C.black,'al6061','brushed',.010,identity(),'actuator')
  addPart(bell,'端盖',tube(.01375,.003,.003),[0,.037,0],C.gun,'al6061','metal',.003,identity(),'actuator')
  addPart(bell,'标识环',tube(.0139,.002,.0137),[0,.033,0],C.trim,'al6061','paint',.0005)
  addPart(bell,'转轴',tube(.002,.042),[0,.032,0],C.silver,'ss304','brushed',.0035,identity(),'actuator')
  addPart(bell,'桨座',tube(.005,.005,.002),[0,.041,0],C.gun,'al6061','brushed')
  addPart(bell,'自锁螺帽',tube(.0052,.0045,.002,6),[0,.053,0],hand===1?C.trim:C.silver,'al6061','brushed')
  addPart(prop,'桨毂',tube(.00635,.00737,.003175),[0,.047,0],C.black,'composite','matte',propMass*.1)
  const profile:[number,number,number][]=[[.0055,.008,.16],...stations]
  for(let j=0;j<2;j++)addPart(prop,'桨叶 '+j,{kind:'blade',sections:profile,hand,thickness:.098},[0,.047,0],0x32363c,'composite','matte',.45*propMass,expQ(Y,j*Math.PI),'actuator')
  const J=a.build(c=>[bell,prop].includes(c.group)).props.inertia[4]
  rotors.push({pivot,root,hand,inertia:J,axis:dir,end:scale(dir,R)})
 }
 for(const x of [-1,1])for(const z of [-1,1]){
  const group='起落架 '+(feet.length+1)
  a.group(group)
  const top:V=[x*.056,-.013,z*.047],p:V=[x*.086,footY+.009,z*.092]
  const end:V=[p[0],p[1]+.005,p[2]]
  addPart(group,'连接座',block(.023,.01,.021,.002),top,C.gun,'pom','paint')
  tubeBetween(group,'铝管支柱',top,end,.0045,.00375,C.gun,'al6061','brushed')
  tubeBetween(group,'斜撑',add(top,[-x*.028,0,0]),add(scale(top,.55),scale(end,.45)),.002,.0015,C.carbon,'cfrp','carbon')
  const pad=addPart(group,'缓冲脚垫',tube(.011,.018),p,C.rubber,'rubber','rubber',undefined,identity(),'load',sphere(.009))
  feet.push({p,anchor:top,tag:pad.name,group})
 }
 if(field)apronKit(a,R)
 return {model:a.build(),assembly:a,rotors,feet,R}
}
