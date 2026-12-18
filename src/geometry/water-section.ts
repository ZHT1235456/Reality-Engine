import type {WaterSurface,VolumeDisplay} from './liquid-surface.ts'
import {wetGeometry} from './wetted.ts'

export type WaterMethod='fit'|'raw'|'plic'|'meniscus'|'column'
export type WaterSnapshot={
 id:WaterMethod
 spec:VolumeDisplay
 model:string
 positions:Float32Array
 triangles:Uint32Array
 plane:Int8Array
 volume:number
 floor:number
}
export type Line=[number,number,number,number,number]
export type Interval=[number,number]
export type Section={model:string;id:WaterMethod;lines:Line[];contact:Interval[];z:number;width:number;height:number;area:number;wetLength:number;floor:number;volume:number}
export type WaterProbe={layers:Interval[];closed:boolean;gap:number|null;crest:number|null;depth:number}

export function captureWater(input:WaterSurface,id:WaterMethod,model:string):WaterSnapshot{
 const s=wetGeometry(input)
 const plane=Int8Array.from({length:input.length/3},(_,i)=>input.wall(3*i))
 return {id,model,spec:input.spec,positions:input.xyz.slice(0,input.vertices*3),
  triangles:input.indices.slice(0,input.length),plane,volume:s.volume,floor:s.wall[2]}
}

function merge(spans:Interval[]){
 const out:Interval[]=[]
 for(const [a,b] of spans.sort((a,b)=>a[0]-b[0])){
  const last=out.at(-1)
  if(last&&a<=last[1]+2e-7)last[1]=Math.max(last[1],b)
  else out.push([a,b])
 }
 return out
}

const clamp=(v:number,width:number)=>Math.max(0,Math.min(v,width))

/** Plane parallel to the front glass, measured from the rear. At a
 * coplanar vertex take the +Z limit, except at the front which uses -Z.
 * Downward → upward triangle crossings keep the liquid on the left
 * looking along -Z. No rasterization, air filling or extrapolation. */
export function sectionOfWater(input:WaterSnapshot,distance:number):Section{
 const {spec:{lo,size},positions:p,triangles:t,plane,model,id,volume,floor}=input
 const [width,height,depth]=size
 if(!(distance>=0&&distance<=depth))throw RangeError('Section outside tank')
 const z=Math.fround(lo[2]+distance)
 const upper=z===Math.fround(lo[2]+depth)
 const above=(a:number)=>upper?p[a+2]>=z:p[a+2]>z
 const lines:Line[]=[],bottom:Interval[]=[]
 let area=0
 for(let i=0;i<t.length;i+=3){
  let a=3*t[i+2],left=above(a)
  if(above(3*t[i])===left&&above(3*t[i+1])===left)continue
  let u=0,v=0,x=0,y=0
  for(let j=i;j<i+3;j++){
   const b=3*t[j],right=above(b)
   if(left!==right){
    const s=(z-p[a+2])/(p[b+2]-p[a+2])
    const X=clamp(p[a]+s*(p[b]-p[a])-lo[0],width)
    const Y=clamp(p[a+1]+s*(p[b+1]-p[a+1])-lo[1],height)
    if(left){u=X;v=Y}else{x=X;y=Y}
   }
   left=right;a=b
  }
  if(Math.abs(x-u)+Math.abs(y-v)<1e-12)continue
  const tag=plane[i/3]
  lines.push([u,v,x,y,tag])
  area+=u*y-v*x
  if(tag===-2)bottom.push([Math.min(u,x),Math.max(u,x)])
 }
 const contact=merge(bottom)
 return {model,id,lines,contact,z:distance,width,height,area:area*.5,volume,floor,
  wetLength:contact.reduce((s,[u,v])=>s+v-u,0)}
}

/** Winding-number intervals rather than the highest crossing. Preserve
 * dry columns, overhangs and trapped gas pockets as distinct states. */
export function probeColumn(s:Section,x:number):WaterProbe{
 if(!(x>=0&&x<=s.width))throw RangeError('Probe outside section')
 // The mesh uses Float32 coordinates. Use an interior one-sided limit
 // at the two glass planes and a half-open interval elsewhere.
 const at=Math.max(2e-7,Math.min(s.width-2e-7,x))
 const crossings:Interval[]=[]
 for(const [x0,y0,x1,y1] of s.lines){
  if((x0>at)===(x1>at))continue
  const y=y0+(y1-y0)*clamp((x-x0)/(x1-x0),1)
  crossings.push([y,x1>x0?1:-1])
 }
 crossings.sort((a,b)=>a[0]-b[0])
 const layers:Interval[]=[]
 let count=0,start=0,valid=true
 for(let i=0;i<crossings.length;){
  const y=crossings[i][0],previous=count
  do{count+=crossings[i][1];i++}while(i<crossings.length&&crossings[i][0]-y<2e-7)
  if(count<0)valid=false
  if(previous===0&&count>0)start=y
  if(previous>0&&count===0)layers.push([start<2e-7?0:start,y])
 }
 const closed=valid&&count===0
 return {layers,closed,depth:layers.reduce((v,[a,b])=>v+b-a,0),gap:layers[0]?.[0]??null,crest:layers.at(-1)?.[1]??null}
}

/** Quote-free numeric records. Empty column and open contour are never
 * silently interpreted as zero separation. Include the exact cursor. */
export function sectionCsv(sections:Section[],time:number,cursor:number,step=.001){
 if(!sections.length||!(step>0&&Number.isFinite(step)))throw Error('Invalid section')
 const L=sections[0].width
 if(Math.ceil(L/step)>100000)throw Error('Too many probes')
 const x=new Set<number>([L,cursor])
 for(let i=0;i*step<L-1e-12;i++)if(Math.abs(i*step-cursor)>1e-12)x.add(i*step)
 const rows=['model,reconstruction,time_s,from_rear_m,from_left_m,cursor,status,layer,bottom_m,top_m,total_column_m,gap_m,section_area_m2,section_wet_length_m,floor_area_m2,mesh_volume_m3']
 for(const pos of Array.from(x).sort((a,b)=>a-b))for(const s of sections){
  const v=probeColumn(s,pos)
  const status=v.closed?v.layers.length?'water':'dry':'open'
  for(let j=0;j<Math.max(1,v.layers.length);j++){
   const pair=v.layers[j]
   rows.push([s.model,s.id,time,s.z,pos,Number(pos===cursor),status,pair?j+1:'',pair?.[0],pair?.[1],v.closed?v.depth:'',v.closed?v.gap:'',s.area,s.wetLength,s.floor,s.volume].join(','))
  }
 }
 return rows.join('\r\n')+'\r\n'
}
