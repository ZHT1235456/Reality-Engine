/** Closed-water conservation, wetting front, energy-limited spray and
 * controlled vessel-only incident forcing. Lengths m, time s, work J. */
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {SurfTile} from '../src/native/surf.ts'
import {ReefWater,surfInterval as dt} from '../src/hydro/coast.ts'
import {ReefGrid} from '../src/hydro/reef.ts'
import {FleetField,both} from '../src/hydro/fleet-field.ts'
import {calm,Incident} from '../src/hydro/sea.ts'
import {islands} from '../src/missions/passage.ts'

function still(){
 const tile=new SurfTile(48,.08,36),q=tile.state
 let initial=0,peak=0
 for(let i=0;i<48*36;i++){
  const b=.33*Math.sin(i%48*.47)*Math.cos(Math.floor(i/48)*.3)-.1
  q[5*i]=b;q[5*i+1]=Math.max(0,-b)
  initial+=q[5*i+1]*tile.dx**2
 }
 for(let i=0;i<180;i++){
  tile.advance(dt,true)
  peak=Math.max(peak,tile.maxSpeed)
 }
 const error=Math.abs(tile.volume-initial)
 assert.ok(error<1e-12&&peak<1e-11&&tile.minDepth>=0&&tile.work===0&&tile.released===0)
 return {peak,error,initial}
}

function dam(n:number){
 // Ritter self-similar release on an initially dry, flat, horizontal bed.
 const g=9.81,h0=.20,dx=6/n,c=Math.sqrt(g*h0)
 const tile=new SurfTile(n,dx,2),q=tile.state
 for(let i=0;i<2*n;i++)if(i%n<n/2)q[5*i+1]=h0
 const t=.65
 for(let i=0;i<65;i++)tile.advance(.01,true,0,false)
 let l1=0
 for(let i=0;i<n;i++){
  const s=((i+.5)*dx-3)/t
  const h=s< -c?h0:s>2*c?0:(2*c-s)**2/(9*g)
  l1+=Math.abs(q[5*i+1]-h)*dx/(3*h0)
 }
 const error=Math.abs(tile.volume-6*dx*h0)
 assert.ok(tile.minDepth>=0&&error<1e-12)
 return {n,dx,l1,error}
}

function surf(height:number,chop:number,fromBoat=false,resolution=.116){
 const r=islands(1)[0],grid=new ReefGrid(0,r,resolution)
 const w=new ReefWater(grid),s=w.tile
 const sea=new Incident({...calm,depth:6},{height,period:2.6,direction:.83,chop,windHeading:132*Math.PI/180})
 let error=0,cfl=0,peakPower=0,peakAir=0,peakHeight=0,emitted=0,peakSpeed=0,runup=0
 let peakLevel=0,maxFoam=0,firstWet=-1,steps=0
 const field=new FleetField([r]),history:Float32Array[]=[]
 for(let l=1;l<=360;l++){
  const t=(l-.5)*dt
  if(fromBoat){
   // Steady passage parallel to the open -Z edge. Carry signed disk
   // impulses and drag work across the boundary, without an incident sea.
   if(l%3===0){
    const x=r.x-7+1.65*(t-.05),z=grid.z0-.22
    history.unshift(new Float32Array([t-.05,x,z,1,0,1.65,9,9,.16,.16,1.65,1.65,22,x-.61,z-.258,x-.61,z+.258]))
    if(history.length>50)history.pop()
   }
   field.rebuild(history,t)
  }
  w.advance(dt,t,sea,fromBoat?field:undefined,both)
  const residual=Math.abs(s.volume+s.airborne-w.initial-s.influx)
  error=Math.max(error,residual)
  peakAir=Math.max(peakAir,s.drops)
  peakPower=Math.max(peakPower,s.power)
  peakSpeed=Math.max(peakSpeed,s.maxSpeed)
  emitted+=s.emitted;steps+=s.iterations
  cfl=Math.max(cfl,s.cfl)
  runup=Math.max(runup,s.runup)
  assert.equal(s.saturated,0)
  assert.ok(s.minDepth>=0&&s.launchEnergy<=.045*s.work+1e-12)
  for(let i=0;i<s.drops;i++){
   const p=8*i
   assert.ok(s.air[p+6]>0&&s.air[p+7]>0&&Number.isFinite(s.air[p+1]))
   peakHeight=Math.max(peakHeight,s.air[p+1])
  }
  for(const i of grid.active){
   const j=5*i
   if(s.state[j+1]<.001)continue
   const level=Math.abs(s.state[j]+s.state[j+1])
   peakLevel=Math.max(peakLevel,level)
   if(firstWet<0&&level>1e-5)firstWet=t
   maxFoam=Math.max(maxFoam,s.state[j+4])
  }
 }
 assert.ok(error<1e-8&&cfl<=.2900000001&&maxFoam<=1)
 if(fromBoat)assert.ok(peakLevel>1e-4&&firstWet>0)
 else if(height===0&&chop===0)assert.ok(peakPower===0&&emitted===0&&peakLevel<1e-12&&maxFoam===0)
 else assert.ok(emitted>0&&s.returned>0&&s.launchEnergy>0&&peakHeight>0&&maxFoam>0)
 return {height,chop,fromBoat,dx:grid.dx,steps,error,cfl,peakPower,peakAir,peakHeight,runup,peakLevel,firstWet,maxFoam,
  peakSpeed,emitted,work:s.work,launch:s.launchEnergy,released:s.released,returned:s.returned,airborne:s.airborne}
}
const balance=still(),release=[60,120,240,480,960].map(dam)
console.log(balance);console.table(release)
for(let i=1;i<release.length;i++)assert.ok(release[i].l1<release[i-1].l1)
const cases=[surf(0,0),surf(.065,.032),surf(.22,.05),surf(0,0,true)]
console.table(cases)
writeFileSync('reports/surf.json',JSON.stringify({balance,release,cases},null,2)+'\n')
