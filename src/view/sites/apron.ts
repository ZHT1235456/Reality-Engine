import * as T from 'three'
import {checkpoints,fixtures,gate,parkX,sheds} from '../../environment/apron.ts'
import {mesh,texture} from '../resources.ts'
import {Yard,turn,noiseSource} from './construction.ts'
import {steel,ink,safety,ice,vermilion,horizon,sign} from './wayfinding.ts'
const blue=0x127998,dark=0x2a343b
function landing(y:Yard,x:number,code:string){
 const map=texture(1024,1024,c=>{
  c.translate(512,512);c.rotate(-Math.PI/2)
  c.fillStyle='#21303a';c.beginPath();c.arc(0,0,498,0,2*Math.PI);c.fill()
  for(const [rad,thick] of [[473,12],[385,5],[342,26]]){
   c.strokeStyle=rad===473?'#ffc733':'#f9f7e9';c.lineWidth=thick;c.beginPath();c.arc(0,0,rad,0,2*Math.PI);c.stroke()
  }
  for(let i=0;i<40;i++){
   c.fillStyle=i%10?'#889396':'#ffb112'
   c.fillRect(-5,-440,10,i%10?26:52);c.rotate(Math.PI/20)
  }
  c.fillStyle='#fdf9e9'
  for(const s of [-1,1])c.fillRect(-34+s*119,-177,68,354)
  c.fillRect(-110,-31,220,62)
  c.font='bold 48px Consolas';c.textAlign='center';c.fillText('PAD   /   '+code,0,267)
  c.fillStyle='#ffbf1d';c.beginPath();c.moveTo(-57,-212);c.lineTo(0,-294);c.lineTo(57,-212);c.fill()
  const rnd=noiseSource(77)
  for(let i=0;i<18000;i++){c.fillStyle='rgba(82,72,60,.33)';c.fillRect(rnd()*1024-512,rnd()*1024-512,1+rnd()*5,1+rnd()*3)}
 })
 const m=mesh(y.parent,new T.PlaneGeometry(2.15,2.15),new T.MeshStandardMaterial({map,alphaTest:.48,roughness:.78,metalness:.03}),[x,.0012,0])
 m.rotation.x=-Math.PI/2;m.name='停机位 '+code;m.castShadow=false
}
function portals(y:Yard){
 for(const f of fixtures){
  const col=f.number%2?vermilion:blue
  y.box(f.p,f.size,f.kind==='foot'?dark:col)
  const [x,,z]=f.p
  if(f.kind==='arch'){
   for(let i=0;i<6;i++){
    const h=.175+i*.30
    y.box([x,h,z],[.141,.151,.099],ice)
    y.box([x,h-.088,z],[.142,.022,.1],ink)
   }
   for(const s of [-1,1])y.box([x+s*.071,1.1,z],[.004,1.49,.012],0xfed897,'lamp')
   y.box([x,1.88,z],[.151,.145,.112],ink)
   y.rod([x,2.078,z],.049,.075,0xffae4c,'lamp')
   y.rod([x,2.123,z],.055,.018,dark)
  }else if(f.kind==='foot'){
   for(const s of [-1,1]){
    y.box([x+s*.333,.081,z],[.089,.004,.288],safety)
    for(const u of [-1,1])y.rod([x+s*.256,.085,z+u*.114],.017,.018,steel,'steel',undefined,6)
    y.pipe([x+s*.235,.076,z],[x+s*.058,.335,z],.014,steel)
   }
  }else{
   for(const s of [-1,1])for(let i=0;i<4;i++)y.box([x,gate.height+.049,z+s*(.363+i*.178)],[.142,.099,.089],ice)
   y.box([x,2.081,z],[.151,.231,.671],ink)
   sign(y,[x-.076,2.081,z],.662,.225,-Math.PI/2,'G    0'+f.number,'LOW   PASS   /   2.04 M',f.number%2?'#ff6234':'#57ddff')
  }
 }
 for(const c of checkpoints){
  for(const s of [-1,1]){
   const z=c.z+s*.88
   y.box([c.x,.0006,z],[1.3,.001,.043],ice)
   y.box([c.x-.594,.0006,z-.175*s],[.114,.001,.38],ice)
  }
  for(let j=1;j<=3;j++)for(const s of [-1,1])y.box([c.x-.78-.424*j,.0007,c.z+.104*s],[.064,.001,.277],safety,'paint',turn(0,s*.68,0))
 }
}
function shedsAndTower(y:Yard){
 for(const [i,b] of sheds.entries()){
  const {x,z,w,h,d}=b,s=-Math.sign(z),front=z+s*d/2,clr=i%2?0x39556b:0x7b898d
  y.box([x,h*.5,z],[w,h,d],clr)
  y.box([x,h+.067,z],[w+.46,.138,d+.68],ink)
  for(let j=0;j<=w;j++)y.box([x+j-w/2,h*.5,front],[.081,h,.15],steel)
  y.box([x,h-.75,front],[w,.68,.21],ice)
  y.box([x,h-.99,front+s*.11],[w,.169,.04],blue)
  for(const side of [-1,1]){
   const px=x+w*.218*side
   y.box([px,h*.35,front],[w*.392,h*.697,.31],dark)
   for(let j=0;j<9;j++)y.box([px,(j+.54)*h*.073,front+s*.166],[w*.368,h*.069,.061],j===6?0x294657:0xb7bcb9,j===6?'window':'paint')
   for(const e of [-1,1])y.rod([px+e*w*.187,.48,front+s*.56],.073,.96,safety)
  }
  sign(y,[x,h-.686,front+s*.132],2.6,.57,s>0?0:Math.PI,'HANGAR    0'+(i+1),'AERIAL   RESEARCH   /   R E')
 }
 const X=43,Z=-8
 y.box([X,5,Z],[3,10,3],ice)
 for(let i=0;i<8;i++)y.box([X,1+i,Z],[3.09,.23,3.09],blue)
 y.box([X,10.1,Z],[6,.44,6],ink)
 y.box([X,11.42,Z],[5.1,2.28,5.1],0x254253,'window')
 for(const s of [-1,1])for(let i=-2;i<=2;i++){
  y.box([X+i,11.42,Z+2.56*s],[.09,2.27,.094],ice)
  y.box([X+2.56*s,11.42,Z+i],[.09,2.27,.094],ice)
 }
 y.box([X,12.7,Z],[6.14,.33,6.14],ice)
 for(let j=0;j<3;j++)y.rod([X+j-1,13.24+j*.43,Z],.045,.87+j*.88,steel)
 y.rod([X,16,Z],.112,.31,vermilion,'lamp')
}
export function apron(root:T.Group,change:()=>void){
 const field=new Yard(root,change),back=new Yard(root,change,false)
 const rnd=noiseSource(540)
 back.box([12,-.15,0],[155,.274,155],0x969779,'earth')
 for(let i=-4;i<=11;i++)for(let j=-3;j<=3;j++){
  field.box([i*4,-.04,j*4],[3.989,.08,3.989],new T.Color(0xf6f4ee).multiplyScalar(.81+rnd()*.17).getHex(),'slab',undefined,3.6)
 }
 for(const s of [-1,1]){
  field.box([12,.00055,s*2.9],[47,.001,.072],safety)
  field.box([12,.00054,s*3.06],[47,.001,.036],ice)
  for(let j=-3;j<14;j++){
   const x=j*2.5
   field.box([x,.00054,s*5.3],[1.6,.001,.104],ice)
   field.box([x,.00055,s*2.58],[.026,.001,.39],safety)
   back.rod([x,.048,s*4.24],.074,.096,ink)
   back.rod([x,.126,s*4.24],.043,.082,0xffbd69,'lamp')
  }
 }
 landing(field,0,'A');landing(field,parkX,'B')
 portals(field);shedsAndTower(back);horizon(back)
 field.finish('低空航道');back.finish('机坪与塔台')
}
