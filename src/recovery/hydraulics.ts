import {clamp} from '../math/linear.ts'
import {site,type Incident} from './spec.ts'
import {Extractor} from './extractor.ts'

export const drives={
 portable:{shut:6.35,k:760,eff:.62,loss:85,spin:258,rotor:.0045,rated:3540},
 main:{shut:7.1,k:1020,eff:.69,loss:135,spin:296,rotor:.009,rated:4900}
}
export type Pump=typeof drives.main
/** Lumped pipe resistance in s²/m⁵, with one-way check valves. */
export const resistance=(branch:number)=>branch===1?610:225
export const flowAt=(p:Pump,n:number,lift:number,k:number)=>Math.sqrt(Math.max(0,(p.shut*n*n-lift)/(p.k+k)))
export const speedFor=(p:Pump,q:number,lift:number,k:number)=>q<=0?0:clamp(Math.sqrt(Math.max(0,lift+(p.k+k)*q*q)/p.shut),0,1)
export function pumpPoint(p:Pump,n:number,lift:number,k:number){
 const q=flowAt(p,n,lift,k),head=lift+k*q*q
 const hydraulic=q*998*9.81*head
 return {q,head,watts:hydraulic/p.eff+p.loss*n*n,hydraulic}
}
export function cappedSpeed(p:Pump,command:number,lift:number,k:number,budget:number){
 let lo=0,hi=clamp(command,0,1)
 if(budget<=0)return 0
 if(pumpPoint(p,hi,lift,k).watts<=budget)return hi
 for(let i=0;i<22;i++){
  const mid=(lo+hi)/2
  if(pumpPoint(p,mid,lift,k).watts>budget)hi=mid
  else lo=mid
 }
 return lo
}
export class RotatingPump{
 spec:Pump;n=0;angle=0;power=0;heat=24;hydraulic=0;flow=0;volume=0;electricWh=0;hydraulicWh=0
 constructor(spec:Pump){this.spec=spec}
 run(h:number,command:number,lift:number,k:number,budget:number){
  const a=this.spec,rating=Math.min(a.rated,budget),old=this.n
  const therm=clamp((96-this.heat)/16,0,1)
  const target=cappedSpeed(a,command*therm,lift,k,rating)
  // A speed-controlled drive with a slew limit and a non-regenerative
  // coast. Rotor kinetic energy also contributes during spin-down.
  const step=(to:number)=>old+clamp(to-old,-.34*h,.21*h)
  const speed=step(target)
  const rotational=.5*a.rotor*a.spin**2
  const cost=(n:number)=>pumpPoint(a,n,lift,k).watts+(n*n-old*old)*rotational/h
  this.n=speed
  if(speed>old&&cost(speed)>rating){
   let lo=old,hi=speed
   for(let i=0;i<18;i++){
    const mid=(lo+hi)/2
    if(cost(mid)>rating)hi=mid
    else lo=mid
   }
   this.n=lo
  }
  if(this.n<=old&&cost(this.n)>rating){
   // With power removed the shaft loses energy to the hydraulic load.
   let lo=0,hi=this.n
   for(let i=0;i<22;i++){
    const mid=(lo+hi)/2
    if(cost(mid)>rating)hi=mid
    else lo=mid
   }
   this.n=lo
  }
  const pt=pumpPoint(a,this.n,lift,k)
  this.power=Math.max(0,cost(this.n));this.flow=pt.q;this.hydraulic=pt.hydraulic
  this.angle=(this.angle+h*a.spin*(this.n+old)/2)%(2*Math.PI)
  this.heat+=h*((pt.watts-pt.hydraulic)*.32-13*(this.heat-site.ambient))/9500
  this.volume+=pt.q*h
  this.electricWh+=this.power*h/3600;this.hydraulicWh+=pt.hydraulic*h/3600
 }
}
export class PowerPod{
 ah:number;temperature=24;voltage=0;amps=0;wh=0;heatWh=0;coupling=0;startAh:number
 constructor(charge:number){this.startAh=this.ah=site.packAh*charge}
 get soc(){return this.ah/site.packAh}
 get emf(){return 47+8.4*this.soc}
 get R(){return .033+.018*(1-this.soc)}
 limit(h:number){
  if(!this.coupling||this.soc<=.035)return 0
  const i=Math.min(94*clamp((62-this.temperature)/10,0,1),(this.ah-.035*site.packAh)*3600/h)
  return (this.emf-i*this.R)*i*this.coupling
 }
 draw(h:number,watts:number){
  if(watts<0||watts>this.limit(h)+.02)throw Error('移动电源超出端口功率限制')
  const p=watts/Math.max(1e-9,this.coupling)
  this.amps=2*p/(this.emf+Math.sqrt(Math.max(0,this.emf**2-4*this.R*p)))
  const heat=this.amps*this.amps*this.R
  this.voltage=this.emf-this.R*this.amps
  this.temperature+=h*(heat-11*(this.temperature-site.ambient))/7500
  this.ah-=this.amps*h/3600;this.wh+=p*h/3600;this.heatWh+=heat*h/3600
 }
}
export type DriveRequests={aux:number;grid:number;clean:boolean}
export const none:DriveRequests={aux:0,grid:0,clean:false}
export class LiftStation{
 p:Incident;fore:number;well:number;store:number;pod:PowerPod
 inlet=0;link=0;inVolume=0;startVolume:number;overflow=0
 extractor?:Extractor
 faultHeat:number[];isolated=0;bus=false;branch=0;resetPermit=false;reset=false;unplugged=false
 main=new RotatingPump(drives.main);aux=new RotatingPump(drives.portable)
 debris=.016;cleared=0;intercepted=0;rakePower=0;rakeWh=0;rakeTravel=0
 peakFore=0;peakDrop=0;minWet=Infinity;maxResidual=0
 constructor(p:Incident){
  this.p=p;this.fore=p.initial;this.well=p.initial-.012
  this.inlet=.001*p.runoff
  this.store=(this.inlet-site.base)*site.decay
  this.startVolume=this.volume;this.peakFore=this.fore
  this.pod=new PowerPod(p.charge)
  if(p.rescue)this.extractor=new Extractor()
  this.faultHeat=[31,32,30];this.faultHeat[p.fault-1]=78
 }
 get volume(){return site.fore*this.fore+site.wet*this.well}
 get massError(){return this.volume-this.startVolume-this.inVolume+this.overflow+this.main.volume+this.aux.volume}
 get tail(){return site.tideDatum+this.p.tide}
 get blocked(){return 1-Math.exp(-this.debris/.93)}
 get hot(){return this.faultHeat[this.p.fault-1]}
 get isolatedCorrectly(){return this.isolated===this.p.fault}
 get gridAllowed(){return this.bus&&this.isolatedCorrectly&&this.hot<site.hotLimit&&this.fore<site.unlock}
 get portAllowed(){return this.bus&&this.isolatedCorrectly&&this.branch!==0&&!this.unplugged&&this.pod.coupling>0}
 advance(h:number,u:DriveRequests,gridReady:boolean){
  const excess=-this.store*Math.expm1(-h/site.decay)
  this.store-=excess
  this.inlet=site.base+this.store/site.decay
  const fresh=site.base*h+excess
  this.inVolume+=fresh
  // Separate heat sources from the thermistor. Isolation removes the
  // holding losses of the tripped drive. Cooling is then passive.
  for(let i=0;i<3;i++){
   const target=i+1===this.isolated?site.ambient:i+1===this.p.fault?86:30+2*i
   this.faultHeat[i]+=(target-this.faultHeat[i])*(-Math.expm1(-h/256))
  }
  const k=resistance(this.branch),lift=this.tail-this.well
  const gridOn=gridReady&&this.reset&&this.isolatedCorrectly&&this.fore<site.trip&&this.hot<site.hotLimit+3
  let power=this.portAllowed?this.pod.limit(h):0
  const raking=u.clean&&this.debris>.005&&(gridOn||power>=310)
  const repair=this.extractor
  const movable=this.p.rake||!!repair?.free
  const reverse=repair?.advance(h,this.fore-this.well,raking&&!movable,gridOn?Infinity:power)??0
  this.rakePower=raking&&movable?260:repair?repair.watts:raking?310:0
  this.rakeWh+=this.rakePower*h/3600
  const podRake=gridOn?0:this.rakePower
  power=Math.max(0,power-podRake)
  const wetClamp=clamp((this.well-site.min)/.085,0,1)
  this.aux.run(h,Math.min(u.aux,wetClamp),lift,k,power)
  this.main.run(h,Math.min(u.grid,wetClamp),lift,405,gridOn?drives.main.rated:0)
  this.pod.draw(h,this.aux.power+podRake)
  const head=this.fore-this.well
  const q=Math.sign(head)*Math.sqrt(Math.abs(head)/7.6)*Math.max(.018,1-this.blocked)
  const toEqual=Math.abs(head)/(1/site.fore+1/site.wet)
  const move=Math.sign(q)*Math.min(toEqual,Math.abs(q*h))
  this.link=move/h
  const catchMass=Math.max(0,move)*this.p.silt*.001*.84
  const remove=raking&&movable?Math.min(.046*h,this.debris):0
  this.rakeTravel+=raking&&movable?h*.13:-reverse
  this.debris+=catchMass-remove;this.cleared+=remove;this.intercepted+=catchMass
  this.fore+=(fresh-move)/site.fore
  this.well+=(move-h*(this.main.flow+this.aux.flow))/site.wet
  this.overflow+=Math.max(0,this.fore-site.crest)*site.fore
  this.fore=Math.min(site.crest,this.fore)
  this.peakFore=Math.max(this.peakFore,this.fore);this.minWet=Math.min(this.minWet,this.well)
  this.peakDrop=Math.max(this.peakDrop,this.fore-this.well)
  this.maxResidual=Math.max(this.maxResidual,Math.abs(this.massError))
  if(!Number.isFinite(this.maxResidual+this.hot+this.pod.soc)||this.well<0||this.fore<0)throw Error('泵站数值状态超界')
 }
}
