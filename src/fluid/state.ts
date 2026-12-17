import {zero,type V} from '../math/linear.ts'
import type {Vec} from '../math/sparse.ts'
type PointCloud={count:number,x:Vec,v:Vec,particleMass:number}
export function pointState({count,x,v,particleMass:m}:PointCloud,gravity:V,rho:number,pitch:number,maxFront:number){
  const p=zero(),linear=zero(),mass=m*count
  let speed2=0,maxX=-Infinity,maxY=-Infinity,minY=Infinity
  for(let i=0;i<3*count;i+=3){
   for(let d=0;d<3;d++){
    p[d]+=x[i+d]/count
    linear[d]+=v[i+d]*m;speed2+=v[i+d]*v[i+d]
   }
   maxX=Math.max(maxX,x[i]);maxY=Math.max(maxY,x[i+1]);minY=Math.min(minY,x[i+1])
  }
  const kinetic=.5*m*speed2,potential=-mass*(p[0]*gravity[0]+p[1]*gravity[1]+p[2]*gravity[2])
  return {p,linear,kinetic,potential,total:kinetic+potential,mass,maxX,maxY,minY,
   volume:mass/rho,front:Math.min(maxFront,maxX+.5*pitch)}
 }
