import type {Frame} from '../experiments/lab.ts'
import {islands} from '../missions/passage.ts'
import {FleetField,both,clearWater} from './fleet-field.ts'
import {dropStride,decodeVelocity} from './coast.ts'
import {ReefGrid} from './reef.ts'

/** Absolute coordinates, SI units. All boats contribute, including S09.
 * No colour normalization, no viewport culling or lens-dependent filtering.
 * This is the direct packet field before replacement with the shore model. */
export function* fleetVtk(f:Frame,chart:number){
 const field=new FleetField(islands(chart)),p=f.bodies.ship.p
 field.rebuild(f.stern??[],f.time)
 const n=289,dx=.075,x0=(Math.round(p[0]/dx)-144)*dx,z0=(Math.round(p[2]/dx)-144)*dx
 const wave=new Float64Array(n*n*3),jet=new Float64Array(n*n*3),s=clearWater()
 yield ['# vtk DataFile Version 3.0','Direct vessel sources before shelf replacement - '+f.time+' s','ASCII',
  'DATASET STRUCTURED_POINTS','DIMENSIONS '+n+' 1 '+n,'ORIGIN '+[x0,-.075,z0].join(' '),'SPACING '+dx+' 1 '+dx,
  'POINT_DATA '+n*n,'SCALARS source_eta_m double 1','LOOKUP_TABLE default'].join('\n')+'\n'
 for(let j=0;j<n;j++){
  const row=[]
  for(let i=0;i<n;i++){
   const k=3*(j*n+i)
   field.sample(x0+i*dx,z0+j*dx,-1,both,.075,s)
   row.push(s.eta);wave[k]=s.ux;wave[k+1]=s.vertical;wave[k+2]=s.uz;jet[k]=s.jetX;jet[k+2]=s.jetZ
  }
  yield row.join(' ')+'\n'
 }
 for(const [key,v] of [['orbital',wave],['jet',jet]] as const){
  yield 'VECTORS '+key+'_m_s double\n'
  for(let j=0;j<n;j++)yield v.subarray(j*n*3,(j+1)*n*3).join(' ')+'\n'
 }
}

/** The visible band of every active island plus airborne parcels in a single
 * file. Dry cells are recorded at the bed. Wet polygons never span a dry cell.
 * Points of kind 2 are optical samples, not individually resolved droplets. */
export function* coastVtk(f:Frame,chart:number){
 const terrain=islands(chart)
 const points:string[]=[],faces:string[]=[],velocity:string[]=[]
 const scalar={reef_id:[] as number[],kind:[] as number[],bed_m:[] as number[],water_depth_m:[] as number[],
  aeration:[] as number[],blend:[] as number[],projected_diameter_m:[] as number[]}
 for(const {id,cells,drops} of f.surf??[]){
  const r=terrain[id],{active,n,dx,x0,z0,bed,blend}=new ReefGrid(id,r)
  const indices=new Int32Array(n*n).fill(-1)
  for(let i=0;i<active.length;i++){
   const k=active[i],code=cells[i],eta=code?Math.max(bed[k],((code&1023)-512)*.001):bed[k]
   const j=points.length
   points.push([x0+dx*(k%n),eta,z0+dx*Math.floor(k/n)].join(' '))
   scalar.reef_id.push(id);scalar.kind.push(code?1:0);scalar.bed_m.push(bed[k])
   scalar.aeration.push((code>>>10)/63);scalar.water_depth_m.push(eta-bed[k])
   scalar.blend.push(blend[k]);scalar.projected_diameter_m.push(0);velocity.push('0 0 0')
   if(!code)continue
   indices[k]=j
   if(k>n&&k%n&&indices[k-1]>=0&&indices[k-n]>=0&&indices[k-n-1]>=0){
    faces.push([4,j,indices[k-n],indices[k-n-1],indices[k-1]].join(' '))
   }
  }
  for(let i=0;i<drops.length;i+=dropStride){
   points.push([r.x+drops[i]*.001,drops[i+1]*.001,r.z+drops[i+2]*.001].join(' '))
   velocity.push(decodeVelocity(drops[i+4]).join(' '))
   scalar.reef_id.push(id);scalar.kind.push(2);scalar.bed_m.push(0)
   scalar.aeration.push(0);scalar.water_depth_m.push(0);scalar.blend.push(0)
   scalar.projected_diameter_m.push(drops[i+3]*.00001)
  }
 }
 const n=points.length
 yield ['# vtk DataFile Version 3.0','Coastal cells and airborne parcels - '+(f.surf?.[0]?.time??0)+' s','ASCII','DATASET POLYDATA',
  'POINTS '+n+' double',...points,'VERTICES '+n+' '+2*n].join('\n')+'\n'
 for(let i=0;i<n;i+=256)yield points.slice(i,i+256).map((_,k)=>'1 '+(i+k)).join('\n')+'\n'
 yield ['POLYGONS '+faces.length+' '+5*faces.length,...faces,'POINT_DATA '+n].join('\n')+'\n'
 for(const [key,a] of Object.entries(scalar)){
  yield 'SCALARS '+key+' double 1\nLOOKUP_TABLE default\n'
  for(let i=0;i<n;i+=128)yield a.slice(i,i+128).join(' ')+'\n'
 }
 yield 'VECTORS parcel_velocity_m_s double\n'+velocity.join('\n')+'\n'
}
