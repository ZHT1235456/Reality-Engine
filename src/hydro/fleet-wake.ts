import {islands} from '../missions/passage.ts'
export const shoreRadius=(r:number,a:number,i:number)=>r*(1.015+.035*Math.sin(5*a+i)+.025*Math.cos(13*a))
const sat=(x:number)=>Math.max(0,Math.min(1,x))

const bell=Float32Array.from({length:3073},(_,i)=>Math.exp(-i/512))
const cosine=Float32Array.from({length:4096},(_,i)=>Math.cos(i*Math.PI/2048))
// One-way, reduced surface response. Coordinates follow the moving XY mesh
// (world x, -z, height). Sample in world space so camera motion has no effect.
export class FleetWake{
 size:number
 reefs:ReturnType<typeof islands>
 height:Float32Array
 foam:Float32Array
 constructor(size:number,chart:number){
  this.size=size;this.reefs=islands(chart)
  this.height=new Float32Array(size*size)
  this.foam=new Float32Array(size*size)
 }
 apply(p:Float32Array,n:Float32Array,time:number,history:Float32Array[]){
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
  for(let frame=0;frame<history.length;frame++){
   const a=history[frame]
   const t=Math.max(0,time-a[0])
   if(t>=5)continue
   for(let k=1;k<a.length;k+=7){
    const x=a[k],z=a[k+1],u=a[k+2],v=a[k+3],speed=Math.abs(a[k+4])
    // Deep-water stationary wave scale k=g/U². Divergent crests spread
    // along the Kelvin wedge. Gaussian deposition integrates 0.1 s samples.
    const head=Math.min(.037,.011*speed*speed)
    const w=.115+.028*t,ds=Math.max(.06,.1*speed)
    const weight=sat(10*t)*ds/(2.5066*w)*Math.exp(-.54*t)*sat((5-t)*2)
    const half=.25+speed*t/Math.sqrt(8),width=.105+.034*t
    const freq=9.81/Math.max(.5,speed*speed)
    for(const s of [-1,1]){
     const thrust=a[k+(s<0?5:6)]
     for(let jet=0;jet<2;jet++){
      if(jet?Math.abs(thrust)<.01:head<.00005)continue
      const cross=jet?.25:half,along=jet?-.61-.12*t*Math.sign(thrust):.52
      const cx=x+u*along-v*s*cross,cz=z+v*along+u*s*cross
      const b=jet?.079+.057*t:width,ex=3*Math.hypot(w*u,b*v),ez=3*Math.hypot(w*v,b*u)
      const iw=1/(w*w),ib=1/(b*b),power=jet?sat(Math.sqrt(Math.abs(thrust)/12)):0,phase=freq*2048/Math.PI
      const left=lower(cx-ex),right=lower(cx+ex),end=lower(cz+ez,true)
      for(let j=lower(cz-ez,true);j<end;j++)for(let i=left;i<right;i++){
       const id=j*m+i,dx=p[3*id]-cx,dz=-p[3*id+1]-cz
       const l=dx*u+dz*v,r=dz*u-dx*v,q=r*r*ib
       const rho=l*l*iw+q
       if(rho>10)continue
       const kernel=weight*bell[(rho*256+.5)|0]
       if(jet){
        f[id]+=power*kernel*.65/(1+.46*t)
        h[id]-=.009*power*kernel*(1-q)
       }else{
        h[id]+=head*kernel*(1-q)*cosine[(Math.abs(phase*r)+.5)&4095]
        f[id]+=head*kernel*10*sat(1-.55*t)
       }
      }
     }
    }
   }
  }
  // Estimate shoaling/breaking from the instantaneous elevation over a
  // sloping shelf. Both incident waves and passing wakes contribute.
  this.reefs.forEach(({x,z,r},index)=>{
   const radius=r*1.1+.85,end=lower(z+radius,true),right=lower(x+radius),left=lower(x-radius)
   for(let j=lower(z-radius,true);j<end;j++)for(let i=left;i<right;i++){
    const id=j*m+i,dx=p[id*3]-x,dz=-p[id*3+1]-z
    const d=Math.hypot(dx,dz)-.94*shoreRadius(r,Math.atan2(dz,dx),index)
    if(d<-.3||d>.85)continue
    const eta=p[id*3+2]+h[id],depth=.035+.24*Math.max(0,d)
    const crest=sat((2*Math.abs(eta)/depth-.55)*1.7)
    const edge=sat((d+.3)*5)*sat((.85-d)*3)*sat((.55-Math.max(p[3*id+3]-p[3*id],p[3*id+1]-p[3*id+3*m+1]))*4)
    f[id]+=edge*crest*(eta>0?.96:.36)
    h[id]+=edge*eta*(.32-.52*crest)
   }
  })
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
