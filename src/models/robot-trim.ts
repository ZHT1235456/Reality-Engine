import {type Assembly,type Finish,block,tube} from '../geometry/assembly.ts'
import {fairing,type Station} from '../geometry/fairing.ts'
import {add,fromTo,identity,scale,plus,Y,type V} from '../math/linear.ts'
import {fittings} from './hardware.ts'

/** Same coatings under laboratory and field lighting. Hazard colours
 * identify the replaceable guards, separate from the UI palette. */
export const trim={
 ceramic:0xe5e7e4,pearl:0xbac4c8,alloy:0x95a3ac,satin:0x67747f,
 black:0x141a22,basalt:0x28323c,boot:0x20252b,carbon:0x5b6874,
 ember:0xea4526,amber:0xffb421,lamp:0x99e4fc,optic:0x102839
}
export function guard(a:Assembly,g:string,name:string,rows:Station[],wall:number,arc:[number,number],col:number,mass:number,
 steps=18,power=.7,finish:Finish='paint'){
 return fittings(a).part(g,name,fairing(rows,wall,{arc,power,steps}),[0,0,0],col,
  finish==='rubber'?'rubber':finish==='brushed'?'al6061':finish==='carbon'?'cfrp':'pom',finish,mass,identity(),'cover')
}
/** Flush cap with a dark hex socket. The recess is represented by the
 * head's central insert, included in the head mass. */
export function socket(a:Assembly,g:string,name:string,at:V,normal:V,r:number,mass?:number){
 const {part}=fittings(a),q=fromTo(Y,normal)
 part(g,name,tube(r,.47*r,0,16),at,trim.alloy,'ss304','metal',mass,q,'fastener')
 part(g,name+' · 内六角',tube(r*.51,.085*r,0,6),plus(at,normal,.243*r),trim.black,'ss304','matte',0,q,'fastener')
}
export function collar(a:Assembly,g:string,name:string,p:V,next:V,u:number,r:number,width:number,color:number,mass:number){
 const d=add(next,scale(p,-1))
 fittings(a).part(g,name,tube(r,width,r*.78,24),plus(p,d,u),color,'al6061','brushed',mass,fromTo(Y,d),'fastener')
}
export function slats(a:Assembly,g:string,p:V,side:number,w:number,h:number,n:number,tag:string,mass:number){
 const {part}=fittings(a)
 part(g,tag+' · 散热窗',block(w,h,.002,.0008),p,trim.black,'pom','matte',mass*.52,identity(),'cover')
 for(let i=0;i<n;i++){
  const y=h*((i+.5)/n-.5)
  part(g,tag+' · 百叶 '+(i+1),block(w*.82,h*.43/n,.00175),add(p,[0,y,side*.00134]),trim.satin,'al6061','metal',mass*.48/n,identity(),'cover')
 }
}
