import {islands} from '../missions/passage.ts'
import {ReefGrid} from './reef.ts'
import type {SurfFrame} from './coast.ts'

import {PacketRaster} from '../native/surf.ts'
import {FleetField,packetCapacity} from './fleet-field.ts'
export const fleetMap=(mode:string)=>mode==='wake-level'||mode==='wake-jet'
export const levelSpan=15,jetMax=.08
export class FleetWake{
 readonly native?:PacketRaster
 private jet?:{x:Float32Array;z:Float32Array}
 private grids=new Map<number,ReefGrid>()
 private elevations=new Float32Array(0)
 private tracer=new Float32Array(0)
 field:FleetField
 size:number
 reefs:ReturnType<typeof islands>
 height:Float32Array
 foam:Float32Array
 constructor(size:number,chart:number,accelerated=true){
  if(accelerated){
   try{this.native=new PacketRaster(size,packetCapacity)}
   catch(e){console.warn('SIMD scatter unavailable. Using scalar fleet raster.',e)}
  }
  this.size=size;this.reefs=islands(chart);this.field=new FleetField(this.reefs)
  this.height=new Float32Array(size*size)
  this.foam=new Float32Array(size*size)
 }
 apply(p:Float32Array,n:Float32Array,time:number,history:Float32Array[],surf:SurfFrame[]=[],mode='solid'){
  const {size:m,height:h,foam:f}=this
  h.fill(0);f.fill(0)
  function lower(x:number,z=false){
   let l=0,r=m
   while(l<r){
    const k=(l+r)>>1
    if((z?-p[3*k*m+1]:p[3*k])<x)l=k+1
    else r=k
   }
   return l
  }
  this.field.rebuild(history,time,false)
  const map=fleetMap(mode)
  const jet=mode==='wake-jet'?this.jet??={x:new Float32Array(m*m),z:new Float32Array(m*m)}:undefined
  if(jet){jet.x.fill(0);jet.z.fill(0)}
  this.field.raster(p,m,h,f,jet,this.native)
  // Outside the nearshore tile only. Inside, the incoming disturbance
  // cannot be cleanly separated from the local incident and reflected sea.
  if(map)for(let i=0;i<f.length;i++)f[i]=jet?Math.sqrt(jet.x[i]**2+jet.z[i]**2):1000*h[i]
  for(const frame of surf){
   const {id,cells}=frame
   const r=this.reefs[id]
   if(!r)continue
   if(!this.grids.has(id))this.grids.set(id,new ReefGrid(id,r))
   const {active,n,dx,x0,z0,blend,bed}=this.grids.get(id)!
   if(cells.length!==active.length)throw Error('Inconsistent reef frame')
   if(this.elevations.length<n*n){
    this.elevations=new Float32Array(n*n)
    this.tracer=new Float32Array(n*n)
   }
   const height=this.elevations,foam=this.tracer
   for(let q=0;q<active.length;q++){
    const k=active[q],code=cells[q]
    // The millimetre codec may round a wet sample below the bed. Its wet
    // flag guarantees at least 0.1 mm. Never lift a dry cell above rock.
    height[k]=blend[k]*(code?Math.max(bed[k]+.0001,((code&1023)-512)*.001):Math.min(bed[k]-.018,.02))
    foam[k]=blend[k]*(code>>>10)/63
   }
   const left=Math.max(1,lower(x0)),right=Math.min(m-1,lower(x0+(n-1)*dx))
   const end=Math.min(m-1,lower(z0+(n-1)*dx,true))
   for(let j=Math.max(1,lower(z0,true));j<end;j++){
    const z=(-p[3*m*j+1]-z0)/dx,b=z-Math.floor(z),offset=Math.floor(z)*n
    const width=.5*(p[3*(j-1)*m+1]-p[3*(j+1)*m+1])
    for(let i=left;i<right;i++){
     const k=j*m+i,key=3*k,x=(p[key]-x0)/dx,a=x-Math.floor(x),c=offset+Math.floor(x)
     const s=Math.max(0,Math.min(1,(.54-Math.max(width,.5*(p[key+3]-p[key-3])))*4))
     if(!s)continue
     const w0=(1-a)*(1-b)*s,w1=a*(1-b)*s,w2=(1-a)*b*s,w3=a*b*s
     const w=w0*blend[c]+w1*blend[c+1]+w2*blend[c+n]+w3*blend[c+n+1]
     if(!w)continue
     // Only use the shallow-water solution once. The incident waves
     // and incoming wakes have already crossed the Riemann boundary.
     const interpolate=(q:Float32Array)=>w0*(blend[c]?q[c]:0)+w1*(blend[c+1]?q[c+1]:0)+w2*(blend[c+n]?q[c+n]:0)+w3*(blend[c+n+1]?q[c+n+1]:0)
     h[k]+=interpolate(height)-w*(h[k]+p[key+2])
     f[k]=(1-w)*f[k]+(map?0:interpolate(foam))
    }
   }
  }
  for(let j=1;j<m-1;j++)for(let i=1;i<m-1;i++){
   const id=j*m+i,k=3*id
   if(!(h[id]||h[id-1]||h[id+1]||h[id+m]||h[id-m]))continue
   p[k+2]+=h[id]
   const nx=n[k]/n[k+2]-(h[id+1]-h[id-1])/(p[k+3]-p[k-3])
   const ny=n[k+1]/n[k+2]+(h[id+m]-h[id-m])/(p[k-3*m+1]-p[k+3*m+1])
   const inv=1/Math.sqrt(1+nx*nx+ny*ny)
   n[k]=nx*inv;n[k+1]=ny*inv;n[k+2]=inv
  }
 }
}
