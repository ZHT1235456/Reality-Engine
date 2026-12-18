/** Field fixtures in SI, shared by flight clearance, collision detection,
 * the inspection overlays and the site builders. +X is the runway/channel
 * axis. Fixtures remain in this frame even while a camera tracks a craft. */
import {type V,identity,type Q} from '../math/linear.ts'
import {box,collider,type Collider} from '../geometry/shapes.ts'
import {envelope} from '../geometry/envelope.ts'
import type {World} from '../dynamics/world.ts'
import type {Visual} from '../experiments/lab.ts'

export const quay={x:16.5,length:39,z:-9.55,width:6.8,top:.57}
export const faceZ=quay.z+quay.width/2
export const fenders=Array.from({length:quay.length/3},(_,i)=>[quay.x-quay.length/2+1.5+i*3,.17,faceZ+.062] as V)
export const harbourMarks=Array.from({length:5},(_,i)=>[
 {x:i===0?-4.31:i*8-2.8,z:-2.82,r:.09,top:.87,number:2*i+1},
 {x:i*8-6.8,z:3.36,r:.09,top:.87,number:2*i+2}
]).flat()
export const beacon={x:-65,z:-50,r:4.2,top:.8}
export function pillar(x:number,z:number,bottom:number,top:number,r:number,tag:string,n=16){
 const h=(top-bottom)/2,angles=Array.from({length:n},(_,i)=>2*Math.PI*i/n)
 return collider(envelope([-h,h].flatMap(y=>angles.map((u):V=>[r*Math.cos(u),y,r*Math.sin(u)]))),[x,top-h,z],tag)
}
export function barrier(size:V,at:V,tag:string,q:Q=identity()){
 return collider(box(...size),at,tag,q)
}
export function install(world:World,visuals:Visual[],id:string,label:string,parts:Collider[],friction=.42){
 if(!parts.length)return
 const fixture=world.add({id,mass:0,colliders:parts,surface:{friction,staticFriction:1.15*friction,restitution:.06}})
 world.broad.registerFixture(fixture)
 visuals.push({id,label,color:0x738595,style:'installation'})
}
export function harbourObstacles(depth:number){
 const q=quay,b=beacon
 return [
  barrier([q.length,depth+q.top,q.width],[q.x,(q.top-depth)/2,q.z],'混凝土岸壁'),
  ...fenders.map((p,i)=>barrier([.245,.66,.153],p,'缓冲条 '+i)),
  ...harbourMarks.map(m=>pillar(m.x,m.z,-depth,m.top,m.r,'导标 '+m.number)),
  pillar(b.x,b.z,-depth,b.top,b.r,'灯桩基础',24)
 ]
}
