import {Lab,type Action,type Values} from '../src/experiments/lab.ts'
import {aerial} from '../src/experiments/aerial.ts'
import {dot,mv,inverse,type V} from '../src/math/linear.ts'

export type Case={label:string;id:string;params:Values;hz:number;seconds:number;actions:Action[]}
const loss=()=>({
 n:0,abs:0,sq:0,max:0,
 add(x:number){this.abs+=Math.abs(x);this.sq+=x*x;this.max=Math.max(this.max,Math.abs(x));this.n++},
 stats(){return {samples:this.n,mae:this.abs/this.n,rmse:Math.sqrt(this.sq/this.n),max:this.max}}
})
export function fly(job:Case){
 const {params,hz,seconds,actions}=job,l=new Lab(aerial,params,hz)
 let i=0,nees=0,inside=0,maxtilt=0,energy=0,maxCurrent=0,low=Infinity,steps=0,peakPower=0
 const pos=loss(),vel=loss(),att=loss(),tracking=loss(),log:Values[]=[]
 const start=performance.now()
 for(let k=0;k<=seconds*hz;k++){
  while(k===actions[i]?.tick)l.apply(actions[i++])
  const v=l.read()
  if(k>=hz){
   pos.add(v.estError)
   att.add(v.attError)
   vel.add(v.velError)
   tracking.add(v.error)
   const dp:V=[v.x-v.estX,v.y-v.estY,v.z-v.estZ]
   const r=dot(dp,mv(inverse([v.C00,v.C01,v.C02,v.C10,v.C11,v.C12,v.C20,v.C21,v.C22]),dp))
   nees+=r;inside+=+(r<=4);steps++
  }
  if(k%(hz/4)===0){
   const keys=['x','y','z','estX','estY','estZ','error','estError','attError','rmsCG','power','activeLinks','ekfRejected']
   log.push({t:k/hz,...Object.fromEntries(keys.map(key=>[key,v[key]]))})
  }
  low=Math.min(low,v.y);maxtilt=Math.max(maxtilt,v.tilt);maxCurrent=Math.max(maxCurrent,v.current)
  peakPower=Math.max(peakPower,v.power)
  if(k>0)energy+=v.power/hz
  if(k<seconds*hz)l.step()
 }
 if(i!==actions.length)throw Error('Missing action')
 const v=l.read()
 const out={label:job.label,ms:performance.now()-start,steps:hz*seconds,hz,seconds,
  position:pos.stats(),attitude:att.stats(),velocity:vel.stats(),tracking:tracking.stats(),nees:nees/steps,inside2:inside/steps,
  low,maxtilt,energy,maxCurrent,peakPower,endpoint:v.error,positionEnd:v.estError,impulse:v.impulse,active:v.activeLinks,
  rejected:v.ekfRejected,receivedGPS:v.fixes,receivedRanges:v.ranges,rewinds:v.rewinds,power:v.power,
  depthCoverage:v.depthCoverage,depthRMSE:v.depthRMSE,laserHits:v.laserHits,laserRMSE:v.laserRMSE,log}
 if(!Number.isFinite(out.nees+energy))throw Error('Diverged '+out.label)
 return out
}
