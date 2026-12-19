import type {BodyFrame,Frame} from '../experiments/lab.ts'
import type {V} from '../math/linear.ts'
import {memoryTime,sourceDt} from './fleet-field.ts'

type FleetPose={ids:string[];data:Float64Array}
type WireFrame=Frame&{fleetPose?:FleetPose}
const stride=20
const archive=new WeakMap<Frame,FleetPose>()
// Recording 39 nested objects and 234 JS arrays on every tick is more
// expensive than the actual numbers. Decode just the frames being viewed.
const recent=new Map<Frame,Frame['bodies']>()
function bodies(this:Frame){
 const hit=recent.get(this)
 if(hit)return hit
 const {ids,data:d}=archive.get(this)!
 const all:Record<string,BodyFrame>={}
 for(let i=0,j=0;i<ids.length;i++,j+=stride){
  all[ids[i]]={p:[d[j],d[j+1],d[j+2]],q:[d[j+3],d[j+4],d[j+5],d[j+6]],
   v:[d[j+7],d[j+8],d[j+9]],w:[d[j+10],d[j+11],d[j+12]],
   L:[d[j+13],d[j+14],d[j+15]],a:[d[j+16],d[j+17],d[j+18]],mass:d[j+19]}
 }
 recent.set(this,all)
 if(recent.size>4)recent.delete(recent.keys().next().value!)
 return all
}
export function tracePosition(f:Frame,id:string):V|undefined{
 const pose=archive.get(f)
 if(!pose)return f.bodies[id]?.p
 const j=pose.ids.indexOf(id)*stride,d=pose.data
 return j<0?undefined:[d[j],d[j+1],d[j+2]]
}

/** Each source interval and each coastal window is immutable. Broadcast it
 * once, including across worker batches, then restore shared references
 * before the timeline sees an ordinary, randomly seekable frame. */
export class FleetChanges{
 private last=-Infinity
 private surf=-Infinity
 private ids?:string[]
 reset(){this.last=this.surf=-Infinity;this.ids=undefined}
 delta(f:Frame){
  if(!f.stern)return
  const newer=f.stern.filter(s=>s[0]>this.last)
  if(newer.length)this.last=newer[0][0]
  f.stern=newer
  const time=f.surf?.[0]?.time??(f.surf?0:undefined)
  if(time!==undefined){
   if(time===this.surf)f.surf=undefined
   else this.surf=time
  }
 }
 encode(f:WireFrame){
  this.delta(f)
  const ids=this.ids??=Object.keys(f.bodies)
  const data=new Float64Array(ids.length*stride)
  for(let i=0,j=0;i<ids.length;i++,j+=stride){
   const b=f.bodies[ids[i]]
   data.set(b.p,j);data.set(b.q,j+3);data.set(b.v,j+7);data.set(b.w,j+10)
   data.set(b.L,j+13);data.set(b.a,j+16);data[j+19]=b.mass
  }
  f.fleetPose={ids,data}
  f.bodies={}
  return data.buffer
 }
}
export function restoreFleet(previous:Frame|undefined,f:WireFrame){
 if(!f.stern)return
 if(f.fleetPose){
  archive.set(f,f.fleetPose)
  delete f.fleetPose
  Object.defineProperty(f,'bodies',{get:bodies,enumerable:true,configurable:true})
 }
 if(previous?.stern){
  f.stern=f.stern.length?[...f.stern,...previous.stern].slice(0,Math.round(memoryTime/sourceDt)):previous.stern
 }
 if(!f.surf)f.surf=previous?.surf??[]
}
