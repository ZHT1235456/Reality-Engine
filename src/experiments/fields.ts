import type {V} from '../math/linear.ts'
import type {Values} from './lab.ts'

export type GridArray=Float64Array|Float32Array
export type Scalar={key:string;label:string;unit:string;factor?:number;range?:[number,number];signed?:boolean;domain?:[number,number]}
export type Glyph={key:string;label:string;scale:number;axes?:boolean;unit?:string}
export type Grid={
 owner?:string
 overlay?:boolean
 type:'surface'|'particles'|'probes'|'volume'
 /** Structured cell centers, X fastest. Display spacing is never exported. */
 volume?:{period:number;size:V;dims:V;center:V;layers:number;gap:number}
 count:number
 liquid?:import('../geometry/liquid-surface.ts').VolumeDisplay
 /** Nonoverlapping ranges in faces[], replacing a set of assembly parts. */
 panels?:{part:string;start:number;count:number}[]
 /** Deformed tube replaces the outboard portion of this manufactured part. */
 skin?:{part:string;uv:number[];clampLength:number}
 faces?:number[]
 tets?:number[]
 radius?:number
 scalars:Scalar[]
 glyphs?:Glyph[]
 defaultMode?:string
}
export type FieldFrame={
 /** Conservative graph over each horizontal column (m above bed). */
 waterline?:Float64Array
 /** Timestamp of the actual solve if held across faster physics ticks. */
 time?:number
 /** Discretely resolved opening of a withdrawn vertical gate in m. */
 opening?:number
 /** Coordinates and fields in SI, including sub-element data where available. */
 x:GridArray;scalars:Record<string,GridArray>;vectors?:Record<string,GridArray>;cells?:Record<string,GridArray>
}
export const scalar=(key:string,label:string,unit:string,factor=1,range?:[number,number],signed=false):Scalar=>({key,label,unit,factor,range,signed})
export function validField(grid:Grid,f:FieldFrame){
 const validate=(a:GridArray,n:number,key:string)=>{
  if(a?.length!==n||a.some(x=>!Number.isFinite(x)))throw Error('Invalid field '+key)
 }
 validate(f.x,3*grid.count,'x')
 if(grid.liquid?.capillary){
  const {nx,nz,rho,temperature}=grid.liquid.capillary
  if(![nx,nz].every(n=>Number.isInteger(n)&&n>0)||
   !(rho>0&&Number.isFinite(rho)&&Number.isFinite(temperature)))throw Error('Invalid capillary properties')
  if(grid.liquid.capillary.column){
   const d=grid.liquid.plic
   if(!d||grid.type!=='particles'||nz!==1||d[2]!==1||nx%d[0]!==0)throw Error('Invalid wave geometry')
   validate(f.waterline!,nx+1,'waterline')
  }else if(grid.type!=='surface'||grid.liquid.plic||
   grid.count!==(nx+1)*(nz+1)+nx*nz||grid.faces?.length!==nx*nz*12)
   throw Error('Invalid capillary surface grid')
 }
 if(grid.liquid?.plic){
  if(grid.liquid.plic.reduce((s,v)=>s*v,1)!==grid.count)throw Error('Invalid mixture grid')
  if(grid.liquid.gate&&!(Number.isFinite(f.opening)&&f.opening!>=0&&f.opening!<=grid.liquid.gate.tip+1e-10))throw Error('Invalid resolved opening')
  validate(f.vectors!.normal,grid.count*3,'normal')
 }
 for(const {key} of grid.scalars)validate(f.scalars[key],grid.count,key)
 for(const {key} of grid.glyphs??[])validate(f.vectors?.[key]!,3*grid.count,key)
 if(grid.volume){
  const {dims,size,center,layers}=grid.volume
  if(dims.some(n=>!Number.isInteger(n)||n<1)||size.some(x=>!(x>0&&Number.isFinite(x)))||center.some(x=>!Number.isFinite(x))||
    dims[0]*dims[1]*dims[2]!==grid.count||!Number.isInteger(layers)||layers<1||dims[1]%layers||f.cells)throw Error('Invalid structured volume')
 }
 const cells=grid.tets?grid.tets.length/4:grid.faces?grid.faces.length/3:grid.count
 for(const [key,v] of Object.entries(f.cells??{}))validate(v,cells,key)
}
export function gridRange(m:Scalar,x:GridArray):[number,number]{
 if(m.range)return m.range
 let lo=Infinity,hi=-Infinity
 for(let i=m.domain?.[0]??0;i<(m.domain?.[1]??x.length);i++){lo=Math.min(lo,x[i]);hi=Math.max(hi,x[i])}
 if(m.signed){hi=Math.max(Math.abs(lo),Math.abs(hi));lo=-hi}
 return [lo,hi]
}
export function measureNodes(grid:Grid,field:FieldFrame,n:number):Values{
 if(n<0||n>=grid.count||!Number.isInteger(n))throw Error('Unknown mesh node')
 return Object.fromEntries(grid.scalars.map(m=>[m.key,field.scalars[m.key][n]]))
}
export function gridVtk(g:Grid,f:FieldFrame,time:number){
 validField(g,f)
 const lines=['# vtk DataFile Version 3.0','Reality Engine / SI / '+(f.time??time)+' s','ASCII','DATASET UNSTRUCTURED_GRID']
 function triples(v:GridArray){
  for(let i=0;i<v.length;i+=3)lines.push(v[i]+' '+v[i+1]+' '+v[i+2])
 }
 const type=g.tets?10:g.faces?5:1,m=g.tets?4:g.faces?3:1,ids=g.tets??g.faces??Array.from({length:g.count},(_,i)=>i)
 const n=ids.length/m
 if(g.liquid?.plic){
  const {plic:dims,lo,pitch}=g.liquid
  lines[3]='DATASET STRUCTURED_POINTS'
  lines.push('DIMENSIONS '+dims.map(x=>x+1).join(' '),'ORIGIN '+lo.join(' '),'SPACING '+[pitch,pitch,dims[2]===1?g.liquid.size[2]:pitch].join(' '))
 }else if(g.volume){
  const {dims,size,center}=g.volume
  lines[3]='DATASET STRUCTURED_POINTS'
  lines.push('DIMENSIONS '+dims.map(n=>n+1).join(' '),'ORIGIN '+center.map((x,i)=>x-size[i]/2).join(' '),'SPACING '+size.map((s,i)=>s/dims[i]).join(' '))
 }else{
 lines.push('POINTS '+g.count+' double');triples(f.x)
 lines.push('CELLS '+n+' '+(m+1)*n)
 for(let i=0;i<n;i++)lines.push(m+' '+ids.slice(i*m,i*m+m).join(' '))
 lines.push('CELL_TYPES '+n)
 for(let i=0;i<n;i++)lines.push(String(type))
 }
 function append(values:Record<string,GridArray>){
  for(const [k,a] of Object.entries(values)){
   lines.push('SCALARS '+k+' double 1','LOOKUP_TABLE default')
   for(const v of a)lines.push(String(v))
  }
 }
 lines.push((g.volume||g.liquid?.plic?'CELL_DATA ':'POINT_DATA ')+g.count);append(f.scalars)
 for(const [k,v] of Object.entries(f.vectors??{})){lines.push('VECTORS '+k+' double');triples(v)}
 if(f.cells){lines.push('CELL_DATA '+n);append(f.cells)}
 return lines.join('\n')+'\n'
}
