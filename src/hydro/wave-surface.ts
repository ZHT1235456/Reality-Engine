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
 constructor(half=92){
  if(!Number.isInteger(half)||half<1||half>1024)throw Error('Invalid wave view extent')
  const n=this.count=2*half+1
  this.indices=new Int32Array(n);this.maskIndex=new Uint32Array(n)
  this.x=new Float64Array(n);this.cosX=new Float64Array(n);this.sinX=new Float64Array(n)
  for(let i=0;i<n;i++){
   const d=Math.abs(i-half)
   this.indices[i]=Math.sign(i-half)*(d<=64?d:64+Math.round(.56*(d-64)**2))
  }
 }
 fill(g:WaveGrid,center:V,t:number,p:Float32Array,n:Float32Array){
  const {step:d,incident:l,height,dx,dz}=g,c=l.surface.current
  const {indices,x,maskIndex,cosX,sinX,count}=this
  if(p.length!==3*count*count||p.length!==n.length)throw Error('Wrong surface dimensions')
  const mask=g.n-1,X=c[0]*t,Z=c[2]*t
  const m=Math.round((center[0]-X)/d),r=Math.round((center[2]-Z)/d)
  const ax=l.direction[0]*l.k,az=l.direction[2]*l.k
  for(let k=0;k<count;k++){
   const i=m+indices[k]
   maskIndex[k]=i&mask
   const s=x[k]=i*d+X
   cosX[k]=l.amplitude*Math.cos(s*ax);sinX[k]=l.amplitude*Math.sin(s*ax)
  }
  let j=0
  for(let h=0;h<count;h++){
   const iz=indices[h]+r,z=iz*d+Z,angle=z*az-l.frequency*t
   const a=Math.cos(angle),b=Math.sin(angle),row=(iz&mask)*g.n
   for(let k=0;k<count;k++){
    const q=row+maskIndex[k],cs=cosX[k],sn=sinX[k]
    const v=a*sn+b*cs,sx=dx[q]-ax*v,sz=dz[q]-az*v
    const u=1/Math.sqrt(1+sx*sx+sz*sz)
    p[j]=x[k];p[j+1]=-z;p[j+2]=height[q]+a*cs-b*sn
    n[j]=-sx*u;n[j+1]=sz*u;n[j+2]=u
    j+=3
   }
  }
 }
}
