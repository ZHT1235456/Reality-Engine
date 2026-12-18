import {Assembly,axisZ,plate,tube,block,lathe,filletRect} from '../geometry/assembly.ts'
import type {Station} from '../geometry/fairing.ts'
import {X,Y,Z,add,identity,fromTo,expQ,scale,type V} from '../math/linear.ts'
import {servo,signAxis} from './servo.ts'
import {fittings} from './hardware.ts'
import {trim as t,guard,collar,socket,slats} from './robot-trim.ts'
import {outward,plaque} from './finish.ts'

/** Profiles are normalized by the length and radius of the corresponding
 * segment. Knee clearance, the calf bulge and wrist taper are independent. */
const sections:Record<string,Station[]>={
 thigh:[[-.146,.04,.81,.79],[-.188,.045,1,.96],[-.255,.044,1.123,1.07],[-.4,.026,1.128,1.05],
  [-.65,.012,.964,.895],[-.75,.06,.873,.816],[-.78,.06,.79,.77]],
 shin:[[-.154,.029,.76,.76],[-.185,.03,.966,.908],[-.319,-.069,1.073,.972],[-.436,-.123,1.087,.924],
  [-.594,-.071,.879,.796],[-.75,.025,.739,.71],[-.795,.035,.625,.651]],
 upper:[[-.133,.02,.89,.89],[-.177,.02,1.074,1.066],[-.297,.02,1.096,1.12],[-.497,-.04,.956,.95],
  [-.697,-.05,.807,.807],[-.743,-.02,.739,.732]],
 fore:[[-.174,.03,.807,.87],[-.21,.053,.986,1.02],[-.325,.082,1.13,1.1],[-.444,.06,1.109,1.06],
  [-.614,.035,.963,.936],[-.797,0,.814,.858],[-.848,0,.754,.803]]
}
function clevis(a:Assembly,g:string,L:number,upper:boolean,leg:boolean,mass:number){
 const {part}=fittings(a)
 if(!upper&&!leg){
  part(g,'腕部收口座',lathe([[.016,.008],[.026,.008],[.031,.016],[.031,.032],[.026,.044],[.015,.044]],28),[0,-L,0],t.satin,'al6061','brushed',mass)
  return
 }
 const width=leg?(upper?.042:.045):.032,d=leg?.008:.006
 const rad=leg?.028:.020,h=leg?.087:.071
 // Open yoke, with a through bore on either side of the driven cartridge.
 for(const s of [-1,1]){
  const foot:V=[0,-L,s*width],z=rad*.69
  const sketch:[number,number][]=[[-rad,-.28*rad],[-z,-.86*rad],[-rad*.25,-rad],[z,-.89*rad],[rad,-.34*rad],
   [rad,.52*rad],[.73*rad,h],[-.76*rad,h],[-rad,.51*rad]]
  part(g,'叉耳 '+s,plate(sketch,d,[{x:0,z:0,r:rad*.55}],.00076),foot,t.satin,'al6061','brushed',mass*.34,expQ(X,-Math.PI/2))
  part(g,'销轴衬套 '+s,tube(.542*rad,d*1.38,.345*rad,24),foot,t.alloy,'ss304','brushed',mass*.07,axisZ)
  part(g,'销轴端盖 '+s,tube(.34*rad,d*1.55,0,12),foot,t.black,'ss304','metal',mass*.035,axisZ)
  part(g,'叉根垫块 '+s,block(rad*1.41,h*.21,width*.67,.002),[0,-L+.893*h,s*width*.68],t.basalt,'al6061','brushed',mass*.055)
 }
}
export function humanLimb(label:string,L:number,side:number,upper:boolean,leg:boolean){
 const a=new Assembly().group(label),{part,strut,cable,c}=fittings(a)
 const r=leg?(upper?.057:.051):(upper?.041:.036),w=leg?.043:.031
 const key=leg?(upper?'thigh':'shin'):(upper?'upper':'fore')
 const cover=label+' · 分体护壳'
 a.group(cover)
 servo(a,label,signAxis(upper?side:-side),r,w*1.45,leg?(upper?1.31:1.09):.465,[0,0,upper?side*w*.59:0])
 const structure=leg?.28:.142
 clevis(a,label,L,upper,leg,structure*.84)
 for(const s of [-1,1]){
  const p:V=[-r*.33,-r*.5,w*s*.67],end:V=[0,-L+.037,w*s*.48]
  strut(label,'纵向碳梁 '+s,p,end,w*.29,w*.19,t.carbon,'cfrp').finish='carbon'
  for(const k of [.1,.91])collar(a,label,'梁套 '+s+' '+k,p,end,k,w*.344,w*.316,t.satin,.04*structure)
  socket(a,label,'结构销 '+s,[0,-L+(leg?.077:.061),(leg?.0468:.0358)*s],scale(Z,s),leg?.004:.003,.0014)
 }
 // The load tubes, bus and termination plugs stay visible in section mode.
 const m=leg?.374:.175
 part(label,'伺服接口',block(.59*r,.51*r,.79*r,.004),[-.47*r,-L*.27,0],c.bus,'gfrp','matte',.055*m,identity(),'inner')
 cable(label,'屏蔽总线',[[-r*.77,-.023,0],[-r*.94,-L*.243,-r*.14*side],[-r*.79,-L*.55,-r*.29*side],[-r*.67,-L*.83,-r*.24*side],[-.015,-L+.029,0]],leg?.0047:.0033,t.black,.016)
 cable(label,'动力线',[[-r*.72,-.02,r*.19*side],[-r*.77,-L*.38,r*.28*side],[-r*.52,-L*.77,r*.19*side],[-.01,-L+.024,r*.22*side]],leg?.0033:.0028,t.ember,.005)
 const rows=sections[key].map(([y,x,rx,rz]):Station=>[y*L,x*r,rx*r,rz*r])
 const shell=(name:string,arc:[number,number],color:number,share:number,n=22)=>
  guard(a,cover,name,rows,leg?.0026:.002,arc,color,m*share,n,.724)
 shell(leg?'正面防撞壳':'前侧整流壳',[-84,84],t.ceramic,.505)
 shell('背面检修壳',[93,267],key==='shin'?t.satin:t.basalt,.285)
 for(const s of [-1,1]){
  const mid=s===1?88.5:-88.5
  guard(a,cover,'纵向密封条 '+s,rows.map(([y,x,A,B])=>[y,x,A-.001,B-.001]),.0015,[mid-6,mid+6],t.black,.029*m,4,.724,'rubber')
 }
 const accent=upper&&!leg?t.ember:t.basalt
 const top=rows[1],lo=rows[2],ha=top[0]-lo[0]
 const hem=(u:number):Station=>[top[0]-ha*u,(1-u)*top[1]+u*lo[1],
  (1-u)*top[2]+u*lo[2]+.00165,(1-u)*top[3]+u*lo[3]+.00165]
 guard(a,cover,'防撞包边',[hem(.03),hem(.84)],.00175,[-102,102],accent,.052*m,22,.724)
 guard(a,cover,'识别细带',[hem(.835),hem(.996)],.0014,[-102,102],upper?t.satin:t.ember,.013*m,22,.724)
 // Flat recessed service carrier on the outside of the limbs.
 const z=(key==='thigh'?1.055:key==='shin'?.958:key==='upper'?1.036:1.088)*r
 const x=key==='shin'?-.093*r:.015*r
 const y=-L*(key==='upper'?.386:.374),mount:V=[x,y,z*side]
 const h=(leg?.108:.079)
 part(cover,'检修窗压框',plate(filletRect(1.04*r,h,r*.196,4),.012,[],.0011),add(mount,[0,0,-.003*side]),t.basalt,'al6061','paint',.032*m,outward(side),'cover')
 const panel=add(mount,[0,.004,.00355*side])
 slats(a,cover,panel,side,r*.765,h*.339,5,'驱动器',.006)
 const id=side===1?'R':'L'
 plaque(a,cover,'连杆编号',{design:'identity',width:r*.826,height:r*.297,title:id+'   '+({thigh:'03',shin:'04',upper:'08',fore:'09'})[key],ink:t.ceramic,base:t.basalt,signal:t.ember},add(panel,[0,-h*.276,0]),outward(side),.00051,.001)
 for(const i of [-1,1])socket(a,cover,'舱盖锁销 '+i,add(mount,[r*.265*i,.347*h,.00365*side]),scale(Z,side),r*.056,.00085)
 if(leg){
  // Separate hard pad at the knee and a raised ridge down the front of the shin.
  if(!upper){
   guard(a,cover,'髌部外壳',[[.026,-.002,.046,.04],[.016,0,.055,.044],[-.019,.003,.054,.045],[-.048,.002,.044,.04],[-.054,.003,.039,.038]],
    .003,[-55,55],t.basalt,.018,16,.81)
   guard(a,cover,'护膝缓冲',[[.005,.0035,.055,.042],[-.011,.004,.055,.043],[-.022,.007,.05,.041]],
    .0035,[-33,33],t.satin,.007,12,.81,'rubber')
  }
  const p=rows.at(-2)!,v=rows.at(-1)!
  guard(a,cover,'下缘胶唇',[p,v].map(([u,b,d,e])=>[u,b,d+.00115,e+.00115]),.00136,[-180,180],t.basalt,.015,24,.724,'rubber')
 }else{
  part(label,'减振衬套',tube(.028,.012,.022,28),[0,-L*(upper?.807:.868),0],t.black,'rubber','rubber',.009,identity(),'inner')
 }
 return a.build()
}

/** The phalanges are connected in the designed grip configuration.
 * Wrist rotation is dynamic. There are no finger motors in this 24-DOF tree. */
export function humanHand(g:string,payload:number,side:number){
 const a=new Assembly().group(g),{part,cable}=fittings(a),inside=-side
 servo(a,g,Y,.031,.038,.185)
 part(g,'掌骨座',plate([[-.031,.013],[-.028,-.017],[-.02,-.032],[.022,-.032],[.034,-.009],[.038,.029],[.02,.035],[-.024,.035],[-.035,.029]],.032,[],.002),
  [0,-.049,0],t.basalt,'al6061','brushed',.086,axisZ)
 part(g,'掌背罩',plate([[-.027,-.009],[-.018,-.026],[.016,-.026],[.029,-.005],[.026,.021],[.016,.026],[-.024,.023]],.008,[],.0013),
  [0,-.047,.017*side],t.ceramic,'pom','paint',.019,axisZ,'cover')
 part(g,'掌面防滑层',block(.056,.045,.008,.003),[0,-.052,inside*.017],t.boot,'rubber','rubber',.013)
 for(let i=0;i<4;i++){
  const x=(i-1.5)*.0168,k='第'+(i+1)+'指',L=[.041,.05,.052,.047][i]
  let p:V=[x,-.078,0]
  for(let j=0;j<3;j++){
   const theta=(payload?[.15,.87,1.76]:[.086,.411,.76])[j]+.036*(2-i)
   const length=[.45,.322,.228][j]*L
   const q=expQ(X,-inside*theta),suffix=k+' · '+['近节','中节','远节'][j]
   const d:V=[0,-Math.cos(theta)*length,inside*Math.sin(theta)*length]
   part(g,suffix+'转轴',tube(j===0?.0061:.0048,.0147,.0016,16),p,t.satin,'ss304','brushed',.0025,fromTo(Y,X))
   part(g,suffix,block(.0129,length*.89,.0128,.0036),add(p,scale(d,.5)),j===0?t.alloy:t.basalt,'al6061','metal',.0065,q)
   if(j===2)part(g,suffix+'触垫',block(.013,.014,.008,.0036),add(add(p,scale(d,.63)),[0,.004*Math.sin(theta),inside*.006*Math.cos(theta)]),
    t.boot,'rubber','rubber',.004,q)
   p=add(p,d)
  }
  cable(g,k+' · 驱动腱鞘',[[x*.64,-.034,.015*side],[x,-.064,.015*side],[x,-.077,.006*side]],.0014,t.black,.0007)
 }
 const p:V=[.031,-.043,inside*.011],m:V=[.045,-.065,inside*.029],v:V=[.033,-.089,inside*.035]
 for(const [i,start,end] of [[0,p,m],[1,m,v]] as const){
  fittings(a).strut(g,'拇指节 '+i,start,end,.009,.004,t.alloy,'al6061',.013)
  part(g,'拇指轴 '+i,tube(.0095,.017,.003,18),start,t.basalt,'ss304','brushed',.006,axisZ)
 }
 part(g,'拇指触垫',block(.016,.02,.014,.006),v,t.boot,'rubber','rubber',.005,expQ(Z,-.41))
 if(payload>0){
  const q=fromTo(Y,X),z=inside*.023
  part(g,'把手',tube(.013,.113),[0,-.099,z],t.satin,'al6061','metal',payload*.09,q)
  for(const s of [-1,1])part(g,'负重盘 '+s,tube(.053,.019,.011),[.055*s,-.099,z],t.basalt,'ss304','metal',payload*.455,q)
 }
 return a.build()
}

// Pads and contact primitives share the same engineering coordinates.
export const soleRadius=.022
export const solePoints=([-1,1] as const).flatMap(i=>[-1,1].map(z=>[.103*i,-.068,.044*z] as V))
export function humanShoe(g:string,side:number){
 const a=new Assembly().group(g),{part}=fittings(a)
 servo(a,g,X,.033,.084,.46)
 const outline:[number,number][]=[[-.131,-.038],[-.114,-.062],[-.073,-.063],[-.026,-.05],[.017,-.049],[.062,-.065],
  [.111,-.065],[.133,-.042],[.133,.042],[.111,.065],[.062,.065],[.017,.049],[-.026,.05],[-.073,.063],[-.114,.062],[-.131,.038]]
 part(g,'足底框架',plate(outline,.018,[{x:-.057,z:0,r:.015},{x:.04,z:0,r:.011}],.0016),[0,-.045,0],t.satin,'al6061','brushed',.348)
 part(g,'足弓防磨片',plate(filletRect(.159,.098,.028),.006,[],.0007),[0,-.056,0],t.boot,'rubber','rubber',.028)
 guard(a,g,'趾部防踢罩',[[-.003,.066,.011,.039],[-.007,.074,.026,.048],[-.022,.08,.045,.059],[-.038,.08,.05,.062],[-.046,.081,.046,.062]],
  .0026,[-117,117],t.ceramic,.065,22,.57)
 guard(a,g,'后跟壳',[[-.008,-.078,.024,.034],[-.015,-.084,.037,.052],[-.037,-.082,.046,.058],[-.044,-.081,.045,.058]],
  .0026,[61,299],t.basalt,.027,20,.64)
 part(g,'后跟反射片',block(.003,.008,.055,.001),[-.128,-.031,0],t.ember,'pom','paint',.002,identity(),'cover')
 for(const k of [-1,1]){
  part(g,'脚背托架 '+k,block(.085,.024,.009,.003),[0,-.027,k*.037],t.satin,'al6061','brushed',.008)
  part(g,'护边 '+k,block(.081,.012,.004,.001),[.087,-.05,k*.064],t.black,'rubber','rubber',.003)
 }
 for(const [i,p] of solePoints.entries()){
  part(g,'柔性脚垫 '+i,{kind:'ball',r:soleRadius},p,t.boot,'rubber','rubber',.04)
  part(g,'测力座 '+i,tube(.023,.013,.014,24),add(p,[0,.012,0]),t.alloy,'ss304','brushed',.025,identity(),'sensor')
  part(g,'传感密封套 '+i,tube(.023,.007,.0205,24),add(p,[0,.003,0]),t.black,'rubber','rubber',.006)
  part(g,'载荷指示环 '+i,tube(.0237,.002,.0228,24),add(p,[0,.011,0]),t.ember,'pom','paint',.002,identity(),'sensor')
  socket(a,g,'紧固 '+i,add(p,[0,.034,0]),Y,.004)
 }
 plaque(a,g,'鞋码',{design:'plate',width:.042,height:.019,title:side<0?'L  /  01':'R  /  02',subtitle:'4  LOAD  CELLS',signal:t.ember},[-.081,-.0348,0],identity(),.00055)
 return a.build()
}
