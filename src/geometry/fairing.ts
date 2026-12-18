import type {V} from '../math/linear.ts'
import {skin} from './assembly.ts'
import type {Skin} from './loft.ts'

/** A shell section in local coordinates, SI. Positive X faces forward.
 * +Y is the longitudinal axis of a standing link. */
export type Station=[height:number,x:number,rx:number,rz:number,z?:number]
type Sweep={arc?:[number,number];power?:number;steps?:number}

/** Sweep an angular strip of superellipses. The inside is reduced by
 * 'wall' on both section axes. Wall thickness is specified on the axes,
 * not along the inclined normals between stations. Each cut has its own
 * return face, so independent front/rear covers are actual closed solids.
 * A full ring welds at the seam, including its annular end faces. */
export function fairing(sections:Station[],wall:number,{arc=[-180,180],power=.73,steps=24}:Sweep={}){
 const [a,b]=arc,full=b-a===360,cols=full?steps:steps+1
 if(!(wall>0&&a<b&&b-a<=360&&Number.isInteger(steps)&&steps>=4&&power>0&&power<=1&&sections.length>=2))
  throw Error('Invalid fairing sweep')
 const rows=sections[0][0]<sections[1][0]?[...sections].reverse():sections
 const vertices:V[]=[],faces:number[][]=[],N=cols*rows.length
 const sc=(t:number)=>Math.abs(t)<1e-12?0:Math.sign(t)*Math.pow(Math.abs(t),power)
 const angles=Array.from({length:cols},(_,i)=>{
  const t=(a+i*(b-a)/steps)*Math.PI/180
  return [sc(Math.cos(t)),sc(Math.sin(t))]
 })
 for(const inset of [0,wall])for(const [i,[y,x,rx,rz,z=0]] of rows.entries()){
  if(!(rx>wall&&rz>wall&&(!i||y<rows[i-1][0])&&Number.isFinite(x+y+rx+rz+z)))throw Error('Invalid fairing station')
  for(const [c,s] of angles)vertices.push([x+(rx-inset)*c,y,z+(rz-inset)*s])
 }
 const quad=(p:number,q:number,r:number,s:number)=>faces.push([p,q,r],[p,r,s])
 for(let i=0;i<rows.length-1;i++){
  const j=i*cols
  for(let u=0;u<steps;u++){
   const p=j+u,q=j+(u+1)%cols,r=q+cols,s=p+cols
   quad(p,q,r,s);quad(p+N,s+N,r+N,q+N)
   if(!i)quad(q,p,p+N,q+N)
   if(i===rows.length-2)quad(s,r,r+N,s+N)
  }
  if(!full){
   const e=j+steps
   quad(j,j+cols,j+cols+N,j+N)
   quad(e+cols,e,e+N,e+cols+N)
  }
 }
 const shape:Skin={vertices,faces,smooth:true}
 return skin(shape)
}
