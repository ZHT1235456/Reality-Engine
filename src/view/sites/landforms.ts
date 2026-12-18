import * as T from 'three'
import {relief} from '../../environment/relief.ts'
import {type V} from '../../math/linear.ts'
import {Yard,turn,noiseSource,type Coating} from './construction.ts'

export function surface(nx:number,nz:number,at:(i:number,j:number,id:number)=>V,
 paint:(p:V,i:number,j:number,id:number)=>T.Color,scale:number){
 const g=new T.BufferGeometry(),index:number[]=[],count=(nx+1)*(nz+1)
 const pos=new Float32Array(3*count),rgb=new Float32Array(3*count),uv=new Float32Array(count*2)
 for(let j=0,k=0;j<=nz;j++)for(let i=0;i<=nx;i++,k++){
  const p=at(i,j,k)
  pos.set(p,3*k)
  paint(p,i,j,k).toArray(rgb,3*k)
  uv[2*k]=p[0]/scale;uv[2*k+1]=-p[2]/scale
  const n=k+nx+1
  if(i<nx&&j<nz)index.push(k,n,k+1,k+1,n,n+1)
 }
 g.setAttribute('position',new T.BufferAttribute(pos,3))
 g.setAttribute('color',new T.BufferAttribute(rgb,3))
 g.setAttribute('uv',new T.BufferAttribute(uv,2))
 g.setIndex(index);g.computeVertexNormals()
 return g
}
const stones=new Map<number,T.IcosahedronGeometry>()
export function stoneBatch(yard:Yard,n:number,point:(i:number)=>V,
 size:()=>V,colors:number[],cover:Coating='stone',seed=117){
 const rnd=noiseSource(seed)
 for(let i=0;i<n;i++){
  const j=i%6
  if(!stones.has(j)){
   const geo=new T.IcosahedronGeometry(1,j%4===0?2:1)
   const pos=geo.getAttribute('position'),tint=[]
   for(let k=0;k<pos.count;k++){
    const x=pos.getX(k),y=pos.getY(k),z=pos.getZ(k)
    const t=1+.3*relief(x+y,y-z,j*31)
    pos.setXYZ(k,t*x+.16*y,t*y,t*z)
    const v=.65+.35*y
    tint.push(v,v,v)
   }
   geo.setAttribute('color',new T.Float32BufferAttribute(tint,3))
   geo.computeVertexNormals();stones.set(j,geo)
  }
  yard.part(stones.get(j)!,point(i),colors[Math.floor(rnd()*colors.length)],cover,size(),
   turn(rnd()*.64,rnd()*6.28,rnd()*.56))
 }
}
