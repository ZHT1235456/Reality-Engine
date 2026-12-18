import {Assembly,lathe,plate,skin,tube,circlePattern,type Point2} from '../geometry/assembly.ts'
import {loft} from '../geometry/loft.ts'
import {sphere} from '../geometry/shapes.ts'
import {zero,expQ,Z,rotate,mul,fromTo,Y,type V} from '../math/linear.ts'
import {fittings} from './hardware.ts'
import {label,outward} from './finish.ts'
import {shoulder,teeth,stagger,treadStations,treadRadius} from '../vehicle/tread.ts'

/** The lug cross-sections are laid out in cylindrical coordinates. The
 * working crown is concentric with the bearing. A planar cuboid here would
 * make the tips pass through the rolling envelope twice per block. */
function cleat(hand:number,R:number){
 const rings=treadStations.map(([z,dx,w,r,h])=>{
  const hi=h+R-.134
  const row=[[-w/2,r],[w/2,r],[w*.425,hi-.0011],[w*.36,hi],[0,hi],[-w*.36,hi],[-w*.425,hi-.0011]]
  return row.map(([s,v])=>{
   const a=(dx+s)/R
   return [hand*z,v*Math.sin(a),v*Math.cos(a)] as V
  })
 })
 if(hand<0)rings.reverse()
 const sheet=loft(rings,hand<0)
 sheet.vertices=sheet.vertices.map(([x,y,z])=>[y,z,x])
 return skin(sheet)
}
const ring=(r:number,y:number,w:number,sides=88):ReturnType<typeof lathe>=>{
 const p:Point2[]=Array.from({length:8},(_,i)=>[r+w*Math.cos(i*Math.PI/4),y+w*Math.sin(i*Math.PI/4)])
 return lathe(p,sides)
}
const lugPair=[cleat(-1,treadRadius),cleat(1,treadRadius)]
const graphite=0x272d34,bronze=0xc8985e,polished=0xc0beb3
/** 268 × 85 mm open-centre off-road tire on a two-piece beadlock rim. */
export function expeditionWheel(name:string,side:number){
 const a=new Assembly(),{part,c}=fittings(a)
 const tire=name+'轮胎',hub=name+'轮组',brake=name+'制动',lip=name+'防脱圈'
 for(const tag of [tire,hub,brake,lip])a.group(tag)
 const out=outward(side),inside=outward(-side)
 const axial=(u:number):V=>[0,0,u*side]
 const rotor=(a:number)=>expQ(Z,a)
 const radial=(y:number,z:number,angle:number)=>rotate(rotor(angle),[0,y,side*z])
 const core:Point2[]=[[.073,.024],[.082,.028],[.092,.0305],[.106,.0305],[.114,.026],[.119,.019]]
 const mirror=(p:Point2[])=>p.slice().reverse().map(([r,z])=>[r,-z] as Point2)
 const casing=lathe([...shoulder,...mirror(shoulder),...core,...mirror(core)],96)
 part(tire,'子午胎体与胎圈',casing,zero(),0x29292a,'rubber','rubber',.89,out,'load',sphere(.134))
 for(let i=0;i<teeth;i++)for(let k=0;k<2;k++){
  const q=rotor(2*Math.PI*(i+k*stagger)/teeth)
  part(tire,'错列肩齿 '+i+' '+k,lugPair[k],zero(),0x242527,'rubber','rubber',.0044,q)
 }
 for(const s of [-1,1]){
  const q=s>0?out:inside
  part(tire,'外防擦环 '+s,ring(.109,.041,.0015),zero(),0x303135,'rubber','rubber',undefined,q)
  part(tire,'内防擦环 '+s,ring(.086,.041,.001),zero(),0x323236,'rubber','rubber',undefined,q)
  label(part(tire,'模压标记 '+s,tube(.1065,.00055,.087,96),axial(.04156*s),0x28282a,'rubber','rubber',.0034,q),{
   design:'sidewall',width:.215,height:.215,base:0x242529,ink:0xa7a69b,signal:0xbd885b,
   title:'R E   /   TERRA  AT',subtitle:'268  x  85   //   R-620'
  })
 }
 // Centre barrel, bearing seats and a single ventilated disc on the
 // inboard face. The outer radial arms leave direct sight of the brake.
 const barrel:Point2[]=[[.069,-.036],[.076,-.036],[.0768,-.034],[.0768,-.031],[.071,-.029],
  [.071,.03],[.076,.032],[.076,.035],[.062,.035],[.062,.029],[.068,.025],
  [.068,.012],[.065,.008],[.065,-.013],[.068,-.018],[.068,-.032]]
 part(hub,'双肩轮辋',lathe(barrel,80),zero(),0x484c50,'al6061','brushed',undefined,out)
 part(hub,'花键轴套',lathe([[.013,-.046],[.018,-.046],[.018,-.018],[.023,-.015],[.023,.016],
  [.025,.021],[.025,.03],[.017,.033],[.017,.036],[.011,.036],[.011,-.039],[.013,-.039]]),zero(),graphite,'al6061','metal',undefined,out)
 const spoke=plate([[-.006,-.019],[.006,-.019],[.0045,-.036],[.013,-.06],[.013,-.066],[.006,-.066],[-.0035,-.041],[-.007,-.04]],.008,[],.00055)
 for(let i=0;i<8;i++){
  const angle=i*Math.PI/4,q=mul(rotor(angle),out)
  part(hub,'锻造分叉辐条 '+i,spoke,axial(.024),0x736f6b,'al6061','brushed',undefined,q)
  part(hub,'承载斜撑 '+i,plate([[-.004,-.035],[-.001,-.043],[-.01,-.067],[-.019,-.067]],.007,[],.0004),axial(.024),graphite,'al6061','metal',undefined,q)
 }
 for(const s of [-1,1])part(hub,'轴承座 '+s,tube(.011,.01,.006),axial(.014*s),c.silver,'ss304','brushed',undefined,out,'inner')
 part(hub,'防尘罩',tube(.0132,.006),axial(.038),0x191d21,'pom','matte',undefined,out)
 part(hub,'中锁螺帽',tube(.008,.004,0,6),axial(.042),bronze,'ss304','metal',undefined,out,'fastener')
 part(hub,'轴端凹槽',tube(.0034,.0005,0,6),axial(.044),c.dark,'pom','matte',0,out,'fastener')
 for(let i=0;i<6;i++)part(hub,'轮毂螺母 '+i,tube(.003,.0036,0,6),radial(.02,.0318,i*Math.PI/3),polished,'ss304','metal',undefined,out,'fastener')
 const vents=circlePattern(20,.0485,.0036).concat(circlePattern(10,.034,.005,Math.PI/20))
 const rim=circlePattern(52,.0555,0).map(({x,z})=>[x,z] as Point2)
 part(brake,'内置浮动刹车盘',plate(rim,.0024,[{x:0,z:0,r:.0185},...vents],.00028),axial(-.018),0x8c8e94,'ss304','brushed',undefined,inside)
 part(brake,'制动盘托座',tube(.028,.006,.0175),axial(-.015),0x554b39,'ss304','metal',undefined,out)
 part(lip,'锁圈肩部',lathe([[.062,.034],[.074,.034],[.077,.0355],[.077,.0385],
  [.075,.04],[.063,.04],[.0618,.0385],[.0618,.036]]),zero(),bronze,'al6061','brushed',undefined,out)
 part(lip,'圈口抛光带',ring(.0635,.04,.0007,80),zero(),polished,'al6061','brushed',undefined,out)
 for(let i=0;i<16;i++){
  const angle=Math.PI*i/8
  part(lip,'压圈沉孔 '+i,tube(.0039,.0007,0,12),radial(.070,.04,angle),c.dark,'rubber','rubber',undefined,out,'fastener')
  part(lip,'锁圈螺栓 '+i,tube(.0027,.0024,0,6),radial(.070,.041,angle),polished,'ss304','metal',undefined,out,'fastener')
 }
 return a.build()
}

/** Spindle origin at the wheel centre. All caliper components stay on
 * the hub carrier and are connected to the rotating rim by a hinge. */
export function steeringUpright(name:string,side:number){
 const a=new Assembly(),{part,bolt,c}=fittings(a),spindle=name+'转向节',pad=name+'固定卡钳'
 a.group(spindle);a.group(pad)
 const q=fromTo(Y,Z),inside=outward(-side)
 const p=(x:number,y:number,z:number):V=>[x,y,z*side]
 part(spindle,'轴承外座',tube(.022,.024,.0181),p(0,0,-.033),c.silver,'al6061','brushed',undefined,q,'load',true)
 const spine:Point2[]=[[-.014,-.032],[-.001,-.037],[.011,-.031],[.014,-.009],[.014,.021],[.008,.033],[-.009,.033],[-.015,.007]]
 part(spindle,'立柱',plate(spine,.016,[{x:0,z:0,r:.008}],.0012),p(0,0,-.053),c.gun,'al6061','brushed',undefined,q,'load',true)
 for(const s of [-1,1]){
  part(spindle,'摆臂球销 '+s,{kind:'ball',r:.0102},p(0,.028*s,-.054),c.silver,'ss304','metal',undefined,q,'fastener')
  bolt(spindle,'固定螺母 '+s,p(0,.028*s,-.065),.0054,inside)
 }
 part(spindle,'横拉臂',plate([[-.041,-.007],[-.001,-.008],[-.001,.008],[-.037,.009]],.009,[],.001),p(0,0,-.054),c.gun,'al6061','brushed',undefined,q)
 part(spindle,'横拉杆球销',{kind:'ball',r:.0074},p(-.036,.001,-.054),c.silver,'ss304','brushed',undefined,q,'fastener')
 const plateStock=plate([[-.059,-.018],[-.051,-.024],[-.041,-.019],[-.041,.019],[-.051,.024],[-.059,.018]],.008,[],.00084)
 for(const j of [-1,1]){
  part(pad,'活塞盖 '+j,plateStock,p(0,0,-.018+.006*j),0xc25029,'al6061','paint',undefined,q)
  part(pad,'压紧桥 '+j,plate([[-.061,-.005],[-.054,-.005],[-.054,.005],[-.061,.005]],.019,[],.001),p(0,j*.016,-.018),0xac3e21,'al6061','paint',undefined,q)
  part(pad,'卡钳支耳 '+j,plate([[-.052,-.004],[-.013,-.004],[-.013,.005],[-.047,.006]],.006,[],.0007),p(0,j*.011,-.03),c.silver,'al6061','brushed',undefined,q)
  bolt(pad,'卡钳螺栓 '+j,p(-.048,j*.011,-.007),.0032,q)
 }
 return a.build()
}
