import type {WaterSurface} from './liquid-surface.ts'
export type XY=[number,number]
export type Segment=[number,number,number,number]
/** Free-surface sections through a tank, excluding all external wall triangles.
 * Half-open classification avoids duplicates when z crosses a vertex. */
export function section(net:WaterSurface,z=0):Segment[]{
 const {xyz:p,indices:a}=net
 const segments:Segment[]=[]
 const cut=(i:number,j:number):XY=>{
  const t=(z-p[i+2])/(p[j+2]-p[i+2])
  return [p[i]+(p[j]-p[i])*t,p[i+1]+(p[j+1]-p[i+1])*t]
 }
 for(let i=0;i<net.length;i+=3){
  if(net.wall(i))continue
  let start:XY|undefined
  for(let j=0;j<3;j++){
   const b=3*a[i+j],c=3*a[i+(j+1)%3]
   if((p[b+2]<z)===(p[c+2]<z))continue
   if(start){
    const end=cut(b,c)
    if(start[0]!==end[0]||start[1]!==end[1])segments.push([...start,...end])
    break
   }
   start=cut(b,c)
  }
 }
 return segments
}
export function distance2D(x:number,y:number,lines:Segment[]){
 let r=Infinity
 for(let k=0;k<lines.length;k++){
  const q=lines[k],a=q[0],b=q[1],u=q[2]-a,v=q[3]-b
  const t=Math.min(1,Math.max(0,((x-a)*u+(y-b)*v)/(u*u+v*v||1)))
  const d=(x-a-u*t)**2+(y-b-v*t)**2
  if(d<r)r=d
 }
 return Math.sqrt(r)
}
