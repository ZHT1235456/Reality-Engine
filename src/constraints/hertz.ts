import {clamp} from '../math/linear.ts'
export type ElasticPair={E:number;nu:number}
export function equivalentModulus(a:ElasticPair,b:ElasticPair){
 for(const s of [a,b])if(!(s.E>0&&s.nu>-1&&s.nu<.5))throw Error('Elastic parameters outside domain')
 return 1/((1-a.nu**2)/a.E+(1-b.nu**2)/b.E)
}
export type HertzResult={force:number;peakPressure:number;contactRadius:number;energy:number;dissipationRate:number}
/** Non-adhesive, frictionless normal contact. eta has units s/m. */
export function hertz(radius:number,modulus:number,indent:number,rate=0,eta=0):HertzResult{
 if(!(radius>0&&modulus>0&&eta>=0))throw Error('Invalid Hertz contact')
 if(indent<=0)return {force:0,peakPressure:0,contactRadius:0,energy:0,dissipationRate:0}
 const contactRadius=Math.sqrt(radius*indent),elastic=(4/3)*modulus*contactRadius*indent
 const force=elastic*Math.max(0,1+eta*rate)
 return {contactRadius,force,peakPressure:1.5*force/(Math.PI*contactRadius**2),energy:.4*elastic*indent,dissipationRate:(force-elastic)*rate}
}
export function pressure(result:HertzResult,r:number){
 return result.contactRadius===0?0:result.peakPressure*Math.sqrt(clamp(1-(r/result.contactRadius)**2,0,1))
}
/** Work-conjugate discrete gradient over a step with no other normal loads. */
export function hertzStep(r:number,E:number,indent:number,rate:number,eta:number,mass:number,h:number){
 if(indent<=0&&indent+rate*h<=0)return 0
 const U0=hertz(r,E,indent).energy
 const residual=(force:number)=>{
  const avg=rate-h*force/(2*mass),delta=h*avg
  const elastic=Math.abs(delta)>1e-12?(hertz(r,E,indent+delta).energy-U0)/delta:hertz(r,E,indent+.5*delta).force
  return force-elastic*Math.max(0,1+eta*avg)
 }
 let lo=0,hi=Math.max(1,-residual(0))
 for(let i=0;i<52;i++){
  const trial=(lo+hi)/2
  if(residual(trial)>0)hi=trial
  else lo=trial
 }
 return .5*(lo+hi)
}
