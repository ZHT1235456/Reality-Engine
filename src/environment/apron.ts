import {barrier} from './installations.ts'
import type {V} from '../math/linear.ts'

export const checkpoints=[
 {x:3.6,z:.88},{x:9.6,z:-.92},{x:15.6,z:.92},{x:21.6,z:-.88}
]
export const parkX=25.8
export const gate={half:1.02,post:.098,depth:.14,height:1.96}
export type Fitting={size:V;p:V;tag:string;kind:'arch'|'foot'|'cap';number:number}
export const fixtures:Fitting[]=checkpoints.flatMap(({x,z},i)=>{
 const j=i+1,n='航门 '+j+' ',{half,post,height,depth}=gate
 const a:Fitting[]=[{p:[x,height+post/2,z],size:[depth,post,2*(half+post)],tag:n+'上梁',kind:'cap',number:j}]
 for(const s of [-1,1]){
  const y=z+s*(half+post/2)
  a.push({p:[x,height/2,y],size:[depth,height,post],tag:n+'立柱 '+s,kind:'arch',number:j},
   {p:[x,.04,y],size:[.83,.08,.33],tag:n+'配重 '+s,kind:'foot',number:j})
 }
 return a
})
export const sheds=[{x:6,z:-17,w:13,d:10,h:5.2},{x:23,z:-19,w:17,d:14,h:6.7},{x:21,z:20,w:24,d:14,h:5.8},{x:-13,z:12,w:19,d:9,h:4.5}]
export function apronColliders(){
 return [...fixtures.map(f=>barrier(f.size,f.p,f.tag)),...sheds.map(({x,z,w,h,d},i)=>barrier([w,h,d],[x,h/2,z],'机库 '+(i+1)))]
}
