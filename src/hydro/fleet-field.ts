import type {PacketRaster} from '../native/surf.ts'
import {diameter} from './propulsion.ts'
import type {Reef} from '../missions/passage.ts'

/**
 * The fleet reference frame is right-handed, with X ahead, Y up, Z to
 * starboard. Every sample freezes one completed interval (not its endpoint).
 * Header: midpoint time [s]. Per hull: horizontal CG, unit heading, speed,
 * mean thrust [-Z,+Z], disk depths, disk advance speeds, wet surge drag power, actual disk centres X/Z (SI).
 */
export const sourceStride=16,sourceDt=.1,memoryTime=5
export const sourceCount=24
export const arm=.258
export const waveOnly=1,jetOnly=2,both=waveOnly|jetOnly
const g=9.81,rho=998.2
const root2pi=Math.sqrt(2*Math.PI)
// Gaussian mass retained inside the 3.5-sigma *horizontal* ellipse.
const retained=1-Math.exp(-.5*3.5**2)
const clamp01=(x:number)=>Math.max(0,Math.min(1,x))
const sq=(x:number)=>x*x

/** Axisymmetric jet with a Gaussian radial profile. In a section moving
 * with the propeller T = rho*pi*sigma^2*(2*U*uc+uc^2). The impulse centroid
 * convects at uc/2 relative to still water. Integrate dℓ/dt=U+uc(ℓ)/2
 * by midpoint substeps on a nonuniform age grid. */
const jetSpread=.095
const nozzle=diameter/Math.sqrt(8)
export function jetCentre(thrust:number,advance:number,sigma:number){
 const a=Math.abs(thrust)/(rho*Math.PI*sigma*sigma),u=Math.abs(advance)
 return a===0?0:a/(Math.sqrt(u*u+a)+u)
}
export function jetPath(thrust:number,advance:number,age:number){
 const u=Math.abs(advance)
 let shift=0
 for(let i=0;i<6;i++){
  const t=age*(i*i/36),h=age*((2*i+1)/36)
  const radius=nozzle+jetSpread*(u*t+shift)
  const v=.5*jetCentre(thrust,u,radius)
  shift+=.5*h*jetCentre(thrust,u,radius+.5*h*jetSpread*(u+v))
 }
 return {shift,sigma:nozzle+jetSpread*(u*age+shift)}
}

/** Stationary gravity waves: omega = k U cos(theta). This gives the
 * transverse branch and the divergent cusp, not a prescribed trail. */
export function ray(speed:number,cos:number){
 const c=Math.abs(speed)*cos,k=g/(c*c)
 return {k,omega:k*c,group:.5*c,relative:Math.abs(speed)*Math.sqrt(1-.75*cos*cos)}
}

export type Disturbance={
 eta:number;vertical:number;ux:number;uz:number
 gx:number;gz:number;jetX:number;jetZ:number
}
export function clearWater():Disturbance{
 return {eta:0,vertical:0,ux:0,uz:0,gx:0,gz:0,jetX:0,jetZ:0}
}

const expTable=Float32Array.from({length:4097},(_,i)=>Math.exp(-i/512))
const cosTable=Float32Array.from({length:8192},(_,i)=>Math.cos(i*Math.PI/4096))
const bins=32,binScale=1/1.25
function key(x:number,z:number){return (x&(bins-1))+((z&(bins-1))*bins)}
export const packetCapacity=sourceCount*6*(Math.ceil(memoryTime/sourceDt)+1)
const cusp=Math.sqrt(2/3),sine=Math.sqrt(1/3)
const diskSamples=[-1,1] as const
const hullDepth=.075

/** A compact bank of travelling wave and impulse packets. Each generation
 * is rebuilt from frozen history before ANY hull samples the water. Reusing
 * the same laws for display, coastal inflow and forces avoids frame-rate
 * feedback. The hash grid is only an accelerator, never a periodic boundary.
 */
export class FleetField{
 count=0
 private cells=Array.from({length:bins*bins},()=>[] as number[])
 private x=new Float64Array(packetCapacity)
 private z=new Float64Array(packetCapacity)
 private dx=new Float64Array(packetCapacity)
 private dz=new Float64Array(packetCapacity)
 private along=new Float64Array(packetCapacity)
 private across=new Float64Array(packetCapacity)
 private amp=new Float64Array(packetCapacity)
 private foam=new Float64Array(packetCapacity)
 private k=new Float64Array(packetCapacity)
 private phase=new Float64Array(packetCapacity)
 private omega=new Float64Array(packetCapacity)
 private src=new Uint8Array(packetCapacity)
 private depth=new Float64Array(packetCapacity)
 private speed=new Float64Array(packetCapacity)
 private ex=new Float64Array(packetCapacity)
 private ez=new Float64Array(packetCapacity)
 private land:Reef[]=[]
 constructor(land:Reef[]=[]){this.land=land}
 private add(owner:number,x:number,z:number,u:number,v:number,l:number,b:number,
             amp:number,foam:number,k:number,phase:number,omega:number,depth:number,speed:number,hash:boolean){
  const i=this.count++
  if(i>=packetCapacity)throw RangeError('Too many simultaneous fleet sources')
  this.x[i]=x;this.z[i]=z;this.dx[i]=u;this.dz[i]=v
  this.along[i]=1/(l*l);this.across[i]=1/(b*b)
  this.amp[i]=amp;this.foam[i]=foam;this.src[i]=owner
  this.k[i]=k;this.phase[i]=phase;this.omega[i]=omega
  this.depth[i]=depth;this.speed[i]=speed
  const ex=this.ex[i]=3.5*Math.sqrt(sq(u*l)+sq(v*b)),ez=this.ez[i]=3.5*Math.sqrt(sq(v*l)+sq(u*b))
  if(!hash)return
  const a=Math.floor((x-ex)*binScale),b1=Math.floor((x+ex)*binScale)
  const c=Math.floor((z-ez)*binScale),d=Math.floor((z+ez)*binScale)
  for(let iz=c;iz<=d;iz++)for(let ix=a;ix<=b1;ix++)this.cells[key(ix,iz)].push(i)
 }
 private blocked(x:number,z:number,cx:number,cz:number){
  for(const r of this.land){
   if(r.x+r.r<Math.min(x,cx)||r.x-r.r>Math.max(x,cx)||r.z+r.r<Math.min(z,cz)||r.z-r.r>Math.max(z,cz))continue
   const dx=cx-x,dz=cz-z,f=clamp01(((r.x-x)*dx+(r.z-z)*dz)/(dx*dx+dz*dz+1e-10))
   if(sq(x+f*dx-r.x)+sq(z+f*dz-r.z)<sq(.94*r.r))return true
  }
  return false
 }
 rebuild(history:Float32Array[],time:number,hash=true){
  this.count=0
  for(const cell of this.cells)cell.length=0
  for(let frame=0;frame<history.length;frame++){
   const a=history[frame],t=time-a[0]
   if(t<=0||t>=memoryTime)continue
   if((a.length-1)%sourceStride!==0)throw Error('Malformed fleet wake source')
   const fade=clamp01(t/sourceDt)*clamp01((memoryTime-t)*2)
   const damping=Math.exp(-.34*t)*fade
   for(let i=1,owner=0;i<a.length;i+=sourceStride,owner++){
    const x=a[i],z=a[i+1],u=a[i+2],v=a[i+3]
    const U=Math.abs(a[i+4]),sign=Math.sign(a[i+4])
    // Nominal 18% of wet longitudinal resistance work is allocated
    // to gravity waves. It is part of that drag, never an extra force.
    if(U>.28){
     for(let branch=0;branch<2;branch++){
      const co=branch?cusp:1,si=branch?sine:0
      const {k,group,omega,relative}=ray(U,co)
      if(k>=36)continue
      const l=.14+.016*t,b=.155+.05*t
      const power=a[i+11]*clamp01((36-k)/12)*.18*(branch?.55:.45)*.5
      const amplitude=Math.sqrt(2*power/(rho*g*relative*b*Math.sqrt(Math.PI)))
      const norm=sourceDt*Math.sqrt(sq(group/l)+sq(U*si/b))/root2pi
      const A=amplitude*norm*damping*Math.exp(-.5*sq(.098*k))
      const foam=clamp01((k*amplitude-.12)*4)*norm*damping
      for(const s of diskSamples){
       const nx=sign*co*u-s*si*v,nz=sign*co*v+s*si*u
       const sx=x+.32*sign*u-s*arm*v,sz=z+.32*sign*v+s*arm*u
       const cx=sx+group*t*nx,cz=sz+group*t*nz
       if(this.blocked(sx,sz,cx,cz))continue
       this.add(owner,cx,cz,nx,nz,l,b,A,foam,k,-.5*omega*t,omega,0,0,hash)
      }
     }
    }
    for(const s of diskSamples){
     const slot=i+(s<0?5:6),thrust=a[slot]
     if(Math.abs(thrust)<.001)continue
     const depth=Math.max(0,a[slot+2]),advance=Math.abs(a[slot+4])
     const {shift,sigma}=jetPath(thrust,advance,t)
     const src=i+(s<0?12:14),sx=a[src],sz=a[src+1]
     const nx=-Math.sign(thrust)*u,nz=-Math.sign(thrust)*v
     const cx=sx+nx*shift,cz=sz+nz*shift
     if(this.blocked(sx,sz,cx,cz))continue
     const uc=jetCentre(thrust,advance,sigma)
     const l=Math.max(.072,.72*sourceDt*(advance+.5*uc))+.024*t
     // Integral over water of rho*u is the opposite of the applied
     // propeller impulse after support normalization, apart from the end tapers.
     const speed=fade*sourceDt*Math.abs(thrust)/(rho*retained*root2pi**3*sigma*sigma*l)
     const surface=2*speed*Math.exp(-.5*sq(depth/sigma))
     const depression=-.1*surface*uc/(2*g)
     const foam=.92*fade*Math.sqrt(Math.abs(thrust)/12)*Math.exp(-.86*t)
       *Math.exp(-.5*sq(Math.max(0,depth-.18*t)/(.075+sigma)))*sourceDt*(advance+.5*uc)/(root2pi*l)
     this.add(owner,cx,cz,nx,nz,l,sigma,depression,foam,0,0,0,depth,speed,hash)
    }
   }
  }
 }
 /** Eulerian increment at one hull patch. The pressure and waterline use
  * surface eta. Orbital velocity and pressure slope decay at hull depth. */
 sample(x:number,z:number,owner=-1,mode=both,depth=hullDepth,out=clearWater()){
  let eta=0,vertical=0,ux=0,uz=0,gx=0,gz=0,jetX=0,jetZ=0
  const cell=this.cells[key(Math.floor(x*binScale),Math.floor(z*binScale))]
  for(let j=0;j<cell.length;j++){
   const i=cell[j]
   if(this.src[i]===owner)continue
   const k=this.k[i]
   if(!(mode&(k?waveOnly:jetOnly)))continue
   const dx=x-this.x[i],dz=z-this.z[i]
   if(Math.abs(dx)>this.ex[i]||Math.abs(dz)>this.ez[i])continue
   const u=this.dx[i],v=this.dz[i],l=dx*u+dz*v,b=dz*u-dx*v
   const q=l*l*this.along[i]+b*b*this.across[i]
   if(q>12.25)continue
   const weight=Math.exp(-.5*q),A=this.amp[i]*weight
   if(!k){
    const d=this.depth[i],f=-.5*this.across[i]
    const jet=this.speed[i]*weight*(Math.exp(f*sq(depth-d))+Math.exp(f*sq(depth+d)))
    jetX+=jet*u;jetZ+=jet*v
    eta+=A
    continue
   }
   const phi=k*l+this.phase[i],c=A*Math.cos(phi),s=A*Math.sin(phi)
   const atten=Math.exp(-k*depth),omega=this.omega[i]*atten
   eta+=c;vertical+=omega*s
   ux+=omega*c*u;uz+=omega*c*v
   const along=-atten*(s*k+c*l*this.along[i]),cross=-atten*c*b*this.across[i]
   gx+=u*along-v*cross;gz+=v*along+u*cross
  }
  out.eta=eta;out.vertical=vertical;out.ux=ux;out.uz=uz
  out.gx=gx;out.gz=gz;out.jetX=jetX;out.jetZ=jetZ
  return out
 }
 /** Scatter to the world-aligned, nonuniform mesh. Quantization of the
  * two elementary functions is display-only, never used for hydro loads. */
 raster(p:Float32Array,m:number,h:Float32Array,f:Float32Array,jet?:{x:Float32Array;z:Float32Array},native?:PacketRaster){
  const speed=(i:number)=>this.speed[i]*(Math.exp(-.5*this.across[i]*sq(hullDepth-this.depth[i]))+Math.exp(-.5*this.across[i]*sq(hullDepth+this.depth[i])))
  if(native){
   const q=native.packets,middle=3*(m*m>>1),x0=p[middle],z0=-p[middle+1]
   for(let i=0,j=0;i<this.count;i++,j+=13){
    q[j]=this.x[i]-x0;q[j+1]=this.z[i]-z0;q[j+2]=this.dx[i];q[j+3]=this.dz[i]
    q[j+4]=this.ex[i];q[j+5]=this.ez[i];q[j+6]=this.along[i];q[j+7]=this.across[i]
    q[j+8]=this.amp[i];q[j+9]=this.foam[i];q[j+10]=this.k[i];q[j+11]=this.phase[i]
    q[j+12]=jet&&!this.k[i]?speed(i):0
   }
   native.draw(p,this.count,x0,z0,h,f,jet)
   return
  }
  function lower(x:number,z=false){
   let l=0,r=m
   while(l<r){
    const k=(l+r)>>1
    if((z?-p[3*k*m+1]:p[3*k])<x)l=k+1
    else r=k
   }
   return l
  }
  for(let k=0;k<this.count;k++){
   const x=this.x[k],z=this.z[k],u=this.dx[k],v=this.dz[k],ex=this.ex[k],ez=this.ez[k]
   const iw=this.along[k],ib=this.across[k],A=this.amp[k],B=this.foam[k]
   const frequency=this.k[k]*4096/Math.PI,phase=this.phase[k]*4096/Math.PI
   const disk=jet&&!frequency?jet:undefined
   const head=disk?speed(k):0
   const left=lower(x-ex),right=lower(x+ex),end=lower(z+ez,true)
   for(let j=lower(z-ez,true);j<end;j++){
    const dz=-p[3*m*j+1]-z
    for(let i=left;i<right;i++){
     const id=j*m+i,dx=p[id*3]-x,l=dx*u+dz*v,b=dz*u-dx*v
     const q=l*l*iw+b*b*ib
     if(q>12.25)continue
     const weight=expTable[(q*256+.5)|0]
     const c=frequency?cosTable[(Math.abs(frequency*l+phase)+.5)&8191]:1
     h[id]+=weight*A*c
     f[id]+=weight*B*Math.max(0,c)
     if(disk){disk.x[id]+=head*weight*u;disk.z[id]+=head*weight*v}
    }
   }
  }
 }
}
