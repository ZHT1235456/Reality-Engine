import type {Frame} from './lab.ts'
import type {ContactEvent} from '../constraints/contact.ts'
export type Impact={frame:number;row:number;event:ContactEvent}
export class ImpactIndex{
 items:Impact[]=[];peak=-1
 private length=0
 private last?:Frame
 update(frames:Frame[]){
  // Replacement after a command may also replace the most recent frame.
  if(this.length&&this.last!==frames[this.length-1]){
   this.items.length=0;this.length=0;this.peak=-1
  }
  for(let frame=this.length;frame<frames.length;frame++){
   const f=frames[frame]
   for(let i=0;i<f.events.length;i++){
    const event=f.events[i]
    if(!event.impact)continue
    if(this.peak<0||this.items[this.peak].event.jn<event.jn)this.peak=this.items.length
    this.items.push({frame,row:i,event})
   }
  }
  this.length=frames.length;this.last=frames.at(-1)
 }
 /** Upper bound of the events whose containing frame has been reached. */
 reached(frame:number){
  let lo=0,hi=this.items.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(this.items[mid].frame<=frame)lo=mid+1
   else hi=mid
  }
  return lo
 }
}
