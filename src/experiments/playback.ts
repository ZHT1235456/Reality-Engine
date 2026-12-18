/** Paces complete fixed steps against a monotonic wall clock. Both RAF and
 * the worker completion use the same origin. No interpolation is allowed
 * to enter the simulation or its recording. */
export class Playback{
 private last=0
 private render=0
 private pending=0
 private cost?:number
 start(now:number){
  this.pending=0
  this.last=this.render=now
 }
 reset(){this.cost=undefined;this.start(0)}
 observe(count:number,ms:number){
  if(count<=0||!Number.isFinite(ms)||ms<0)return
  const next=Math.max(.02,ms/count)
  this.cost=this.cost===undefined?next:.7*this.cost+.3*next
 }
 /** Target at most 25 ms in a single request. Start small until the
  * first measurement, so seeking on a dense mesh remains interruptible. */
 get batch(){return this.cost===undefined?1:Math.max(1,Math.min(96,Math.floor(25/this.cost)))}
 get credit(){return this.pending}
 poll(now:number,frame:boolean,dt:number,speed:number,available:number){
  if(now<this.last)return 0
  if(frame)this.render=now
  else if(now-this.render>=100)return 0
  const elapsed=Math.min(.1,(now-this.last)*.001)
  this.last=now
  this.pending=Math.min(Math.max(.25,2*dt,.1*speed),this.pending+elapsed*speed)
  if(available<=0)return 0
  const count=Math.min(available,this.batch,Math.floor(this.pending/dt+1e-10))
  this.pending=Math.max(0,this.pending-count*dt)
  return count
 }
}
