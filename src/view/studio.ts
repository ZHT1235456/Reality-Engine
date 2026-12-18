import * as T from 'three'
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import {projectedSolidAngle,rimPanel} from './emitter.ts'
import {theme,monochrome,themes,spectral} from '../ui/themes.ts'
import type {Daylight} from './sky-light.ts'
import type {Venue} from '../experiments/trials.ts'
import {studioProbe} from './reflections.ts'
import {line,mesh,texture,label3D} from './resources.ts'
import type {V} from '../math/linear.ts'

export function illuminate(scene:T.Scene,renderer:T.WebGLRenderer){
 scene.background=new T.Color(theme().fog)
 const env=studioProbe(renderer)
 scene.environment=env.texture;scene.environmentIntensity=.84
 const sun=new T.DirectionalLight(0xfff6e6,3.05)
 sun.castShadow=true;sun.shadow.mapSize.set(2048,2048)
 sun.shadow.bias=-.0002;sun.shadow.normalBias=.002;sun.shadow.radius=3
 RectAreaLightUniformsLib.init()
 const rim=new T.RectAreaLight(0xe2eaff)
 const rear=new T.Vector3(...rimPanel.axis).normalize()
 const omega=projectedSolidAngle(rimPanel.w,rimPanel.h)
 const fill=new T.HemisphereLight(0xf3f6ff,0x514c4c,.72)
 const strip=new T.DirectionalLight(0x67dfff,0);strip.position.set(-.46,.23,1.2);scene.add(strip)
 scene.add(sun,sun.target,rim,fill)
 return (target:V,span:number,day?:Daylight,site?:Venue)=>{
  if(!scene.fog)scene.fog=new T.FogExp2(theme().fog,.185/span)
  const c=sun.shadow.camera
  if(day&&site){
   const style=day.load(site)
   scene.background=day.map?.dome??new T.Color(style.fog)
   scene.environment=day.map?.dome??env.texture
   scene.backgroundRotation.y=scene.environmentRotation.y=day.map?day.yaw:0
   scene.backgroundIntensity=style.gain
   scene.environmentIntensity=day.map?style.gain:.4
   sun.intensity=1;sun.color.copy(day.color)
   rim.intensity=strip.intensity=0
   fill.intensity=day.map?0:.55
   fill.color.setHex(0xc3ddfc);fill.groundColor.setHex(0x827462)
   sun.target.position.set(...target);sun.position.copy(sun.target.position).addScaledVector(day.sun,span*4)
   c.left=c.bottom=-1.32*span;c.right=c.top=1.32*span;c.near=span*.06;c.far=span*8;c.updateProjectionMatrix()
   sun.shadow.bias=-.00005;sun.shadow.normalBias=span*.00034
   scene.fog.color.setHex(style.fog);(scene.fog as T.FogExp2).density=style.haze
   return
  }
  sun.shadow.bias=-.0002
  scene.backgroundRotation.y=scene.environmentRotation.y=0
  scene.backgroundIntensity=1
  scene.environment=env.texture
  scene.background=new T.Color(theme().fog)
  sun.color.setHex(monochrome()?0xffffff:0xfff6e6)
  rim.color.setHex(monochrome()?0xf8f8fa:0xe2eaff)
  fill.color.setHex(monochrome()?0xf7f7f7:0xf3f6ff)
  fill.groundColor.setHex(monochrome()?0x4e4e4e:0x514c4c)
  const ion=theme()===themes.ion
  sun.intensity=3.05;rim.intensity=2.55;strip.intensity=0;fill.intensity=.52;scene.environmentIntensity=.84
  if(spectral()){
   sun.color.setHex(0xe8f4ff);sun.intensity=2.75;fill.intensity=.43
   fill.color.setHex(0xe1eeff);fill.groundColor.setHex(0x3a4566)
   rim.color.setHex(ion?0xb085ff:0x6cc7ff);rim.intensity=3.05
   strip.color.setHex(ion?0x53dafe:0x89baff);strip.intensity=1.04
   scene.environmentIntensity=.72
  }
  sun.target.position.set(...target);sun.position.set(...target).addScaledVector(new T.Vector3(1.3,2,1),span)
  // Finite studio strip instead of a singular directional reflection.
  // At the subject centre the projected irradiance stays unchanged.
  const distance=span*4
  rim.width=2*rimPanel.w*distance;rim.height=2*rimPanel.h*distance
  rim.position.copy(sun.target.position).addScaledVector(rear,distance)
  rim.lookAt(sun.target.position)
  rim.intensity/=omega
  c.left=c.bottom=-span;c.right=c.top=span;c.near=span*.1;c.far=span*6;c.updateProjectionMatrix()
  sun.shadow.normalBias=span*.0005
  scene.fog.color.setHex(theme().fog);(scene.fog as T.FogExp2).density=(spectral()?.175:.145)/span
 }
}
function gridTexture(){
 const t=texture(1024,1024,c=>{
  c.fillStyle='#'+theme().floor.toString(16).padStart(6,'0');c.fillRect(0,0,1024,1024)
  for(let i=0;i<=20;i++){
    const x=i*51.2
    c.lineWidth=i%5===0?2.4:1.4;c.strokeStyle='#'+(i%5===0?theme().grid:theme().minor).toString(16)
    c.beginPath();c.moveTo(x,0);c.lineTo(x,1024);c.moveTo(0,x);c.lineTo(1024,x);c.stroke()
  }
  c.fillStyle=spectral()?'#5884a4':'#8c8f93'
  for(let i=0;i<=4;i++)for(let j=0;j<=4;j++){
   const x=i*256,y=j*256;c.fillRect(x-9,y-1,18,2);c.fillRect(x-1,y-9,2,18)
  }
 })
 t.wrapS=t.wrapT=T.RepeatWrapping
 return t
}
export function floorGrid(parent:T.Group,span:number){
 const size=span*32,unit=10**Math.floor(Math.log10(span/2.1))
 const t=gridTexture();t.repeat.set(size/(4*unit),size/(4*unit));t.center.set(.5,.5)
 const mat=new T.MeshStandardMaterial({map:t,roughness:.97,metalness:.06,envMapIntensity:.025})
 const plane=mesh(parent,new T.PlaneGeometry(size,size),mat)
 plane.rotation.x=-Math.PI/2;plane.castShadow=false
 const axes=new T.Group();parent.add(axes)
 const k=span*.00022
 line(axes,[[-span*2,k,0],[span*2,k,0]],monochrome()?0xdddddd:0xe49087,monochrome()?.17:.14)
 line(axes,[[0,k,-span*2],[0,k,span*2]],monochrome()?0xb0b0b0:0x6f9fd7,monochrome()?.2:.21)
 return {plane,axes,unit}
}
export function dropBench(parent:T.Group,h:number,r:number,span:number){
 const s=span/3.8
 const t=texture(1024,1024,c=>{
  c.translate(512,512)
  c.fillStyle='rgba(19,30,44,.32)';c.beginPath();c.arc(0,0,484,0,2*Math.PI);c.fill()
  for(const [rad,w,color] of [[86,3,'#97b2c9'],[201,2,'#718d9e'],[340,2,'#71919f'],[407,2,'#526976'],[456,4,theme().halo],[486,2,'#91a4b3']] as const){
   c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.arc(0,0,rad,0,2*Math.PI);c.stroke()
  }
  for(let i=0;i<120;i++){
   c.fillStyle=i%10===0?'#d3e8eb':'#92b3bf';c.fillRect(-1.25,412,2.5,i%10===0?30:14);c.rotate(Math.PI/60)
  }
  c.strokeStyle='#9caebf';c.lineWidth=2
  for(let i=0;i<4;i++){
   c.beginPath();c.moveTo(0,55);c.lineTo(0,375);c.stroke();c.rotate(Math.PI/2)
  }
  c.fillStyle='#a8c1ce';c.font='bold 22px Consolas';c.textAlign='center';c.fillText(' R E   /   I M P A C T    0 1 ',0,296)
 })
 const mat=new T.MeshBasicMaterial({map:t,transparent:true,opacity:.85,depthWrite:false,toneMapped:false})
 const pad=mesh(parent,new T.PlaneGeometry(1.85*s,1.85*s),mat,[0,.001*s,0]);pad.rotation.x=-Math.PI/2;pad.castShadow=false
 const k=.46*s
 const col=new T.Color(theme().mark).getHex()
 line(parent,[[-k,.003*s,k],[-k,h,k]],col,.95)
 for(const y of [.003*s,h]){
  line(parent,[[-k-.04*s,y,k+.04*s],[-k+.04*s,y,k-.04*s]],col)
  line(parent,[[-k,y,k],[0,y,0]],col,.55,s*.028)
 }
 label3D(parent,h.toFixed(3)+' m',[-k,h*.52,k],.148*s,theme().mark)
 line(parent,[[0,0,0],[0,h+r,0]],0xc9dde5,.63,.03*s)
}
