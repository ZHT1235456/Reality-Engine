import {type Assembly,tube,block,axisZ,plate,filletRect} from '../geometry/assembly.ts'
import {expQ,identity,fromTo,zero,X,Y,Z} from '../math/linear.ts'
import {formed} from './forming.ts'
import {plaque,nose,outward} from './finish.ts'
import {fittings} from './hardware.ts'

const ink=0x142333,white=0xf1f3eb,red=0xe83c21,acid=0xd5f335,ochre=0xfbb523
/** Detachable field hardware. Nonzero masses enter the exact same
 * assembly properties as the rest of the vehicle. Decals are massless. */
export function apronKit(a:Assembly,R:number){
 const g='外场防护与识别',f=fittings(a),{part,bolt,strut,cable}=f
 a.group(g)
 part(g,'脊盖',formed([[-.025,.048,.003,.013],[-.011,.051,.009,.014],[.043,.051,.009,.014],[.069,.046,.004,.012]],.0015),zero(),red,'pom','paint',.003,identity(),'cover')
 plaque(a,g,'机型标记',{design:'identity',width:.049,height:.011,title:'Q–470',subtitle:'FIELD   /   07',signal:acid,base:ink},[.016,.0557,0],identity(),.0003)
 plaque(a,g,'高压标记',{design:'warning',width:.027,height:.013,title:'14.8 V',subtitle:'4S',signal:ochre},[-.003,-.033,.02118],outward(1),.00025)
 for(const s of [-1,1]){
  const q=outward(s)
  part(g,'进气道 '+s,formed([[-.067,.024,.012,.003,s*.043],[-.039,.024,.022,.006,s*.05],[-.005,.024,.022,.006,s*.053],[.059,.025,.018,.005,s*.043],[.079,.027,.008,.003,s*.03]],.001),zero(),ink,'pom','paint',.0028,identity(),'cover')
  plaque(a,g,'导风口 '+s,{design:'grid',width:.024,height:.014,ink:0x051221,base:0x445462},[-.018,.024,s*.0559],q,.00025)
  strut(g,'落地滑橇 '+s,[-.086,-.127,s*.092],[.086,-.127,s*.092],.0035,.0027,ink,'cfrp')
  for(const j of [-1,1])part(g,'防滑套 '+s+j,tube(.0046,.023,.0035),[j*.058,-.127,s*.092],red,'rubber','rubber',.00072,fromTo(Y,X))
  part(g,'镜头护框 '+s,block(.025,.032,.0025,.0008),[.094,-.024,s*.0208],red,'al6061','paint',.0014,qY(s),'cover')
  cable(g,'视频线 '+s,[[.088,-.035,s*.02],[.07,-.035,s*.025],[.056,-.013,s*.027],[.043,-.006,s*.021]],.0011,ink,.0009)
 }
 for(let i=0;i<4;i++){
  const arm='机臂 '+(i+1),motor='电机 '+(i+1),front=i===0||i===3
  const tint=front?red:white
  part(arm,'电调导流罩',formed([[.081,.007,.005,.016],[.094,.01,.011,.024],[.138,.01,.01,.023],[.157,.007,.004,.013]],.003),zero(),ink,'pom','paint',.0027,identity(),'cover')
  plaque(a,arm,'方位条',{design:'hazard',width:.034,height:.014,signal:tint,base:ink},[.115,.0155,0],identity(),.0003)
  for(const x of [R-.058,R-.047])part(arm,'臂管反光带 '+x,tube(.0088,.007,.0085),[x,0,0],tint,'pom','paint',.0001,fromTo(Y,X),'cover')
  part(motor,'防擦圈',tube(.019,.009,.016),[0,.004,0],tint,'nylon','matte',.0017)
  for(const s of [-1,1]){
   bolt(motor,'固定柱 '+s,[0,.013,s*.015],.0015)
   part(arm,'线束约束环 '+s,tube(.0115,.003,.0104),[.118+s*.014,-.0035,0],f.c.graphite,'nylon','matte',.00016,fromTo(Y,X),'fastener')
  }
 }
}
function qY(s:number){return expQ(Y,s*.035)}

export function patrolPack(a:Assembly,loaded:boolean){
 const g='管廊巡检防护架',f=fittings(a),{part,bolt,strut,cable}=f
 a.group(g)
 for(const s of [-1,1]){
  const q=outward(s)
  plaque(a,g,'侧面识别 '+s,{design:'identity',width:.131,height:.044,title:'K–12',subtitle:'UNIT    08    /    RESCUE',signal:ochre,ink:white,base:ink},[-.038,-.012,s*.0917],q,.0008,.004)
  part(g,'肩护条 '+s,formed([[-.184,.044,.013,.018,s*.061],[-.138,.059,.037,.024,s*.068],[.118,.059,.037,.024,s*.068],[.192,.044,.013,.018,s*.061]],.006),zero(),ochre,'pom','paint',.036,identity(),'cover')
  strut(g,'防滚拉手 '+s,[-.132,.095,s*.061],[.117,.095,s*.061],.006,.004,f.c.graphite)
  for(const x of [-.132,.117]){
   strut(g,'手柄端柱 '+s+x,[x,.064,s*.061],[x,.094,s*.061],.0065,.004,ink)
   bolt(g,'端柱螺钉 '+s+x,[x,.101,s*.061],.003)
  }
  for(let j=0;j<6;j++)part(g,'肩部导热肋 '+s+j,block(.006,.014,.004,.001),[-.094+.011*j,.059,s*.081],ink,'al6061','metal',.0005,expQ(Z,-.32))
  const qx=fromTo(Y,X)
  part(g,'照明壳 '+s,tube(.012,.042,.009),[.205,.052,s*.061],ink,'al6061','paint',.009,qx)
  part(g,'照明窗 '+s,tube(.0088,.002),[.226,.052,s*.061],white,'glass','led',.001,qx,'cover')
  cable(g,'护线 '+s,[[-.185,.04,s*.064],[-.155,.077,s*.052],[-.113,.069,s*.045]],.003,ink,.005)
 }
 if(!loaded){
  part(g,'终端安装座',plate(filletRect(.138,.103,.014),.008,[],.001),[.058,.074,0],f.c.gun,'al6061','brushed',.052)
  part(g,'遥测终端',formed([[-.008,.087,.016,.081],[.018,.091,.03,.1],[.1,.091,.03,.1],[.123,.084,.015,.071]]),zero(),ink,'pom','matte',.127,identity(),'sensor')
  plaque(a,g,'作业分区',{design:'warning',width:.073,height:.037,title:'ZONE   2',subtitle:'PATROL',signal:ochre},[.053,.1066,0])
  for(const side of [-1,1])for(const x of [.02,.096])bolt(g,'盖板锁销 '+side+x,[x,.107,.039*side],.0028)
 }
}

export function rescueHarness(a:Assembly){
 const g='高架作业护具',f=fittings(a),{part,bolt,strut,cable}=f
 a.group(g)
 plaque(a,g,'胸甲编号',{design:'identity',width:.144,height:.055,title:'H–24',subtitle:'HIGH    ACCESS    /    06',base:ink,signal:0xff6336},[.1036,.14,0],nose(),.001,.006)
 part(g,'后背模块',block(.042,.172,.157,.018),[-.132,.175,0],ink,'pom','matte',.215,identity(),'cover')
 plaque(a,g,'后背警示',{design:'hazard',width:.126,height:.021,base:ink,signal:acid},[-.154,.209,0],nose(-1),.001)
 plaque(a,g,'控制器编号',{design:'plate',width:.094,height:.041,title:'H–24   /   06',subtitle:'ISOLATE   POWER',signal:acid},[-.154,.147,0],nose(-1),.001)
 for(const s of [-1,1]){
  plaque(a,g,'侧向反光 '+s,{design:'hazard',width:.071,height:.016,base:ink,signal:white},[.005,.173,.1436*s],outward(s))
  const z=s*.099
  part(g,'肩部护罩 '+s,formed([[-.088,.274,.027,.031,z],[-.05,.306,.047,.039,z],[.038,.302,.046,.041,z],[.091,.278,.03,.036,z],[.104,.25,.018,.031,z]]),zero(),red,'pom','paint',.057,identity(),'cover')
  part(g,'竖向护带 '+s,block(.013,.156,.024,.005),[.092,.192,z],red,'nylon','matte',.023,identity(),'cover')
  part(g,'快拆扣 '+s,block(.019,.031,.033,.004),[.099,.154,z],ink,'al6061','metal',.018,identity(),'fastener')
  part(g,'快拆片 '+s,block(.004,.014,.021,.001),[.109,.154,z],f.c.silver,'al6061','brushed',.004)
  part(g,'背囊挂架 '+s,block(.025,.059,.012,.004),[-.14,.184,.081*s],f.c.gun,'al6061','brushed',.009)
  strut(g,'后框 '+s,[-.15,.1,.08*s],[-.15,.254,.08*s],.006,.004)
  cable(g,'信号护套 '+s,[[-.129,.226,.078*s],[-.123,.26,.101*s],[-.064,.306,.096*s],[.001,.309,.096*s]],.005,ink,.014)
  for(let j=0;j<4;j++)bolt(g,'扣板 '+s+j,[-.019+.012*j,.29,.12*s],.003,axisZ)
 }
}
export function rescueHelmet(a:Assembly){
 const g='护目与照明',f=fittings(a),{part}=f
 a.group(g)
 part(g,'头顶防护脊',formed([[-.081,.122,.018,.048],[-.054,.152,.025,.074],[-.016,.166,.023,.083],[.025,.164,.024,.083],[.074,.141,.016,.052]]),zero(),red,'pom','paint',.045,identity(),'cover')
 for(const s of [-1,1]){
  part(g,'侧向护圈 '+s,tube(.04,.007,.033),[-.012,.063,.099*s],red,'pom','paint',.009,axisZ)
  part(g,'声孔罩 '+s,tube(.021,.009),[-.012,.063,.096*s],ink,'al6061','metal',.003,axisZ)
  plaque(a,g,'声窗 '+s,{design:'grid',width:.022,height:.022,base:0x455265,ink:ink},[-.012,.063,.1008*s],outward(s),.00045,.008)
  part(g,'侧灯 '+s,block(.032,.011,.012,.003),[.062,.126,s*.06],white,'glass','led',.004,identity(),'cover')
 }
}
