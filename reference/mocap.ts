import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {type V,type Q,add,sub,scale,norm,rotate,qnorm,logQ,mul,conj,plus} from '../src/math/linear.ts'
import {estimateInitial,InertialFilter,inertialMap,type ImuNoise,type InertialReading,type InertialPacket} from '../src/sensors/inertial.ts'
export type Run={name:string;tag:string;offset:number;initialV:V;lever:V;samples:number;imu:number;files:Record<string,string>}
export type Calibration={sequence:string;offset:number;bg:V;ba:V;angularBefore:number;angularAfter:number;accelRms:V}
export type Protocol={retest:{extra:string;priorWindow:number;delaySearchMax:number;exclude:number};training:string;validation:string[];g:V;stride:number;fixedLatency:number;sigma:number;initialSigmas:number[];noise:ImuNoise}
const data=(dir:string,file:string)=>{
 const b=readFileSync(join(dir,file+'.f64'))
 return new Float64Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
}
const xyz=(a:Float64Array,i:number):V=>[a[i],a[i+1],a[i+2]]
function errors(e:number[]){
 if(e.some(z=>!(z>=0&&Number.isFinite(z)))||!e.length)throw Error('No valid samples')
 const n=e.length
 const y=e.slice().sort((a,b)=>a-b)
 return {n,mae:e.reduce((a,z)=>a+z,0)/n,rmse:Math.sqrt(e.reduce((a,z)=>a+z*z,0)/n),median:y[Math.floor(.5*n)],p95:y[Math.ceil(.95*n)-1],max:y[n-1]}
}
export function studyInertial(run:Run,c:Calibration,d:Protocol,clock:'capture'|'arrival'|'ideal'='capture'){
 const started=performance.now(),{name,lever,samples}=run
 const dir=join('.local','euroc',name,run.tag),imu=data(dir,'input'),truth=data(dir,'check')
 if(truth.length!==11*samples||imu.length!==7*run.imu)throw Error('Incomplete references')
 const attitude=(k:number)=>qnorm([...xyz(truth,k*11+7),truth[k*11+10]] as Q)
 const t=(k:number)=>truth[k*11],point=(k:number)=>xyz(truth,k*11+1),pos=(k:number)=>xyz(truth,k*11+4)
 const reading=(j:number):InertialReading=>({gyro:xyz(imu,j*7+1),accel:xyz(imu,j*7+4)})
 const input={p:pos(0),q:attitude(0),v:run.initialV,bg:c.bg,ba:c.ba}
 const state=estimateInitial(input,t(0),d.initialSigmas,reading(0))
 const g=d.g
 const filter=new InertialFilter(state,g,d.noise)
 const dt=clock==='ideal'?0:d.fixedLatency,sigma:V=[d.sigma,d.sigma,d.sigma]
 const angle:number[]=[],position:number[]=[],center:number[]=[],free:number[]=[],freeAngle:number[]=[],hold:number[]=[],cv:number[]=[],errorsPerSecond:number[]=[]
 const drift1:number[]=[],drift2:number[]=[]
 let j=0,last=0,pure=input,pureTime=t(0),samplesInBand=0,sum=0,lastBand=0
 for(let k=1;k<samples;k++){
  const time=t(k),incoming:InertialPacket[]=[]
  while(j+1<run.imu&&imu[(j+1)*7]<=time){
   const end=imu[(j+1)*7]
   pure=inertialMap(pure,reading(j),g,end-pureTime).next;pureTime=end
   j++;incoming.push({time:end,type:'imu',value:reading(j)})
  }
  while(last+d.stride<=k&&t(last+d.stride)+dt<=time){
   last+=d.stride
   incoming.push({type:'position',value:point(last),lever,time:clock==='arrival'?time:t(last),sigma})
  }
  const x=filter.step(time,incoming)
  if(k%d.stride===0)continue
  const raw=inertialMap(pure,reading(j),g,time-pureTime).next
  const reference=point(k)
  const err=norm(sub(add(x.p,rotate(x.q,lever)),reference))
  position.push(err)
  center.push(norm(sub(x.p,pos(k))))
  const angleError=(q:Q)=>norm(logQ(mul(conj(attitude(k)),q)))*180/Math.PI
  angle.push(angleError(x.q))
  free.push(norm(sub(add(raw.p,rotate(raw.q,lever)),reference)))
  freeAngle.push(angleError(raw.q))
  const v=last?scale(sub(point(last),point(last-d.stride)),1/(t(last)-t(last-d.stride))):run.initialV
  hold.push(norm(sub(point(last),reference)))
  cv.push(norm(sub(plus(point(last),v,time-t(last)),reference)))
  if(time-t(0)<=1)drift1.push(free.at(-1)!)
  if(time-t(0)<=2)drift2.push(free.at(-1)!)
  const band=Math.floor(time-t(0))
  if(band!==lastBand){
   errorsPerSecond.push(Math.sqrt(sum/samplesInBand))
   lastBand=band;sum=samplesInBand=0
  }
  sum+=err*err;samplesInBand++
 }
 if(samplesInBand)errorsPerSecond.push(Math.sqrt(sum/samplesInBand))
 return {name,clock,duration:t(samples-1)-t(0),updates:last/d.stride,accepted:filter.state.accepted,rejected:filter.state.rejected,stale:filter.stale,replays:filter.replays,
  marker:errors(position),body:errors(center),orientationDeg:errors(angle),constant:errors(cv),held:errors(hold),unassisted:errors(free),unassistedDegrees:errors(freeAngle),
  firstSecond:errors(drift1),firstTwo:errors(drift2),errorsPerSecond,bg:filter.state.bg,ba:filter.state.ba,ms:performance.now()-started}
}
export function loadInertial(){
 const {calibration,runs,study}:{calibration:Calibration;runs:Run[];study:{sequence:string;clock:{offset:number;fit:number;zero:number;excitation:number};fixed:Run;aligned:Run}[]}=JSON.parse(readFileSync('.local/euroc/prepared.json','utf8'))
 const settings:Protocol=JSON.parse(readFileSync('data/imu-protocol.json','utf8'))
 if(calibration.sequence!==settings.training)throw Error('Training sequence mismatch')
 return {calibration,runs,settings,study}
}
