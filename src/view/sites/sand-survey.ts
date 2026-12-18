import {type TerrainSpec,terrainHeight} from '../../environment/terrain.ts'
import {relief,ease} from '../../environment/relief.ts'
import {type Patch,divisions as N} from './sand-grid.ts'
import {tileSide} from '../../environment/sand.ts'
const stride=N+1,count=stride*stride,halo=N+3
/** Immutable, uncompressed site geometry. A background worker can
 * populate this cache in any order without seeing a single wheel load. */
export type Survey=ReturnType<typeof survey>
export function survey(t:TerrainSpec,q:Patch){
  const unit=t.sand!.dx*tileSide
  const positions=new Float32Array(3*count),uv=new Float32Array(2*count)
  const y=new Float32Array(halo*halo),base=new Float32Array(3*count)
  const d=q.s*unit/N,ox=q.x*unit,oz=q.z*unit
  let lo=Infinity,hi=-Infinity
  for(let j=-1,id=0;j<=N+1;j++)for(let i=-1;i<=N+1;i++,id++){
   const x=ox+i*d,z=oz+j*d
   const h=y[id]=terrainHeight(t,x,z)
   if(i<0||j<0||i>N||j>N)continue
   lo=Math.min(lo,h);hi=Math.max(hi,h)
   const k=j*stride+i
   positions[3*k]=x;positions[3*k+1]=h;positions[3*k+2]=z
   const b=relief(.88*x,z*1.35,511),c=relief(.12*x,.31*z,53)
   uv[2*k]=x/.92+.063*b;uv[2*k+1]=-z/.92+.07*c
   const h0=h-t.road.grade*x-t.road.bank*z
   const dune=1+.12*c+.065*b+.041*Math.sin(6.2*h+.76*b+x*.7)
   const band=ease(.72,2.65,h0+.13*c+.12*b)
   const strata=dune*(1-band*(.44+.18*Math.cos(14.5*h+.13*z-.31*x+c)+.11*Math.cos(5.8*h+b)))
   base[3*k]=strata*3.27
   base[3*k+1]=strata*(2.39-.97*band)
   base[3*k+2]=strata*(1.52-.77*band)
  }
  return {id:q.id,positions,y,uv,base,lo,hi}
}
