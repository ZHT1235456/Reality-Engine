import * as T from 'three'
import {quay,faceZ,fenders,harbourMarks,beacon} from '../../environment/installations.ts'
import {Yard,noiseSource,turn,vertical} from './construction.ts'
import {stoneBatch} from './landforms.ts'

const red=0xcb3421,green=0x0c805c,cream=0xf0eed8,black=0x242728,navy=0x22333f
const zinc=0x9ba6a3,brass=0xba8c38,orange=0xe9a221

function marks(y:Yard,depth:number){
 for(const m of harbourMarks){
  const {x,z,r,top}=m,c=z>0?green:red
  y.rod([x,(top-depth)/2,z],r,top+depth,c,'paint',undefined,16)
  y.rod([x,.034,z],r+.001,.19,0x3d4339,'dark',undefined,16)
  y.rod([x,.42,z],r+.001,.19,cream,'paint',undefined,16)
  for(const h of [.215,.66,.712])y.rod([x,h,z],r+.002,.016,h===.66?cream:navy,'paint',undefined,16)
  y.rod([x,top-.004,z],r+.007,.022,black,'steel')
  y.rod([x,top+.048,z],.043,.083,0xffd474,'lamp')
  y.rod([x,top+.099,z],.051,.021,c,'paint',undefined,12,.79)
  for(let j=0;j<4;j++){
   const u=Math.PI/2*j
   const px=x+.061*Math.cos(u),pz=z+.061*Math.sin(u)
   y.pipe([px,top,pz],[px,top+.118,pz],.004,navy)
  }
  y.ring([x,top+.116,z],.06,.006,navy,'steel',vertical,12)
 }
}
function berth(y:Yard,depth:number){
 const z=faceZ,h=quay.top
 y.box([quay.x,(h-depth)/2-.001,quay.z-.025],[quay.length,h+depth-.002,quay.width-.05],0xd6cec3,'quay',undefined,2.8)
 for(let i=0;i<fenders.length;i++){
  const x=fenders[i][0]
  y.box([x,.26,z-.045],[2.985,.54,.09],i%4===0?0xd6cfc4:0xe8dfd4,'quay',undefined,2.1)
  y.box([x,.548,z-.27],[2.986,.044,.575],0xf0e6d3,'quay',undefined,2.1)
  y.box([x,.01-.5*depth,z-.044],[2.99,.02+depth,.088],0x676450,'quay',undefined,1.27)
  y.box([x,.101,z-.04],[2.99,.18,.084],0xa29881,'quay',undefined,.95)
  y.box([x,.505,z+.004],[2.8,.044,.007],cream,'paint')
  const p=fenders[i]
  y.box(p,[.245,.66,.153],black,'dark')
  for(const dx of [-.088,0,.088])y.box([p[0]+dx,p[1],p[2]+.077],[.016,.63,.006],0x3e4548,'dark')
  for(const a of [-1,1])y.rod([x,.17+a*.24,p[2]+.085],.023,.018,zinc,'steel',vertical,6)
  if(i%2===1){
   const u=x+.6
   y.box([u,h+.025,z-.26],[.42,.05,.32],navy,'steel')
   for(const sign of [-1,1]){
    y.rod([u+.1*sign,h+.144,z-.26],.062,.22,orange)
    y.rod([u+.1*sign,h+.256,z-.26],.088,.046,orange)
   }
  }
  if(i%4!==1){
   for(const dx of [-1.4,0,1.4])y.rod([x+dx,h+.435,z-.67],.021,.87,zinc,'steel',undefined,8)
   for(const t of [.4,.87])y.pipe([x-1.43,h+t,z-.67],[x+1.43,h+t,z-.67],.021,t===.87?orange:zinc,'paint')
  }
 }
 // Recessed access ladders and paired hand grips behind the collision face.
 for(const x of [-2,4,16,28]){
  for(const s of [-1,1])y.path([[x+s*.19,.56,z-.39],[x+s*.19,1,z-.38],[x+s*.19,1.08,z-.24],[x+s*.19,.97,z-.1],[x+s*.19,.56,z-.1]],.025,zinc,'steel')
 }
}
function tower(y:Yard,depth:number){
 const {x,z,r,top}=beacon
 const tier=(lo:number,hi:number,r0:number,r1:number,color:number,metal=false)=>
   y.rod([x,(lo+hi)*.5,z],r0,hi-lo,color,metal?'steel':'paint',undefined,28,r1/r0)
 tier(-depth,top,r,r,0x6c726f)
 tier(top,top+.09,r+.02,r+.02,0xaaaba0)
 tier(.89,1.34,1.19,1.09,0x556168)
 tier(1.34,2.65,1.08,.95,cream)
 tier(2.65,4.02,.95,.81,red)
 tier(4.02,5.1,.81,.72,cream)
 tier(5.1,5.35,.79,1.064,red)
 tier(5.35,5.47,1.08,1.08,navy,true)
 tier(5.47,5.88,.57,.57,red)
 tier(5.88,6.34,.46,.46,0xe8c987)
 tier(6.34,6.45,.64,.64,navy,true)
 tier(6.45,6.87,.66,.106,red)
 tier(6.87,7.32,.032,.025,zinc,true)
 for(let i=0;i<14;i++){
  const a=i*2*Math.PI/14,c=Math.cos(a),s=Math.sin(a)
  y.rod([x+c,5.76,z+s],.019,.58,zinc,'steel',undefined,6)
  y.rod([x+.47*c,6.11,z+.47*s],.028,.48,navy,'steel',undefined,6)
 }
 for(const h of [5.73,6.04])y.ring([x,h,z],1,.023,zinc,'steel',vertical,28)
 for(let j=0;j<4;j++){
  const t=j*Math.PI/2+.4
  y.box([x+.86*Math.sin(t),3.86,z+.86*Math.cos(t)],[.21,.42,.16],navy,'window',turn(0,t,0))
 }
 y.box([x,1.95,z+1.016],[.67,1.38,.12],navy)
 const rng=noiseSource(622)
 stoneBatch(y,104,i=>{
  const a=i*.54,t=r+.16+rng()*.38
  return [x+t*Math.cos(a),.12+t*.01,z+t*Math.sin(a)]
 },()=>[.45+rng()*.35,.34+rng()*.42,.46+rng()*.5],[0xf0f2ed,0xdadad8,0xe3d9d4,0xb9bdc2],'stone')
}

function overhead(y:Yard,x:number,z:number){
 const h=quay.top
 // Two pin-jointed roof trusses and a maintenance davit.
 for(const s of [-1,1]){
  y.box([x+s*.35,h+1.47,z],[.16,2.94,.17],brass)
  y.pipe([x+.35*s,h+.12,z-.29],[x+.35*s,h+2.73,z],.045,navy)
 }
 y.box([x,h+2.92,z],[1.07,.26,.52],navy)
 y.rod([x,h+3.25,z],.16,.67,zinc,'steel')
 y.box([x+.77,h+3.43,z],[2.85,.32,.22],orange)
 y.box([x-.525,h+3.36,z],[.52,.59,.39],navy)
 y.pipe([x,h+3.43,z],[x,h+4.3,z],.065,navy)
 y.pipe([x-.54,h+3.6,z],[x,h+4.3,z],.028,black)
 y.pipe([x,h+4.3,z],[x+2.14,h+3.59,z],.025,black)
 y.pipe([x+2.13,h+3.3,z],[x+2.13,h+1.5,z],.008,black)
 y.box([x+2.13,h+1.42,z],[.12,.16,.11],orange)
}
function pierBuildings(y:Yard){
 for(const [x,z,h,width,d] of [[3.2,-10.6,2.95,6.2,4],[15.4,-10.28,2.6,7.6,4],[31,-10.67,3.22,5,3.9]]){
  const a=quay.top,b=a+h,face=z+d*.5
  y.box([x,.5*(a+b),z],[width,h,d],0xc0d1d6,'quay',undefined,3.32)
  y.box([x,a+.22,z],[width+.08,.44,d+.08],navy,'mortar')
  y.box([x,b-.83,face+.023],[width-.65,.81,.044],0x1e3038,'window')
  const n=Math.ceil(width/.6)
  for(let i=1;i<n;i++)y.box([x+width*(i/n-.5),b-.83,face+.05],[.048,.87,.05],0xb4c3c0)
  for(const s of [-1,1]){
   y.box([x+s*width*.5,b-h/2,face],[.13,h,.13],0x436369)
   y.box([x,b+.17,z+s*.253*d],[width+.46,.14,d*.59],0x465a5d,'paint',turn(.19*s,0,0))
  }
  y.box([x,b+.4,z],[width+.48,.14,.18],0x374c53)
  for(const j of [-1,1]){
   const at=x+width*.27*j
   y.box([at,a+.68,face+.08],[.9,1.36,.12],0x355465)
   y.box([at,a+1.34,face+.13],[.92,.08,.13],cream)
  }
  for(let i=0;i<3;i++){
   const cx=x+width*.5+.83+i*1.24,cz=z-.84
   y.rod([cx,a+.72,cz],.54,1.43,cream,'paint',undefined,14)
   y.rod([cx,a+1.54,cz],.54,.23,zinc,'steel',undefined,14,.31)
   y.rod([cx,a+1.67,cz],.14,.09,navy)
   y.pipe([cx,a+1.4,cz],[cx,a+2,cz],.045,zinc)
   y.pipe([cx,a+2,cz],[cx-.94,a+2,cz],.042,zinc)
  }
 }
 overhead(y,-1.77,-8.15)
 overhead(y,22.1,-8.28)
}
export function harbour(parent:T.Group,change:()=>void,depth:number){
 const yard=new Yard(parent,change),coast=new Yard(parent,change,false)
 marks(yard,depth);berth(yard,depth)
 yard.finish('测量航道')
 tower(coast,depth)
 pierBuildings(coast)
 coast.finish('近岸维修港')
}
