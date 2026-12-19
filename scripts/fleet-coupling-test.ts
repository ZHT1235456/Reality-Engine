import {Coast} from '../src/hydro/coast.ts'
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {World} from '../src/dynamics/world.ts'
import {box} from '../src/geometry/shapes.ts'
import {X,Y,Z,dot,rotate,clamp} from '../src/math/linear.ts'
import {FleetField,jetCentre,jetPath,ray,sourceDt,waveOnly,jetOnly,both} from '../src/hydro/fleet-field.ts'
import {FleetLoads} from '../src/hydro/fleet-loads.ts'
import {calm,Incident,still} from '../src/hydro/sea.ts'
import {catamaran} from '../src/models/vessel.ts'
import {equilibrium} from '../src/hydro/statics.ts'

const sea=new Incident({...calm,depth:6},still)
const hull=catamaran(0,0,undefined,true,true)
const {center,mass,inertia}=hull.model.props
const y=center[1]-equilibrium(hull.cells.map(c=>c.outer),hull.model.props,sea.surface.rho).level
const deg=180/Math.PI,steps=120
// No lift, resistance or propulsion from an exposed surface, even if
// its dry bed lies above every patch and both disks.
{
 const w=new World({gravity:[0,-9.81,0],ccd:false})
 const b=w.add({id:'dry',mass,inertia,p:[0,y,0],shape:box(1.46,.48,.76),v:[1.35,0,0]})
 const shore=new Coast([],sea)
 shore.sample=()=>({weight:1,eta:.18,ux:0,uz:0,depth:0})
 const flow=new FleetLoads(1,sea,y,center,both,[],shore)
 flow.begin(0);flow.apply(0,b,0,1/120,50,4)
 assert.equal(Math.hypot(...b.force,...b.torque),0)
}
// Same hull properties, same initial speed, same shaft forces. No position
// servo to conceal the velocity and attitude changes in the following hull.
function pair(mode:number,offset:number,gap=2.5,reverse=false,dt=1/steps){
 const w=new World({gravity:[0,-9.81,0],ccd:false})
 const speed=1.35
 const bodies=[0,1].map(i=>w.add({id:'vessel'+i,mass,inertia,p:[(1-i)*gap,y,i*offset],shape:box(1.46,.48,.76),v:[speed,0,0]}))
 const flow=new FleetLoads(2,sea,y,center,mode)
 const result=[]
 let own=0,contacts=0
 for(let i=0;i<Math.round(8/dt);i++){
  flow.begin(w.time)
  for(const j of reverse?[1,0]:[0,1])flow.apply(j,bodies[j],w.time,dt,5*speed**2,0)
  w.step(dt)
  flow.end(w.time,dt)
  own=Math.max(own,flow.loads[0].df)
  contacts+=w.stats.contacts
  if((i+1)%Math.round(1/(30*dt)))continue
  const b=bodies[1],nose=rotate(b.q,X),wake=flow.loads[1]
  const up=rotate(b.q,Y),side=rotate(b.q,Z)
  result.push({time:w.time,x:b.p[0],z:b.p[2],heave:b.p[1]-y,
    speed:dot(b.v,nose),roll:deg*Math.atan2(-side[1],up[1]),pitch:deg*Math.asin(clamp(nose[1],-1,1)),
    yaw:deg*Math.atan2(-nose[2],nose[0]),waterline:wake.eta,jet:wake.jet,force:wake.df,
    rollMoment:wake.roll,pitchMoment:wake.pitch,yawMoment:wake.yaw})
 }
 assert.equal(contacts,0)
 return {own,result}
}
const trials:(Record<string,number|null>&{firstLoad:number|null})[]=[]
const lines=['mode,offset_m,gap_m,t_s,x_m,z_m,heave_m,speed_mps,roll_deg,pitch_deg,yaw_deg,waterlineRMS_m,jetRMS_mps,force_N,rollMoment_Nm,pitchMoment_Nm,yawMoment_Nm']
const peak=(a:number[])=>Math.max(...a.map(Math.abs))
function test(offset:number,gap:number){
 const baseline=pair(0,offset,gap)
 for(const mode of [0,waveOnly,jetOnly,both]){
  const trial=mode?pair(mode,offset,gap):baseline
  const {own,result:r}=trial
  const change=(key:keyof typeof r[number])=>peak(r.map((v,i)=>v[key]-baseline.result[i][key]))
  const onset=r.find(v=>v.force>.01)?.time??null
  const row={offset,gap,mode,own,firstLoad:onset,heave:change('heave'),speed:change('speed'),
   roll:change('roll'),pitch:change('pitch'),yaw:change('yaw'),jet:change('jet'),
   force:change('force'),rollMoment:change('rollMoment'),pitchMoment:change('pitchMoment')}
  trials.push(row)
  for(const f of r)lines.push([mode,offset,gap,...Object.values(f)].join(','))
  assert.ok(own<1e-9,'No own load or noncausal load on upstream boat')
  if(mode===0)assert.equal(row.force,0)
  if(mode===waveOnly)assert.equal(row.jet,0)
  if(mode===both&&gap===2.5){
   assert.ok(onset!==null&&onset>.1&&row.pitch>.03&&row.speed>.003&&row.jet>.001)
   if(offset===0)assert.ok(row.roll<.01)
   else assert.ok(row.roll>.03&&row.yaw>.005&&row.rollMoment>.01)
  }
 }
}
test(0,2.5);test(.32,2.5);test(0,3.5)
const order=pair(both,.32)
assert.deepEqual(order,pair(both,.32,2.5,true))
const fine=pair(both,.32,2.5,false,1/240)
const convergence={speed:peak(fine.result.map((f,i)=>f.speed-order.result[i].speed)),
 pitch:peak(fine.result.map((f,i)=>f.pitch-order.result[i].pitch)),
 roll:peak(fine.result.map((f,i)=>f.roll-order.result[i].roll))}
assert.ok(convergence.speed<.005&&convergence.pitch<.02&&convergence.roll<.02)
assert.ok(trials.find(v=>v.mode===both&&v.gap===3.5)!.firstLoad!>trials.find(v=>v.mode===both&&v.gap===2.5)!.firstLoad!)

// Direct numerical momentum integration of a released Gaussian, including
// the image at the water surface. No member sees its own impulse.
const field=new FleetField()
const T=7,U=1.35,time=.5
const release=new Float32Array([0,0,0,1,0,U,T,0,.16,.16,U,U,0,0,0,0,0])
field.rebuild([release],time)
const {sigma,shift}=jetPath(T,U,time)
const uc=jetCentre(T,U,sigma)
assert.ok(Math.abs(T-Math.PI*998.2*sigma*sigma*uc*(2*U+uc))<1e-12)
const dx=.013
let impulse=0
for(let x=-.65;x<.65;x+=dx)for(let z=-.6;z<.6;z+=dx)for(let y=.5*dx;y<.8;y+=dx){
 const q=field.sample(x-shift,z,-1,jetOnly,y)
 impulse+=998.2*dx**3*q.jetX
}
const momentumError=Math.abs(impulse+T*sourceDt)/(T*sourceDt)
assert.ok(momentumError<.0001)
assert.equal(field.sample(-shift,0,0,both,.16).jetX,0)
field.rebuild([release],-.1)
assert.equal(field.count,0)
const co=Math.sqrt(2/3),rayData=ray(U,co)
const angle=Math.atan2(rayData.group/Math.sqrt(3),U-rayData.group*co)
assert.ok(Math.abs(angle-Math.asin(1/3))<1e-12)
// Geometry, rate, Ct and published comparison are from Tables 1–3,
// JMSE 8(12), 1025. Compare only the zero-advance
// efflux scale. This is not a measured two-vessel trajectory.
const prop=0.076,ct=.4,n=1000/60
const force=ct*998.2*n**2*prop**4
const efflux=jetCentre(force,0,jetPath(force,0,0).sigma)
const reference={source:'https://www.mdpi.com/2077-1312/8/12/1025',prop,ct,n,force,efflux,
 publishedCFD:1.34,publishedMomentum:1.27,deviationFromCFD:efflux/1.34-1,relativeToMomentum:efflux/1.27-1}
assert.ok(Math.abs(reference.relativeToMomentum)<.01)
// Check pressure gradient orientation off-axis on a moving wave packet,
// including derivatives of the envelope. Also check the mirror case for
// a reversing propeller and line-of-sight occlusion by a reef.
const reverse=release.slice()
reverse[6]=-T
field.rebuild([reverse],time)
const astern=field.sample(shift,0,-1,jetOnly,.16).jetX
assert.ok(astern>0)
const shadow=new FleetField([{x:-.5*shift,z:0,r:.12*shift}])
shadow.rebuild([release],time)
assert.equal(shadow.sample(-shift,0,-1,jetOnly,.16).jetX,0)
const gravity=release.slice()
gravity[6]=0
gravity[12]=16
field.rebuild([gravity],time)
const elevation=(x:number,z:number)=>field.sample(x,z,-1,waveOnly,0).eta
const step=1e-6
let gradientError=0
for(const [x,z] of [[.57,.13],[.69,.28],[.72,-.19]]){
 const {gx,gz}=field.sample(x,z,-1,waveOnly,0)
 const dx=(elevation(x+step,z)-elevation(x-step,z))/(2*step)
 const dz=(elevation(x,z+step)-elevation(x,z-step))/(2*step)
 assert.ok(Math.hypot(dx,dz)>.001)
 gradientError=Math.max(gradientError,Math.abs(gx-dx),Math.abs(gz-dz))
}
assert.ok(gradientError<1e-8)
const metrics={gradientError,astern,occlusion:true,reference,trials,convergence,momentumError,angle:angle*deg,orderIndependent:true}
console.table(trials.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v===null?'—':+v.toFixed(5)]))))
console.log({convergence,momentumError})
writeFileSync('reports/fleet-coupling.json',JSON.stringify(metrics,null,2)+'\n')
writeFileSync('reports/fleet-coupling.csv',lines.join('\n')+'\n')
