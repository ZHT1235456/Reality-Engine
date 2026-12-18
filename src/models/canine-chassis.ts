import {type Assembly,block,plate,tube,filletRect} from '../geometry/assembly.ts'
import {fairing,type Station} from '../geometry/fairing.ts'
import {X,Y,Z,zero,identity,expQ,scale,fromTo} from '../math/linear.ts'
import {fittings} from './hardware.ts'
import {outward,nose,plaque} from './finish.ts'
import {trim as t,socket} from './robot-trim.ts'

/** Serviceable front and rear cowls wrap the inspection dog's primary
 * rails. The flat side hatches rest on the same chassis lands as the
 * roll bars. Section coordinates below are [x, height, ry, rz]. */
export function dogChassis(a:Assembly,field:boolean){
 const cover='机身包覆',hatch='电池与检修舱',tail='尾部接口',noseBox='前部保险架'
 a.group(hatch).group(tail).group(noseBox)
 const {part,strut,cable}=fittings(a),forward=fromTo(Y,X)
 function wrap(g:string,name:string,rows:Station[],arc:[number,number],color:number,mass:number,rubber=false){
  const sh=fairing(rows.map(([x,y,b,c])=>[-x,y,b,c]),rubber?.0035:.0026,{arc,power:.55,steps:24})
  part(g,name,sh,zero(),color,rubber?'rubber':'pom',rubber?'rubber':'paint',mass,expQ(Z,Math.PI/2),'cover')
 }
 wrap(cover,'上舱整流罩',[[-.175,0,.059,.07],[-.15,0,.069,.081],[-.109,0,.072,.087],[.093,0,.072,.087],[.145,0,.066,.079],[.165,0,.061,.072]],[-78,78],t.ceramic,.118)
 wrap(cover,'腹部防砂罩',[[-.179,0,.055,.061],[-.133,.004,.068,.08],[-.084,.006,.071,.084],[.107,.005,.07,.083],[.16,.001,.06,.066]],
  [116,244],t.basalt,.077)
 wrap(noseBox,'楔形前舱',[[.136,0,.062,.074],[.158,.002,.067,.076],[.193,.007,.065,.074],[.212,.011,.052,.069],[.222,.018,.039,.058]],[-180,180],field?t.amber:t.ceramic,.069)
 wrap(noseBox,'防撞颏板',[[.176,0,.062,.069],[.199,.002,.061,.073],[.225,.006,.047,.071],[.248,.006,.032,.048]], [125,235],t.black,.033,true)
 wrap(tail,'尾整流罩',[[-.218,.004,.031,.048],[-.208,.006,.055,.068],[-.175,.004,.063,.072],[-.145,.001,.061,.078]],[-180,180],t.basalt,.069)
 part(tail,'尾部接口板',plate(filletRect(.118,.075,.018),.008,[],.001),[-.214,.001,0],t.black,'al6061','matte',.021,nose(-1),'cover')
 part(tail,'充电插座',tube(.021,.009,.014,28),[-.22,-.002,0],t.satin,'al6061','brushed',.012,forward,'sensor')
 part(tail,'防尘塞',tube(.0143,.012,0,16),[-.223,-.002,0],t.boot,'rubber','rubber',.006,forward)
 cable(tail,'防尘塞系绳',[[-.224,-.01,.01],[-.226,-.031,.021],[-.213,-.026,.034]],.0018,t.black,.0011)
 part(hatch,'散热器底框',plate(filletRect(.111,.094,.011),.005,[],.0006),[-.075,.072,0],t.black,'al6061','matte',.019)
 for(let i=0;i<11;i++)part(hatch,'风冷翅片 '+i,block(.004,.009,.079,.001),[-.12+i*.009,.077,0],t.satin,'al6061','brushed',.0042)
 const edge:[number,number][]=[[-.134,-.024],[-.117,-.051],[.098,-.051],[.134,-.022],[.13,.026],[.096,.048],[-.105,.048],[-.134,.026]]
 for(const s of [-1,1]){
  const q=outward(s)
  const shape=edge.map(([x,z]):[number,number]=>[s*x,z])
  part(hatch,'侧检修框 '+s,plate(shape,.014,[],.0017),[0,0,.081*s],t.basalt,'al6061','brushed',.061,q)
  part(hatch,'舱门 '+s,plate(shape.map(([x,z])=>[x*.951,z*.845]),.004,[],.00075),[0,0,.089*s],t.ceramic,'pom','paint',.04,q,'cover')
  part(hatch,'下缘胶条 '+s,block(.179,.005,.005,.001),[-.006,-.044,.085*s],t.boot,'rubber','rubber',.002,identity(),'cover')
  part(hatch,'检修标记 '+s,block(.138,.003,.002,.0006),[-.042,.016,.0916*s],field?t.amber:t.satin,'pom','paint',.0006,identity(),'cover')
  if(!field)plaque(a,hatch,'机型 '+s,{design:'identity',width:.129,height:.04,title:'K–12',subtitle:'DYNAMICS    /    08',signal:t.amber,base:t.black},[-.042,-.01,.0916*s],q)
  for(let j=0;j<6;j++){
   part(hatch,'进风口 '+s+' '+j,block(.005,.027,.003,.001),[.044+.009*j,-.003,s*.091],t.black,'pom','matte',.00079,expQ(Z,-.29),'cover')
  }
  for(const d of [-1,1])for(const k of [-1,1]){
   socket(a,hatch,'锁紧销 '+s+d+k,[d*.105,.022*k,.0918*s],scale(Z,s),.0036,.0012)
  }
  part(tail,'尾灯框 '+s,block(.009,.034,.013,.0035),[-.219,.006,s*.042],t.satin,'al6061','metal',.004)
  part(tail,'尾灯 '+s,block(.004,.025,.006,.0016),[-.224,.006,s*.042],0xf13b22,'glass','led',.001,identity(),'sensor')
  // Rounded front rails tie the optics carrier back into the belly rails.
  strut(noseBox,'抗撞斜撑 '+s,[.185,-.054,.055*s],[.24,-.031,.069*s],.0048,.0036,t.satin,'al6061',.006)
  strut(noseBox,'测距窗边框 '+s,[.24,-.031,.069*s],[.252,.035,.071*s],.0046,.0036,t.black,'al6061',.005)
  strut(noseBox,'光机上梁 '+s,[.252,.035,.071*s],[.195,.066,.05*s],.0046,.0036,t.black,'al6061',.006)
  socket(a,noseBox,'上梁紧固 '+s,[.25,.035,.074*s],scale(Z,s),.004,.0015)
 }
 part(noseBox,'前下护杠',tube(.005,.138,.0035,20),[.24,-.031,0],t.satin,'al6061','brushed',.008,fromTo(Y,Z))
}
