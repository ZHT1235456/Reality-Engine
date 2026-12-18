import {type V,plus,rotate,unit} from '../math/linear.ts'
import type {LinkState} from '../multibody/floating.ts'
import type {Terrain} from '../environment/terrain.ts'
import {Sampled} from './sample.ts'
import {terrainHead} from '../models/terrain-head.ts'

/** Three fans at 25 Hz. Bit 0 is nearest nadir. Return ranges are in m,
 * negative for no return. Only the ray marcher can access the surface. */
export const fanCount=3,fanRays=27,rayRange=4.6
export type LedgePacket={time:number;origin:V;directions:V[];ranges:number[];lost:number}
export function fanDirections(human:boolean){
 const rays:V[]=[]
 for(let j=0;j<fanCount;j++)for(let i=0;i<fanRays;i++){
  // Projective samples at uniform ratio X / downward distance.
  const k=(human?.108:.23)+i*(human?.057:.126)
  rays.push(unit([k,-1,(j-1)*(human?.074:.254)]))
 }
 return rays
}
export function deckCast(t:Terrain,o:V,d:V,max=rayRange){
 if(d[1]>=-.03||o[1]<=t.height(o[0],o[2]))return -1
 const delta=(r:number)=>o[1]+d[1]*r-t.height(o[0]+r*d[0],o[2]+r*d[2])
 const n=Math.ceil(max/.045)
 let a=0
 for(let j=1;j<=n;j++){
  let b=j*max/n
  if(delta(b)<=0){
   for(let k=0;k<13;k++){
    const c=(a+b)/2
    if(delta(c)>0)a=c;else b=c
   }
   return (a+b)/2
  }
  a=b
 }
 return -1
}
export class LedgeScanner{
 private mount:V
 private rays:V[]
 private stream:Sampled
 private terrain:Terrain
 private packet?:LedgePacket
 constructor(human:boolean,terrain:Terrain,seed:number,noise:number,delay:number,loss:number){
  this.mount=terrainHead(human).slot
  this.rays=fanDirections(human)
  this.terrain=terrain
  this.stream=new Sampled(25,seed+139,{sigma:.0028*noise,resolution:.002,delay:.024+delay,dropout:loss})
 }
 read(head:LinkState,t:number){
  const s=this.stream
  let truth:number[]=[]
  if(t+1e-10>=s.next){
   const o=plus(head.x,rotate(head.q,this.mount),1)
   const rays=this.rays.map(d=>rotate(head.q,d))
   // Keep the emitter pose stamped at acquisition. Preserve the invalid
   // mask separately so quantisation never converts a miss into a hit.
   const r=rays.map(d=>deckCast(this.terrain,o,d))
   truth=[...r,...o,...rays.flat(),...r.map(x=>+(x>0))]
  }
  const k=s.sample(t,truth,this.rays.length)
  if(k&&k.time!==this.packet?.time){
   const b=k.value,n=this.rays.length,u=n+3
   const vec=(i:number)=>b.slice(i,i+3) as V
   this.packet={time:k.time,origin:vec(n),directions:this.rays.map((_,i)=>vec(u+3*i)),ranges:b.slice(0,n).map((r,j)=>b[u+3*n+j]?r:-1),lost:s.dropped}
  }
  return this.packet
 }
}
export const samplePoint=(p:LedgePacket,i:number)=>plus(p.origin,p.directions[i],p.ranges[i])
