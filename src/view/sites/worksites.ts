import * as T from 'three'
import {type TerrainSpec,terrainHeight} from '../../environment/terrain.ts'
import {Yard,across,vertical,turn,noiseSource} from './construction.ts'
import {surface,stoneBatch} from './landforms.ts'
import {sign,horizon,steel,ice,ink,rust,safety,vermilion} from './wayfinding.ts'

const blue=0x1b6a7b,navy=0x2c4351,smoke=0x596261,black=0x25272a,ivory=0xd7d2c6
function floorPanel(y:Yard,t:TerrainSpec,a:number,b:number,base:number|undefined,high:boolean){
 const d=t.deck!,h=d.half,r=t.stones||t.road.height
 const H=(x:number,z:number)=>base??terrainHeight(t,x,z)
 const n=Math.max(2,Math.ceil((b-a)/(r?.012:.075))),m=r?Math.ceil(2*h/.018):4
 const tile=high?1.66:2.15
 const co=new T.Color(high?0xa2b3bb:0xcfcac2)
 const plane=surface(n,m,(i,j)=>{
  const x=a+i*(b-a)/n,z=h*(2*j/m-1)
  return [x,H(x,z),z]
 },(p,i,j)=>t.rockTrack&&p[1]>.001?new T.Color(0x504d4b).lerp(new T.Color(0x9a9183),Math.min(1,p[1]/(t.stones||1))):co.clone().multiplyScalar((j===0||j===m?.67:1)*(i===0||i===n?.76:1)),tile)
 y.part(plane,[0,0,0],0xffffff,high?'plates':'slab')
 const rise=H(b,0)-H(a,0),slope=Math.atan2(rise,b-a),rot=turn(0,0,slope)
 const center=(a+b)*.5,cy=(H(a,0)+H(b,0))/2,len=Math.hypot(b-a,rise)
 // End closures and edge webs follow the local skin, including ramps.
 for(const s of [-1,1]){
  const z=h*s
  const side=surface(n,1,(i,j)=>{
   const x=a+(b-a)*i/n
   return [x,H(x,z)-d.thickness*(s===1?j:1-j),z]
  },()=>new T.Color(0x80919a),1)
  const pos=side.getAttribute('position'),uv=side.getAttribute('uv')
  for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getX(i)/1.6,pos.getY(i)/1.6)
  y.part(side,[0,0,0],0xffffff,high?'paint':'rust')
  const x=s===1?b:a
  y.box([x,H(x,0)-d.thickness/2,0],[.002,d.thickness,2*h],smoke)
  // Narrow reflective stripes use sampled elevations to keep them on
  // the walking surface even when the topography changes.
  const w=Math.min(h*.29,.09)
  for(const inner of [false,true]){
   const strip=surface(n,2,(i,j)=>{
    const x=a+(b-a)*i/n,u=(h-w*(inner?1.12+j*.068:j*.46))*s
    return [x,H(x,u)+.0008,u]
   },()=>new T.Color(inner?ice:safety),1)
   if(s===1){
    const ix=strip.index!
    for(let j=0;j<ix.count;j+=3){
     const e=ix.getX(j);ix.setX(j,ix.getX(j+1));ix.setX(j+1,e)
    }
    strip.computeVertexNormals()
   }
   y.part(strip,[0,0,0],0xffffff)
  }
  for(let i=0,k=Math.max(1,Math.round((b-a)/.16));i<k;i++){
   const x=a+(i+.5)*(b-a)/k
   const patch=surface(5,4,(u,v)=>{
    const z=(h-w*(1-v*.25))*s,px=x+(u/5-.5)*.053+(v/4-.5)*w*.65*s
    return [px,H(px,z)+.00165,z]
   },()=>new T.Color(black),1)
   if(s===-1){
    const ix=patch.index!
    for(let j=0;j<ix.count;j+=3){
     const e=ix.getX(j);ix.setX(j,ix.getX(j+1));ix.setX(j+1,e)
    }
    patch.computeVertexNormals()
   }
   y.part(patch,[0,0,0],0xffffff)
  }
  for(let x=a+.13;x<b-.05;x+=.52){
   const z=(h-1.6*w)*s
   y.rod([x,H(x,z)+.0009,z],.012,.0018,black,'steel',rot,12)
   y.rod([x,H(x,z)+.002,z],.0075,.0025,steel,'steel',rot,6)
  }
  y.box([center,cy-d.thickness,z-s*.065],[len,.042,.154],navy,'paint',rot)
  y.box([center,cy-d.thickness-.098,z-s*.056],[len,.193,.025],blue,'paint',rot)
  y.box([center,cy-d.thickness-.195,z-s*.057],[len,.036,.145],navy,'paint',rot)
 }
 y.box([center,cy-d.thickness,0],[len,.028,h*2],black,'paint',rot)
}
function walkingDeck(y:Yard,t:TerrainSpec,high:boolean){
 const d=t.deck!,s=t.stairs
 const xs=[d.start,...(s?Array.from({length:s.count},(_,i)=>s.first+i*s.pitch).filter(x=>x<d.end):[]),d.end]
 for(let i=1;i<xs.length;i++)floorPanel(y,t,xs[i-1],xs[i],s?(i-1)*s.rise:undefined,high)
 // Mark the actual end of the load-bearing plate. The stripe is
 // indexed by the same terrain height as the contact surface.
 const end=d.end,h=d.half
 const width=Math.min(.108,h*.3)
 const cap=surface(8,Math.max(24,Math.round(h*120)),(i,j)=>{
  const x=end-width+i*width/8,z=h*(2*j/Math.max(24,Math.round(h*120))-1)
  return [x,terrainHeight(t,x,z)+.0028,z]
 },()=>new T.Color(vermilion),1)
 y.part(cap,[0,0,0],0xffffff)
 for(let j=0,n=Math.max(3,Math.floor(2*h/.148));j<n;j++){
  const z=h*((2*j+1)/n-1)
  const tab=surface(5,5,(u,v)=>{
   const x=end-width+.015+(width-.03)*u/5,w=z+(v/5-.5)*h/n
   return [x,terrainHeight(t,x,w)+.0036,w]
  },()=>new T.Color(ice),1)
  y.part(tab,[0,0,0],0xffffff)
 }
 y.box([end+.002,terrainHeight(t,end,0)-.079,0],[.005,.136,2*h],vermilion)
 if(d.end<5)sign(y,[end+.006,terrainHeight(t,end,0)-.076,0],Math.min(.42,h*1.65),.116,Math.PI/2,'DROP','OPEN   EDGE')
 for(let x=d.start+.25;x<d.end;x+=.75){
  const h=terrainHeight(t,x,0)
  y.box([x,h-d.thickness-.18,0],[.134,.13,d.half*2+.022],smoke,'steel')
  for(const u of [-1,1]){
   const z=(d.half+.012)*u
   y.box([x,h-.096,z],[.106,.155,.019],navy)
   for(const v of [-1,1])y.rod([x,h-.095+v*.049,z+u*.013],.012,.012,steel,'steel',vertical,6)
  }
 }
 for(let x=-2;x<d.end;x+=3){
  const h=terrainHeight(t,x,0)-d.thickness-.25
  for(const s of [-1,1]){
   const z=s*d.half*.76
   y.box([x,(h+d.pit)/2,z],[.123,h-d.pit,.118],navy)
   y.box([x,d.pit+.205,z],[.324,.41,.31],0xddddda,'quay',undefined,.5)
   for(const u of [-1,1])if(x+.94*u<=d.end)y.pipe([x,h-.91,z],[x+.94*u,h,z],.046,steel)
   if(high&&x+3<=d.end)y.pipe([x,h-.76,z],[x+3,d.pit+.55,z],.05,smoke)
  }
 }
}
function pipeRack(y:Yard,length:number,x:number,z:number,base:number,levels:number[],colors:number[]){
 for(const [i,dy] of levels.entries()){
  const h=base+dy,r=i===0?.25:i===1?.14:.09,c=colors[i%colors.length]
  y.rod([x,h,z],r,length,c,'paint',across,24)
  for(let u=x-length/2+.65;u<x+length/2;u+=3.55){
   y.rod([u,h,z],r+.012,.186,ice,'paint',across,24)
   for(const s of [-1,1])y.rod([u+.133*s,h,z],r+.058,.042,smoke,'steel',across,24)
   for(let j=0;j<8;j++){
    const a=j*Math.PI/4
    y.rod([u,h+Math.cos(a)*(r+.036),z+Math.sin(a)*(r+.036)],.011,.334,steel,'steel',across,6)
   }
  }
 }
 for(let u=x-length/2+.51;u<x+length/2;u+=2.9){
  const h=levels.at(-1)!+.22
  for(const s of [-1,1])y.box([u,base+h/2,z+s*.375],[.083,h,.066],navy)
  for(const dy of levels)y.box([u,base+dy-.19,z],[.129,.064,.84],navy)
 }
}
function tank(y:Yard,x:number,z:number,base:number,r:number,h:number,color:number){
 const top=base+h,s=Math.sign(z)
 y.rod([x,base+h/2,z],r,h,color,'paint',undefined,38)
 y.rod([x,top+.16,z],r+.025,.32,steel,'steel',undefined,36,.16)
 y.rod([x,base+.1,z],r+.17,.21,ivory,'quay',undefined,32)
 for(const e of [.04,.62,.74,.962])y.rod([x,base+h*e,z],r+.014,.056,navy,'paint',undefined,38)
 y.rod([x,base+.681*h,z],r+.01,.104*h,blue,'paint',undefined,38)
 for(let j=0;j<14;j++){
  const a=j*Math.PI/7
  y.rod([x+r*Math.cos(a),top+.42,z+r*Math.sin(a)],.021,.89,safety)
 }
 for(const dy of [.41,.88])y.ring([x,top+dy,z],r,.022,safety,'paint')
 for(const j of [-1,1])y.rod([x+j*.19,base+h/2+.39,z-s*(r+.13)],.028,h+.83,steel,'steel')
 for(let e=.22;e<h+.6;e+=.29)y.rod([x,base+e,z-s*(r+.13)],.019,.41,steel,'steel',across)
 y.path([[x,top+.25,z],[x,top+.69,z],[x+r+.23,top+.69,z],[x+r+.4,top-.15,z],[x+r+.4,base+.36,z]],.079,smoke,'paint',20,9)
}
function valve(y:Yard,x:number,h:number,z:number){
 y.rod([x,h,z],.26,.51,vermilion,'paint',vertical,24)
 for(const e of [.21,.27,.52])y.rod([x,h,z+e],e>.3?.072:.289,.035,steel,'steel',vertical,20)
 y.rod([x,h,z+.412],.038,.39,steel,'steel',vertical)
 y.ring([x,h,z+.611],.175,.018,vermilion,'paint',[0,0,0,1],26)
 for(let j=0;j<5;j++){
  const a=2*Math.PI*j/5
  y.pipe([x,h,z+.6],[x+Math.cos(a)*.175,h+Math.sin(a)*.175,z+.61],.012,vermilion,'paint')
 }
}
function plant(y:Yard,b:Yard,t:TerrainSpec){
 const d=t.deck!,z=-d.half-1.15,base=d.pit
 pipeRack(y,26,6,z,base,[2.34,2.94,3.38],[0x8d4227,blue,steel])
 pipeRack(b,31,6,d.half+1.41,base,[.48,1.16,1.64],[navy,vermilion,steel])
 for(let x=-4;x<16;x+=4.5){
  valve(y,x,.49,z)
  y.rod([x,-.21,z],.119,1.32,steel)
  y.box([x+.97,.65,z+.4],[1.02,.547,.046],ink)
  sign(y,[x+.97,.65,z+.424],.996,.518,0,'DANGER','PRESSURE   LINE   /   '+String(Math.round((x+4)/4.5)+1).padStart(2,'0'))
  y.rod([x+.54,.08,z+.38],.021,1.05,steel)
  y.rod([x+1.39,.08,z+.38],.021,1.05,steel)
 }
 for(let x=-3;x<17;x+=3.7){
  const top=4.76
  for(const s of [-1,1]){
   const w=s*(d.half+1.94)
   y.box([x,(base+top)/2,w],[.194,top-base,.17],navy)
   y.box([x,base+.49,w],[.44,.98,.44],ivory,'quay',undefined,.7)
   y.pipe([x,top-1.46,w],[x,top,w-s*1.46],.084,steel)
   for(let j=0;j<4;j++)y.box([x,.1+.244*j,w],[.196,.123,.173],safety)
  }
  y.box([x,top,0],[.19,.192,2*d.half+4],navy)
  y.box([x,top-.142,0],[.29,.11,.91],ink)
  y.box([x,top-.204,0],[.219,.037,.8],ice,'lamp')
 }
 for(let j=0;j<6;j++)b.rod([7,4.99+(j%3)*.024,(j-2.5)*.516],.128+j%3*.033,32,[steel,navy,ice,rust][j%4],'paint',across,16)
 for(let i=0;i<6;i++)for(const s of [-1,1])tank(b,i*5.5-7+s*1.4,s*(6.6+i%2*1.3),base,1.74,7.04+i%3*1.59,i%3?ivory:smoke)
 for(const s of [-1,1]){
  for(let i=0;i<4;i++){
   const x=20*s+4*i
   b.box([x,2.71,-9],[3.81,10.3,8.7],smoke)
   for(let j=0;j<10;j++)b.box([x,.54+j*.655,-4.63],[3.52,.351,.13],0x1b3540,'window')
   b.rod([x,10.36,-9],.78,11,ice,'paint',undefined,20,.72)
   for(let j=0;j<4;j++)b.rod([x,15.5-j*1.39,-9],.578+j*.029,.71,vermilion,'paint',undefined,20)
  }
 }
 const rnd=noiseSource(977)
 stoneBatch(b,270,()=>[rnd()*16-2,base+.016,(rnd()-.5)*4.76],()=>[.116,.086*rnd()+.024,.1],[ink,smoke,rust,steel],'stone')
}
function crane(y:Yard,x:number,z:number,base:number,height:number,arm:number){
 const h=base+height
 for(const s of [-1,1])for(const j of [-1,1])y.box([x+s*.66,base+height/2,z+j*.66],[.142,height,.14],safety)
 for(let i=0;i<height-1.4;i+=1.46){
  for(const s of [-1,1]){
   y.pipe([x-.66,base+i,z+s*.66],[x+.66,base+i+1.46,z+s*.66],.057,safety,'paint')
   y.pipe([x+s*.66,base+i,z-.66],[x+s*.66,base+i+1.46,z+.66],.057,safety,'paint')
  }
 }
 y.box([x,h,z],[2.86,.49,2.7],safety)
 y.box([x,h+1.11,z+1.08],[1.85,1.82,1.5],ice)
 y.box([x,h+1.26,z+1.11],[1.91,1.2,1.55],navy,'window')
 for(const s of [-1,1]){
  y.box([x+arm/2-5,h+.59,z+.47*s],[arm,.16,.12],safety)
  for(let i=0;i<arm;i++)y.pipe([x+i-5,h+.59,z+.47*s],[x+i-4.5,h+1.82,z],.065,safety,'paint')
  y.pipe([x,h+4.6,z],[x+(s<0?-4:arm-7),h+1.82,z+s*.42],.035,black)
 }
 y.box([x+arm/2-5,h+1.82,z],[arm,.128,.143],safety)
 y.box([x,h+2.39,z],[.24,4.58,.24],safety)
 y.box([x-3.7,h+.34,z],[2.32,1.43,1.62],smoke)
}
function viaduct(y:Yard,b:Yard,t:TerrainSpec){
 const d=t.deck!,base=d.pit
 const z=-d.half-2.89
 // Parallel truss and a deep service yard below the maintenance bridge.
 for(let x=-21;x<26;x+=4){
  y.box([x,(base+.54)/2,z],[.31,.54-base,.27],0x843426)
  y.box([x,base+.87,z],[.87,1.74,.79],ivory,'quay',undefined,1.1)
  for(const s of [-1,1])y.pipe([x,-2.35,z],[x+2*s,.47,z],.092,0xb14728,'paint')
  y.rod([x,.752,z],.041,.59,ink)
  y.rod([x,1.07,z],.069,.143,vermilion,'lamp')
  if(x>=-5&&x<=12){
   y.box([x+1.23,-.12,z+.134],[1.53,.717,.108],ink)
   sign(y,[x+1.23,-.12,z+.19],1.51,.69,0,'EDGE   /   '+String(x+10).padStart(2,'0'),'OPEN   SPAN    —    9.3 M')
  }
 }
 for(const h of [.44,-2.41])y.box([3,h,z],[49,.18,.28],rust)
 pipeRack(b,52,2,z-.87,base,[5.71,6.35],[steel,blue])
 for(let j=0;j<3;j++){
  const w=-3.65+j*3.93
  for(const s of [-1,1]){
   b.box([0,base+.21,w+.72*s],[80,.159,.11],steel,'steel')
   b.box([0,base+.043,w+s*1.78],[80,.085,.127],ivory)
  }
  for(let i=-26;i<32;i++)b.box([i*.69,base+.074,w],[.22,.145,2.35],0x746050,'wood',undefined,.69)
 }
 const rnd=noiseSource(786)
 for(const s of [-1,1])for(let j=0;j<12;j++){
  const x=j*5.82-28,w=10.54*s
  const h=1+(j*5+13)%3
  for(let i=0;i<h;i++){
   const y=base+1.12+2.25*i
   b.box([x,y,w],[5.78,2.21,2.36],[blue,0x81351c,ice,smoke,rust][Math.floor(rnd()*5)])
   for(let k=0;k<19;k++)b.box([x+(k-9)*.294,y,w-1.2*s],[.073,2.024,.046],navy)
  }
  const H=7+rnd()*24
  b.box([x,base+H/2,22*s],[5.74,H,9],j%2?smoke:navy)
  for(let i=1;i<H/2.8;i++){
   for(const k of [-1,1]){
    b.box([x+k*2.85,base+i*2.8,22*s],[.19,1.33,8.71],i%4?0x1c3947:0x7b786b,'window')
    b.box([x+k*1.36,base+i*2.8,17.45*s],[2.49,1.31,.19],i%5?0x1c3947:0x7b786b,'window')
   }
   b.box([x,base+i*2.8-.89,22*s],[5.91,.18,9.24],steel)
  }
  b.box([x,base+H,22*s],[6.05,.33,9.36],ink)
  b.box([x,base+H+.47,22*s],[3,.83,5],steel)
 }
 crane(b,-11,-11,base,22,28);crane(b,15,7,base,18,22)
 for(const x of [-6,14])for(const s of [-1,1]){
  y.box([x,base/2,2.2*s],[.58,-base,.5],0x9d9a8c,'quay',undefined,1.4)
  y.box([x,0,2.2*s],[.72,.61,.72],safety)
 }
}
function mountainTrail(y:Yard,far:Yard,t:TerrainSpec){
 // Nonuniform grid keeps the track dense without seams at the shoulders.
 const axis=(knots:number[],counts:number[])=>[knots[0],...counts.flatMap((n,k)=>
  Array.from({length:n},(_,i)=>knots[k]+(knots[k+1]-knots[k])*(i+1)/n))]
 const xs=axis([-90,-3,12,33,100],[160,1000,840,135])
 const zs=axis([-80,-4,-.8,.8,4,80],[65,26,112,26,65])
 const h=(x:number,z:number)=>terrainHeight(t,x,z)
 const sand=new T.Color(0xb09776),rock=new T.Color(0x625c54),moss=new T.Color(0x737344)
 const base={...t,stones:0}
 const mesh=surface(xs.length-1,zs.length-1,(i,j)=>{
  const x=xs[i],z=zs[j]
  return [x,h(x,z),z]
 },([x,a,z])=>{
  const u=Math.min(1,Math.abs(z)*.45),grit=Math.max(0,a-terrainHeight(base,x,z))
  return sand.clone().lerp(moss,u*(.72+.23*Math.sin(x+z*2))).lerp(rock,Math.min(1,grit*220+Math.max(0,u-.65))).multiplyScalar(.92+.08*Math.cos(x*7-z*5))
 },1.35)
 y.part(mesh,[0,0,0],0xffffff,'stone')
 const rnd=noiseSource(740)
 for(const side of [-1,1]){
  stoneBatch(far,560,()=>{
   const x=rnd()*48-10,z=side*(1.1+Math.pow(rnd(),2)*10)
   return [x,h(x,z)-.025,z]
  },()=>{const r=.05+.36*rnd()**3;return [r*1.4,r*.95,r]},[0x564d43,0x887b6a,0x635f5b,0xa09180],'stone',side+84)
  for(let i=0;i<135;i++){
   const x=rnd()*63-20,z=side*(3+rnd()*20),a=h(x,z),s=.8+3*rnd()
   far.rod([x,a+.23*s,z],.039*s,.69*s,0x483729,'earth',undefined,6)
   for(let j=0;j<3;j++)far.rod([x,a+s*(.46+.19*j),z],s*(.25-.046*j),.52*s,[0x344430,0x425438,0x526442][j],'earth',undefined,9,.04)
  }
 }
 if(t.thermal)for(const [i,x] of [.5,5,9.5].entries()){
  const z=-2.01
  y.box([x,.105,z],[.75,.28,.69],smoke,'stone')
  y.rod([x,.29,z],.115,.43,steel,'steel')
  valve(y,x,.49,z)
  sign(y,[x,.92,z+.22],.48,.15,0,'T  /  0'+(i+2),'THERMAL')
 }
 y.finish('碎石山谷');far.finish('林地与坡岩')
}
export function worksite(root:T.Group,support:T.Group,t:TerrainSpec,change:()=>void,high:boolean){
 const local=new Yard(root,change),far=new Yard(root,change,false)
 if(t.trail){mountainTrail(local,far,t);return}
 const ground=new Yard(support,change)
 walkingDeck(ground,t,high)
 ground.box([0,t.deck!.pit-.12,0],[158,.24,158],0xadaba4,'asphalt',undefined,3.1)
 ground.finish('支承面')
 if(high)viaduct(local,far,t)
 else plant(local,far,t)
 horizon(far,high?1:0)
 local.finish(high?'架空检修道':'压力管廊')
 far.finish(high?'货场与塔吊':'厂区')
}
