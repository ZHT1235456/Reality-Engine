import {type V,dot,sub,norm,zero,plus,scale,diag,madd,outer,mv,inverse,unit,fromTo,Y,X,Z,cross} from '../math/linear.ts'
import {type MassPart} from '../geometry/shapes.ts'
import {type Skin} from '../geometry/loft.ts'
import {type Cut,immersed,waterMoment,depthLimits} from './section.ts'

export type Hydrostatics=Pick<Cut,'area'|'volume'|'second'|'center'|'flotation'|'wetted'>
export function aggregate(cuts:Cut[]):Hydrostatics{
 let volume=0,area=0,center=zero(),flotation=zero(),second=diag(0),wetted=0
 for(const s of cuts){
  center=plus(center,s.center,s.volume);volume+=s.volume
  flotation=plus(flotation,s.flotation,s.area);area+=s.area
  wetted+=s.wetted
 }
 if(volume)center=scale(center,1/volume)
 if(area)flotation=scale(flotation,1/area)
 for(const s of cuts){
  const r=sub(s.flotation,flotation)
  second=madd(madd(second,s.second),outer(r,r),s.area)
 }
 return {volume,area,center,flotation,second,wetted}
}
export function hydrostatics(shells:Skin[],up:V,d:number){
 return aggregate(shells.map(s=>immersed(s,up,d)))
}
export function metacentric(s:Hydrostatics,normal:V,G:V,axis:V,freeMoment=0){
 if(s.volume<1e-12)return 0
 const e=unit(plus(axis,normal,-dot(axis,normal)),Z)
 return dot(sub(s.center,G),normal)+(waterMoment(s,e)-freeMoment)/s.volume
}
/** Unknowns are the waterline intercept D and slopes a,b. Local liquid is
 * y < D − ax − bz. The three residuals place the center of buoyancy below
 * the mass center while matching the volume. Analytic shape derivative
 * d(∫u dV)/dD = ∫u dA / |[a,1,b]| on the instantaneous waterplane. */
export function equilibrium(shells:Skin[],body:MassPart,rho:number){
 const target=body.mass/rho
 let lo=Infinity,hi=-Infinity
 for(const s of shells){
  const limits=depthLimits(s,Y)
  lo=Math.min(lo,limits.low);hi=Math.max(hi,limits.high)
 }
 const max=hydrostatics(shells,Y,hi+1e-6).volume
 if(!(target>0&&target<max))throw Error('Insufficient closed displacement for hydrostatic balance')
 let state:V=[lo+(hi-lo)*target/max,0,0]
 function evaluate(q:V){
  const [D,a,b]=q,N:V=[a,1,b],L=norm(N),up=scale(N,1/L),level=D/L
  const s=hydrostatics(shells,up,level)
  const d=sub(s.center,body.center)
  const e:V=[(s.volume-target)/target,d[0]-a*d[1],d[2]-b*d[1]]
  return {N,L,up,level,s,d,e}
 }
 for(let iter=0;iter<18;iter++){
  const {L,up,level,s,d,e}=evaluate(state)
  if(norm(e)<2e-11)return {up,level,attitude:fromTo(up,Y),s,iterations:iter,residual:norm(e),capacity:max,
   rollGM:metacentric(s,up,body.center,X),pitchGM:metacentric(s,up,body.center,Z)}
  if(!s.area||!s.volume)break
  const m=diag(0),df=sub(s.flotation,s.center)
  for(let col=0;col<3;col++){
   const u=col===0?zero():col===1?X:Z
   const dV=s.area*(col===0?1:-dot(s.flotation,u))/L
   const dB=scale(plus(scale(df,dV),mv(s.second,u),-1/L),1/s.volume)
   m[col]=dV/target
   m[3+col]=dB[0]-state[1]*dB[1]-(col===1?d[1]:0)
   m[6+col]=dB[2]-state[2]*dB[1]-(col===2?d[1]:0)
  }
  const step=mv(inverse(m),e)
  let a=1
  while(a>=1/256&&norm(evaluate(plus(state,step,-a)).e)>=norm(e))a*=.5
  state=plus(state,step,-a)
 }
 throw Error('No stable waterline found for initial load')
}
/** Differential stiffness for a small displacement at an arbitrary frame.
 * Rotation about unit e at the mass center induces vertical displacement
 * (n × e)·(x−G). */
export function tangentStiffness(s:Hydrostatics,n:V,G:V,e:V,rhoG:number){
 const y=cross(n,e)
 return rhoG*(dot(y,mv(s.second,y))+s.area*dot(y,sub(s.flotation,G))**2+s.volume*dot(sub(s.center,G),n)*dot(y,y))
}
