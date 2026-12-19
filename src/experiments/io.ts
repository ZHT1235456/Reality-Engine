import {FleetChanges} from '../hydro/fleet-record.ts'
import {parcelFields} from '../vehicle/saltation.ts'
import {SandChanges,tileSide} from '../environment/sand.ts'
import {binaryFrame} from '../sensors/export.ts'
import type {SensorConfig} from '../sensors/rig.ts'
import {gridVtk,type Grid} from './fields.ts'
import type {Frame,Recipe} from './lab.ts'
function csvCell(value:unknown){
 let s=value===undefined?'':String(value)
 // Body and part names may originate in a user-supplied CAD file.
 if(typeof value==='string'&&/^(?:[\r\t\n]|\s*[=+@-])/.test(s))s="'"+s
 return /[,"\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
export function csv(frames:Frame[]){
 if(!frames.length)return ''
 const keys=Array.from(frames.reduce((all,f)=>{for(const k of Object.keys(f.values))all.add(k);return all},new Set<string>()))
 return [['tick','time_s',...keys],...frames.map(f=>[f.tick,f.time,...keys.map(k=>f.values[k])])].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'
}
export function bodyCsv(frames:Frame[]){
 return [...bodyRows(frames)].join('')
}
export function* bodyRows(frames:Frame[]){
 const header='tick,time_s,id,mass_kg,x,y,z,vx,vy,vz,ax,ay,az,qx,qy,qz,qw,wx,wy,wz,Lx,Ly,Lz'
 yield header+'\r\n'
 for(const f of frames)yield Object.entries(f.bodies).map(([id,b])=>[f.tick,f.time,id,b.mass,...b.p,...b.v,...b.a,...b.q,...b.w,...b.L].map(csvCell).join(',')+'\r\n').join('')
}
export type ContactFrame=Pick<Frame,'tick'|'time'|'events'>
export function* contactRows(frames:Iterable<ContactFrame>){
 yield 'tick,frame_s,row,time_s,duration_s,impact,body_a,body_b,part_a,part_b,x_m,y_m,z_m,nx,ny,nz,depth_m,jn_Ns,jtx_Ns,jty_Ns,jtz_Ns,vn_before_m_s,vn_after_m_s,work_J,vx_before_m_s,vy_before_m_s,vz_before_m_s,vx_after_m_s,vy_after_m_s,vz_after_m_s\r\n'
 for(const f of frames)for(const [i,e] of f.events.entries()){
  yield [f.tick,f.time,i,e.time,e.duration,+e.impact,e.a,e.b,e.tagA,e.tagB,...e.x,...e.n,e.depth,e.jn,...e.jt,e.before,e.after,e.work,
   ...(e.sample?.before??['','','']),...(e.sample?.after??['','',''])].map(csvCell).join(',')+'\r\n'
 }
}
export function vtk(frame:Frame,grid?:Grid){
 if(grid&&frame.field)return gridVtk(grid,frame.field,frame.time)
 const entries=Object.entries(frame.bodies),b=entries.map(e=>e[1]),n=b.length
 const lines=['# vtk DataFile Version 3.0','Reality Engine - SI - '+frame.time+' s','ASCII','DATASET POLYDATA','POINTS '+n+' double',...b.map(v=>v.p.join(' ')),'VERTICES '+n+' '+n*2,...b.map((_,i)=>'1 '+i),'POINT_DATA '+n,'SCALARS mass double 1','LOOKUP_TABLE default',...b.map(v=>v.mass)]
 for(const k of ['v','w','a','L'] as const)lines.push('VECTORS '+k+' double',...b.map(v=>v[k].join(' ')))
 return lines.join('\n')+'\n'
}
export function* jsonParts(recipe:Recipe,frames:Frame[],grid?:Grid,sensorConfig?:SensorConfig,intermediate:Pick<Frame,'sensors'|'tick'|'time'>[]=[],contacts:ContactFrame[]=[]){
 const tiles=new SandChanges(),fleet=new FleetChanges()
 const expand=(key:string,x:unknown)=>key==='sensors'&&x?binaryFrame(x):x instanceof Float64Array||x instanceof Float32Array||x instanceof Uint16Array||x instanceof Int16Array?Array.from(x):x
 const tracks=frames[0]?.tracks?{dx_m:frames[0].values.rutDx,tileSide,layout:'x-major, z-fastest',interpolation:'quadratic B-spline',updates:'replace tiles by id',vertical:'depth_m, positive down'}:undefined
 yield JSON.stringify({schema:'reality-engine/1',units:'SI',recipe,grid,sensorConfig,tracks,fleet:frames[0]?.stern?{layout:'delta',stern:'newest first, retain last 50 intervals',surf:'hold until next supplied frame',cells:'uint16, low 10 bits = eta_mm + 512 (0 dry), high 6 bits = foam * 63',drops:'int16, local xyz mm, optical diameter in 10 um, packed velocity (x/0.5+16 | y/0.25+32 <<5 | z/0.5+16 <<11)'}:undefined,grains:frames[0]?.grains?{fields:parcelFields,layout:'particle-major',units:'SI',model:'dilute single flight'}:undefined}).slice(0,-1)+',"frames":['
 let previous=-1
 for(let i=0;i<frames.length;i++){
  const f=frames[i],repeat=previous>=0&&f.field?.time!==undefined&&f.field.time===frames[previous].field?.time
  const record=repeat? {...f,field:undefined,fieldTick:frames[previous].tick}:f.stern?{...f}:f
  if(record.stern)fleet.delta(record)
  if(!repeat)previous=i
  yield (i?',':'')+JSON.stringify(f.tracks?{...record,trackUpdates:tiles.delta(f.tracks),tracks:undefined}:record,expand)
 }
 if(contacts.length){
  yield '],"contactSteps":['
  for(let i=0;i<contacts.length;i++)yield (i?',':'')+JSON.stringify(contacts[i])
 }
 if(intermediate.length){
  yield '],"sensorArrivals":['
  for(let i=0;i<intermediate.length;i++)yield (i?',':'')+JSON.stringify(intermediate[i],expand)
 }
 yield ']}\n'
}
export function json(recipe:Recipe,frames:Frame[],grid?:Grid,sensorConfig?:SensorConfig){
 return Array.from(jsonParts(recipe,frames,grid,sensorConfig)).join('')
}
