import {diag,det,inverse,transpose,trace,madd,mm,times,mv,transform,conj,type M,type Q} from '../math/linear.ts'
import {isotropic} from './database.ts'
export type Elastic={E:number;nu:number}
export type Metal=Elastic&{yield:number;H:number}
export const contract=(a:M,b:M)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]+a[4]*b[4]+a[5]*b[5]+a[6]*b[6]+a[7]*b[7]+a[8]*b[8]
export const symmetric=(a:M)=>times(madd(a,transpose(a)),.5)
export const deviator=(a:M)=>madd(a,diag(trace(a)/3),-1)
export function mises(stress:M){const d=deviator(stress);return Math.sqrt(1.5*contract(d,d))}
export function linearStress(strain:M,law:Elastic){
 const {G,K}=isotropic(law.E,law.nu)
 return madd(times(deviator(strain),2*G),diag(K*trace(strain)))
}
export const mechanicalStrain=(strain:M,alpha:number,dT:number)=>madd(strain,diag(alpha*dT),-1)
/** Proper rotation from the right polar decomposition, F=R U, for positive Jacobian. */
export function polar(F:M){
 if(!(det(F)>1e-10))throw Error('Element inverted or singular')
 let R=F
 for(let i=0;i<32;i++){
  const it=transpose(inverse(R))
  const gamma=Math.pow(contract(it,it)/contract(R,R),.25)
  R=times(madd(times(R,gamma),it,1/gamma),.5)
  const d=madd(mm(transpose(R),R),diag(1),-1)
  if(contract(d,d)<1e-26)return R
 }
 throw Error('Polar decomposition did not converge')
}
export type HyperResult={P:M;energy:number;J:number}
/** Compressible log-J Neo-Hookean energy and first Piola stress, per reference volume. */
export function neoHookean(F:M,law:Elastic):HyperResult{
 const J=det(F)
 if(!(J>0))throw Error('Neo-Hookean J must be positive')
 const {G,K}=isotropic(law.E,law.nu),lambda=K-2*G/3,l=Math.log(J)
 return {J,energy:.5*G*(contract(F,F)-3)-G*l+.5*lambda*l*l,P:madd(times(F,G),transpose(inverse(F)),lambda*l-G)}
}
/** Compressible Mooney-Rivlin with isochoric invariants and a quadratic volume penalty. */
export function mooneyRivlin(F:M,c1:number,c2:number,bulk:number):HyperResult{
 const J=det(F)
 if(!(J>0&&c1>=0&&c2>=0&&bulk>0))throw Error('Invalid Mooney-Rivlin state')
 const C=mm(transpose(F),F),I1=trace(C),I2=.5*(I1**2-contract(C,C)),a=J**(-2/3),b=a*a
 const it=transpose(inverse(F)),A=madd(F,it,-I1/3),B=madd(madd(times(F,I1),mm(F,C),-1),it,-2*I2/3)
 const P=madd(madd(times(A,2*c1*a),B,2*c2*b),it,bulk*(J-1)*J)
 return {J,P,energy:c1*(I1*a-3)+c2*(I2*b-3)+.5*bulk*(J-1)**2}
}
export const cauchy=(F:M,P:M)=>times(mm(P,transpose(F)),1/det(F))
export type PlasticState={eps:M;p:number;heat:number}
export const virgin=():PlasticState=>({eps:diag(0),p:0,heat:0})
/** Small-strain associative J2 return. Inputs are never mutated during Newton trials. */
export function j2(strain:M,prior:PlasticState,law:Metal){
 if(!(law.yield>0&&law.H>=0))throw Error('Invalid yield surface')
 const {G}=isotropic(law.E,law.nu)
 const trial=linearStress(madd(strain,prior.eps,-1),law),q=mises(trial)
 const dp=Math.max(0,(q-law.yield-law.H*prior.p)/(3*G+law.H))
 const eps=dp?madd(prior.eps,deviator(trial),1.5*dp/q):prior.eps
 const p=prior.p+dp,heat=prior.heat+law.yield*dp
 const elastic=madd(strain,eps,-1),stress=linearStress(elastic,law)
 return {state:{eps,p,heat},stress,plasticIncrement:dp,energy:.5*(contract(stress,elastic)+law.H*p*p)}
}
export type UniaxialState={ep:number;p:number;heat:number}
export const unstressed=():UniaxialState=>({ep:0,p:0,heat:0})
export function uniaxial(strain:number,prior:UniaxialState,E:number,yieldStress:number,H:number){
 if(!(E>0&&yieldStress>0&&H>=0))throw Error('Invalid uniaxial material')
 const trial=E*(strain-prior.ep)
 const dp=Math.max(0,(Math.abs(trial)-yieldStress-H*prior.p)/(E+H))
 const ep=prior.ep+Math.sign(trial)*dp,p=prior.p+dp,stress=E*(strain-ep)
 return {stress,dp,tangent:dp?E*H/(E+H):E,energy:.5*(stress*stress/E+H*p*p),state:{ep,p,heat:prior.heat+yieldStress*dp}}
}
export type Ortho={E1:number;E2:number;E3:number;nu12:number;nu13:number;nu23:number;G12:number;G13:number;G23:number}
export function orthotropic(e:M,a:Ortho,axes:Q){
 const {E1,E2,E3,nu12,nu13,nu23,G12,G13,G23}=a
 const S:M=[1/E1,-nu12/E1,-nu13/E1,-nu12/E1,1/E2,-nu23/E2,-nu13/E1,-nu23/E2,1/E3]
 if(![E1,E2,E3,G12,G13,G23].every(v=>v>0)||S[0]*S[4]<=S[1]**2||det(S)<=0)throw Error('Orthotropic compliance is not positive definite')
 const t=transform(e,conj(axes)),[x,y,z]=mv(inverse(S),[t[0],t[4],t[8]])
 const xy=2*G12*t[1],xz=2*G13*t[2],yz=2*G23*t[5]
 return transform([x,xy,xz,xy,y,yz,xz,yz,z],axes)
}
/** Equilibrium spring in parallel with a Maxwell branch, exact for linear ramps in total strain. */
export function viscoelastic(e:number,old:{strain:number;branch:number},h:number,Einf:number,E1:number,tau:number){
 if(!(h>0&&Einf>=0&&E1>0&&tau>0))throw Error('Invalid Maxwell time scale')
 const k=-Math.expm1(-h/tau),rate=(e-old.strain)/h,steady=E1*tau*rate
 const branch=old.branch*(1-k)+steady*k
 const heat=(steady**2*h+2*steady*(old.branch-steady)*tau*k+(old.branch-steady)**2*tau*k*(2-k)/2)/(E1*tau)
 return {stress:Einf*e+branch,state:{strain:e,branch},energy:.5*(Einf*e*e+branch*branch/E1),heat}
}
