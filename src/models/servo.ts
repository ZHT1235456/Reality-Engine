import {Assembly,tube,lathe,block,plate,filletRect} from '../geometry/assembly.ts'
import {X,Y,Z,zero,plus,scale,cross,fromTo,identity,expQ,rotate,type V} from '../math/linear.ts'
import {fittings} from './hardware.ts'
/** Radial-segment design, shaft along the local joint axis. Dimensions in SI. */
export function servo(a:Assembly,group:string,axis:V,r:number,length:number,mass:number,center=zero(),fasteners=6){
 const {part,bolt,c}=fittings(a)
 const q=fromTo(Y,axis),p=(t:number)=>plus(center,axis,length*t)
 const turn=(name:string,R:number,w:number,h:number,t:number,m:number,color:number,material='al6061')=>
  part(group,name,tube(r*R,length*w,r*h,40),p(t),color,material,'metal',m*mass,q,'actuator')
 const profile:[number,number][]=[[.78,-.5],[.84,-.5],[.96,-.41],[.96,.29],[1,.31],[1,.43],[.9,.5],[.78,.5]]
 part(group,'定子机匣',lathe(profile.map(([x,y])=>[r*x,length*y]),40),center,c.gun,'al6061','brushed',mass*.22,q,'actuator')
 turn('定子叠片',.775,.69,.55,-.12,.23,c.bronze,'c1020')
 turn('转子轭',.54,.71,.32,-.119,.14,c.graphite,'c1020')
 turn('输出轴',.22,1.16,.08,.04,.09,c.chrome,'c1020')
 turn('支承轴承',.315,.25,.22,-.375,.07,c.silver,'ss304')
 turn('减速器内齿圈',.76,.24,.325,.365,.16,c.silver,'c1020')
 turn('输出法兰',.83,.08,.22,.54,.07,c.dark)
 turn('标识环',.7,.045,.635,.601,.02,c.silver)
 const radial=cross(axis,Math.abs(axis[0])<.7?X:Z)
 for(let i=0;i<fasteners;i++){
  const u=rotate(expQ(axis,2*Math.PI*i/fasteners),radial)
  bolt(group,'法兰螺栓 '+(i+1),plus(p(.602),u,r*.481),r*.065,q)
 }
}
export function lensPair(a:Assembly,group:string,x:number,y:number,w:number){
 const {part,c}=fittings(a),s=w/.125
 const q=fromTo(Y,X)
 part(group,'光学座',block(.035*s,.053*s,w,.015*s),[x,y,0],c.dark,'pom','matte',.119*s,identity(),'sensor')
 for(const sign of [-1,1]){
  for(const [i,r,h,m,k] of [[0,.017,.005,.014,c.gun],[1,.014,.004,.009,c.dark],[2,.0095,.002,.005,c.lens]]){
   part(group,(i===2?'镜片 ':'镜座 '+i+' ')+sign,tube(r*s,h*s,0,32),[x+(.019+.003*i)*s,y,sign*w*.31],k,i===2?'glass':'al6061',i===2?'glass':'metal',m*s,q,'sensor')
  }
 }
 part(group,'灯带 1 双目',block(.003*s,.003*s,.033*s,.001*s),[x+.019*s,y+.008*s,0],0x95fcf1,'pom','led',.002,identity(),'sensor')
 part(group,'遮光檐',plate(filletRect(.05*s,w*1.1,.009*s),.003*s,[],.0005*s),[x+.001*s,y+.028*s,0],c.gun,'al6061','metal',.016,identity(),'cover')
}
export function footPad(a:Assembly,group:string,p:V,r:number){
 const {part,c}=fittings(a)
 part(group,'脚垫', {kind:'ball',r},p,c.rubber,'rubber','rubber',.061)
 part(group,'金属嵌件',tube(r*.72,r*.48,0),plus(p,Y,r*.81),c.gun,'al6061','brushed',.016)
 part(group,'锁紧箍',tube(r*.82,r*.15,r*.57),plus(p,Y,r*.98),c.silver,'al6061','metal',.008)
}
export function brace(a:Assembly,group:string,p:V,v:V,r:number,color:number){
 const {strut,c}=fittings(a)
 strut(group,'活塞缸',p,plus(p,v,.62),r,.65*r,c.gun)
 strut(group,'活塞杆',plus(p,v,.55),plus(p,v,1),r*.6,0,c.silver,'ss304')
 strut(group,'锁紧箍',plus(p,v,.53),plus(p,v,.61),r*1.18,r,color)
}
export const signAxis=(side:number)=>scale(Z,side)
