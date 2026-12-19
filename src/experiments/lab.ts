import {World} from '../dynamics/world.ts'
import type {Body} from '../dynamics/body.ts'
import {norm,type V,type Q} from '../math/linear.ts'
import type {AssemblyModel} from '../geometry/assembly.ts'
import type {TerrainSpec} from '../environment/terrain.ts'
import type {Grid,FieldFrame} from './fields.ts'
export type Values=Record<string,number>
export type Input={key:string;label:string;unit:string;initial:number;min:number;max:number;step:number;live?:boolean;choices?:string[];active?:(p:Values)=>boolean}
export const param=(key:string,label:string,unit:string,initial:number,min:number,max:number,step:number,live=false):Input=>({key,label,unit,initial,min,max,step,live})
export type Channel={key:string;label:string;unit:string;digits:number}
export const channel=(key:string,label:string,unit:string,digits=3):Channel=>({key,label,unit,digits})
export type Visual={id:string;label:string;color:number;style?:string;hidden?:boolean}
export type BodyFrame={p:V;q:Q;v:V;w:V;a:V;L:V;mass:number}
export type Ocean={spec:import('../hydro/sea.ts').SurfaceSpec;wave:import('../hydro/sea.ts').WaveSpec;cells:import('../models/hulls.ts').HullCell[];center:V}
export type Frame={surf?:import('../hydro/coast.ts').SurfFrame[];stern?:Float32Array[];grains?:Float32Array;tracks?:import('../environment/sand.ts').SandTile[];sensors?:import('../sensors/rig.ts').SensorBundle;wave?:Float32Array;wash?:Float32Array;depth?:Float32Array;field?:FieldFrame;time:number;tick:number;bodies:Record<string,BodyFrame>;values:Values;extra:Values;events:World['events']}
export type Rig={
 /** Record several native steps as one timeline tick without thinning
  * controller, force or contact evaluations. */
 cycles?:number;mission?:import('../missions/director.ts').Director
 site?:import('./trials.ts').Venue
 compute?:string
 /** Mapping from integrated shaft speeds to part angles in the frame. */
 shafts?:{hand:number;rpm:string;angle:string}[]
 engineering?:{design:import('../exchange/model.ts').Project;compiled:import('../exchange/physical.ts').Compiled;shift:V;static:boolean}
 sensors?:import('../sensors/rig.ts').MountedSensors
 /** Delegated inertial response for systems in reduced coordinates. */
 impulse?:{apply:(hit:AppliedImpulse)=>number;inverseMass:(frame:Frame,body:string,point:V,dir:V)=>number}
 grains?:()=>Float32Array
 tracks?:()=>import('../environment/sand.ts').SandTile[]
 terrain?:TerrainSpec;depth?:()=>Float32Array|undefined
 grid?:Grid;field?:()=>FieldFrame
 surf?:()=>import('../hydro/coast.ts').SurfFrame[];stern?:()=>Float32Array[];ocean?:Ocean;wave?:()=>Float32Array;wash?:()=>Float32Array
 frameOffset?:(body:string,extra:Values)=>V
 /** State from a coupled solver, keyed by matching geometry proxies. */
 bodyFrames?:()=>Record<string,BodyFrame>
 assemblies?:Record<string,AssemblyModel>
 motion?:(body:string,extra:Values)=>Record<string,{pivot:V;q:Q;offset?:V;visible?:boolean;stretch?:V;scaleAtPivot?:V}>
 substeps?:number|(()=>number)
 world:World;primary:Body;visuals:Visual[];before?:(dt:number)=>void;after?:(dt:number)=>void
 impulseWork?:(work:number)=>void
 read?:()=>Values;extra?:()=>Values;command?:(name:string,arg:number)=>void
}
export type Experiment={
 project?:import('../exchange/model.ts').Project
 id:string;rates?:number[];speed?:number;follow?:boolean;sensors?:boolean;minHz?:number;stage:number;name:string;description:string;category:string;duration:number;hz:number;platform?:string
 inputs:Input[];channels:Channel[];camera:(p:Values)=>{eye:V;look:V;span:number;followOffset?:V}
 setup:(p:Values,dt:number)=>Rig
 commands?:{id:string;name:string;arg:number}[]
}
export const gravity=param('g','重力加速度','m/s²',9.81,0,30,0.01,true)
export const restitution=param('e','恢复系数','',.8,0,1,.01)
export const kinematics=[channel('y','质心高度','m'),channel('speed','速率','m/s'),channel('kinetic','总动能','J'),channel('total','机械能','J')]
export function parameters(def:Experiment,overrides:Values={}){
 const p:Values={}
 for(const f of def.inputs){
  const val=overrides[f.key]??f.initial
  if(!Number.isFinite(val)||val<f.min||val>f.max||((f.choices||f.step===1&&f.min===0&&f.max===1)&&!Number.isInteger(val)))throw Error('Parameter '+f.key+' is out of range')
  p[f.key]=val
 }
 for(const k of Object.keys(overrides))if(!(k in p))throw Error('Unknown parameter '+k)
 return p
}
export type AppliedImpulse={body:string;point:V;vector:V}
export type Action={tick:number;id:string;arg:number;impulse?:AppliedImpulse}
export type Recipe={version:1;project?:import('../exchange/model.ts').Project;scene:string;hz:number;values:Values;tick:number;actions:Action[]}
export class Lab{
 def:Experiment;rig:Rig;p:Values;initial:Values;dt:number;actions:Action[]=[];impulseWork=0;appliedImpulse=0
 constructor(def:Experiment,params:Values={},hz=def.hz){
  if(!Number.isInteger(hz)||hz<1||hz>24000||(def.rates?!def.rates.includes(hz):hz<30))throw Error('Unsupported solver frequency')
  if(def.minHz&&hz<def.minHz)throw Error(def.name+' 的采样频率下限为 '+def.minHz+' Hz')
  if(def.commands?.some(c=>def.inputs.some(f=>f.live&&c.id===f.key)))throw Error('Command shadows live parameter in '+def.id)
  this.def=def;this.dt=1/hz;this.p=parameters(def,params);this.initial={...this.p};this.rig=def.setup(this.p,this.dt)
  this.rig.world.traceImpacts=true
 }
 get w(){return this.rig.world}
 step(){
  if(this.rig.mission?.ended)throw Error('任务结束后不可继续推进')
  if(this.p.g!==undefined)this.w.options.gravity=[0,-this.p.g,0]
  const r=this.rig,n=r.cycles??1,h=this.dt/n
  const history=n>1?[] as World['events']:undefined
  for(let i=0;i<n;i++){
   r.before?.(h)
   this.w.step(h,typeof r.substeps==='function'?r.substeps():r.substeps??1,i===n-1)
   r.after?.(h)
   if(history)for(const e of this.w.events)history.push(e)
  }
  if(history)this.w.events=history
 }
 read():Values{
  const d=this.w.diagnostics(),b=this.rig.primary
  return {x:b.p[0],y:b.p[1],z:b.p[2],speed:Math.hypot(...b.v),vy:b.v[1],kinetic:d.kinetic,potential:d.potential,total:d.total,appliedImpulse:this.appliedImpulse,appliedWork:this.impulseWork,contacts:this.w.events.length,...this.rig.read?.()}
 }
 frame():Frame{
  const bodies:Record<string,BodyFrame>={}
  for(const b of this.w.bodies)bodies[b.id]={p:[...b.p],q:[...b.q],v:[...b.v],w:[...b.w],L:[...b.L],a:[...b.a],mass:b.mass}
  if(this.rig.bodyFrames)Object.assign(bodies,this.rig.bodyFrames())
  return {surf:this.rig.surf?.(),stern:this.rig.stern?.(),tick:this.w.tick,time:this.w.time,bodies,sensors:this.rig.sensors?.read(),wave:this.rig.wave?.(),wash:this.rig.wash?.(),tracks:this.rig.tracks?.(),grains:this.rig.grains?.(),depth:this.rig.depth?.(),field:this.rig.field?.(),values:this.read(),events:this.w.events,extra:this.rig.extra?.()??{}}
 }
 /** Local point coordinates are relative to the center of mass. The impulse is in world axes. */
 push(hit:AppliedImpulse){
  if(this.rig.mission?.ended)throw Error('任务结束后不可施加载荷')
  const {body,point,vector}=hit,b=this.w.get(body)
  const delegated=this.rig.impulse
  if((!delegated&&(!b.invMass||this.rig.bodyFrames))||![point,vector].every(x=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite)))throw Error('Invalid rigid-body impulse')
  const j=norm(vector),before=b.energy()
  if(!Number.isFinite(j)||!Number.isFinite(j*norm(point)))throw Error('Impulse outside numeric range')
  const old=b.state()
  if(!delegated)b.impulse(vector,b.world(point))
  const work=delegated?delegated.apply(hit):b.energy()-before
  if(!Number.isFinite(work)){b.restore(old);throw Error('Impulse energy outside numeric range')}
  this.rig.impulseWork?.(work)
  this.impulseWork+=work;this.appliedImpulse+=j
  this.actions.push({tick:this.w.tick,id:'pointImpulse',arg:j,impulse:structuredClone(hit)})
 }
 apply(a:Omit<Action,'tick'>){
  if(a.id==='pointImpulse'&&a.impulse)this.push(a.impulse)
  else this.act(a.id,a.arg)
 }
 act(id:string,arg:number){
  if(this.rig.mission?.ended)throw Error('任务结束后不可操作')
  const f=this.def.inputs.find(f=>f.key===id&&f.live)
  if(f){if(!(Number.isFinite(arg)&&arg>=f.min&&arg<=f.max)||((f.choices||f.step===1&&f.min===0&&f.max===1)&&!Number.isInteger(arg)))throw Error('Out of range');this.p[id]=arg}
  else if(this.def.commands?.some(c=>c.id===id&&c.arg===arg))this.rig.command?.(id,arg)
  else throw Error('Unknown action '+id)
  this.actions.push({tick:this.w.tick,id,arg})
 }
 recipe():Recipe{return {version:1,scene:this.def.id,...(this.def.project?{project:this.def.project}:{}),hz:Math.round(1/this.dt),values:this.initial,tick:this.w.tick,actions:this.actions.slice()}}
 static restore(def:Experiment,r:Recipe,onFrame?:(f:Frame)=>void,onStep?:(tick:number)=>void){
  if(r.version!==1||def.id!==r.scene||!Number.isInteger(r.tick)||r.tick<0||r.tick>2e6||!Array.isArray(r.actions))throw Error('Invalid experiment archive')
  // Reject corrupt chronology before publishing any frames. Otherwise a
  // recovery checkpoint could accidentally retain an unexecuted command.
  if(r.actions.some((a,i)=>!a||!Number.isSafeInteger(a.tick)||a.tick<0||a.tick>r.tick||
   (i>0&&a.tick<r.actions[i-1].tick)||typeof a.id!=='string'||!Number.isFinite(a.arg)))throw Error('Action history does not match timeline')
  const l=new Lab(def,r.values,r.hz)
  let j=0
  for(let i=0;i<=r.tick;i++){
   while(j<r.actions.length&&r.actions[j].tick===i){
    l.apply(r.actions[j++])
   }
   onStep?.(i);onFrame?.(l.frame());if(i<r.tick)l.step()
  }
  if(j!==r.actions.length)throw Error('Action history does not match timeline')
  return l
 }
}
