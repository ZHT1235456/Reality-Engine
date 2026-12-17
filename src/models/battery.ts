/** A bench sample of the Q-470 envelope. Coordinates are measured from
 * the thermal volume center. The fixed bus fixture is massless. */
import {Assembly,block,plate,filletRect,tube,wire,type Stock,type Finish} from '../geometry/assembly.ts'
import {packMass,packSize} from '../thermal/pack.ts'
import {expQ,type V} from '../math/linear.ts'
export const cellName=(j:number)=>'软包电芯 0'+(j+1)
export function batteryModel(){
 const a=new Assembly(),[x,y,z]=packSize,d=y/4
 const add=(group:string,label:string,stock:Stock,p:V,material:string,color:number,finish:Finish,mass=0,role:'cover'|'sensor'|'inner'|'fastener'='inner',q?:ReturnType<typeof expQ>)=>
  a.add({name:group+' · '+label,group,stock,p,material,color,finish,mass,role,q})
 for(let j=0;j<4;j++){
  const group=cellName(j),s=j%2?-1:1
  a.group(group,[0,(j-1.5)*d,0])
  add(group,'卷芯',block(x-.006,d-.00095,z-.003,.0018),[.0013,0,0],'LiPo',0x3b4652,'matte',.075)
  for(const m of [-1,1]){
   add(group,m===1?'铝塑膜上盖':'铝塑膜底面',block(x-.0058,.00028,z-.0027,.00013),[.0013,m*(d/2-.00035),0],'laminate',0xbcc3cb,'brushed',.0011,'cover')
   add(group,m===1?'左封边':'右封边',block(x-.004,.0005,.00155,.00021),[.001,0,m*(z/2-.00085)],'laminate',0x9eabb3,'brushed',.00015)
   add(group,m===s?'正极耳':'负极耳',block(.008,.00036,.009,.00012),[-x/2+.0006,0,m*.0105],m===s?'al6061':'copper',m===s?0xc7cfd6:0xc78553,'metal',.00027)
   add(group,'极耳绝缘 '+m,block(.0026,.001,.0101,.0002),[-x/2+.0033,0,m*.0105],'polyimide',0x845a19,'matte',.00007)
   add(group,'极耳压痕 '+m,block(.002,.00012,.006),[-x/2-.002,0,m*.0105],'nickel',0x8793a2,'brushed')
  }
  add(group,'绝缘间隔',block(x-.004,.00033,z-.002,.00014),[.0005,(d-.00033)/2,0],'polymer',0x232839,'rubber',.00035)
  add(group,'温度探头',block(.003,.0002,.0015,.00006),[-.06325,.00313,.0105],'thermistor',0x182633,'matte',.00003,'sensor')
 }
 const group='汇流与封装'
 a.group(group)
 for(let j=0;j<3;j++){
  const sign=j%2?-1:1
  add(group,'串联片 '+(j+1),block(.00045,d+.00034,.008,.0002),[-.07245,(j-1)*d,sign*.0105],'copper',0xc78553,'brushed',.00025,'fastener')
 }
 for(const m of [-1,1]){
  add(group,'绝缘端垫 '+m,block(.0018,y-.001,z-.001,.0008),[m*(x/2-.001),0,0],'foam',0x343d47,'rubber',.00045,'cover')
  add(group,'边缘包边 '+m,block(x-.002,y,.0005,.00022),[0,0,m*(z/2-.00025)],'polymer',0x272e39,'matte',.00045,'cover')
  add(group,'整组护板 '+m,plate(filletRect(x,z,.003),.00042,[],.00016),[0,m*(y/2+.00026),0],'polymer',0x15202e,'paint',.002,'cover')
  for(const h of [-1,1])add(group,'防磨块 '+m+'/'+h,block(.012,.00095,z*.975,.00042),[m*.045,h*(y/2+.00093),0],'nylon',0x2c3d4d,'rubber',.00041,'cover')
 }
 add(group,'防错插标记',block(.006,.00024,.029,.0001),[-.058,.0136,0],'ink',0xc5fc59,'matte',0,'cover')
 for(let j=0;j<5;j++)add(group,'计数刻线 '+j,block(.002,.00013,.008+j*.003,.00004),[.007+j*.004,.01354,0],'ink',0xb6c2c6,'matte',0,'cover')
 const remainder=packMass-a.parts.reduce((s,p)=>s+p.props.mass,0)
 add(group,'接线端排',block(.0037,.024,.035,.0014),[-.074,0,0],'nylon',0x202d3d,'matte',remainder,'cover')
 const fixture='电源测量线'
 a.group(fixture)
 for(const m of [-1,1]){
  const line:V[]=[[-.0725,m*.00975,-.0105],[-.08,m*.00975,-.0105],[-.088,m*.0075,-.0075+m*.005],[-.099,.001,m*.0065]]
  add(fixture,m===1?'供电线':'回流线',wire(line,.0021),[0,0,0],'silicone',m===1?0xc92c41:0x28313c,'rubber')
  add(fixture,'绝缘插孔 '+m,tube(.004,.012,.0027),[-.104,.001,m*.0065],'nylon',0x33414e,'matte',0,'inner',expQ([0,0,1],Math.PI/2))
  add(fixture,'镀金簧片 '+m,tube(.0026,.010,.0021),[-.1046,.001,m*.0065],'brass',0xd89c47,'metal',0,'inner',expQ([0,0,1],Math.PI/2))
 }
 add(fixture,'双极连接器',block(.010,.011,.023,.0018),[-.103,.001,0],'nylon',0x68768c,'matte')
 return a.build()
}
