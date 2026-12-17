import {Assembly,plate,tube,block,filletRect,lathe,type Finish,type Stock} from '../geometry/assembly.ts'
import {type V,type Q,identity,fromTo,Y,X,add} from '../math/linear.ts'
import type {BranchDesign} from '../fem/branch.ts'

const stand='基础',clamp='压紧夹具',beams='弹性构件',side='横向连接',payload='端部质量'
export const twinNames=['左配重','右配重']
export const rigNames={stand,clamp,beams,side,payload}
export const trunkName=beams+' · 主梁',arms=[beams+' · 左横臂',beams+' · 右横臂']
export const thicknessGap=.018
const C={bright:0xa9b5be,black:0x202b35,graphite:0x334358,accent:0xb9dd5a,navy:0x35557b,silver:0xcbd1db}
const axisX=fromTo(Y,X)
const baseHeight=.236
/** Independent fixture drawing. Published test spans and end masses only.
 * The end weights are idealized masses with explicit design dimensions.
 * Their collars and retaining hardware share the specified mass budget. */
export function buildAbsorber(d:BranchDesign){
 const a=new Assembly(),{primary:p,twin:b}=d
 const L=p.length,root:V=[-.5*L,baseHeight,0],tip=add(root,[L,0,0])
 const joint=add(root,[d.junction??L,-thicknessGap,0])
 a.group(stand,[root[0]-.034,0,0]);a.group(clamp,root);a.group(beams);a.group(payload,tip)
 if(b)a.group(side,joint)
 const put=(g:string,name:string,stock:Stock,p:V,color:number,finish:Finish='brushed',material='al6061',mass?:number,q:Q=identity())=>
  a.add({group:g,name:g+' · '+name,stock,p,q,color,finish,material,mass,role:/螺|垫圈/.test(name)?'fastener':'load'})
 const ring=(g:string,id:string,p:V,r:number,h:number,color:number,finish:Finish='brushed',mass=0,material='ss304')=>
  put(g,id,tube(r,h,.00275,40),p,color,finish,material,mass)
 const boss=(g:string,id:string,p:V,r:number,axis=identity())=>
  put(g,id,tube(r,r,.45*r,6),p,C.silver,'brushed','ss304',0,axis)
 const feet=[-.07,.07].flatMap(x=>[-.085,.085].map(z=>({x,z,r:.006})))
 put(stand,'底板',plate(filletRect(.184,.206,.012),.016,feet,.0014),[0,.011,0],C.graphite,'paint')
 feet.forEach(({x,z},i)=>{
  put(stand,'止振脚 '+i,tube(.012,.004),[x,.002,z],C.black,'rubber','rubber')
  boss(stand,'锚定螺钉 '+i,[x,.02,z],.007)
 })
 put(stand,'柱底',block(.116,.011,.126,.0018),[0,.024,0],C.bright)
 put(stand,'腹板',block(.066,.177,.01,.0014),[0,.118,0],C.navy,'paint')
 for(const k of [-1,1]){
  put(stand,'翼板 '+k,block(.071,.177,.009,.0012),[0,.118,k*.032],C.graphite,'paint')
  put(stand,'铣面 '+k,block(.017,.166,.0005,.0002),[-.019,.118,k*.0365],C.bright)
  for(const x of [-.045,.045])boss(stand,'法兰螺钉 '+k+' '+x,[x,.032,k*.046],.006)
 }
 put(clamp,'下钳口',block(.075,.027,.092,.002),[-.034,-.016,0],C.bright)
 put(clamp,'垫片',block(.068,.005,.05,.0004),[-.034,0,0],C.graphite,'metal','c1020')
 put(clamp,'上钳口',block(.07,.012,.089,.0012),[-.035,.0085,0],C.black,'paint')
 for(const x of [-.055,-.015])for(const z of [-.034,.034]){
  const name=x+' '+z
  ring(clamp,'垫圈 '+name,[x,.0155,z],.008,.002,C.bright)
  boss(clamp,'压紧螺钉 '+name,[x,.019,z],.006)
 }
 put(clamp,'识别条',block(.044,.003,.0005),[-.035,.009,.0445],C.accent,'paint','ink',0)
 const w=(s:typeof p)=>s.section.area/(2*s.section.fiber),t=(s:typeof p)=>2*s.section.fiber
 const mass=(s:typeof p)=>s.length*s.section.area*s.section.rho
 put(beams,'主梁',block(L,t(p),w(p)),add(root,[L/2,0,0]),C.bright,'brushed','structuralSteel',mass(p))
 put(payload,'承力座',block(.071,.009,.067,.0012),[0,.007,0],C.graphite,'metal','al6061',0)
 const R=.035,H=p.mass/(p.section.rho*Math.PI*R**2)
 put(payload,'调谐块',lathe([[0,-H/2],[R-.002,-H/2],[R,-H/2+.002],[R,H/2-.002],[R-.002,H/2],[0,H/2]]),[0,.0115+H/2,0],C.graphite,'metal','structuralSteel',p.mass)
 for(const [i,r] of [.15,.81].entries()){
  ring(payload,'锁紧箍 '+i,[0,.0115+H*r,0],R+.0006,.004,C.accent,'paint')
  ring(payload,'垫环 '+i,[0,.0145+H*r,0],R+.0002,.001,C.silver)
 }
 ring(payload,'上盖',[0,H+.013,0],R-.002,.003,C.bright)
 ring(payload,'减振垫',[0,H+.016,0],.018,.003,C.black,'rubber',0,'rubber')
 put(payload,'传感器',block(.021,.011,.016,.001),[0,H+.023,0],C.navy,'paint','sensor',0)
 put(payload,'敏感轴',block(.011,.0005,.002),[0,H+.0285,0],C.accent,'led','ink',0)
 put(payload,'同轴接口',tube(.003,.006,.0015),[.013,H+.023,0],C.silver,'brushed','ss304',0,axisX)
 for(let i=0;i<6;i++){
  const theta=i*Math.PI/3
  boss(payload,'锁紧螺钉 '+i,[.026*Math.sin(theta),H+.015,.026*Math.cos(theta)],.0034)
 }
 const ends:V[]=[]
 if(b){
  put(side,'横梁座',block(.041,.009,.052,.001),[0,.0055,0],C.graphite,'paint','al6061',0)
  put(side,'下夹板',block(.038,.004,.054,.0006),[0,-.003,0],C.navy,'paint','al6061',0)
  put(side,'弹性垫块',block(.028,.0055,.042),[0,.01275,0],C.black,'rubber','rubber',0)
  for(const x of [-.013,.013])for(const k of [-1,1])
   boss(side,'定位螺钉 '+x+' '+k,[x,-.006,k*.019],.004)
  const radius=.02,depth=b.mass/(b.section.rho*Math.PI*(radius**2-.00275**2))
  for(const [i,k] of [-1,1].entries()){
   const group=twinNames[i],end=add(joint,[0,0,k*(b.mount??b.length)])
   ends.push(end);a.group(group,end)
   put(beams,i?'右横臂':'左横臂',block(w(b),t(b),b.length),add(joint,[0,0,k*b.length*.5]),C.bright,'brushed','structuralSteel',mass(b))
   ring(group,'止动垫圈',[0,.002,0],.01,.002,C.graphite)
   boss(group,'锁紧六角',[0,.006,0],.006)
   put(group,'调位螺杆',tube(.0026,.02),[0,.006,0],C.silver,'brushed','ss304',0)
   ring(group,'质量套',[0,-.001-depth*.5,0],radius,depth,C.black,'metal',b.mass,'structuralSteel')
   ring(group,'标识环',[0,-depth*.30,0],radius+.0005,.003,C.accent,'paint')
   ring(group,'下盖',[0,-depth-.001,0],radius-.001,.002,C.bright)
  }
 }
 return {model:a.build(),root,tip,joint,ends}
}
