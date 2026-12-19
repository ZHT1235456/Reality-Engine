import * as T from 'three'
import {noiseSource, type Yard} from './construction.ts'

// The texture is shared by the grove. Generate a twig hierarchy once,
// including its negative space, and alpha-test the silhouette at draw time.
function sprays(){
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=512
 const c=canvas.getContext('2d')!,rnd=noiseSource(719)
 c.lineCap='round'
 function shoot(x:number,y:number,a:number,len:number,level:number){
  const endX=x+len*Math.sin(a),endY=y-len*Math.cos(a)
  c.strokeStyle=['#b5c6a2','#939c79','#686142'][level];c.lineWidth=[3,5,9][level]
  c.beginPath();c.moveTo(x,y);c.lineTo(endX,endY);c.stroke()
  const count=level===2?30:level===1?18:22
  for(let i=0;i<count;i++){
   const t=(i+rnd())/count,s=i%2?-1:1,b=a+s*(.43+.6*rnd())
   const u=x+(endX-x)*t,v=y+(endY-y)*t
   if(level)shoot(u,v,b,len*(level===2?.48:.32)*(1-.76*t)*(.64+.42*rnd()),level-1)
   else{
    const l=5+rnd()*12
    c.strokeStyle=['#92a287','#a7be82','#dadbaf','#748964'][Math.floor(rnd()*4)]
    c.lineWidth=1.8+rnd()*2.5
    c.beginPath();c.moveTo(u,v);c.lineTo(u+Math.sin(b)*l,v-Math.cos(b)*l);c.stroke()
   }
  }
 }
 shoot(256,509,0,476,2)
 const texture=new T.CanvasTexture(canvas)
 texture.anisotropy=4
 return texture
}
export function conifers(y:Yard){
 const pos:number[]=[],uv:number[]=[],index:number[]=[],colors:number[]=[]
 function pine(x:number,h:number,z:number,s:number,seed:number){
 const near=Math.abs(z)<7&&x>-6&&x<22,rnd=noiseSource(seed+84)
 const bark=0x523727
 y.rod([x,h+s*.445,z],.018*s,1.01*s,bark,'earth',undefined,near?10:6,.16)
 const tint=new T.Color([0x587655,0x456855,0x687948,0x58725b][seed%4])
 const layers=near?16:11,spread=.19+.12*rnd(),start=.16+.15*rnd()
 for(let j=0;j<layers;j++){
  const k=j/layers,n=near?8:6
  for(let i=0;i<n;i++){
   const a=i*2*Math.PI/n+j*2.399+rnd()*.52
   const dx=Math.cos(a),dz=Math.sin(a)
   const v=h+s*(start+(.965-start)*k+rnd()*.054)
   const r=s*spread*(1-.88*k)*(.55+.53*rnd())
   const rise=r*(k*.75-.48+.38*rnd())+.027*s
   if(near&&j<9)y.pipe([x,v,z],[x+dx*r*.71,v+rise*.71,z+dz*r*.71],.0027*s,bark,'earth',4)
   for(const twist of [rnd()*.65-.325,1.1+rnd()*.65]){
    const base=pos.length/3,shade=(.67+.47*k)*(.82+rnd()*.45)
    for(const t of [0,.55,1])for(const side of [-1,1]){
     const w=side*(.44*r+.022*s)
     pos.push(x+dx*r*t-dz*w*Math.cos(twist),v+rise*t-.105*r*Math.sin(t*Math.PI)+w*Math.sin(twist),z+dz*r*t+dx*w*Math.cos(twist))
     uv.push(side>0?1:0,t)
     const value=shade*(.6+.63*t)
     colors.push(tint.r*value,tint.g*value,tint.b*value)
    }
    for(const b of [base,base+2])index.push(b,b+2,b+1,b+1,b+2,b+3)
   }
  }
 }
 }
 function finish(){
  const g=new T.BufferGeometry()
  for(const [key,values,n] of [['position',pos,3],['color',colors,3],['uv',uv,2]] as const)
   g.setAttribute(key,new T.Float32BufferAttribute(values,n))
  g.setIndex(index);g.computeVertexNormals()
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({map:sprays(),alphaTest:.29,side:T.DoubleSide,vertexColors:true,roughness:1}))
  mesh.name='松林 · 针叶';mesh.receiveShadow=true;y.parent.add(mesh)
 }
 return {pine,finish}
}
