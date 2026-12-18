/** Time in ms, CPU and worker clocks are not subtracted across realms.
 * The first submitted frame defines an origin, not a zero-length sample. */
export type Sections={poseMs:number;gaugesMs:number;timelineMs:number;infoMs:number;plotMs:number;labelsMs:number}
export type Point={
 sections?:Sections
 id:number
 tick:number
 at:number
 mainMs:number
 renderMs:number
 calls:number
 triangles:number
}
export type FrameEntry=Point & {dt:number;steps:number;workerMs:number;batches:number;gpuMs:number|null}
export type Distribution={count:number;mean:number;min:number;median:number;p95:number;p99:number;max:number}
export type Batch={steps:number;workerMs:number;batches:number}
export function distribution(values:number[]):Distribution|null{
 if(!values.length)return null
 const s=values.toSorted((a,b)=>a-b)
 if(!s.every(x=>x>=0&&Number.isFinite(x)))throw new Error('无效性能读数')
 const at=(p:number)=>s[Math.ceil(p*s.length)-1]
 return {count:s.length,mean:s.reduce((a,b)=>a+b,0)/s.length,min:s[0],median:at(.5),p95:at(.95),p99:at(.99),max:s.at(-1)!}
}
export function summarize(rows:FrameEntry[],hz:number){
 if(!rows.length||!(hz>0&&Number.isFinite(hz)))throw new Error('没有完整帧间隔')
 const frame=distribution(rows.map(x=>x.dt))!
 const gpu=distribution(rows.flatMap(x=>x.gpuMs===null?[]:[x.gpuMs]))
 const main=distribution(rows.map(x=>x.mainMs))
 const render=distribution(rows.map(x=>x.renderMs))
 const calls=distribution(rows.map(x=>x.calls))
 const triangles=distribution(rows.map(x=>x.triangles))
 let steps=0,workerMs=0,batches=0,at=0,previous=rows[0].tick-rows[0].steps,priorID=-1
 for(const x of rows){
  if(!(Number.isSafeInteger(previous)&&previous>=0&&Number.isSafeInteger(x.steps)&&
   (x.steps>0?x.batches>0:x.batches===0&&x.workerMs===0)&&(x.gpuMs===null||x.gpuMs>0)&&
   x.dt>0&&Math.abs(x.at-at-x.dt)<1e-6&&Number.isSafeInteger(x.id)&&x.id>priorID&&Number.isSafeInteger(x.tick)&&
   x.tick>=previous&&x.tick-previous===x.steps&&x.workerMs>=0&&Number.isFinite(x.workerMs)&&x.batches>=0&&x.batches<=x.steps&&
   Number.isInteger(x.batches)&&x.renderMs<=x.mainMs))throw new Error('帧记录不连续')
  steps+=x.steps;workerMs+=x.workerMs;batches+=x.batches
  at=x.at;previous=x.tick;priorID=x.id
 }
 const seconds=at/1000
 return {seconds,fps:rows.length/seconds,rtf:steps/hz/seconds,steps,batches,workerMs,
  msPerStep:steps?workerMs/steps:null,startTick:previous-steps,endTick:previous,
  frame,gpu,main,render,calls,triangles}
}
export type Score=ReturnType<typeof summarize>
export function frameCSV(rows:FrameEntry[]){
 const columns:(keyof FrameEntry)[]=['id','tick','at','dt','steps','workerMs','batches','mainMs','renderMs','gpuMs','calls','triangles']
 const detailed=rows.some(x=>x.sections)
 const detail:(keyof Sections)[]=['poseMs','gaugesMs','timelineMs','infoMs','plotMs','labelsMs']
 const header='id,tick,end_ms,dt_ms,steps,worker_ms,batches,main_ms,render_ms,gpu_ms,calls,triangles'
 return [header+(detailed?',pose_ms,gauges_ms,timeline_ms,info_ms,plot_ms,labels_ms':''),...rows.map(x=>[...columns.map(k=>x[k]??''),...detailed?detail.map(k=>x.sections?.[k]??''):[]].join(','))].join('\r\n')+'\r\n'
}

/** Measures actual foreground draws. Skipped RAF callbacks contribute
 * to the next frame's elapsed wall time. GPU samples can arrive late or
 * never, and are associated with a render rather than a callback index. */
export class FrameRun{
 readonly hz:number
 readonly durationMs:number
 readonly warmupMs:number
 readonly started:number
 readonly generation:number
 readonly rows:FrameEntry[]=[]
 private frames=new Map<number,FrameEntry>()
 private first?:Point
 private prev?:Point
 private batch:Batch={steps:0,workerMs:0,batches:0}
 private missing=0
 constructor(hz:number,t0:number,generation:number,durationMs=4000,warmupMs=500){
  if(!([t0,hz,durationMs,warmupMs].every(Number.isFinite)&&hz>0&&durationMs>0&&warmupMs>=0))throw Error('测量区间无效')
  this.hz=hz;this.started=t0;this.generation=generation
  this.durationMs=durationMs;this.warmupMs=warmupMs
 }
 work(steps:number,workerMs:number){
  if(this.complete||!this.first)return
  this.batch.steps+=steps
  this.batch.workerMs+=workerMs
  this.batch.batches++
 }
 draw(p:Point){
  if(this.complete||p.at<this.started+this.warmupMs)return
  if(!this.first){this.first=this.prev=p;return}
  const prev=this.prev!
  if(p.tick-prev.tick!==this.batch.steps)throw Error('历史回放或跳转中断了连续测量')
  if(p.at<=prev.at||p.id<=prev.id)throw Error('帧时刻未单调递增')
  const x:FrameEntry={...p,...this.batch,dt:p.at-prev.at,at:p.at-this.first.at,gpuMs:null}
  this.rows.push(x)
  this.missing++
  this.frames.set(p.id,x)
  this.prev=p
  this.batch={steps:0,workerMs:0,batches:0}
 }
 gpu(sample:{generation:number;still:boolean;id:number;ms:number}){
  if(sample.generation!==this.generation||sample.still||!Number.isFinite(sample.ms)||sample.ms<=0)return
  const x=this.frames.get(sample.id)
  if(x&&x.gpuMs===null){x.gpuMs=sample.ms;this.missing--}
 }
 get pending(){return this.missing}
 get measured(){return this.rows.at(-1)?.at??0}
 get warmup(){return this.first?this.first.at-this.started:null}
 due(now:number){return !!this.first&&now-this.first.at>=this.durationMs}
 get complete(){return this.measured>=this.durationMs}
 get score(){return summarize(this.rows,this.hz)}
}
