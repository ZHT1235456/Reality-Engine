import {type Assembly,block,tube,wire,plate,filletRect,lathe,axisZ} from '../geometry/assembly.ts'
import {X,Y,Z,type V,expQ,mul,fromTo,identity,zero} from '../math/linear.ts'
import {box} from '../geometry/shapes.ts'
import {fittings} from './hardware.ts'
import {plaque,label,outward} from './finish.ts'
import {sideName,sideZ,deck} from './hulls.ts'

const frost=0xf2f1eb,navy=0x10243a,seam=0x293c50,turquoise=0x36ccc7,signal=0xf3a835
/** Fore stations travel with the compressible bow. Other deck hardware
 * stays on the longerons. All offsets are from the hull design datum. */
function outfitHull(a:Assembly,side:number){
 const {part,c,bolt}=fittings(a),s=side?1:-1,z=sideZ(side)
 const group=sideName[side]+'舷甲板',bow=sideName[side]+'舷艏舱'
 const outer=z+.086*s
 const q=outward(s)
 plaque(a,group,'船体标识',{design:'identity',width:.235,height:.035,base:navy,ink:frost,signal:turquoise,title:'M–140',subtitle:'C O A S T A L   /   0 1'},[-.085,.1365,outer+.001*s],q)
 // Ten divisions per 100 mm from the keel datum.
 plaque(a,group,'水尺',{design:'scale',width:.018,height:.1,base:navy,signal,ink:frost},[-.222,.102,outer+.0012*s],q,.00055,0)
 for(const x of [-.633,.535]){
  const key=x>0?'艏':'艉',g=x>0?bow:group
  part(g,key+'系缆座',plate(filletRect(.068,.031,.006),.004,[],.0006),[x,deck+.002,z],c.gun,'al6061')
  part(g,key+'系缆帽',block(.088,.011,.015,.004),[x,deck+.0245,z],c.silver,'al6061','brushed')
  for(const h of [-1,1]){
   part(g,key+'系缆柱 '+h,tube(.0065,.017,0,12),[x+.014*h,deck+.012,z],c.silver,'al6061','brushed')
   bolt(g,key+'防松螺栓 '+h,[x+.027*h,deck+.005,z],.0026)
  }
 }
 const mount=z+s*.044
 for(const [j,x] of [-.216,-.038].entries()){
  part(group,'提手座 '+j,block(.038,.009,.03,.003),[x,deck+.0045,mount],seam,'al6061','paint')
  for(const sign of [-1,1])bolt(group,'提手座 '+j+' / '+sign,[x+.014*sign,deck+.011,mount],.0028)
 }
 const path:V[]=[[-.216,.222,mount],[-.214,.258,mount],[-.201,.268,mount],[-.184,.269,mount],[-.07,.269,mount],[-.053,.268,mount],[-.04,.258,mount],[-.038,.222,mount]]
 part(group,'提手管',wire(path,.006),zero(),c.silver,'al6061','brushed')
 const along=fromTo(Y,X)
 part(group,'提手握把',tube(.009,.122,.006,20),[-.127,.269,mount],c.rubber,'rubber','rubber',undefined,along)
 for(const x of [-.188,-.066])part(group,'止挡环 '+x,tube(.0093,.004,.006,20),[x,.269,mount],turquoise,'pom','paint',undefined,along)
 const mat=part(group,'防滑垫',plate(filletRect(.215,.071,.01),.002),[-.127,deck+.001,z-s*.017],c.rubber,'rubber','rubber')
 label(mat,{design:'traction',width:.215,height:.071,base:0x384555,ink:0x4e5a68})
 for(const [i,x] of [-.508,.105,.417].entries()){
  const r=i===2?.0405:.0545,g=i===2?bow:group
  for(let j=0;j<6;j++){
   const t=(j+.5)*Math.PI/3
   bolt(g,'舱口环 '+i+' / '+j,[x+r*Math.cos(t),deck+.0095,z+r*Math.sin(t)],.00225)
  }
  plaque(a,g,'舱号 '+i,{design:'plate',title:'HATCH    0'+(i+3*side+1),subtitle:'LOCK    /    SEAL',width:.041,height:.014,base:seam,signal},
   [x,deck+.01055,z+.019],identity(),.0005,.001)
 }
 // Mast and harness grommets at the inboard gunwale.
 for(const x of [-.38,.21]){
  part(group,'穿舱接头 '+x,tube(.015,.006,0,16),[x,deck+.003,z-s*.043],c.gun,'ss304','brushed')
  part(group,'水密螺母 '+x,tube(.010,.016,0,6),[x,deck+.012,z-s*.043],c.rubber,'pom','matte')
 }
 part(group,'前传感器线束',wire([[.21,.23,z-s*.043],[.205,.242,z-s*.045],[.207,.263,z-s*.061],[.246,.287,z-s*.098],[.23,.309,.116*s],[.192,.317,.086*s]],.004),
   zero(),c.rubber,'cable','rubber',.026,identity(),'inner')
 part(group,'后动力线束',wire([[-.38,.232,z-s*.043],[-.377,.258,z-s*.035],[-.359,.28,z-s*.054],[-.306,.298,z-s*.09],[-.267,.316,.102*s]],.0045),
   zero(),navy,'cable','rubber',.031,identity(),'inner')
}

export const inspectionEye:V=[.162,.467,-.048]
export const inspectionBaseline=.096
export function coastalOutfit(a:Assembly){
 for(const side of [0,1])outfitHull(a,side)
 const {part,bolt,c,cable}=fittings(a)
 const s='光电巡检组件'
 a.group(s)
 const axis=fromTo(Y,X)
 const seat=expQ(Z,-.028)
 part(s,'支架绝缘垫',block(.083,.006,.162,.002),[.045,.4215,0],c.rubber,'rubber','rubber',.055,seat)
 part(s,'光学平板',plate(filletRect(.114,.175,.019),.006,[],.0009),[.067,.427,0],c.gun,'al6061','brushed')
 part(s,'双目传感器壳',block(.068,.064,.164,.013),[.082,.467,0],navy,'electronics','matte',.173,identity(),'sensor',true)
 part(s,'遮阳檐',plate(filletRect(.119,.183,.018),.006,[],.0009),[.092,.501,0],frost,'pom','paint',.051,identity(),'cover')
 plaque(a,s,'光学标识',{design:'identity',title:'S / 096',subtitle:'S T E R E O    P A I R',width:.077,height:.023,base:frost,ink:navy,signal:0x027476},[.091,.50452,0])
 for(const h of [-1,1]){
  const z=h*inspectionBaseline*.5,y=inspectionEye[1]
  part(s,'减振座 '+h,tube(.014,.009),[.074,.433,z],c.rubber,'rubber','rubber')
  part(s,'遮光筒 '+h,lathe([[0,-.016],[.022,-.016],[.026,-.012],[.026,.011],[.022,.019],[.018,.019],[.018,.012],[0,.012]],32),
    [.132,y,z],c.graphite,'al6061','metal',.044,axis,'sensor',box(.052,.043,.052))
  part(s,'焦距调节 '+h,tube(.0265,.005,.025,24),[.137,y,z],c.gun,'al6061','brushed',undefined,axis,'sensor')
  part(s,'压圈 '+h,tube(.023,.002,.019,24),[.149,y,z],turquoise,'al6061','paint',undefined,axis,'sensor')
  part(s,'光阑 '+h,tube(.017,.003),[.147,y,z],0x060d15,'pom','matte',.004,axis,'sensor')
  part(s,'镜片 '+h,lathe([[0,-.002],[.017,-.002],[.017,0],[.014,.0035],[.009,.0055],[0,.006]],32),[.151,y,z],
   0x0a4674,'float','glass',undefined,axis,'sensor')
  part(s,'侧部密封螺塞 '+h,tube(.011,.006,0,12),[.074,y,.083*h],c.silver,'ss304','brushed',undefined,axisZ)
  for(const x of [.026,.109])bolt(s,'支座螺钉 '+h+' / '+x,[x,.432,.071*h],.003)
 }
 part(s,'作业灯座',block(.012,.024,.03,.004),[.12,.466,0],c.gun)
 part(s,'照度窗',tube(.008,.004),[.127,.466,0],0xbaf4ff,'float','led',.002,axis,'sensor')
 cable(s,'数据与供电',[[.05,.465,.043],[.013,.456,.047],[-.008,.442,.072],[-.022,.418,.077]],.004,c.rubber,.012)
}

export function bridgeFittings(a:Assembly){
 const m='观测桅杆',g='自主导航舱',beams='甲板桥架'
 const {part,c,cable,bolt}=fittings(a)
 for(const x of [-.292,.29]){
  for(const h of [-1,1]){
   const s=h<0?'左':'右',z=sideZ(h<0?0:1)
   part(beams,'横梁减振衬套 '+h+' / '+x,tube(.024,.032,.021,24),[x,deck+.047,z-h*.047],c.rubber,'rubber','rubber',undefined,axisZ)
   for(const p of [.183,.308])part(beams,s+'横梁标记 '+p+' / '+x,tube(.022,.008,.021,20),[x,deck+.047,h*p],turquoise,'pom','paint',undefined,axisZ,'cover')
   part(beams,s+'工作灯密封座 '+x,tube(.014,.008,.009,20),[x,deck+.087,z],c.rubber,'rubber','rubber')
   part(beams,s+'工作灯罩 '+x,tube(.012,.003,0,20),[x,deck+.101,z],c.graphite,'pom','matte')
  }
 }
 for(const h of [-1,1]){
  const u=h*.153
  part(m,'天线减振环 '+h,tube(.035,.004,0,24),[0,.103,u],c.gun,'rubber','rubber')
  part(m,'定位天线隔圈 '+h,tube(.029,.016,0,24),[0,.093,u],c.gun,'al6061','brushed',.014)
  part(m,'天线馈电座 '+h,tube(.0065,.025,0,6),[-.017,.11,h*.067],c.bronze,'ss304','brushed')
  cable(m,'射频同轴线 '+h,[[0,.095,u],[-.017,.08,h*.105],[-.024,.087,h*.051],[-.022,.067,.007*h],[-.034,.015,.022*h]],.0027,c.graphite,.008)
  for(const x of [-.238,.002]){
   const p:V=[x,.346,.132*h]
   part(g,'快卸锁扣 '+x+' / '+h,block(.019,.029,.006,.002),p,c.gun,'ss304','brushed',.011)
   part(g,'固定轴 '+x+' / '+h,tube(.003,.025,0,12),[x,.351,.136*h],c.chrome,'ss304','brushed',undefined,fromTo(Y,X))
   bolt(g,'锁扣螺钉 '+x+' / '+h,[x,.339,.136*h],.0025,axisZ)
  }
 }
 const cover=expQ(Z,-.318)
 part(g,'前盖嵌板',plate(filletRect(.133,.175,.014),.0035,[],.00045),[.178,.3886,0],seam,'al6061','metal',undefined,cover,'cover')
 plaque(a,g,'前盖识别面板',{design:'identity',title:'SURVEY',subtitle:'M   /   1 4 0     •     C O A S T',width:.151,height:.097,ink:frost,base:navy,signal:turquoise},
  [.1786,.3906,0],mul(cover,expQ(Y,Math.PI*.5)),.0006,.009)
 const rear=-.257,q=expQ(Z,.453)
 plaque(a,g,'后部防水格栅',{design:'grid',width:.059,height:.173,ink:0x0c151f,base:0x3a444b},
  [rear,.4023,0],q,.004,.004,.019)
 part(m,'防护套',tube(.023,.028,.018,24),[0,.017,0],c.rubber,'rubber','rubber')
 part(m,'立柱卡箍',tube(.022,.013,.018,24),[0,.093,0],c.silver,'al6061','brushed')
 part(m,'俯仰法兰',tube(.028,.014,.019,24),[0,.173,0],c.gun,'al6061','brushed')
 for(let i=0;i<8;i++)bolt(m,'扫描头紧固件 '+i,[.037*Math.cos(Math.PI*i/4),.178,.037*Math.sin(Math.PI*i/4)],.0028)
 part(m,'传感器芯体',tube(.036,.034,0,36),[0,.212,0],0x051824,'electronics','metal',0,identity(),'sensor')
 part(m,'上密封圈',tube(.043,.004,.041,32),[0,.231,0],c.rubber,'rubber','rubber')
}
