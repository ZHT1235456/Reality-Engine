import {Assembly,tube,wire,type Finish,type Stock,type PartDef} from '../geometry/assembly.ts'
import {zero,identity,scale,sub,add,norm,fromTo,Y,type V,type Q} from '../math/linear.ts'
import type {Convex} from '../geometry/shapes.ts'
export const industrial={graphite:0x24272c,carbon:0x44484b,silver:0xbcc1c6,frost:0xe2e3e1,dark:0x181b1f,gun:0x53585f,chrome:0xe7ebed,rubber:0x1c1e21,bronze:0xb28450,lens:0x194862,bus:0x264744}
export function fittings(assembly:Assembly){
 const c=industrial
 function addPart(group:string,name:string,stock:Stock,p:V,color=c.silver,material='al6061',finish:Finish='brushed',
  mass?:number,q:Q=identity(),role:PartDef['role']='load',collision:boolean|Convex=false){
  return assembly.add({name:group+' · '+name,group,stock,p,q,color,material,finish,mass,role,collision})
 }
 function bolt(group:string,name:string,p:V,r=.004,q:Q=identity()){
  return addPart(group,name,tube(r,1.1*r,0,6),p,c.chrome,'ss304','metal',undefined,q,'fastener')
 }
 function strut(group:string,name:string,a:V,b:V,r:number,inner=0,color=c.gun,material='al6061',mass?:number){
  const d=sub(b,a)
  return addPart(group,name,tube(r,norm(d),inner),scale(add(a,b),.5),color,material,'metal',mass,fromTo(Y,d))
 }
 function cable(group:string,name:string,path:V[],r:number,color=c.graphite,mass=0){
  return addPart(group,name,wire(path,r),zero(),color,'cable','rubber',mass,identity(),'inner')
 }
 function coil(group:string,name:string,a:V,b:V,d:number,r:number,turns:number){
  const dir=sub(b,a),l=norm(dir)
  const path:V[]=Array.from({length:turns*16+1},(_,i)=>{
   const t=i/(turns*16),theta=t*2*Math.PI*turns
   return [.5*d*Math.cos(theta),(t-.5)*l,.5*d*Math.sin(theta)]
  })
  return addPart(group,name,wire(path,r),scale(add(a,b),.5),c.silver,'c1020','metal',undefined,fromTo(Y,dir))
 }
 return {part:addPart,bolt,strut,cable,coil,c}
}
