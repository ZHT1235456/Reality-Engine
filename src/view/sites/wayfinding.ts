import * as T from 'three'
import {mesh,texture} from '../resources.ts'
import {Yard,noiseSource} from './construction.ts'
import type {V} from '../../math/linear.ts'

export const steel=0x849199,ink=0x162330,safety=0xffb51e,rust=0x9b4326,ice=0xe2e7e2,vermilion=0xe43f22
/** Local +Z is the outward face. One texture per enamel plate. */
export function sign(y:Yard,p:V,w:number,h:number,yaw:number,title:string,caption:string,tint='#ffbe30',bg='#14222c'){
 const ratio=w/h,nx=512,ny=Math.ceil(nx/ratio)
 const map=texture(nx,ny,c=>{
  c.fillStyle=bg;c.fillRect(0,0,nx,ny)
  c.strokeStyle='#b7c2bf';c.lineWidth=2;c.strokeRect(6,6,nx-12,ny-12)
  c.fillStyle=tint;c.fillRect(14,15,17,ny-30)
  c.textBaseline='middle';c.font='900 '+Math.round(ny*.54)+'px "Arial Black", Arial, sans-serif'
  c.fillText(title,47,.389*ny,435)
  c.fillStyle='#ecede9';c.font='bold '+Math.round(ny*.18)+'px Consolas, monospace'
  c.fillText(caption,50,.772*ny,424)
  c.fillStyle='#6f797e'
  for(const u of [11,nx-11])for(const v of [11,ny-11]){
   c.beginPath();c.arc(u,v,3.4,0,2*Math.PI);c.fill()
  }
 })
 const m=mesh(y.parent,new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.56,metalness:.19}),p)
 m.name='设备标志 · '+title;m.rotation.y=yaw;m.castShadow=false
}
/** Ring of terrain outside the simulated working area. */
export function horizon(y:Yard,temperature=0){
 const g=new T.BufferGeometry(),index:number[]=[],p:number[]=[],col:number[]=[],noise=noiseSource(61)
 const steps=180,layers=6
 for(let i=0;i<=steps;i++){
  const a=i/steps*Math.PI*2
  for(let j=0;j<=layers;j++){
   const r=58+j*8
   const height=2+j*(1.7+.85*Math.sin(a*6+j*.3)+.61*Math.cos(13*a)+.42*Math.sin(a*32+j*.38))+.93*(i===0||i===steps?0:noise())
   p.push(r*Math.cos(a),j?height:-12,r*Math.sin(a))
   const c=new T.Color(temperature?0x78685a:0x566659).multiplyScalar(.56+j*.1)
   col.push(c.r,c.g,c.b)
   if(i&&j){
    const k=i*(layers+1)+j,m=k-layers-1
    index.push(m-1,k-1,k,k,m,m-1)
   }
  }
 }
 g.setIndex(index);g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('color',new T.Float32BufferAttribute(col,3));g.computeVertexNormals()
 y.part(g,[0,0,0],0xffffff,'earth')
}
