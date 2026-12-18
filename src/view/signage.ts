import * as T from 'three'
import {type Marking} from '../geometry/assembly.ts'
import {texture} from './resources.ts'

const css=(c:number)=>'#'+c.toString(16).padStart(6,'0')
export function signedSurface(m:Marking){
 const ratio=m.width/m.height,w=ratio>1?768:Math.max(96,Math.round(768*ratio))
 const h=ratio>1?Math.max(96,Math.round(768/ratio)):768
 const bg=css(m.base??0x142130),ink=css(m.ink??0xf5f5ef),tint=css(m.signal??0xb6ec4e)
 const map=texture(w,h,c=>{
  c.scale(w/ratio,h)
  const rect=(x:number,y:number,width:number,height:number,color=ink)=>{
   c.fillStyle=color;c.fillRect(x,y,width,height)
  }
  const path=(v:number[][],color:string)=>{
   c.beginPath();v.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=color;c.fill()
  }
  const text=(s:string,x:number,y:number,size:number,limit:number,color=ink,weight='800',font='Arial')=>{
   c.save();c.scale(.01,.01);c.fillStyle=color;c.font=weight+' '+size*100+'px '+font
   c.textBaseline='middle';c.fillText(s,x*100,y*100,Math.max(.01,limit)*100);c.restore()
  }
  const stripes=(n:number,x:number,y:number,size:number)=>{
   for(let i=0;i<n;i++){
    const u=x+i*size*.36
    path([[u,y+size],[u+size*.33,y],[u+size*.57,y],[u+.24*size,y+size]],tint)
   }
  }
  const logo=(x:number,y:number,s:number)=>{
   c.save();c.translate(x,y);c.scale(s,s)
   path([[0,1],[.32,0],[1.16,0],[1.26,.14],[1.13,.51],[.99,.62],[.68,.62],[1.02,1],[.66,1],[.31,.43],[.89,.43],[.94,.28],[.5,.28],[.27,1]],tint)
   path([[.32,1],[.4,.71],[.56,1]],tint)
   c.restore()
  }
  rect(0,0,ratio,1,bg)
  const title=m.title??'',sub=m.subtitle??''
  switch(m.design){
  case 'sidewall':{
   c.save();c.translate(.5,.5)
   for(let j=0;j<144;j++){
    const i=j%72
    if(i<17||i>55)rect(-.0017,-.49,.0034,i%6?.017:.032,i%6?ink:tint)
    c.rotate(Math.PI/72)
   }
   const arc=(line:string,phase:number,size:number,color:string)=>{
    c.save();c.rotate(phase-(line.length-1)*.5*size*1.54)
    for(const char of line){
     text(char,-size*.34,-.451,size,size*.74,color,'900','Arial')
     c.rotate(size*1.54)
    }
    c.restore()
   }
   arc(title,Math.PI*.5,.051,ink)
   arc(sub,-Math.PI*.5,.04,ink)
   c.restore()
   break
  }
  case 'brand':
   logo(.5*ratio-.47,.125,.75)
   break
  case 'identity':{
   const r=ratio>3.7?.91:.69
   if(ratio>2.3)logo(.13,.17,.65)
   const x=ratio>2.3?r+.16:.1
   text(title,x,sub?.41:.52,sub?.55:.66,ratio-x-.17)
   if(sub)text(sub,x+.012,.8,.165,ratio-x-.19,ink,'600','Consolas')
   if(ratio>5)stripes(3,ratio-.78,.15,.68)
   break
  }
  case 'plate':
  case 'warning':{
   const warn=m.design==='warning'
   rect(.045,.06,ratio-.09,.29,warn?tint:ink)
   text(title,.1,.211,.237,ratio-.2,bg)
   text(sub,.105,.56,.22,ratio-.22,ink,'bold','Consolas')
   for(let i=0;i<22;i++)rect(.102+i*.039,.75,i%3?.014:.025,.128)
   text('RE   /   '+(warn?'!':'01'),1.02,.824,.153,ratio-1.15,tint)
   break
  }
  case 'hazard':
   stripes(Math.ceil(ratio/.63)+1,-.62,-.35,1.75)
   break
  case 'checker':
   for(let i=0;i<2*ratio;i++)rect(.5*i,.5*(i%2),.5,.5,ink)
   break
  case 'scale':
   for(let i=0;i<20;i++){
    const y=i*.05
    rect(.02,y,i%5?.33*ratio:.57*ratio,.012,i%5?ink:tint)
    if(!(i%5))text(String(20-i),.65*ratio,y+.036,.095,.31*ratio,tint)
   }
   break
  case 'solar':
   for(let i=0;i<6;i++)for(let j=0;j<3;j++){
    const x=i*ratio/6+.009,y=j/3+.009,b=ratio/6-.018
    rect(x,y,b,.315,'#0d2241')
    for(let k=1;k<20;k++)rect(x,y+k*.0157,b,.002,'#425979')
    for(let k=1;k<4;k++)rect(x+k*b/4,y,.003,.315,'#8295a7')
   }
   break
  case 'traction':
   for(let i=-1;i<11*ratio;i++)for(let j=0;j<9;j++){
    const x=(i+.5*(j%2))*.092,y=.11*j
    path([[x,y+.05],[x+.036,y+.013],[x+.073,y+.05],[x+.036,y+.088]],ink)
   }
   break
  case 'grid':
   for(let i=.04;i<ratio;i+=.059)for(let j=.04;j<.99;j+=.065){
    c.fillStyle=ink;c.beginPath();c.arc(i,j,.021,0,Math.PI*2);c.fill()
   }
  }
 })
 map.name=m.design+' '+(m.title??'')
 map.wrapS=map.wrapT=T.ClampToEdgeWrapping
 const material=new T.MeshStandardMaterial({map,metalness:m.design==='solar'?.36:.07,roughness:m.design==='solar'?.17:.56})
 if(m.design==='traction'||m.design==='grid'||m.design==='sidewall'){
  material.bumpMap=map
  material.bumpScale=m.design==='traction'?.001:m.design==='sidewall'?.00042:.0025
  material.roughness=.79
 }
 return material
}
export function printFrame(g:T.BufferGeometry,m:Marking){
 const p=g.getAttribute('position'),n=g.getAttribute('normal')
 const uv=new Float32Array(2*p.count)
 for(let i=0;i<p.count;i++)if(n.getY(i)>.9){
  uv[2*i]=p.getX(i)/m.width+.5
  uv[2*i+1]=-p.getZ(i)/m.height+.5
 }
 g.setAttribute('uv',new T.BufferAttribute(uv,2))
}
