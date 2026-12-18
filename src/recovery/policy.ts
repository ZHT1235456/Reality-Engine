import {clamp} from '../math/linear.ts'
import {Sampled} from '../sensors/sample.ts'
import {site} from './spec.ts'
import {cappedSpeed,drives,pumpPoint,resistance,speedFor,type LiftStation,type DriveRequests} from './hydraulics.ts'

export type Recon={time:number;fore:number;inlet:number;tail:number}
export type Estimate={branch:number;seconds:number;needWh:number;availableWh:number;feasible:boolean;arrivalLevel:number}
/** A planning model, deliberately independent of the live plant. The
 * planner gets the surveyed quantities, charge gauge and service geometry. */
export function routeEstimate(r:Recon,now:number,charge:number,branch:number):Estimate{
 const distance=branch===1?site.nearX:site.farX
 const arrival=Math.max(32,distance/2.1+10)+7
 const dt=Math.max(0,now-r.time)+arrival,A=site.wet+site.fore
 const volume=site.base*dt+(r.inlet-site.base)*site.decay*(-Math.expm1(-dt/site.decay))
 const arrivalLevel=r.fore+volume/A
 let level=arrivalLevel,energy=0,t=0
 const k=resistance(branch),p=drives.portable
 while((level>site.unlock-.024||t<185)&&t<site.limit){
  const lift=r.tail-level+.035
  const n=cappedSpeed(p,1,lift,k,p.rated)
  const op=pumpPoint(p,n,lift,k)
  const inflow=site.base+(r.inlet-site.base)*Math.exp(-(t+dt)/site.decay)
  level+=(inflow-op.q)/A
  energy+=op.watts/.925/3600
  t++
 }
 const availableWh=site.packAh*site.nominal*Math.max(0,charge-.035)
 return {branch,seconds:arrival+t,needWh:energy,availableWh,arrivalLevel,
  feasible:t<site.limit&&energy*1.22<=availableWh&&arrivalLevel<site.crest}
}
export function chooseRoute(r:Recon,now:number,charge:number,override=0){
 const east=routeEstimate(r,now,charge,1),west=routeEstimate(r,now,charge,2)
 // Prefer the shorter deployment when it meets the operating reserve.
 const branch=override||(east.feasible?1:west.feasible?2:east.needWh<=west.needWh?1:2)
 return {branch,east,west}
}

export type Instruments={t:number;fore:number;well:number;incoming:number;grid:number;aux:number;hot:number;soc:number;rake:number;position:number;power:number}
export class StationMeters{
 stream:Sampled
 last?:Instruments
 constructor(seed:number){this.stream=new Sampled(5,seed+311,{delay:.16,sigma:1,resolution:0})}
 acquire(t:number,s:LiftStation){
  // One clock and one delay for the pressure gauges, flow meters and
  // control cabinet channels. Instrument errors are in their own units.
  const a=this.stream.sample(t,[s.fore*1500,s.well*1500,s.inlet*4000,s.main.flow*4000,s.aux.flow*4000,
   s.hot*6,s.pod.soc*1500,s.rakePower,s.rakeTravel*2000,s.aux.power])
  if(a&&a.time!==this.last?.t){
   const v=a.value
   this.last={t:a.time,fore:v[0]/1500,well:v[1]/1500,incoming:Math.max(0,v[2]/4000),grid:Math.max(0,v[3]/4000),
    aux:Math.max(0,v[4]/4000),hot:v[5]/6,soc:v[6]/1500,rake:v[7],position:v[8]/2000,power:v[9]}
  }
  return this.last
 }
}
export class Regulator{
 control:DriveRequests={aux:0,grid:0,clean:false}
 intake=true;permit=false;gridReady=false;separated=false;manualOff=false
 readySince=-1;soloSince=-1;proof=0;cleanStart=-1;cleanPosition=0
 jam=false;integral=0;last=-1;maxClean=0;cleanCycles=0
 targetQ=0;commandedClean=false;limited=false
 setCleaning(active:boolean,m:Instruments){
  if(active===this.control.clean)return
  if(active){
   this.cleanStart=m.t;this.cleanPosition=m.position;this.cleanCycles++
  }else this.maxClean=Math.max(this.maxClean,m.t-this.cleanStart)
  this.control.clean=active
 }
 update(m:Instruments,tail:number,reset:boolean){
  if(m.t<=this.last)return
  const dt=this.last>=0?m.t-this.last:.2
  this.last=m.t
  const drop=m.fore-m.well
  if(this.control.clean){
   if(m.t-this.cleanStart>1.6&&m.rake>295&&m.position-this.cleanPosition<.006){
    this.jam=true;this.setCleaning(false,m)
   }else if(m.t-this.cleanStart>=1&&(drop<.052||m.rake<8))this.setCleaning(false,m)
  }else if(!this.jam&&(this.commandedClean||drop>.122&&m.well>.16))this.setCleaning(true,m)
  this.commandedClean=false
  if(this.jam){this.permit=false;this.readySince=-1}
  else if(!this.gridReady){
   if(m.hot<site.hotLimit-.5&&m.fore<site.unlock-.005){
    if(this.readySince<0)this.readySince=m.t
    this.permit=m.t-this.readySince>1.4
    this.gridReady=this.permit&&reset
   }else{this.readySince=-1;this.permit=false}
  }
  if(this.gridReady&&m.fore>=site.trip-.004)this.gridReady=false
  if(m.well<site.min+.012)this.intake=false
  else if(m.well>site.min+.094)this.intake=true
  const lift=Math.max(0,tail-m.well)
  // Storage feedback + measured inflow feed-forward. Invert the fixed
  // pump characteristic and remove residual head error from measured flow.
  const error=site.fore*(m.fore-site.target)+site.wet*(m.well-site.target)
  const q=clamp(m.incoming+error/48,0,.090)
  this.targetQ=q
  const n=speedFor(drives.main,q,lift,405)
  if(n>.1&&n<.998&&this.intake&&this.gridReady)this.integral=clamp(this.integral+.095*(q-m.grid)*dt,-.044,.044)
  this.control.grid=this.gridReady&&this.intake?clamp(n+this.integral,0,1):0
  // Keep a reserve in the pod. Once the grid can finish the drawdown,
  // positively disconnect the auxiliary feeder and demonstrate stability.
  if(this.gridReady&&!this.separated&&m.grid>Math.max(.002,m.incoming+.003)&&(m.fore<.69||m.soc<.19)){
   this.separated=true;this.soloSince=m.t
  }
  this.limited=m.soc<.19&&this.gridReady
  this.control.aux=this.separated||this.manualOff||!this.intake?0:this.limited?.72:1
  const stable=this.gridReady&&this.separated&&m.power<4&&m.aux<.001&&m.grid>.001&&
   m.fore<=site.safe-.003&&m.well>site.min+.03&&m.well<site.safe&&
   Math.abs(m.grid-m.incoming)<.0024&&drop<.067&&!this.control.clean&&!this.jam
  this.proof=stable?this.proof+dt:0
 }
}
