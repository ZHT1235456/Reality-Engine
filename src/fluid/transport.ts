import {vec,type Vec} from '../math/sparse.ts'
import {faces,type Faces,type MAC,WALL} from './mac.ts'
import {cutDistance,slabFraction} from './plic.ts'

/** Youngs-type centered gradient after a compact smoothing in the two
 * transverse directions. Mirror fractional volumes through all walls. */
export class CellNormals{
 readonly n:Faces
 /** Specialized graph flows may supply conservative column normals. */
 heightNormals?:(f:Vec,n:Faces)=>void
 private a:Vec
 private b:Vec
 readonly m:MAC
 constructor(m:MAC){
  this.m=m;this.n=faces(m.n);this.a=vec(m.n);this.b=vec(m.n)
 }
 reconstruct(f:Vec){
  const {m,n}=this,{cells,pitch,dim,kind}=m
  if(this.heightNormals){this.heightNormals(f,n);return n}
  for(let d=0;d<dim;d++){
   let src=f,tgt=this.a
   for(let q=0;q<dim;q++){
    if(d===q)continue
    const t=pitch[q],shield=q===0?m.barrierX:undefined
    for(let j=0;j<cells.length;j++){
     const i=cells[j]
     tgt[i]=.25*((kind[i-t]===WALL||shield?.[i]?src[i]:src[i-t])+2*src[i]+(kind[i+t]===WALL||shield?.[i+t]?src[i]:src[i+t]))
    }
    src=tgt;tgt=this.b
   }
   const stride=pitch[d],mask=d===0?m.barrierX:undefined
   for(let j=0;j<cells.length;j++){
    const i=cells[j]
    n[d][i]=(kind[i-stride]===WALL||mask?.[i]?src[i]:src[i-stride])-(kind[i+stride]===WALL||mask?.[i+stride]?src[i]:src[i+stride])
   }
  }
  const [a,b,c]=n
  for(let j=0;j<cells.length;j++){
   const i=cells[j]
   const l=Math.abs(a[i])+Math.abs(b[i])+Math.abs(c[i])
   if(l>1e-12){a[i]/=l;b[i]/=l;c[i]/=l}
   else{a[i]=c[i]=0;b[i]=1}
  }
  return n
 }
}

/** Conservative directional splitting with a fixed binary compression
 * coefficient and fixed transport velocity over all sweeps. Liquid and gas
 * mass fluxes are summed before transport on the dual MAC volumes. */
export class GeometricTransport{
 readonly m:MAC
 readonly interface:CellNormals
 readonly internal:Int32Array[]
 private mark:Vec
 private mass:Vec
 private source:Vec
 private flux:Vec
 private scratch:Vec
 private a:Faces
 private b:Faces
 offset=0
 clipped=0
 excursion=0
 maxCfl=0
 constructor(m:MAC,internal:Int32Array[]){
  this.m=m;this.interface=new CellNormals(m);this.internal=internal
  this.mass=vec(m.n);this.source=vec(m.n);this.mark=vec(m.n)
  this.flux=vec(m.n);this.scratch=vec(m.n)
  this.a=faces(m.n);this.b=faces(m.n)
 }
 advance(fraction:Vec,heavy:number,light:number,dt:number,advectMomentum=true){
  const {m,mark,flux,source,mass}=this,{v,pitch,dim,cells}=m
  const delta=heavy-light,h=dt/m.dx
  if(!(fraction.length===m.n&&heavy>=light&&light>0&&h>0&&Number.isFinite(h+heavy)))throw Error('Invalid mixture')
  let max=0
  for(let j=0;j<cells.length;j++){
   const i=cells[j]
   if(!(fraction[i]>=0&&fraction[i]<=1))throw Error('Invalid initial phase volume')
   mark[i]=fraction[i]>.5?1:0
   for(let q=0;q<dim;q++)max=Math.max(max,Math.abs(v[q][i])*h)
  }
  if(!(max<=.5))throw Error('Geometric transport CFL exceeds 1/2')
  this.maxCfl=Math.max(this.maxCfl,max)
  let f=fraction,next=this.scratch
  let vel=v,target=this.a
  for(let j=0;j<dim;j++){
   const d=(this.offset+j)%dim,step=pitch[d],u=v[d],list=this.internal[d]
   const normals=this.interface.reconstruct(f)
   const x=normals[d],y=normals[(d+1)%3],z=normals[(d+2)%3]
   flux.fill(0);mass.fill(0)
   for(let k=0;k<list.length;k++){
    const i=list[k],q=u[i]*h,l=q>0?i-step:i
    let a=f[l]*q
    if(f[l]>0&&f[l]<1&&q!==0){
     const nx=x[l],ny=Math.abs(y[l]),nz=Math.abs(z[l])
     const limit=cutDistance(Math.abs(nx),ny,nz,f[l])
     a=Math.sign(q)*slabFraction(nx,ny,nz,limit,q)
     if(!Number.isFinite(a))throw Error('Nonfinite swept fraction '+JSON.stringify({nx,ny,nz,q,limit,cell:f[l],axis:d,index:i}))
    }
    flux[i]=a
    mass[i]=light*q+delta*a
   }
   for(let k=0;k<cells.length;k++){
    const i=cells[k]
    const div=h*(u[i+step]-u[i])
    const frac=f[i]+(flux[i]-flux[i+step])+mark[i]*div
    const bounded=Math.min(1,Math.max(0,frac))
    if(!(Math.abs(frac-bounded)<2e-6))throw Error('Unbounded VOF transport '+frac)
    this.excursion=Math.max(this.excursion,Math.abs(frac-bounded))
    this.clipped+=Math.abs(frac-bounded)
    next[i]=bounded
    source[i]=(light+delta*mark[i])*div
   }
   if(advectMomentum){
    for(let q=0;q<dim;q++){
     const s=pitch[q],src=vel[q],out=target[q],ref=v[q],active=this.internal[q]
     for(let k=0;k<active.length;k++){
      const i=active[k],l=i-s
      // Double the dual balance to avoid four 1/2 multiplications.
      // Average the two adjacent scalar mass fluxes. Both control volumes
      // on a shared side use the same upwind momentum at that side.
      const low=mass[i]+mass[l],high=mass[i+step]+mass[l+step]
      const rho2=2*light+delta*(next[i]+next[l])
      const original=src[i]
      out[i]=original+(Math.max(0,low)*(src[i-step]-original)
        -Math.min(0,high)*(src[i+step]-original)+(source[i]+source[l])*(ref[i]-original))/rho2
     }
    }
    vel=target;target=target===this.a?this.b:this.a
   }
   const old=f;f=next;next=old
  }
  if(f!==fraction)fraction.set(f)
  if(advectMomentum)for(let q=0;q<dim;q++)v[q].set(vel[q])
  this.offset=(this.offset+1)%dim
 }
}
