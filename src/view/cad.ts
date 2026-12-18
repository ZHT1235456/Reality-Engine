import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {type Stock,type AssemblyModel,type Point2,type Hole,type Finish,spurProfile,circlePattern} from '../geometry/assembly.ts'
import {triangles,type Skin} from '../geometry/loft.ts'
import {grain,brushedMaterial,smoothFacets} from './machining.ts'
import {legalize} from '../geometry/planar.ts'
import {sub,type V} from '../math/linear.ts'
import {theme,spectral,themes} from '../ui/themes.ts'
import {printFrame,signedSurface} from './signage.ts'
import {mesh,texture,finish} from './resources.ts'
import type {ExposurePoint} from '../experiments/shutter.ts'
import type {Rig} from '../experiments/lab.ts'

function improveLids(g:T.ExtrudeGeometry){
 const {start,count}=g.groups[0],n=count/2
 const pos=g.getAttribute('position'),uv=g.getAttribute('uv')
 const points:Point2[]=[],tex:Point2[]=[],index=new Map<string,number>()
 const triangles:number[][]=[]
 for(let j=0;j<n;j+=3)triangles.push([0,1,2].map(d=>{
  const i=start+n+j+d,x=pos.getX(i),y=pos.getY(i),key=x+' '+y
  if(!index.has(key)){
   index.set(key,points.length);points.push([x,y])
   tex.push([uv.getX(i),uv.getY(i)])
  }
  return index.get(key)!
 }))
 if(!legalize(points,triangles))return
 for(let j=0;j<n;j++){
  const k=triangles[Math.floor(j/3)][j%3]
  for(const i of [start+n+j,start+j+2-2*(j%3)]){
   pos.setXY(i,...points[k]);uv.setXY(i,...tex[k])
  }
 }
 g.computeVertexNormals()
}
function plateGeometry(outline:Point2[],thickness:number,holes:Hole[],bevel:number){
 const shape=new T.Shape(outline.map(([x,z])=>new T.Vector2(x,-z)))
 shape.closePath()
 for(const h of holes){
  // Through-hole walls face inwards. They must wind counterclockwise
  // in this XY sketch, including when the outer path is already clockwise.
  const p=new T.Path();p.absarc(h.x,-h.z,h.r,0,Math.PI*2,false);shape.holes.push(p)
 }
 const b=Math.min(bevel,thickness*.2)
 const g=new T.ExtrudeGeometry(shape,{depth:thickness-2*b,steps:1,curveSegments:18,bevelEnabled:b>0,bevelSegments:2,bevelSize:b,bevelThickness:b,bevelOffset:-b})
 if(holes.length)improveLids(g)
 g.translate(0,0,-thickness/2+b);g.rotateX(-Math.PI/2)
 const uv=g.getAttribute('uv')
 for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*10,uv.getY(i)*10)
 return g
}
export function skinGeometry(s:Skin){
 const g=new T.BufferGeometry(),points:number[]=[],uv:number[]=[]
 triangles(s,(a,b,c)=>{
  for(const p of [a,b,c]){points.push(...p);uv.push(9*p[0],9*(p[1]+p[2]))}
 })
 g.setAttribute('position',new T.Float32BufferAttribute(points,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.computeVertexNormals()
 return g
}
export function stockGeometry(s:Stock):T.BufferGeometry{
 switch(s.kind){
 case 'skin':return skinGeometry(s.skin)
 case 'lathe':return new T.LatheGeometry([...s.profile,s.profile[0]].map(([r,y])=>new T.Vector2(r,y)),s.sides)
 case 'blade':{
  const pts:number[]=[],indices:number[]=[],uv:number[]=[],steps=32
  for(let i=0;i<s.sections.length;i++){
   const [r,c,beta]=s.sections[i]
   for(let j=0;j<steps;j++){
    const theta=j/steps*Math.PI*2,u=(1-Math.cos(theta))/2
    const yt=5*s.thickness*(.2969*Math.sqrt(u)-.126*u-.3516*u**2+.2843*u**3-.1036*u**4)
    const height=(yt*(j<steps/2?1:-1)+.095*u*(1-u))*c,chord=(.5-u)*c
    uv.push(r/.127,u)
    pts.push(r,height*Math.cos(beta)+chord*Math.sin(beta),s.hand*(height*Math.sin(beta)-chord*Math.cos(beta)))
    if(i>0){
     const a=(i-1)*steps+j,b=(i-1)*steps+(j+1)%steps
     if(s.hand===1)indices.push(a,b,a+steps,b,b+steps,a+steps)
     else indices.push(a,a+steps,b,b,a+steps,b+steps)
    }
   }
  }
  const end=(s.sections.length-1)*steps
  for(let j=1;j<steps-1;j++){
   if(s.hand===1)indices.push(0,j+1,j,end,end+j,end+j+1)
   else indices.push(0,j,j+1,end,end+j+1,end+j)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setIndex(indices);g.computeVertexNormals()
  return g
 }
 case 'plate':return plateGeometry(s.outline,s.thickness,s.holes,s.bevel)
 case 'block':return s.round?new RoundedBoxGeometry(...s.size,3,s.round):new T.BoxGeometry(...s.size)
 case 'ball':return new T.SphereGeometry(s.r,32,16)
 case 'tube':{
  const n=s.sides??40
  if(s.inner<=0)return new T.CylinderGeometry(s.r,s.r,s.length,n)
  const points:Point2[]=Array.from({length:n},(_,i)=>[s.r*Math.cos(2*Math.PI*i/n),s.r*Math.sin(2*Math.PI*i/n)])
  return plateGeometry(points,s.length,[{x:0,z:0,r:s.inner}],0)
 }
 case 'wire':{
  const path=new T.CatmullRomCurve3(s.path.map(v=>new T.Vector3(...v)))
  const n=Math.max(16,Math.min(200,s.path.length*4)),sides=8
  const tube=new T.TubeGeometry(path,n,s.r,sides,false)
  const points=tube.getAttribute('position')
  const ends=[0,n].map(k=>{
   // Use the exact boundary ring so exported wires are closed surfaces.
   const cap=new T.BufferGeometry(),xyz:number[]=[],uv:number[]=[],idx:number[]=[]
   for(let j=0;j<sides;j++){
    const i=k*(sides+1)+j,t=j*2*Math.PI/sides
    xyz.push(points.getX(i),points.getY(i),points.getZ(i))
    uv.push(.5+.5*Math.cos(t),.5+.5*Math.sin(t))
    if(j>1)idx.push(0,k?j:j-1,k?j-1:j)
   }
   cap.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
   cap.setAttribute('uv',new T.Float32BufferAttribute(uv,2));cap.setIndex(idx);cap.computeVertexNormals()
   return cap
  })
  const closed=mergeGeometries([tube,...ends])!
  tube.dispose();ends.forEach(g=>g.dispose())
  return closed
 }
 }
}
function weave(){
 const t=texture(256,256,c=>{
  for(let i=0;i<8;i++)for(let j=0;j<8;j++){
   c.save();c.translate(i*32+16,j*32+16)
   const orient=(i+j)%4<2
   if(orient)c.rotate(Math.PI/2)
   const g=c.createLinearGradient(-16,0,16,0)
   g.addColorStop(0,'#38404a');g.addColorStop(.45,orient?'#bdc1c3':'#868f96');g.addColorStop(1,'#353e48')
   c.fillStyle=g;c.fillRect(-16,-16,32,32);c.fillStyle='#1a232d50'
   for(let k=-16;k<16;k+=4)c.fillRect(k,-16,1.5,32)
   c.restore()
  }
 })
 t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(6,6);t.rotation=.7854
 return t
}
export function surface(type:Finish,color:number){
 switch(type){
 case 'rubber':return finish(color,.01,.87)
 case 'metal':return finish(color,.78,.29)
 case 'brushed':return new T.MeshPhysicalMaterial({color,metalness:.8,roughness:.31,anisotropy:.48})
 case 'paint':return new T.MeshPhysicalMaterial({color,roughness:.36,metalness:.22,clearcoat:.51,clearcoatRoughness:.26})
 case 'carbon':return new T.MeshPhysicalMaterial({color,map:weave(),clearcoat:.28,roughness:.39,metalness:.38})
 case 'glass':return new T.MeshPhysicalMaterial({color,transparent:true,opacity:.46,depthWrite:false,metalness:.13,roughness:.08,clearcoat:1,ior:1.5})
 case 'led':return new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.6})
 case 'matte':return finish(color,.04,.57)
 }
}
function paintGroup(p:AssemblyModel['parts'][number]){
 if(p.pbr||p.marking)return ''
 const name=p.name
 if(/石墨色中脊|锁紧箍|标识环|前部防护 · 铝合金护杠|侧壁筋|制动 · 通风盘|自锁螺帽|调节螺母|滑轨 /.test(name))return 'trim'
 if(/侧护板|上舱盖|整流外壳 · 上盖|端部导流罩/.test(name))return 'pearl'
 if(/雷达视窗|镜头 2|镜片 /.test(name))return 'lens'
 if(/大灯壳|电机座|雷达柱|转子 .*外转子/.test(name))return 'gun'
 if(/灯带 1 /.test(name))return 'glow'
 return ''
}
export type CadEntry={mesh:T.Mesh;home:T.Vector3;orientation:T.Quaternion;part:AssemblyModel['parts'][number];fixed?:boolean}
/** Per-scene cache. Textures, materials and stocks never escape a scene
 * lifetime. Imported skin identity also carries its smoothing policy. */
export class CadBank{
 /** Keep the specified component finishes independent of the workspace theme. */
 fixedFinishes=false
 /** Optional material override for geometry-only clients. */
 coating?:(part:CadEntry['part'])=>T.Material
 mats=new Map<string,T.Material>()
 geos=new Map<string|Stock,T.BufferGeometry>()
 turned=new Map<Stock,T.BufferGeometry>()
}
export class CadView{
 // Only opt in for assemblies whose local poses belong to this class.
 // Field skins and external instrumentation can modify other meshes.
 cacheRest=false
 entries:CadEntry[]=[];groups=new Map<string,T.Mesh[]>()
 model:AssemblyModel;fixedFinishes:boolean
 constructor(root:T.Group,model:AssemblyModel,cache=new CadBank()){
  this.model=model;this.fixedFinishes=cache.fixedFinishes
  const mats=cache.mats
  for(const part of model.parts){
   const process=grain(part)
   const geos:Map<string|Stock,T.BufferGeometry>=part.stock.kind==='skin'&&process==='turned'?cache.turned:cache.geos
   const print=part.marking
   const key=(print?JSON.stringify(print):'')+part.finish+part.color+paintGroup(part)+process+JSON.stringify(part.pbr??null)+(part.stock.kind==='blade'?'blade'+String(part.stock.sections.at(-1)![0]>.08):''),stock=part.stock.kind==='skin'?part.stock:JSON.stringify(part.stock)+(print?'@'+print.width+'/'+print.height:'')
   if(!mats.has(key)){
    if(cache.coating)mats.set(key,cache.coating(part))
    else if(print&&typeof document!=='undefined')mats.set(key,signedSurface(print))
    else if(part.stock.kind==='blade'&&part.stock.sections.at(-1)![0]>.08){
     const map=texture(512,32,c=>{
      const g=c.createLinearGradient(0,0,0,32)
      g.addColorStop(0,'#454647');g.addColorStop(.23,'#242527');g.addColorStop(.98,'#36373a')
      c.fillStyle=g;c.fillRect(0,0,512,32)
      c.fillStyle='#d8dbdc';c.fillRect(443,0,6,32)
      c.fillStyle='#eeeeef';c.fillRect(460,0,38,32)
      c.fillStyle='#909397';c.fillRect(419,0,3,32)
      c.fillStyle='#acadaf';c.font='bold 9px Arial';c.fillText('RE  10  /  4.7',82,19)
     })
     mats.set(key,new T.MeshStandardMaterial({map,roughness:.47,metalness:.11}))
    }else if(process){
     mats.set(key,brushedMaterial(part,process==='turned'))
    }else if(part.pbr){
     mats.set(key,new T.MeshStandardMaterial({color:part.color,metalness:part.pbr.metal,roughness:part.pbr.roughness,side:part.pbr.twoSided?T.DoubleSide:T.FrontSide}))
    }else mats.set(key,surface(part.finish,part.color))
   }
   if(!geos.has(stock)){
    const g=stockGeometry(part.stock)
    if(print)printFrame(g,print)
    if(part.stock.kind==='skin'&&(process==='turned'||part.stock.skin.smooth))smoothFacets(part.stock.skin,g)
    geos.set(stock,g)
   }
   const home=sub(part.p,model.props.center)
   const m=mesh(root,geos.get(stock)!,mats.get(key)!,home)
   if(part.stock.kind==='blade')m.material.side=T.DoubleSide
   m.quaternion.set(...part.q);m.name=part.name;m.userData.part=part.name
   if(part.finish==='glass'||part.finish==='led')m.castShadow=false
   if(!this.groups.has(part.group))this.groups.set(part.group,[])
   this.groups.get(part.group)!.push(m)
   this.entries.push({mesh:m,home:m.position.clone(),orientation:m.quaternion.clone(),part})
  }
  if(!cache.coating)this.recolor()
 }
 recolor(){
  if(this.fixedFinishes)return
  const seen=new Set<T.Material>()
  for(const {part,mesh} of this.entries){
   const mat=mesh.material as T.MeshStandardMaterial
   if(seen.has(mat)||part.stock.kind==='blade')continue
   seen.add(mat)
   const key=paintGroup(part)
   if(!key)continue
   mat.color.setHex(part.color);mat.emissive.setHex(part.finish==='led'?part.color:0)
   if(!spectral())continue
   const lime=new T.Color(theme().accent)
   if(key==='trim'){
    mat.color.copy(lime);mat.emissive.copy(lime).multiplyScalar(.18)
   }
   if(key==='pearl')mat.color.setHex(theme()===themes.ion?0x878dad:0x95a5b7)
   if(key==='gun')mat.color.setHex(0x35485a)
   if(key==='lens')mat.color.setHex(0x074087)
   if(key==='glow'){mat.color.copy(lime);mat.emissive.copy(lime)}
  }
 }
 update(explode:number,hidden:Set<string>,cut:boolean,motion:ReturnType<NonNullable<Rig['motion']>>={}){
  for(const e of this.entries){
   e.mesh.visible=!hidden.has(e.part.group)&&!hidden.has(e.part.name)&&!(cut&&e.part.role==='cover')
   const change=Object.hasOwn(motion,e.part.name)?motion[e.part.name]:Object.hasOwn(motion,e.part.group)?motion[e.part.group]:undefined
   const fixed=this.cacheRest&&!change&&!explode
   if(fixed&&e.fixed)continue
   e.fixed=fixed
   e.mesh.position.copy(e.home);e.mesh.quaternion.copy(e.orientation)
   e.mesh.scale.set(1,1,1)
   e.mesh.matrixAutoUpdate=true
   if(fixed){e.mesh.updateMatrix();e.mesh.matrixAutoUpdate=false;continue}
   if(change){
    const origin=new T.Vector3(...sub(change.pivot,this.model.props.center))
    const q=new T.Quaternion(...change.q)
    e.mesh.position.sub(origin).applyQuaternion(q).add(origin)
    if(change.stretch)e.mesh.scale.set(...change.stretch)
    if(change.offset)e.mesh.position.add(new T.Vector3(...change.offset))
    e.mesh.quaternion.premultiply(q)
    if(change.visible===false)e.mesh.visible=false
   }
   if(explode){
    const amount=e.part.role==='fastener'?1.8:e.part.role==='cover'?1.4:1
    e.mesh.position.addScaledVector(e.home,explode*amount)
   }
   if(change?.scaleAtPivot){
    const p=sub(change.pivot,this.model.props.center)
    const S=new T.Matrix4().makeScale(...change.scaleAtPivot)
    S.setPosition(...p.map((x,k)=>x*(1-change.scaleAtPivot![k])) as V)
    e.mesh.updateMatrix();e.mesh.matrix.premultiply(S);e.mesh.matrixAutoUpdate=false
   }
  }
 }
}
export function gearModel(g:T.Group,n:number,color:number){
 const r=.01*n
 const holes=[{x:0,z:0,r:.045},...circlePattern(n===20?5:6,r*.62,r*.19)]
 const gear=plateGeometry(spurProfile(n,.02,Math.PI/9,n===30?Math.PI/n:0),.065,holes,.00045)
 gear.rotateX(Math.PI/2)
 mesh(g,gear,surface('brushed',color))
 for(const [radius,inner,depth,metal] of [[.067,.036,.086,0x44586e],[.044,.026,.09,0x899aa9],[.026,0,.12,0xb6bec5]]){
  const geo=stockGeometry({kind:'tube',r:radius,inner,length:depth})
  geo.rotateX(Math.PI/2);mesh(g,geo,finish(metal,.78,.26))
 }
 for(let i=0;i<6;i++){
  const an=i*Math.PI/3
  const m=mesh(g,new T.CylinderGeometry(.006,.006,.008,6),finish(0xbcc6d8,.82,.2),[.054*Math.cos(an),.054*Math.sin(an),.045])
  m.rotation.x=Math.PI/2
 }
}
export function linkModel(g:T.Group,color:number){
 const pieces=[new RoundedBoxGeometry(.08,.9,.06,3,.014)]
 for(const y of [-.45,.45]){
  const cap=new T.CylinderGeometry(.061,.061,.055,32);cap.rotateX(Math.PI/2);cap.translate(0,y,0)
  pieces.push(cap.toNonIndexed() as RoundedBoxGeometry)
  const m=mesh(g,new T.CylinderGeometry(.034,.034,.11,32),finish(0x697f92,.85,.26),[0,y,0])
  m.rotation.x=Math.PI/2
 }
 mesh(g,mergeGeometries(pieces),surface('paint',color))
}
export function mechanismMotion(g:T.Group,id:string):((f:ExposurePoint)=>void)|undefined{
 if(id==='pendulum'){
  const rod=mesh(g,new T.CylinderGeometry(.006,.006,1,12),finish(0xb2ccce,.75,.24))
  return f=>{
   const a=new T.Vector3(...f.bodies.pivot.p),b=new T.Vector3(...f.bodies.bob.p)
   rod.position.copy(a).lerp(b,.5);rod.scale.y=a.distanceTo(b);rod.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize())
  }
 }
 if(id==='spring'){
  const path:V[]=Array.from({length:241},(_,i)=>[.088*Math.cos(Math.PI*i/12),i/240,.088*Math.sin(Math.PI*i/12)])
  const spring=mesh(g,stockGeometry({kind:'wire',path,r:.009}),finish(0xa6bcc6,.82,.27))
  for(const x of [-.135,.135])mesh(g,new T.CylinderGeometry(.012,.012,1.36,16),finish(0x869caa,.75,.25),[x,.9,0])
  return f=>{spring.position.y=f.bodies.slider.p[1]+.115;spring.scale.y=Math.max(.001,1.57-spring.position.y)}
 }
}
