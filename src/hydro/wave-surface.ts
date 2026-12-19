import type {WaveGrid} from './wavegrid.ts'
import type {V} from '../math/linear.ts'

/** Same moving grid as WaveGrid.sample. The reflecting mesh is in its
 * local XY plane and rotated about X, hence the order (x, -z, eta).
 * Use the addition formulas for phase, with one sine/cosine pair per
 * axis coordinate instead of per node. The hydro solver is unaffected. */
export class WaveSurface{
 readonly indices:Int32Array
 readonly count:number
 private x:Float64Array
 private maskIndex:Uint32Array
 private cosX:Float64Array
 private sinX:Float64Array
 private waves=new Float64Array(0)
 private phase=new Float64Array(0)
 constructor(half=92,core=64,reach=.56){
  if(!Number.isInteger(half)||half<1||half>1024||core<1||reach<.51||!Number.isFinite(reach))throw Error('Invalid wave view extent')
  const n=this.count=2*half+1
  this.indices=new Int32Array(n);this.maskIndex=new Uint32Array(n)
  this.x=new Float64Array(n);this.cosX=new Float64Array(n);this.sinX=new Float64Array(n)
  for(let i=0;i<n;i++){
   const d=Math.abs(i-half)
   this.indices[i]=Math.sign(i-half)*(d<=core?d:core+Math.round(reach*(d-core)**2))
  }
 }
 static fleet(){
  return new WaveSurface(180,144,1.18)
 }
 fill(g:WaveGrid,center:V,t:number,p:Float32Array,n:Float32Array){
  const {step:d,incident:l,height,dx,dz}=g,c=l.surface.current
  const {indices,x,maskIndex,cosX,sinX,count}=this
  if(p.length!==3*count*count||p.length!==n.length)throw Error('Wrong surface dimensions')
  if(g.native&&g.swell?.count===count)return g.swell.project(g,indices,center,t,p,n)
  const mask=g.n-1,X=c[0]*t,Z=c[2]*t
  const m=Math.round((center[0]-X)/d),r=Math.round((center[2]-Z)/d)
  const ax=l.direction[0]*l.k,az=l.direction[2]*l.k
  for(let k=0;k<count;k++){
   const i=m+indices[k]
   maskIndex[k]=i&mask
   const s=x[k]=i*d+X
   cosX[k]=l.amplitude*Math.cos(s*ax);sinX[k]=l.amplitude*Math.sin(s*ax)
  }
  const list=l.train.resolved,band=2*list.length
  if(this.waves.length!==band*count){
   this.waves=new Float64Array(band*count)
   this.phase=new Float64Array(band)
  }
  const waves=this.waves,ph=this.phase
  for(let k=0;k<count;k++)for(let i=0;i<list.length;i++){
   const w=list[i],a=x[k]*w.kx+w.phase-t*w.frequency
   waves[k*band+2*i]=w.amp*Math.cos(a)
   waves[k*band+2*i+1]=w.amp*Math.sin(a)
  }
  let j=0
  for(let h=0;h<count;h++){
   const iz=indices[h]+r,z=iz*d+Z,angle=z*az-l.frequency*t
   const a=Math.cos(angle),b=Math.sin(angle),row=(iz&mask)*g.n
   for(let i=0;i<list.length;i++){
    const v=z*list[i].kz
    ph[2*i]=Math.cos(v);ph[2*i+1]=Math.sin(v)
   }
   for(let k=0;k<count;k++){
    const q=row+maskIndex[k],cs=cosX[k],sn=sinX[k]
    const v=a*sn+b*cs
    let sx=dx[q]-ax*v,sz=dz[q]-az*v,y=height[q]+a*cs-b*sn
    for(let i=0;i<list.length;i++){
     const offset=k*band+2*i,f=waves[offset],s=waves[offset+1]
     const dy=f*ph[2*i+1]+s*ph[2*i]
     y+=f*ph[2*i]-s*ph[2*i+1]
     sx-=list[i].kx*dy;sz-=list[i].kz*dy
    }
    const u=1/Math.sqrt(1+sx*sx+sz*sz)
    p[j]=x[k];p[j+1]=-z;p[j+2]=y
    n[j]=-sx*u;n[j+1]=sz*u;n[j+2]=u
    j+=3
   }
  }
 }
}
