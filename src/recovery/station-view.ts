import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {Yard,across,vertical,turn} from '../view/sites/construction.ts'
import {sign} from '../view/sites/wayfinding.ts'
import {mesh,texture} from '../view/resources.ts'
import type {V} from '../math/linear.ts'
import type {StationFrame} from './run.ts'
import {site} from './spec.ts'

const base=0x192939,navy=0x2a4256,grey=0x869ca8,pearl=0xd4dee2,white=0xf2f5ee,metal=0xc8d8e3
const cyan=0x2adec5,blue=0x408adb,stripe=0xedc977,black=0x0e1721
const up=turn(0,0,0),front=turn(Math.PI*.5,0,0)
const pi=Math.PI
function rounded(y:Yard,pos:V,size:V,c:number,r=.04){
 y.part(new RoundedBoxGeometry(...size,2,r),pos,c,'paint')
}
function flange(y:Yard,x:number,h:number,z:number,r:number,axis:'x'|'y'|'z'='y'){
 const rot=axis==='x'?across:axis==='z'?vertical:up
 const pt=(a:number,b:number,l:number):V=>axis==='x'?[x+l,h+a,z+b]:axis==='y'?[x+a,h+l,z+b]:[x+a,h+b,z+l]
 y.rod([x,h,z],r*1.31,.13,base,'paint',rot,36)
 for(const s of [-1,1]){
  y.rod(pt(0,0,.043*s),r*1.44,.054,grey,'steel',rot,40)
  for(let i=0;i<10;i++){
   const a=i*pi/5
   y.rod(pt(r*1.225*Math.sin(a),r*1.225*Math.cos(a),.079*s),r*.102,.032,metal,'steel',rot,6)
  }
 }
}
function rail(y:Yard,a:V,b:V,n:number){
 for(let i=0;i<=n;i++){
  const x=a[0]+(b[0]-a[0])*i/n,z=a[2]+(b[2]-a[2])*i/n,h=a[1]
  y.rod([x,h+.39,z],.024,.78,pearl,'steel')
  y.box([x,h+.036,z],[.096,.072,.096],navy)
  y.rod([x,h+.2,z],.026,.22,stripe)
 }
 for(const dy of [.37,.78])y.pipe([a[0],a[1]+dy,a[2]],[b[0],b[1]+dy,b[2]],dy<.4?.018:.032,dy<.4?metal:stripe,dy<.4?'steel':'paint',12)
}
function stand(y:Yard){
 // Left inner dimensions 7.50 x 5.20 m, right 3.00 x 4.00 m.
 const center=-.12
 rounded(y,[center,-.47,-.15],[12.1,.34,6.45],black,.12)
 rounded(y,[center,-.31,-.15],[12.02,.12,6.38],navy,.04)
 rounded(y,[center,-.16,-.15],[11.8,.25,6.22],grey,.045)
 for(let j=0;j<19;j++){
  const x=-5.62+j*.606
  y.box([x,-.365,3.065],[.47,.093,.025],j%3?navy:grey)
  for(const a of [-1,1])y.rod([x+a*.18,-.355,3.084],.022,.021,metal,'steel',front,6)
 }
 for(const [i,x0,w,z] of [[0,-5.5,7.5,2.6],[1,2.18,3,2]]){
  const x=x0+w/2
  y.box([x,-.045,0],[w,.09,2*z],0x7395a5,'mortar')
  y.box([x,1,-z-.085],[w,.01+2,.17],0x7a8991,'mortar')
  y.box([x,2.014,-z-.085],[w,.068,.23],pearl)
  for(let j=0;j<=w*2;j++)y.box([x0+j*.5,.003,0],[.009,.006,2*z],navy)
  for(let j=-z+.32;j<z;j+=.5)y.box([x,.003,j],[w,.006,.008],navy)
  y.box([x,.06,z+.07],[w,.12,.14],base)
  y.box([x,2.001,z+.07],[w,.07,.14],navy)
  y.box([x,2.045,z+.07],[w,.02,.145],metal,'steel')
  for(let j=0;j<=(i?2:5);j++){
   const xx=x0+j*1.5
   y.box([xx,1,z+.05],[.052,1.955,.08],metal,'steel')
   for(const a of [.12,1.92]){
    y.box([xx,a,z+.086],[.11,.14,.078],navy)
    y.rod([xx,a,z+.131],.028,.017,metal,'steel',front,6)
   }
  }
  for(const h of [site.safe,site.crest])for(let j=0;j<w/.25;j++)y.box([x0+.123+j*.25,h,z+.018],[.17,.013,.01],h===site.safe?0x72ffcc:0xf18c78)
  const meter=x0+.245
  y.box([meter,1,z+.03],[.207,1.991,.018],white)
  for(let j=0;j<=40;j++){
   const len=j%10===0?.19:j%2===0?.115:.061
   y.box([meter-.099+len/2,j*.05,z+.041],[len,j%10?.014:.027,.012],j===10?0x07856e:base)
  }
  for(let j=0;j<=w/.75;j++){
   const x1=x0+j*.75
   y.box([x1,1,-z+.019],[.038,1.98,.041],navy)
   y.box([x1,1.97,-z+.032],[.14,.048,.056],metal,'steel')
  }
  sign(y,[x0+.83,-.10,z+.165],1.5,.221,0,i?'02   WET WELL':'01   FOREBAY',i?'12 M²    /    PUMP INTAKE':'39 M²    /    RETENTION','#67ebd2')
 }
 y.box([-5.59,1,0],[.18,2,5.56],grey,'mortar')
 y.box([-5.59,2.015,0],[.23,.07,5.56],pearl)
 for(let i=0;i<5;i++){
  const z=-2.42+1.2*i
  y.box([-5.74,1,z],[.16,2.04,.096],navy)
  y.box([-5.78,.24,z],[.22,.49,.159],base)
  y.box([-5.747,1.93,z],[.19,.134,.17],metal,'steel')
 }
 y.box([5.28,1,0],[.2,2,4.34],grey,'mortar')
 y.box([2.09,1,-2.31],[.18,2,.62],grey)
 y.box([2.09,1,2.31],[.18,2,.62],grey)
 // High-side service deck and cabinets.
 y.box([-.18,2.012,-2.943],[11.19,.122,.72],base)
 for(let j=0;j<137;j++)y.box([-5.665+j*.081,2.083,-2.914],[.043,.026,.59],grey,'steel')
 rail(y,[-5.69,2.079,-3.267],[5.32,2.079,-3.267],10)
 rail(y,[-5.614,2.04,-2.63],[-5.614,2.04,1.24],4)
 for(const z of [1.62,2.18]){
  y.pipe([-5.29,.11,z],[-5.29,2.47,z],.032,metal)
  y.path([[-5.29,2.38,z],[-5.31,2.57,z],[-5.5,2.57,z],[-5.57,2.35,z],[-5.57,2,z]],.034,metal)
 }
 for(let j=0;j<9;j++)y.pipe([-5.29,.17+.26*j,1.62],[-5.29,.17+.26*j,2.18],.03,metal)
 for(let j=0;j<2;j++){
  const z=-1.73+j*1.46
  y.pipe([-6.05,1.45,z],[-5.13,1.45,z],.285,navy,'paint',40)
  flange(y,-5.41,1.45,z,.285,'x')
  y.rod([-5.125,1.45,z],.235,.019,black,'dark',across,36)
  y.ring([-5.12,1.45,z],.266,.029,metal,'steel',turn(0,pi/2,0))
  for(let k=-2;k<=2;k++)y.pipe([-5.109,1.27,z+.068*k],[-5.109,1.63,z+.068*k],.012,metal)
 }
 for(let j=0;j<3;j++){
  const x=-4.21+1.04*j
  rounded(y,[x,2.773,-2.74],[1,1.396,.507],pearl)
  y.box([x,2.778,-2.481],[.914,1.292,.034],navy)
  y.box([x,2.644,-2.46],[.863,.969,.017],grey)
  y.box([x+.34,2.67,-2.447],[.045,.25,.05],base)
  for(let k=0;k<6;k++)y.box([x-.1,2.26+k*.054,-2.446],[.5,.022,.028],base)
  y.box([x-.141,2.91,-2.44],[.299,.16,.027],black)
  for(let k=0;k<5;k++)y.box([x-.24+k*.05,2.9,-2.416],[.021,.09-.009*k,.017],cyan)
  sign(y,[x-.111,3.26,-2.46],.636,.212,0,'0'+(j+1)+'   /   '+'ABC'[j],'SWITCHGEAR','#72d9f3')
 }
 for(let j=0;j<3;j++){
  y.path([[-1.64,2.3+j*.09,-2.751],[.1,2.3+j*.09,-2.751],[.45,2.26+j*.07,-2.825],[1.92,2.26+j*.07,-2.825]],.035,j===0?cyan:navy,'paint',28,10)
 }
 y.box([.345,2.555,-2.51],[1.98,.795,.13],base)
 sign(y,[.345,2.555,-2.436],1.946,.756,0,'SB   /   03','STORMWATER     •     LIFT STATION','#6be9db')
}

function machinery(y:Yard,x:number,z:number,dc:boolean){
 const coat=dc?0x218f9a:0x2b62ab
 // Check valve, volute, suction strainer, support head and motor jacket.
 for(const a of [-1,1]){
  y.box([x+.444*a,1.12,z],[.106,2.24,1.02],navy)
  y.box([x,2.069,z+.399*a],[1.26,.146,.126],metal,'steel')
 }
 y.rod([x,.186,z],.342,.329,black,'dark',up,48)
 for(let i=0;i<32;i++){
  const phi=i*pi/16
  y.rod([x+.349*Math.cos(phi),.186,z+.349*Math.sin(phi)],.016,.309,grey,'steel')
 }
 for(const h of [.039,.31,.588])y.rod([x,h,z],.38,.062,metal,'steel',up,48)
 y.rod([x,.457,z],.354,.265,coat,'paint',up,48)
 y.rod([x,1.345,z],.236,1.524,coat,'paint',up,32)
 flange(y,x,.79,z,.233);flange(y,x,1.72,z,.233)
 y.rod([x,2.179,z],.51,.136,navy,'paint',up,48)
 for(let i=0;i<12;i++){
  const phi=i*pi/6
  y.rod([x+.448*Math.cos(phi),2.26,z+.448*Math.sin(phi)],.031,.058,metal,'steel',up,6)
 }
 y.rod([x,2.42,z],.306,.36,black,'steel',up,40)
 for(let i=0;i<6;i++){
  const phi=pi*i/3
  y.box([x+.33*Math.cos(phi),2.416,z+.33*Math.sin(phi)],[.087,.36,.087],grey,'steel',turn(0,-phi,0))
 }
 y.rod([x,3.023,z],.336,.93,coat,'paint',up,48)
 for(let i=0;i<30;i++){
  const phi=pi*i/15
  y.box([x+.36*Math.cos(phi),3.012,z+.36*Math.sin(phi)],[.087,.744,.026],coat,'paint',turn(0,-phi,0))
 }
 for(const h of [2.598,3.427])y.rod([x,h,z],.425,.084,pearl,'steel',up,48)
 y.rod([x,3.526,z],.405,.13,navy,'paint',up,48,.91)
 y.ring([x,3.586,z],.334,.019,metal)
 y.rod([x,3.61,z],.07,.077,metal,'steel',up,6)
 for(let i=-4;i<=4;i++)y.pipe([x+.065*i,3.66,z-.16],[x+.065*i,3.66,z+.16],.008,grey)
 rounded(y,[x,3.026,z+.39],[.392,.468,.161],base,.032)
 sign(y,[x,3.015,z+.474],.346,.278,0,dc?'P2':'P1',dc?'DC AUX':'AC VFD',dc?'#63efcb':'#94caff')
 y.path([[x-.19,2.91,z+.405],[x-.331,2.857,z+.39],[x-.461,2.63,z+.39],[x-.536,2.314,z+.36],[x-.536,2.206,z+.27]],.026,black,'dark',22,10)
 // Pressure riser with continuous, rounded elbows to the outside line.
 const rx=4.725
 y.pipe([x,.442,z],[rx,.442,z],.159,coat,'paint',32)
 y.path([[rx-.34,.442,z],[rx-.12,.454,z],[rx-.023,.532,z],[rx,.68,z],[rx,.99,z]],.16,coat,'paint',26,24)
 y.pipe([rx,.95,z],[rx,2.531,z],.16,coat,'paint',32)
 flange(y,rx,1.753,z,.16)
 y.path([[rx,2.515,z],[rx,2.73,z],[rx+.053,2.87,z],[rx+.194,2.93,z],[rx+.4,2.93,z]],.16,coat,'paint',24,24)
 y.pipe([rx+.388,2.93,z],[5.957,2.93,z],.16,coat,'paint',32)
 flange(y,5.184,2.93,z,.16,'x')
 y.rod([5.901,2.93,z],.214,.104,metal,'steel',across,40)
 y.rod([5.958,2.93,z],.143,.021,black,'dark',across,40)
 y.rod([5.521,2.93,z],.215,.297,navy,'paint',across,32)
 y.pipe([5.521,3.1,z],[5.521,3.42,z],.036,metal)
 y.rod([5.521,3.142,z],.096,.109,grey,'steel',up,8)
 y.ring([5.521,3.427,z],.219,.022,dc?cyan:blue,'paint')
 for(let i=0;i<3;i++)y.pipe([5.521,3.427,z],[5.521+.219*Math.cos(i*2*pi/3),3.427,z+.219*Math.sin(i*2*pi/3)],.014,metal)
}
function grate(y:Yard){
 // Transverse screen in the shared opening and its travelling chain.
 for(let i=0;i<=44;i++){
  const z=(i-22)*.09
  y.box([2.09,1,z],[.12,2,.025],metal,'steel')
 }
 for(const h of [.09,1.034,1.92])y.box([2.09,h,0],[.147,.082,4.02],navy)
 for(const z of [-2,2]){
  y.box([2.09,1.164,z],[.253,2.328,.16],base)
  y.rod([2.09,2.21,z],.172,.21,grey,'steel',front,28)
  y.rod([2.09,2.21,z],.074,.27,metal,'steel',front,6)
 }
 y.pipe([2.09,2.21,-2.385],[2.09,2.21,2.06],.044,metal)
 y.rod([2.09,2.222,-2.349],.192,.403,blue,'paint',front,28)
 for(const s of [-1,1])y.box([2.09+s*.205,2.04,0],[.121,.108,4.01],grey,'steel')
 for(let k=0;k<31;k++)y.box([2.09,2.101,(k-15)*.13],[.515,.037,.097],metal,'steel')
 y.box([2.124,1.138,2.412],[.207,1.792,.252],navy)
 for(let i=0;i<14;i++)y.box([2.124,.346+i*.118,2.546],[.211,.045,.013],stripe,'paint',turn(0,0,.23))
}
function liquid(root:T.Group,left:number,length:number,width:number,c:number){
 const x=left+length*.5
 // Planar surface under the well-mixed control-volume assumption. No
 // waves, caustic motion or particles are authored by the renderer.
 const bulk=new T.MeshStandardMaterial({color:c,roughness:.22,metalness:.16,transparent:true,opacity:.69,
  side:T.FrontSide,depthWrite:false,envMapIntensity:.64})
 const skin=new T.MeshPhysicalMaterial({color:c,roughness:.14,metalness:.22,clearcoat:.78,clearcoatRoughness:.14,
  transparent:true,opacity:.69,side:T.DoubleSide,depthWrite:false,envMapIntensity:.55})
 const sides=new T.BoxGeometry(length,1,width)
 const body=mesh(root,sides,bulk,[x,0,0])
 const sheet=mesh(root,new T.PlaneGeometry(length,width),skin,[x,0,0])
 sheet.rotation.x=-Math.PI/2
 // No top or bottom triangle on the four side faces.
 const indices=body.geometry.index!
 const kept:number[]=[]
 for(const face of [0,1,4,5])for(let j=0;j<6;j++)kept.push(indices.getX(6*face+j))
 body.geometry.setIndex(kept);body.geometry.clearGroups()
 const surface=new T.MeshBasicMaterial({color:0x8eebfb,transparent:true,opacity:.78,depthWrite:false})
 const edge=mesh(root,new T.BoxGeometry(length,.022,.015),surface,[x,0,width*.5])
 for(const part of [sheet,body,edge]){part.castShadow=false;part.renderOrder=part===body?3:part===sheet?4:6}
 return (h:number)=>{
  body.position.y=h*.5;body.scale.y=h
  sheet.position.y=edge.position.y=h
 }
}

function lamp(root:T.Group,p:V,size:V){
 const mat=new T.MeshBasicMaterial({color:0x334651,toneMapped:false})
 mesh(root,new T.BoxGeometry(...size),mat,p)
 return (on:boolean,warn=false)=>mat.color.setHex(warn?0xff7779:on?0x72ffce:0x42545e)
}
function rotor(root:T.Group,x:number,z:number){
 const housing=lamp(root,[x,3.222,z+.479],[.267,.032,.016])
 const axle=new T.Group()
 axle.position.set(x,3.612,z)
 root.add(axle)
 const y=new Yard(axle,()=>{})
 for(let i=0;i<5;i++){
  const a=i*2*pi/5
  y.box([.167*Math.cos(a),0,.167*Math.sin(a)],[.224,.036,.093],grey,'steel',turn(.24,-a,0))
 }
 y.finish('风扇')
 return (on:boolean,angle:number)=>{housing(on);axle.rotation.y=angle}
}
function racks(root:T.Group){
 const teeth:((k:number)=>void)[]=[]
 for(let i=0;i<4;i++){
  const r=new T.Group()
  root.add(r)
  const y=new Yard(r,()=>{})
  y.box([0,0,0],[.098,.071,3.92],stripe)
  for(let k=0;k<42;k++)y.box([-.046,-.043,(k-20.5)*.09],[.144,.027,.024],metal,'steel')
  y.finish('清污耙')
  teeth.push((k:number)=>{
   const arc=((k+i*1.2)%4.8+4.8)%4.8,up=arc<2.4
   r.position.set(up?1.915:2.26,(up?arc:4.8-arc)*.864+.078,0)
  })
 }
 // A coverage diagram projected onto the rack. Its opacity encodes the
 // hydraulic obstruction fraction, without inventing a debris pattern.
 const film=new T.MeshStandardMaterial({color:0x655b40,transparent:true,depthWrite:false,roughness:1})
 const mask=mesh(root,new T.BoxGeometry(.012,1,3.91),film,[1.999,.5,0]);mask.castShadow=false
 return (s:StationFrame)=>{
  teeth.forEach(f=>f(s.rake))
  film.opacity=s.blocked;mask.position.y=s.fore*.5;mask.scale.y=s.fore
 }
}
function ground(stage:T.Scene){
 const map=texture(2048,2048,c=>{
  const shade=c.createRadialGradient(1024,1024,70,1024,1024,960)
  shade.addColorStop(0,'#293e50');shade.addColorStop(.35,'#1b2b3a');shade.addColorStop(1,'#0d1723')
  c.fillStyle=shade;c.fillRect(0,0,2048,2048)
  c.fillStyle='#9dc5de22'
  for(let j=0;j<32;j++){
   c.fillRect(j*64,0,1,2048);c.fillRect(0,j*64,2048,1)
   for(let i=0;i<32;i++)c.fillRect(j*64-1,i*64-1,3,3)
  }
 })
 const plane=mesh(stage,new T.PlaneGeometry(32,32),new T.MeshBasicMaterial({map,toneMapped:false}))
 plane.rotation.x=-pi/2;plane.position.y=-.656;plane.castShadow=false
 const shadow=mesh(stage,plane.geometry,new T.ShadowMaterial({opacity:.38}))
 shadow.rotation.x=-pi/2;shadow.position.y=-.654;shadow.castShadow=false
}
export class StationView{
 host:HTMLElement
 scene=new T.Scene();camera=new T.PerspectiveCamera(31,1,.08,105)
 renderer:T.WebGLRenderer
 controls:OrbitControls
 update:(s:StationFrame)=>void
 invalidate=true
 preset='home';framing=true
 pins:{p:T.Vector3;el:HTMLElement}[]=[]
 constructor(host:HTMLElement){
  this.host=host
  const scene=this.scene,r=this.renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
  r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=.96
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap
  r.outputColorSpace=T.SRGBColorSpace
  host.prepend(r.domElement)
  scene.background=new T.Color(0x0d1723)
  scene.fog=new T.FogExp2(0x10202f,.012)
  const env=new RoomEnvironment(),gen=new T.PMREMGenerator(r)
  scene.environment=gen.fromScene(env,.045).texture
  scene.environmentIntensity=.59
  env.dispose();gen.dispose()
  const sky=new T.HemisphereLight(0xd6e6ff,0x536378,1.23)
  const sun=new T.DirectionalLight(0xfff7e9,2.63)
  sun.position.set(-5,12,7)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00025;sun.shadow.normalBias=.013;sun.shadow.radius=2
  Object.assign(sun.shadow.camera,{left:-8,right:8,top:7,bottom:-7,near:.1,far:32})
  sun.shadow.camera.updateProjectionMatrix()
  const rim=new T.DirectionalLight(0xa8cfff,2.48);rim.position.set(4,4,-5)
  scene.add(sky,sun,rim);ground(scene)
  const assembly=new T.Group();scene.add(assembly)
  const y=new Yard(assembly,()=>{this.invalidate=true})
  stand(y);grate(y)
  machinery(y,3.395,-.91,false);machinery(y,3.395,.91,true)
  y.finish('南湾泵站')
  const surface=liquid(assembly,-5.5,7.5,5.2,0x056889)
  const well=liquid(assembly,2.18,3,4,0x0885a1)
  const screen=liquid(assembly,2,.18,4,0x10708b)
  const rake=racks(assembly)
  const ac=rotor(assembly,3.395,-.91),dc=rotor(assembly,3.395,.91)
  const lights=[0,1,2].map(i=>lamp(assembly,[-3.868+i*1.04,3.273,-2.437],[.085,.085,.037]))
  this.update=s=>{
   surface(s.fore);well(s.well);screen((s.fore+s.well)/2)
   ac(s.mainN>0,s.mainAngle);dc(s.auxN>0,s.auxAngle);rake(s)
   lights.forEach((f,j)=>f(!!s.bus&&s.isolated!==j+1,s.hotId===j+1&&!s.isolated))
   this.invalidate=true
  }
  const orbit=this.controls=new OrbitControls(this.camera,r.domElement)
  orbit.enableDamping=true;orbit.dampingFactor=.13;orbit.maxPolarAngle=pi*.487;orbit.minDistance=1;orbit.maxDistance=35
  orbit.addEventListener('change',()=>{this.invalidate=true})
  orbit.addEventListener('start',()=>{this.framing=false})
  new ResizeObserver(()=>this.resize()).observe(host)
  this.resize()
 }
 pin(el:HTMLElement,p:V){this.pins.push({el,p:new T.Vector3(...p)})}
 orient(mode:string){
  this.preset=mode;this.framing=true
  const pump=mode==='pump',screen=mode==='screen',top=mode==='top'
  const look=new T.Vector3(...(pump?[3.68,1.975,0]:screen?[2.02,1,.2]:[-.12,.89,0]))
  const dir=new T.Vector3(...(top?[0,1,.015]:pump?[-.26,.43,1]:screen?[-1,.48,.58]:[-.41,.535,1]))
  const size=pump?Math.max(6.15,6.03/this.camera.aspect):screen?Math.max(4.9,6.8/this.camera.aspect):Math.max(top?8.72:10.83,15.42/this.camera.aspect)
  this.controls.target.copy(look)
  this.camera.position.copy(look).addScaledVector(dir.normalize(),size/(2*Math.tan(this.camera.fov*pi/360)))
  this.controls.update();this.invalidate=true
 }
 resize(){
  const w=this.host.clientWidth,h=this.host.clientHeight
  if(!w||!h)return
  this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.setSize(w,h,false)
  this.camera.aspect=w/h;this.camera.updateProjectionMatrix()
  if(this.framing)this.orient(this.preset)
  this.invalidate=true
 }
 draw(){
  this.controls.update()
  if(!this.invalidate)return
  this.invalidate=false
  this.renderer.render(this.scene,this.camera)
  for(const {p,el} of this.pins){
   const a=p.clone().project(this.camera)
   el.hidden=!this.framing||this.preset!=='home'||Math.abs(a.x)>.85||Math.abs(a.y)>.88
   if(!el.hidden)el.style.transform='translate('+Math.round((1+a.x)*.5*this.host.clientWidth)+'px,'+Math.round((1-a.y)*.5*this.host.clientHeight)+'px) translate(-50%,-100%)'
  }
 }
}
