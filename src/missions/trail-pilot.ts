import {footPosition} from '../robotics/anatomy.ts'
import type {WholeBody} from '../control/wholeBody.ts'
import type {Walking} from '../control/gait.ts'
import type {Estimation} from '../sensors/legs.ts'
import {clamp} from '../math/linear.ts'
type Range=(x:number,z:number)=>number
export function selectMove(height:number,width:number,bypass:boolean,landing:boolean){
 if(height>=-.014&&height<.017)return 0
 if(height>0&&height<=.043)return 2
 if(bypass)return 1
 if(height<0&&width<=.051&&landing)return 3
 return 4
}
export class TrailPilot{
 path:number[]=[]
 gap=Infinity;takeoff=0;air=false;landed=false;action=0;seen=0;goal=0
 constructor(range:Range){
  // Shortest path through a layered graph, with collision costs for both feet.
  const lanes=Array.from({length:17},(_,i)=>(i-8)*.05)
  let cost=lanes.map(z=>z?Infinity:0)
  const prev:number[][]=[]
  for(let i=1;i<=64;i++){
   const x=i*.25
   prev[i]=[]
   cost=lanes.map((z,j)=>{
    let best=Infinity
    for(let k=Math.max(0,j-1);k<=Math.min(16,j+1);k++){
     const c=cost[k]+(j===k?0:1)
     if(c<best){best=c;prev[i][j]=k}
    }
    let risk=0
    for(const side of [-.16,0,.16])for(const a of [-.09,0,.09]){
     const u=x+a,v=z+side
     const rise=range(u,v)-Math.min(range(u,v-.16),range(u,v+.16))
     risk+=Math.max(0,rise-.014)*360
    }
    return best+risk+Math.abs(z)*3
   })
  }
  for(let i=64,j=8;i>=0;i--){this.path[i]=lanes[j];if(i)j=prev[i][j]}
  for(let i=4;i<1600;i++){
   const x=i*.01
   if(range(x,0)-range(x-.02,0)<-.027){
    let w=0,back=0
    while(back<.3&&range(x-back,0)<range(x-.02,0)-.008)back+=.005
    while(w<.3&&range(x+w,0)<range(x-.02,0)-.008)w+=.005
    const clear=[-.15,.15].every(z=>Math.abs(range(x+w+.03,z)-range(x-.04,z))<.02)
    const bypass=[-.39,.39].some(z=>range(x,z)>range(x-.02,z)-.025)
    this.gap=x+(w-back)/2
    this.move=selectMove(range(x,0)-range(x-.02,0),w+back,bypass,clear)
    break
   }
  }
 }
 move=0
 drive(b:WholeBody,e:Estimation,c:Walking,t:number,h:number,lift:number){
  const x=e.state.p[0],u=clamp((x+.12)*4,0,63.99),i=Math.floor(u)
  this.goal=this.path[i]+(u-i)*(this.path[i+1]-this.path[i])
  b.targetZ+=clamp(this.goal-b.targetZ,-.22*h,.22*h)
  if(!c.speed)return
  const d=this.gap-.2275-x
  if(!this.landed&&d<.88&&this.move>=3){
   this.action=this.move
   c.speed=Math.min(c.speed,Math.max(.09,1.7*d))
   if(d<.016||this.takeoff)c.speed=0
   if(this.takeoff){
    if(b.gait.jump==='air')this.air=true
    if(b.gait.jump==='grounded'){
     b.jumpSpeed=0
     const pose=b.model.tree.pose(e.state)
     this.landed=this.air&&b.model.legs.filter(l=>l.hip[0]>0).every(l=>
      footPosition(l,pose)[0]>this.gap+.02&&l.pads.some(j=>e.forces[j][1]>5))
     if(!this.landed)this.move=4
    }
   }else if(this.move===3&&!b.gait.walking&&Math.abs(e.state.u[0])<.04&&Math.abs(d)<.018){
    b.jumpSpeed=.54
    if(b.gait.requestJump(t))this.takeoff=t
   }else if(!b.gait.walking&&d>.018)c.speed=Math.min(.12,d*2)
  }else{
   const r=e.range,z=this.goal
   const rise=Math.max(...[.22,.32,.42].map(a=>r(x+a,z)-(r(x+a-.17,z)+r(x+a+.17,z))/2))
   this.action=selectMove(rise,.32,false,false)===2?2:Math.abs(this.goal)>.025?1:0
   if(this.action===2)c.lift=Math.max(lift,.074)
   if(this.action===1)c.speed=Math.min(c.speed,.75)
  }
  this.seen|=1<<this.action
 }
 read(){return {maneuver:this.action,laneGoal:this.goal,decisions:this.seen,jumpClear:+this.landed}}
}
