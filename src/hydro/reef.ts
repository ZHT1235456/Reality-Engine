import type {Reef} from '../missions/passage.ts'

export const shoreRadius=(r:number,a:number,i:number)=>r*(1.015+.035*Math.sin(5*a+i)+.025*Math.cos(13*a))
const ramp=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}

/** One topographic survey for the wet/dry solver, the exposed rock and
 * the water mask. Positive heights are above the undisturbed surface.
 * Shelf and outcrops are synthetic geometry, not a measured sea chart. */
export function relief(u:number,v:number,r:number,i:number){
 const angle=Math.atan2(v,u)
 const rim=shoreRadius(r,angle,i)
 const t=Math.hypot(u,v)/rim,d=(t-1)*rim
 const ridge=.13*Math.sin(5*u+i)*Math.cos(4*v)+.055*Math.sin(11*u+7*v)
 const rock=(1-t*t)*(.72+.24*Math.sin(2*u+v+i)+ridge)-.09
 const shoal=-.035-.175*d-.14*Math.max(0,d)**2
 const step=.055*Math.max(0,Math.cos(8*angle+i)+.32*Math.sin(17*angle))**2
 const ledge=step*Math.exp(-(((d+.005)/.19)**2))
 const shelf=shoal+ledge+.17*ridge*(1-ramp(.08,.57,d))
 const bed=Math.max(-.58,rock+(shelf-rock)*ramp(-.46,-.13,d))
 // Apply the local free surface only inside the open boundaries.
 const blend=ramp(-.68,-.39,d)*(1-ramp(.76,1.32,d))
 return {bed,blend}
}

export class ReefGrid {
 id:number;r:Reef;n:number;dx:number;x0:number;z0:number
 bed:Float64Array
 blend:Float32Array
 active:Uint32Array
 constructor(id:number,r:Reef,resolution=.116){
  this.id=id;this.r=r
  const half=r.r*1.08+1.62
  const n=this.n=2*Math.ceil(half/resolution),dx=this.dx=2*half/n
  const x0=this.x0=r.x-.5*(n-1)*dx,z0=this.z0=r.z-.5*(n-1)*dx
  const bed=this.bed=new Float64Array(n*n),blend=this.blend=new Float32Array(n*n)
  const indices=[]
  for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k++){
   const p=relief(x0+i*dx-r.x,z0+j*dx-r.z,r.r,id)
   bed[k]=p.bed;blend[k]=p.blend
   if(p.blend>0)indices.push(k)
  }
  this.active=Uint32Array.from(indices)
 }
}
