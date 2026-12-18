import {type V} from '../math/linear.ts'
import {type Skin,requireClosed} from './loft.ts'

/** Toolpath profile in radius and axial Y. Traverse its exterior toward +Y
 * and its bore toward -Y. Shared poles rather than zero-area cap triangles.
 * A polygon station uses the specified radius at its circumcircle. */
export type TurnSection=[radius:number,y:number,polygon?:number]
export function turning(profile:TurnSection[],segments=48):Skin{
 if(!Number.isInteger(segments)||segments<6||segments>512||profile.length<3)throw Error('无效车削轮廓')
 const vertices:V[]=[],faces:number[][]=[]
 let area=0
 const rows=profile.map(([r,y,n],j)=>{
  if(r<0||!Number.isFinite(r+y)||n!==undefined&&(!Number.isInteger(n)||n<3||segments%n))throw Error('车削半径或分段无效')
  const [p,q]=profile[(j+1)%profile.length]
  if(r===p&&q===y)throw Error('车削轮廓包含重复刀位')
  area+=r*q-p*y
  const index=vertices.length
  if(!r){vertices.push([0,y,0]);return Array(segments).fill(index) as number[]}
  const out:number[]=[]
  for(let i=0;i<segments;i++){
   const theta=2*Math.PI*i/segments
   const radius=n?r*Math.cos(Math.PI/n)/Math.cos((i%(segments/n))*2*Math.PI/segments-Math.PI/n):r
   out.push(vertices.length)
   vertices.push([radius*Math.cos(theta),y,radius*Math.sin(theta)])
  }
  return out
 })
 if(!(area>0))throw Error('车削剖面须围成正面积')
 for(let j=0;j<rows.length;j++){
  const a=rows[j],b=rows[(j+1)%rows.length]
  for(let i=0;i<segments;i++){
   const k=(i+1)%segments
   if(b[i]!==b[k])faces.push([a[i],b[i],b[k]])
   if(a[i]!==a[k])faces.push([a[i],b[k],a[k]])
  }
 }
 const geo={vertices,faces}
 requireClosed(geo)
 return geo
}
