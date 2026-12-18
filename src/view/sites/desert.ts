import * as T from 'three'
import {type V,expQ,Z,rotate,add} from '../../math/linear.ts'
import {type TerrainSpec,terrainHeight} from '../../environment/terrain.ts'
import {surveyMarkers,outcrops,stations,stationFeet} from '../../environment/dune-course.ts'
import {relief} from '../../environment/relief.ts'
import {triangles} from '../../geometry/loft.ts'
import {Yard,turn,noiseSource} from './construction.ts'
import {scrub} from './scrub.ts'
import {mesh,texture} from '../resources.ts'
import {signedSurface} from '../signage.ts'

const black=0x252522,slate=0x334047,white=0xf9f6e7,red=0xe43c1e,zinc=0x999990
function posts(yard:Yard,t:TerrainSpec){
 for(const m of surveyMarkers(t)){
  const {x,z,y,tall,i}=m
  const h=tall?1.06:.63
  yard.rod([x,y+h/2-.04,z],.035,h+.08,white,'paint',undefined,10)
  yard.rod([x,y+.065,z],.0358,.21,slate,'dark',undefined,10)
  for(let j=0;j<3;j++)yard.rod([x,y+h-.059-j*.134,z],.0356,.066,red,'paint',undefined,10)
  yard.rod([x,y+h-.009,z],.037,.018,slate,'dark',undefined,10)
  if(!tall)continue
  for(const s of [-1,1])yard.box([x+s*.049,y+.92,z],[.024,.254,.264],white)
  for(const s of [-1,1]){
   yard.pipe([x-.041,y+.92,z+.114*s],[x+.041,y+.92,z+.114*s],.006,zinc,'steel')
   yard.pipe([x-.011,y+.92+.083*s,z-.114],[x-.011,y+.92+.083*s,z+.114],.004,zinc,'steel')
  }
  const board=texture(384,384,c=>{
   c.fillStyle='#f2efe1';c.fillRect(0,0,384,384)
   c.fillStyle='#1d2a2c';c.fillRect(8,8,368,368)
   c.fillStyle='#fffdf4';c.fillRect(14,14,356,356)
   c.fillStyle='#de3e21';c.fillRect(14,14,356,85)
   c.fillStyle='#f2efe2';c.font='bold 49px Arial';c.textAlign='center';c.fillText('TEST  LANE',192,73)
   c.fillStyle='#172024';c.font='900 207px Arial';c.fillText(String(1+i/3).padStart(2,'0'),192,275)
   for(let a=0;a<16;a++)for(let r=0;r<2;r++)if((a+r)%2===0)c.fillRect(24+21*a,307+r*22,21,22)
  })
  const mat=new T.MeshStandardMaterial({map:board,roughness:.54})
  for(const s of [-1,1]){
   const m=mesh(yard.parent,new T.PlaneGeometry(.26,.25),mat,[x+.0613*s,y+.92,z])
   m.rotation.y=s*Math.PI/2;m.castShadow=false
  }
 }
}

function research(yard:Yard,t:TerrainSpec){
 const pv=signedSurface({design:'solar',width:.775,height:.62})
 for(const {x,z,y,r,angle} of stations(t)){
  const p=(a:number,b:number,c:number):V=>[x+a,y+b,z+c]
  yard.rod(p(0,1.12,0),r,2.64,zinc,'steel',undefined,14)
  yard.rod(p(0,.27,0),r*1.21,.7,slate,'steel')
  for(const b of [.15,.27,.39])yard.rod(p(0,b,0),r*1.24,.05,0xeac842)
  for(const f of stationFeet(t,{x,y,z})){
   const foot=(h:number):V=>add(f.base,[0,h,0])
   yard.rod(foot(-.0235),.084,.105,slate,'dark',undefined,8)
   yard.rod(foot(.024),.085,.01,zinc,'steel',undefined,8)
   yard.rod(foot(.04),.036,.036,black,'dark',undefined,10)
   yard.pipe(f.tip,f.top,.024,zinc,'steel',10)
   yard.rod(f.centre,.031,.19,slate,'dark',f.q,12)
   for(const a of [-1,1])yard.rod(add(f.centre,rotate(f.q,[0,a*.094,0])),.033,.019,zinc,'steel',f.q,6)
  }
  for(const s of [-1,1])yard.pipe(p(0,1.12,0),p(.53,1.56,s*.24),.018,zinc)
  const normal=expQ(Z,angle),mid=p(.458,1.65,0)
  yard.box(mid,[.796,.082,.65],zinc,'steel',normal)
  const solar=mesh(yard.parent,new T.PlaneGeometry(.775,.62),pv,add(mid,rotate(normal,[0,.0418,0])))
  solar.rotation.set(-Math.PI/2,0,angle,'ZXY')
  yard.box(p(-.138,.85,0),[.235,.415,.317],0xbcbdb4)
  yard.box(p(-.26,.85,0),[.014,.38,.282],0xd0d0c3)
  for(const a of [-.113,.113])yard.box(p(-.27,.85,a),[.02,.065,.018],slate,'steel')
  yard.box(p(-.14,.85,.16),[.123,.061,.006],red)
  for(let k=0;k<5;k++)yard.box(p(-.15,.704+.016*k,.16),[.146,.008,.007],slate)
  for(const h of [.63,1.09,1.63,2.06,2.23])yard.rod(p(0,h,0),r+.008,.035,black,'dark')
  yard.path([p(-.12,1,0),p(-.09,1.2,0),p(.025,1.21,.03),p(.11,1.24,.07),p(.37,1.59,.13)],.009,black,'dark')
  yard.rod(p(0,2.36,0),.055,.156,white)
  yard.rod(p(0,2.53,0),.017,.19,zinc,'steel')
  yard.rod(p(0,2.635,0),.081,.073,white,'paint',undefined,20,.81)
  yard.pipe(p(0,2.19,-.26),p(0,2.19,.26),.016,zinc)
  for(const s of [-1,1]){
   for(let k=0;k<7;k++)yard.rod(p(0,2.194+k*.016,s*.26),.052,.008,white)
  }
 }
}

/** Buried portion is darker. Each faceted rock uses the same hull as its
 * collision representation, with mapping chosen per exposed rock face. */
function geology(yard:Yard,t:TerrainSpec){
 for(const {p,shape,id} of outcrops(t)){
  const geo=new T.BufferGeometry(),pts:number[]=[],tint:number[]=[]
  triangles(shape,(a,b,c)=>{
   for(const q of [a,b,c]){
    const f=.65+.12*relief(7*q[0],7*q[2],id)+.1*Math.sin(85*q[1]+q[2]*6)+Math.min(.27,2.3*q[1])
    pts.push(...q);tint.push(f,.91*f,.8*f)
   }
  })
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(tint,3))
  geo.computeVertexNormals()
  yard.part(geo,p,0xffdbbb,'stone',undefined,undefined,.87)
 }
}

function stem(rand:()=>number){
 const pts:number[]=[],rgb:number[]=[],idx:number[]=[]
 for(let i=0;i<33;i++){
  const a=6.2831*i*.618,len=.52+.95*rand(),lean=.22+rand()*.93
  const width=.014+rand()*.034,cos=Math.cos(a),sin=Math.sin(a),hue=.42+.58*rand()
  const base=pts.length/3
  for(let j=0;j<=3;j++){
   const u=j/3,w=width*(1-u*.96)
   const r=.064+lean*len*(.12*u+.5*u*u)
   const y=len*(u-.44*lean*u*u)
   const k=hue*(.19+.8*u)
   for(const s of [-1,1]){
    pts.push(r*cos-s*w*sin+.17*u*u,y,r*sin+s*w*cos)
    rgb.push(k,k*(1.25-.35*u),k*(1.02-.48*u))
   }
   const b=base+2*j
   if(j<3)idx.push(b,b+1,b+2,b+1,b+3,b+2,b,b+2,b+1,b+1,b+2,b+3)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
 g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
 g.setIndex(idx);g.computeVertexNormals()
 // Paired front/back faces cancel averaged normals. Use the analytic
 // upper hemisphere direction for diffuse blade light instead.
 const n=g.getAttribute('normal')
 for(let i=0;i<n.count;i++){
  const k=3*i,x=pts[k],z=pts[k+2]
  const r=Math.hypot(x,.24,z)
  n.setXYZ(i,x/r,.24/r,z/r)
 }
 return g
}
function verge(yard:Yard,t:TerrainSpec){
 const rand=noiseSource(2791),grass=Array.from({length:5},()=>stem(rand))
 const y=(x:number,z:number)=>terrainHeight(t,x,z)
 const tint=[0xdeaf67,0xcb984d,0xccc569,0xbd8a42,0xb99a5a]
 for(let i=0;i<138;i++){
  const x=rand()*65-6.5,z=(i%2?-1:1)*(.92+3.1*rand())
  const r=.058+rand()**2*.219
  yard.part(grass[i%5],[x,y(x,z)-r*.081,z],tint[i%5],'earth',[r,r,r],turn(0,.41*rand(),0))
 }
 scrub(yard.parent,t)
}
export function desert(parent:T.Group,t:TerrainSpec,change:()=>void){
 const yard=new Yard(parent,change)
 posts(yard,t);research(yard,t);geology(yard,t);verge(yard,t)
 yard.finish('沙地试验场')
}
