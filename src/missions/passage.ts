import type {Body} from '../dynamics/body.ts'
import {clamp,type V} from '../math/linear.ts'

export type Reef={x:number;z:number;r:number}
export function islands(chart:number):Reef[]{
 if(!chart)return []
 const side=chart===2?-1:1
 return [[29,1.7,2.65],[29,-14.5,1.85],[30,11,3.8],
  [77,-2.1,3],[78,14.6,1.6],[76,-12,3.5],
  [125,.9,2.1],[125,-15,2.2],[126,10,3]].map(([x,z,r])=>({x:x+9+12*Math.floor(x/48),z:z*side,r}))
}

// A range-limited, downward looking idealized detector. Only these observations
// reach the surface planner. No chart or future contact events are given to it.
export function scan(scout:Body,terrain:Reef[]){
 const [x,y,z]=scout.p
 const range=Math.min(22,11.5*y)
 return terrain.filter(a=>y>1&&Math.hypot(a.x-x,a.z-z)<=range).map(({x,z,r})=>({x,z,r}))
}

export type Passage={x:number;shift:number;spacing:number;blocked:boolean}
const smooth=(t:number)=>{t=clamp(t,0,1);return t*t*(3-2*t)}
export function blend(x:number,c:number){return smooth((22-Math.abs(x-c))/16)}

// Search both sides and the channels between neighbouring echoes. Score
// displacement and lost spacing. Inflate each measured outline by the boat
// radius plus steering reserve. Sample the swept formation, not just its centre.
export function solvePassage(group:Reef[],normal:number):Passage{
 const x=group.reduce((s,r)=>s+r.x,0)/group.length
 let best=Infinity,shift=0,spacing=normal
 for(const width of [normal,1.55,1.35]){
  const half=width*2.5
  for(let k=-44;k<=44;k++){
   const offset=k*.25,cost=Math.abs(offset)+4*(normal-width)
   if(cost>=best||Math.abs(offset)+half>12)continue
   let valid=true
   for(const a of group){
    for(let dx=-6;dx<=6;dx+=.5){
     const t=blend(a.x+dx,x)
     const edge=Math.max(0,Math.abs(a.z-offset*t)-2.5*(normal+(width-normal)*t))
     if(dx*dx+edge*edge<(a.r+1.55)**2){valid=false;break}
    }
    if(!valid)break
   }
   if(valid){best=cost;shift=offset;spacing=width}
  }
 }
 return {x,shift,spacing,blocked:!Number.isFinite(best)}
}
export class PassagePlanner{
 known:Reef[]=[]
 passages:Passage[]=[]
 last=-1
 spacing=0
 observe(scouts:Body[],terrain:Reef[],time:number,spacing:number){
  if(time-this.last<.2-1e-8)return
  this.last=time
  const count=this.known.length
  for(const s of scouts)for(const a of scan(s,terrain)){
   if(!this.known.some(b=>b.x===a.x&&b.z===a.z))this.known.push(a)
  }
  if(this.known.length===count&&spacing===this.spacing)return
  this.spacing=spacing
  const groups:Reef[][]=[]
  for(const a of this.known.slice().sort((a,b)=>a.x-b.x)){
   const group=groups.at(-1)
   if(group&&a.x-group[0].x<12)group.push(a)
   else groups.push([a])
  }
  this.passages=groups.map(g=>solvePassage(g,spacing))
 }
 at(x:number){
  return this.passages.find(g=>Math.abs(g.x-x)<22)
 }
 lateral(x:number,col:number,spacing:number){
  const g=this.at(x)
  return col*spacing+(g?blend(x,g.x)*(g.shift+col*(g.spacing-spacing)):0)
 }
}

// Predicted closest approach for each pair, evaluated symmetrically. The
// correction changes heading/speed commands and does not move the bodies.
export function separate(boats:Body[],known:Reef[],offsets:V[]){
 for(const d of offsets){d[0]=0;d[2]=0}
 let risks=0
 for(const [i,b] of boats.entries()){
  for(let j=0;j<i;j++){
   const other=boats[j],x=b.p[0]-other.p[0],z=b.p[2]-other.p[2]
   if(x*x+z*z>16)continue
   const vx=b.v[0]-other.v[0],vz=b.v[2]-other.v[2]
   const t=clamp(-(x*vx+z*vz)/(vx*vx+vz*vz+.001),0,1.15)
   const r=Math.hypot((x+t*vx)/1.92,(z+t*vz)/1.42)
   if(r>=1)continue
   risks++
   const k=(1-r)*.82/Math.max(.1,Math.hypot(x,z))
   offsets[i][0]+=x*k;offsets[j][0]-=x*k
   offsets[i][2]+=z*k;offsets[j][2]-=z*k
  }
  for(const a of known){
   const x=b.p[0]+b.v[0]*.9-a.x,z=b.p[2]+b.v[2]*.9-a.z
   const r=Math.hypot(x,z),margin=r-a.r
   if(margin>=1.38)continue
   risks++
   offsets[i][2]+=Math.sign(z||1)*(1.38-margin)*1.6
   if(x<0)offsets[i][0]-=1.38-margin
  }
 }
 return risks
}
