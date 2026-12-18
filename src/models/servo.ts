import {trim as t} from './robot-trim.ts'
import {Assembly,tube,lathe,block,plate,filletRect} from '../geometry/assembly.ts'
import {X,Y,Z,zero,plus,scale,cross,fromTo,identity,expQ,rotate,type V} from '../math/linear.ts'
import {fittings} from './hardware.ts'
/** Radial-segment design, shaft along the local joint axis. Dimensions in SI. */
export function servo(a:Assembly,group:string,axis:V,r:number,length:number,mass:number,center=zero(),fasteners=6){
 const {part,bolt,c}=fittings(a)
 const q=fromTo(Y,axis),p=(t:number)=>plus(center,axis,length*t)
 const turn=(name:string,R:number,w:number,h:number,t:number,m:number,color:number,material='al6061')=>
  part(group,name,tube(r*R,length*w,r*h,40),p(t),color,material,'metal',m*mass,q,'actuator')
 const profile:[number,number][]=[[.78,-.5],[.86,-.5],[.939,-.439],[.964,-.37],[.964,.21],[.99,.25],[1,.297],[1,.42],[.92,.5],[.78,.5]]
 part(group,'定子机匣',lathe(profile.map(([x,y])=>[r*x,length*y]),40),center,t.basalt,'al6061','brushed',mass*.16,q,'actuator')
 turn('定子叠片',.775,.69,.55,-.12,.23,c.bronze,'c1020')
 turn('转子轭',.54,.71,.32,-.119,.14,c.graphite,'c1020')
 turn('输出轴',.22,1.16,.08,.04,.09,c.chrome,'c1020')
 turn('支承轴承',.315,.25,.22,-.375,.07,c.silver,'ss304')
 turn('减速器内齿圈',.76,.24,.325,.365,.16,c.silver,'c1020')
 turn('输出法兰',.83,.08,.22,.54,.07,t.basalt)
 turn('防尘迷宫环',.72,.04,.65,.60,.009,t.alloy)
 turn('定位肩台',.973,.048,.951,-.27,.006,t.alloy)
 turn('端面油封',.32,.035,.219,.593,.004,t.black)
 // The non-driven end carries a removable stamped cover. Keep the
 // observer-side encoder on the bearing, concentric with the link axis.
 part(group,'编码器后盖',tube(.846*r,.075*length,.18*r,36),p(-.523),t.basalt,'al6061','paint',.038*mass,q,'cover')
 part(group,'后盖密封圈',tube(.783*r,.024*length,.732*r,36),p(-.572),t.alloy,'ss304','brushed',.006*mass,q,'cover')
 part(group,'磁编码器',tube(.35*r,.062*length,0,24),p(-.595),t.black,'pom','matte',.009*mass,q,'sensor')
 part(group,'编码器压帽',tube(.209*r,.018*length,0,12),p(-.635),t.satin,'al6061','brushed',.005*mass,q,'sensor')
 const radial=cross(axis,Math.abs(axis[0])<.7?X:Z)
 for(let i=0;i<fasteners;i++){
  const u=rotate(expQ(axis,2*Math.PI*i/fasteners),radial)
  bolt(group,'法兰螺栓 '+(i+1),plus(p(.60),u,r*.481),r*.065,q)
  if(i%2===0)part(group,'后盖锁钉 '+(i/2+1),tube(.055*r,.042*length,0,6),plus(p(-.575),u,r*.562),c.silver,'ss304','metal',mass*.003/Math.ceil(fasteners/2),q,'fastener')
 }
}
export function lensPair(a:Assembly,group:string,x:number,y:number,w:number){
 const {part,c}=fittings(a),s=w/.125
 const q=fromTo(Y,X)
 // The moving optical bench sits between the trunnions. Its cap stops
 // behind both front elements, even at the steepest installation pitch.
 part(group,'光学座',block(.024*s,.037*s,w,.010*s),[x,y,0],t.basalt,'al6061','paint',.1146*s,identity(),'sensor')
 for(const sign of [-1,1]){
  const center=(depth:number):V=>[x+depth*s,y,sign*w*.31]
  const barrel:[number,number][]=[[.011,.011],[.0163,.011],[.0182,.013],[.0182,.017],[.017,.018],[.017,.021],[.0155,.022],[.011,.022]]
  part(group,'镜筒 '+sign,lathe(barrel.map(([r,u])=>[r*s,u*s]),36),center(0),t.black,'al6061','brushed',.010*s,q,'sensor')
  part(group,'消光环 '+sign,tube(.015*s,.0031*s,.0106*s,36),center(.0234),t.black,'al6061','matte',.005*s,q,'sensor')
  part(group,'镜片压圈 '+sign,tube(.012*s,.0018*s,.0105*s,36),center(.025),t.satin,'al6061','brushed',.001*s,q,'sensor')
  part(group,'镜筒锁圈 '+sign,tube(.0176*s,.0023*s,.0169*s,36),center(.0194),t.alloy,'al6061','brushed',.002*s,q,'sensor')
  part(group,'光阑 '+sign,tube(.0109*s,.004*s,.0063*s,36),center(.0205),0x5378a7,'al6061','paint',.002*s,q,'sensor')
  part(group,'内反射环 '+sign,tube(.0094*s,.0009*s,.0087*s,36),center(.0228),0x68c6cc,'al6061','paint',.0005*s,q,'sensor')
  part(group,'感光元件 '+sign,tube(.007*s,.006*s,0,32),center(.015),0x071a27,'gfrp','matte',.0025*s,q,'sensor')
  part(group,'镜片 '+sign,tube(.0105*s,.002*s,0,36),center(.025),0x267ebe,'glass','glass',.005*s,q,'sensor')
 }
 part(group,'同步窗内框',block(.0045*s,.016*s,.032*s,.0018*s),[x+.014*s,y,0],t.optic,'al6061','matte',.003*s,identity(),'sensor')
 for(const i of [-1,1])part(group,'同步窗 '+i,tube(.0032*s,.002*s,0,16),[x+.0168*s,y-.002*s,i*.0075*s],t.alloy,'glass','glass',.0007*s,q,'sensor')
 part(group,'灯带 1 双目',block(.003*s,.003*s,.026*s,.001*s),[x+.015*s,y+.008*s,0],0x95fcf1,'pom','led',.002,identity(),'sensor')
 part(group,'遮光檐',plate(filletRect(.023*s,w*.94,.006*s),.0028*s,[],.00038*s),[x+.0006*s,y+.0196*s,0],c.gun,'al6061','metal',.011,identity(),'cover')
 for(const j of [-1,0,1])part(group,'散热条 '+j,block(.0023*s,.0018*s,.074*s,.0006*s),[x+j*.0052*s,y+.0216*s,0],t.satin,'al6061','brushed',.005/3,identity(),'cover')
}
export function footPad(a:Assembly,group:string,p:V,r:number){
 const {part}=fittings(a)
 // Full support sphere under the compression ring. No raised tread below
 // its equator: the analytic contact radius remains the true resting radius.
 part(group,'脚垫',{kind:'ball',r},p,t.boot,'rubber','rubber',.061)
 const band=(name:string,R:number,ri:number,dy:number,h:number,color:number,m:number,soft=false)=>
  part(group,name,tube(r*R,r*h,r*ri,28),plus(p,Y,r*dy),color,soft?'rubber':'al6061',soft?'rubber':'brushed',m)
 band('包胶座',.978,.839,.416,.181,t.black,.003,true)
 band('传力座',.878,.664,.654,.293,t.satin,.008)
 band('弹性挡圈',.853,.721,.831,.074,t.amber,.002,true)
 band('胫端锁紧箍',.779,.563,.95,.151,t.alloy,.005)
 band('内嵌压头',.616,0,.977,.354,t.basalt,.006)
}
export function brace(a:Assembly,group:string,p:V,v:V,r:number,color:number){
 const {strut,c}=fittings(a)
 strut(group,'活塞缸',p,plus(p,v,.62),r,.65*r,c.gun)
 strut(group,'活塞杆',plus(p,v,.55),plus(p,v,1),r*.6,0,c.silver,'ss304')
 strut(group,'锁紧箍',plus(p,v,.53),plus(p,v,.61),r*1.18,r,color)
}
export const signAxis=(side:number)=>scale(Z,side)
