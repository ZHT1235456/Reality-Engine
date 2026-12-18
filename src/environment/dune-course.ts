import {type Collider,collider} from '../geometry/shapes.ts'
import {envelope} from '../geometry/envelope.ts'
import {type V,expQ,Z,Y,fromTo,sub,norm,add,scale} from '../math/linear.ts'
import {relief} from './relief.ts'
import {terrainHeight,type TerrainSpec} from './terrain.ts'
import {barrier,pillar} from './installations.ts'

export function surveyMarkers(t:TerrainSpec){
 return Array.from({length:12},(_,i)=>[-1,1].map(side=>{
  const x=i?i*6-2.6:-4.5,z=side*(1.72+.21*Math.cos(2.5*i))
  return {x,z,y:terrainHeight(t,x,z),tall:i%3===0,side,i}
 })).flat()
}
export function stations(t:TerrainSpec){
 return [[-9.6,-15.2],[7.3,-8.4],[18.2,5.1],[25.3,-11.2],[40.7,-6.9],[50.3,5.1]].map(([x,z],i)=>({
  x,z,y:terrainHeight(t,x,z),r:.043,i,angle:-.36
 }))
}
export function stationFeet(t:TerrainSpec,m:{x:number;z:number;y:number}){
 const {x,y,z}=m
 return [-1,1].flatMap(s=>[[.45,.74,s*.43],[-.38,.56,s*.31]].map(([a,b,c])=>{
  const ground=terrainHeight(t,x+a,z+c)
  const base:V=[x+a,ground,z+c],top:V=[x,y+b,z+s*.025]
  const tip:V=[x+a,ground+.041,z+c]
  const arm=sub(top,tip),q=fromTo(Y,arm)
  return {base,top,tip,q,length:norm(arm),centre:scale(add(tip,top),.5)}
 }))
}
/** The larger boulders are collision obstacles, not instanced decals.
 * Render and narrow phase consume the same irregular convex surfaces. */
export function outcrops(t:TerrainSpec){
 const rocks:{x:number;z:number;p:V;shape:ReturnType<typeof envelope>;id:number}[]=[]
 for(let k=0;k<28;k++){
  const a=17.3*k,b=Math.sin(k*32+2)
  const x=-5.52+k*2.45+.71*Math.sin(a),z=(k%2?-1:1)*(2.58+.421*b)
  const w=.28+.163*Math.cos(a-.63),h=w*(.58+.19*b)
  const y=terrainHeight(t,x,z)
  const cloud:V[]=[]
  for(let i=0;i<8;i++)for(let j=0;j<4;j++){
   const u=Math.PI*(i+.2*j)/4,r=w*(.5+.5*Math.sin(Math.PI*(j+.65)/4))*(1+.31*relief(i+.4*j,j-k,k+112))
   cloud.push([Math.cos(u)*r+.115*j*w,h*(.5*j-.56+.21*Math.sin(i*39+j*11)),Math.sin(u)*r*(.67+.16*b)])
  }
  rocks.push({x,z,p:[x,y,z],shape:envelope(cloud),id:k+1})
 }
 return rocks
}
export function surveyObstacles(t:TerrainSpec){
 const parts:Collider[]=[]
 for(const m of surveyMarkers(t)){
  const {x,y,z,tall,i,side}=m
  parts.push(pillar(x,z,y-.08,y+(tall?1.06:.63),.035,'测线标杆 '+(1+i*2+(side>0?1:0)),10))
  if(tall)for(const f of [-1,1])parts.push(barrier([.024,.254,.264],[x+.049*f,y+.92,z],'反光标牌 '+i+' '+side+' '+f))
 }
 for(const {x,y,z,r,i,angle} of stations(t)){
  parts.push(pillar(x,z,y-.2,y+2.63,r,'气象台立柱 '+i))
  parts.push(barrier([.796,.082,.65],[x+.458,y+1.65,z],'光伏板 '+i,expQ(Z,angle)))
  parts.push(barrier([.235,.415,.317],[x-.138,y+.85,z],'仪器箱 '+i))
  for(const [j,foot] of stationFeet(t,{x,y,z}).entries()){
   parts.push(barrier([.048,foot.length,.048],foot.centre,'气象台支架 '+i+'/'+j,foot.q))
   const [a,b,c]=foot.base
   parts.push(pillar(a,c,b-.076,b+.029,.084,'气象台脚座 '+i+'/'+j,8))
  }
 }
 for(const rock of outcrops(t))parts.push(collider(rock.shape,rock.p,'风化岩 '+rock.id))
 return parts
}
