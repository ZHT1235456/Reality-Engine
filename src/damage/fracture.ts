import {clamp,dot,scale,add,plus,norm,unit,type V} from '../math/linear.ts'
/** Linear softening with an irreversible maximum separation. Units are Pa/m, Pa, J/m².
 * The same law can be used for a generalized spring [N/m, N, J] or hinge [Nm/rad, Nm, J]. */
export type Cohesive={k:number;peak:number;work:number}
export function separation(opening:number,maximum:number,law:Cohesive){
 const {k,peak,work}=law,init=peak/k,end=2*work/peak
 if(!(k>0&&peak>0&&end>init))throw Error('Cohesive work must exceed recoverable initiation energy')
 const history=Math.max(maximum,opening,0)
 const d=history<=init?0:history>=end?1:end*(history-init)/(history*(end-init))
 const traction=k*opening*(opening<0?1:1-d)
 const energy=.5*traction*opening
 const spent=work*clamp((history-init)/(end-init),0,1)
 return {history,traction,energy,d,spent,init,end,failed:history>=end,stiffness:(1-d)*k}
}
/** Same mixed-mode critical work, independent normal compression, weighted shear. */
export function cohesiveVector(delta:V,normal:V,history:number,law:Cohesive,shearRatio=1){
 if(!(shearRatio>0&&norm(normal)>0))throw Error('Invalid interface mode weights')
 const n=unit(normal),normalGap=dot(delta,n),tangent=plus(delta,n,-normalGap)
 const eq=Math.hypot(Math.max(0,normalGap),Math.sqrt(shearRatio)*norm(tangent))
 const result=separation(eq,history,law)
 const k=result.stiffness,kc=normalGap<0?law.k:k
 return {...result,traction:add(scale(n,kc*normalGap),scale(tangent,k*shearRatio)),energy:result.energy+.5*law.k*Math.min(0,normalGap)**2}
}
/** Uniaxial crack-band law: convert strain to opening and stress to force per unit area. */
export function crackBand(strain:number,history:number,E:number,tensile:number,Gc:number,length:number){
 if(!(length>0))throw Error('Invalid characteristic length')
 const r=separation(length*strain,length*history,{k:E/length,peak:tensile,work:Gc})
 return {...r,history:r.history/length,stress:r.traction,releasePerVolume:r.spent/length}
}
export function stressIntensity(stress:number,crack:number,geometry=1){
 if(!(crack>=0&&geometry>0))throw Error('Invalid LEFM geometry')
 return geometry*Math.max(0,stress)*Math.sqrt(Math.PI*crack)
}
/** Maximum tangential stress criterion (isotropic LEFM). Positive KII turns toward negative theta. */
export function crackDirection(ki:number,kii:number){
 const a=Math.max(0,ki)
 if(kii===0)return 0
 return 2*Math.atan((-2*kii)/(a+Math.hypot(a,Math.sqrt(8)*kii)))
}
export function fractureEnergy(kic:number,E:number,nu:number,planeStrain=true){
 if(!(kic>0&&E>0&&nu>-1&&nu<.5))throw Error('Invalid fracture parameters')
 return kic*kic*(planeStrain?1-nu*nu:1)/E
}
/** Integrate da/dN = C(ΔK)^m under constant amplitude with positive-opening stress and fixed shape factor. */
export function paris(crack:number,n:number,sMin:number,sMax:number,C:number,m:number,threshold:number,kic:number,geometry=1){
 if(!(crack>0&&n>=0&&sMax>=sMin&&C>=0&&m>0&&threshold>=0&&kic>0))throw Error('Invalid Paris parameters')
 const range=Math.max(0,sMax)-Math.max(0,sMin),D=geometry*range*Math.sqrt(Math.PI)
 const critical=sMax>0?(kic/(sMax*geometry))**2/Math.PI:Infinity
 const rate=C*D**m,exponent=1-m/2
 let a=crack,cycles=0
 if(crack<critical){
  if(D*Math.sqrt(crack)<=threshold||!rate)cycles=n
  else{
   const life=Math.abs(exponent)<1e-10?Math.log(critical/crack)/rate:(critical**exponent-crack**exponent)/(exponent*rate)
   cycles=Math.min(n,life)
   a=life<=n?critical:Math.abs(exponent)<1e-10?crack*Math.exp(rate*cycles):(crack**exponent+exponent*rate*cycles)**(1/exponent)
  }
 }
 return {a,cycles,failed:a>=critical,critical}
}
