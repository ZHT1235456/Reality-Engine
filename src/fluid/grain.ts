import {type V,plus,sub,norm2,dot,scale} from '../math/linear.ts'

export type Air={density:number;viscosity:number;g:number;wind:V}
export type Grain={rho:number;diameter:number}
export type Flight={x:V;v:V}

/** Continuum drag on an isolated sphere, relative Reynolds number.
 * The low-Re expression is regular at zero speed. The constant branch
 * above Re = 1000 does not model the drag crisis. */
export function resistance(re:number){
 if(re<0)throw RangeError('负雷诺数')
 return Math.max(1+.15*re**.687,.44*re/24)
}
export function settling(d:Grain,a:Air){
 const b=18*a.viscosity/(d.rho*d.diameter*d.diameter)
 const r=a.density*d.diameter/a.viscosity
 const g=a.g*(1-a.density/d.rho)
 if(!(b>0&&g>=0&&r>0&&d.diameter>0))throw Error('颗粒或介质参数无效')
 let lo=0,hi=g/b
 for(let i=0;i<72;i++){
  const v=.5*(lo+hi)
  if(v*b*resistance(r*v)<g)lo=v;else hi=v
 }
 return .5*(lo+hi)
}
export function apparentGravity(d:Grain,a:Air){return a.g*(1-a.density/d.rho)}

/** Implicit midpoint. The direction of the relative velocity at the
 * midpoint is known exactly. Only its magnitude requires iteration.
 * All work/energy outputs are per unit particle mass. */
export function hop(p:Flight,d:Grain,a:Air,h:number){
 const g=apparentGravity(d,a),half=h*.5
 const W=sub(p.v,a.wind);W[1]-=half*g
 const speed=Math.sqrt(norm2(W))
 const r=a.density*d.diameter/a.viscosity
 const factor=a.density===0?0:half*18*a.viscosity/(d.rho*d.diameter*d.diameter)
 let u=speed/(1+factor)
 for(let i=0;i<12;i++){
  const re=u*r,k=.15*re**.687,c=.44*re/24,low=1+k>=c
  const beta=factor*(low?1+k:c)
  const residual=u*(1+beta)-speed
  if(Math.abs(residual)<=1e-14*(1+speed))break
  const tangent=1+beta+factor*(low?.687*k:c)
  u=Math.max(0,u-residual/tangent)
  if(i===11)throw Error('颗粒曳力隐式迭代未收敛')
 }
 const w=scale(W,speed>0?u/speed:0)
 const mid=plus(a.wind,w,1),x=plus(p.x,mid,h),v=plus(scale(mid,2),p.v,-1)
 const impulse=2*factor*resistance(u*r)
 const wind=-impulse*dot(a.wind,w),loss=impulse*norm2(w)
 return {x,v,wind,loss,re:u*r,drag:scale(w,-impulse)}
}
