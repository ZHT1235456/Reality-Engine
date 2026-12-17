import {clamp,type V} from '../math/linear.ts'
import {cellVoltage,designLimits,newCell,series,stored,type ElectricalState,type Load} from '../dynamics/series.ts'
import type {Drive,PropulsionBus} from '../dynamics/power.ts'
import {Sampled} from '../sensors/sample.ts'
import {HeatGrid} from './heat.ts'

export const packSize:V=[.138,.026,.042]
export const packMass=.331
export type PackOptions={
 soc:number;initial:number;ambient:number;cooling:number;limit:number
 /** zero-based cell index; modifiers apply only to this cell. */
 index:number;dcScale:number;capacity:number;resistance:number;tab:number;unbalance:number
 sensorBias:number;refine:number;thermalPeriod:number
}
export const nominalPack:PackOptions={soc:.85,initial:24,ambient:24,cooling:9,limit:52,index:1,dcScale:1,capacity:1,resistance:1,tab:.00075,unbalance:0,sensorBias:0,refine:1,thermalPeriod:.05}
const totalStored=(cells:ElectricalState[])=>cells.reduce((s,c)=>s+stored(c),0)
const tabWidth=packSize[2]/4
const interval=(lo:number,hi:number,a:number,b:number)=>Math.max(0,Math.min(b,hi)-Math.max(a,lo))

/** Anisotropic thermal stack. Delay the solve, never discard generated heat.
 * Cell means feed resistances; local probes, not the true maximum, derate the BMS.
 * All failure modifiers and heat transfer coefficients here are design inputs. */
export class ThermalPack implements PropulsionBus{
 readonly grid:HeatGrid;readonly options:PackOptions;readonly cells:ElectricalState[]
 private ids:Uint8Array;private weights:Float64Array;private probeWeights:Float64Array
 private taps:(()=>number)[][]=[[],[],[],[]]
 private joules=new Float64Array(4);private tabs=new Float64Array(4)
 private pending=0;private pendingFilm=0;private pendingAir=0
 sampledCharge:number[]
 readonly rates:Float64Array;readonly initialEnergy:number
 readonly probe:Sampled;private measured:number[];probeTime=0
 voltage:number;amps=0;time=0;work=0;heat=0;tabHeat=0;power=0;heatRate=0;tabRate=0
 minV:number;endV:number[];peak:number;peakIndex=0;probeMax:number
 gain=1;upper=0;cooling=0;derating=1;limited=false;tripped=false;limitTime=0
 constructor(input:Partial<PackOptions>={}){
  const o=this.options={...nominalPack,...input}
  if(Object.values(o).some(x=>!Number.isFinite(x))||!Number.isInteger(o.index)||o.index<0||o.index>3||
    !(Number.isInteger(o.refine)&&o.refine>=1&&o.refine<=5&&o.initial>=-50&&o.initial<=120&&o.limit>=0&&o.limit<=100&&o.thermalPeriod>=0&&o.thermalPeriod<=5))
   throw Error('Unsupported cell stack')
  const k=o.refine
  const dims:V=[12*k,8*k,4*k],size=packSize
  const id=(i:number)=>Math.floor((i%(dims[0]*dims[1]))/(dims[0]*2*k))
  const volumetric=packMass*1100/(size[0]*size[1]*size[2])
  const g=this.grid=new HeatGrid(size,dims,{volumetric,k:[25,.52,25],temperature:o.initial},(i,j)=>id(i)===id(j)?0:.0015)
  this.cells=Array.from({length:4},(_,j)=>j===o.index?
   newCell(clamp(o.soc-o.unbalance,0,1),o.capacity,o.resistance*o.dcScale,o.tab,o.initial):
   newCell(o.soc,1,o.dcScale,.00075,o.initial))
  this.sampledCharge=this.cells.map(c=>c.soc)
  this.endV=this.cells.map(c=>cellVoltage(c.soc))
  this.minV=Math.min(...this.endV);this.voltage=this.endV.reduce((a,b)=>a+b,0)
  this.initialEnergy=totalStored(this.cells)
  this.rates=new Float64Array(g.n)
  this.ids=new Uint8Array(g.n);this.weights=new Float64Array(g.n)
  this.probeWeights=new Float64Array(g.n)
  const sums=new Float64Array(4),caps=new Float64Array(4)
  for(let i=0;i<g.n;i++){
   const x=g.xyz[i*3],z=g.xyz[i*3+2],j=id(i)
   this.ids[i]=j
   // Conservative overlap with the two tab footprints at the -X edge.
   const w=interval(-size[0]/2,-size[0]/2+size[0]/12,x-.5*g.dx[0],x+.5*g.dx[0])
   const foot=interval(.5*tabWidth,1.5*tabWidth,Math.abs(z)-.5*g.dx[2],Math.abs(z)+.5*g.dx[2])
   sums[j]+=this.weights[i]=w*foot
   if(z>0&&(Math.floor(i/dims[0])%(2*k))===2*k-1)caps[j]+=this.probeWeights[i]=w*foot
  }
  for(let i=0;i<g.n;i++){this.weights[i]/=sums[this.ids[i]];this.probeWeights[i]/=caps[this.ids[i]]}
  // A sensor bonded to the +Y surface of each pouch must sample the
  // interface itself at every mesh spacing. In series with the thermal
  // contact, the half-cell drop is q_y * dy/(2*k_y), on the lower side.
  const half=.5*g.dx[1]/.52
  for(const {i,j,axis,G} of g.links)if(axis===1&&this.probeWeights[i]){
   const w=this.probeWeights[i],ratio=half*G/g.area[1]
   this.taps[this.ids[i]].push(()=>w*(g.t[i]-(g.t[i]-g.t[j])*ratio))
  }
  for(const f of g.faces)if(f.axis===1&&f.sign>0&&this.probeWeights[f.i]){
   this.taps[this.ids[f.i]].push(()=>this.probeWeights[f.i]*(g.t[f.i]-f.half*f.flux))
  }
  this.probe=new Sampled(5,109,{resolution:.1,delay:.2,bias:o.sensorBias})
  this.peak=o.initial
  // Sample-and-hold startup reference from an equilibrated pack before t=0.
  this.measured=Array(4).fill(o.initial)
  this.probe.sample(0,[...this.measured])
  this.probeMax=Math.round(10*(o.initial+o.sensorBias))*.1
  this.setBoundary(o.ambient,o.cooling)
 }
 get soc(){return this.cells.reduce((s,c)=>s+c.soc,0)/4}
 get weakest(){return Math.min(...this.cells.map(c=>c.soc))}
 get energy(){return totalStored(this.cells)}
 get unprocessed(){return this.heat-this.grid.generated}
 get residual(){return this.initialEnergy-this.energy-this.work-this.heat-this.grid.balance}
 private setBoundary(ambient:number,film:number){
  if(!(ambient>=-50&&ambient<=120&&film>=0&&film<=500))throw Error('Unsupported air boundary')
  this.grid.boundary(f=>({ambient,h:film*(f.axis===1&&f.sign>0?.35:1),emissivity:.76,resistance:.0009}))
 }
 private refresh(){
  const g=this.grid,mean=[0,0,0,0]
  this.peak=-Infinity;this.measured.fill(0)
  for(let i=0;i<g.n;i++){
   const j=this.ids[i],t=g.t[i]
   mean[j]+=t
   if(t>this.peak){this.peak=t;this.peakIndex=i}
  }
  for(let j=0;j<4;j++){
   this.cells[j].temperature=mean[j]*4/g.n
   this.measured[j]=this.taps[j].reduce((s,value)=>s+value(),0)
  }
 }
 private deposit(dt:number,air:number,film:number,bulk:Float64Array,tab:Float64Array){
  const {grid:g,rates}=this
  const P=new Float64Array(g.n)
  for(let i=0;i<g.n;i++){
   const j=this.ids[i]
   P[i]=(4*bulk[j]/g.n+this.weights[i]*tab[j])/dt
  }
  this.setBoundary(air,film)
  g.advance(dt,P)
  rates.set(P);this.refresh()
  this.joules.fill(0);this.tabs.fill(0)
  this.pending=this.pendingFilm=this.pendingAir=0
 }
 flush(){
  const t=this.pending
  if(t){this.deposit(t,this.pendingAir/t,this.pendingFilm/t,this.joules,this.tabs);this.sampledCharge=this.cells.map(c=>c.soc)}
 }
 advance(h:number,load:Load,ambient=this.options.ambient,film=this.options.cooling){
  if(!(h>0&&Number.isFinite(h)&&ambient>=-50&&ambient<=120&&film>=0&&film<=500))throw Error('Invalid thermal step')
  // Linear current reduction over the last 12 K, with a separate reset band.
  const tripped=this.probeMax>=60||this.tripped&&this.probeMax>=46
  const derating=tripped?0:clamp((60-this.probeMax)/12,0,1)
  const a=series(this.cells,h,load,{...designLimits,amps:this.options.limit*derating,charge:Math.min(designLimits.charge,this.options.limit)*derating})
  const bulk=this.joules.slice(),tabs=this.tabs.slice()
  let heat=0,terminals=0
  for(let j=0;j<4;j++){
   const s=a.steps[j],q=s.ohmic+s.polarization
   bulk[j]+=q;tabs[j]+=s.tab
   heat+=q+s.tab;terminals+=s.tab
  }
  const dt=this.pending+h,conv=this.pendingFilm+h*film,air=this.pendingAir+h*ambient
  if(dt+1e-11>=this.options.thermalPeriod)this.deposit(dt,air/dt,conv/dt,bulk,tabs)
  else{
   this.joules.set(bulk);this.tabs.set(tabs)
   this.pending=dt;this.pendingFilm=conv;this.pendingAir=air
  }
  this.tripped=tripped;this.derating=derating;this.cooling=film
  this.gain=a.gain;this.upper=a.upper;this.limited=a.limited
  if(this.limited)this.limitTime+=h
  this.amps=a.current;this.voltage=a.voltage;this.power=a.power
  this.time+=h;this.work+=h*a.power;this.heat+=heat;this.tabHeat+=terminals
  this.heatRate=heat/h;this.tabRate=terminals/h
  for(let j=0;j<4;j++){
   const s=a.steps[j]
   this.cells[j].soc=s.soc;this.cells[j].vp=s.vp;this.endV[j]=s.end
  }
  if(!this.pending)this.sampledCharge=this.cells.map(c=>c.soc)
  this.minV=Math.min(...this.endV)
  const sample=this.probe.sample(this.time,this.measured)
  if(sample){this.probeMax=Math.max(...sample.value);this.probeTime=sample.time}
  return a
 }
 allocate(h:number,drives:Drive[],hotel:number,ambient:number,speed:number,wash:number){
  // Reduced external flow estimate; no resolved slipstream or CFD here.
  const film=this.options.cooling+5*Math.sqrt(Math.hypot(speed,.55*wash))
  return this.advance(h,{type:'esc',drives,hotel},ambient,film)
 }
 values(){
  const g=this.grid,i=this.peakIndex
  const data:Record<string,number>={
   current:this.amps,voltage:this.voltage,power:this.power,terminalWh:this.work/3600,
   soc:this.soc*100,weakest:this.weakest*100,minV:this.minV,maxV:Math.max(...this.endV),
   peak:this.peak,meanT:g.temperature(),probeT:this.probeMax,delayT:this.time-this.probeTime,
   peakX:g.xyz[3*i]*1000,peakY:g.xyz[3*i+1]*1000,peakZ:g.xyz[3*i+2]*1000,peakCell:this.ids[i]+1,
   generated:this.heatRate,tabPower:this.tabRate,tabHeat:this.tabHeat,heat:this.heat,exported:g.exported,
   heatDelay:this.time-g.time,heatPending:this.unprocessed,storedHeat:g.energy()-g.energy0,
   electricalBalance:this.initialEnergy-this.energy-this.work-this.heat,balance:this.residual,
   limited:Number(this.limited),limitTime:this.limitTime,limit:this.upper,derate:this.derating*100,driveGain:this.gain*100,trip:Number(this.tripped),film:this.cooling
  }
  this.cells.forEach((c,j)=>{
   data['soc'+j]=100*c.soc;data['cellV'+j]=this.endV[j];data['cellT'+j]=c.temperature;data['polar'+j]=c.vp
  })
  return data
 }
}
