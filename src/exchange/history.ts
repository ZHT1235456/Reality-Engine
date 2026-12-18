import {type Project,type Link,type Entity,type Geometry,type Motion,body,pose,entity,validateProject} from './model.ts'
import {compile,type Compiled} from './physical.ts'
import {type V,type Q,rotation,clamp,zero,X} from '../math/linear.ts'

export type Selection={link:number;side:'visual'|'collision';index:number}
type Revision={document:Project;selection:Selection;density:number}
export function angles(q:Q):V{
 const m=rotation(q)
 const a=Math.asin(clamp(-m[6],-1,1))
 return Math.abs(Math.cos(a))<1e-7?[0,a,Math.atan2(-m[1],m[4])]:[Math.atan2(m[7],m[8]),a,Math.atan2(m[3],m[0])]
}
export function shape(kind:'box'|'sphere'|'cylinder'|'capsule',length:number):Geometry{
 if(kind==='box')return {kind,size:[length,length*.6,length*.45]}
 if(kind==='sphere')return {kind,r:length*.5}
 return {kind,r:length*.25,length}
}
function nextName(d:Project,name:string){
 let n=d.links.length+1
 while(d.links.some(b=>b.name===name+n))n++
 return name+n
}
export const emptySelection=():Selection=>({link:0,side:'visual',index:0})
export class ProjectHistory{
 previous:Revision[]=[];following:Revision[]=[]
 current:Revision;compiled:Compiled
 constructor(d:Project,density=d.density??2700){
  const document=validateProject(d)
  this.current={document,density,selection:emptySelection()}
  this.compiled=compile(document,{density,proxy:'facets'})
  this.select(0)
 }
 get design(){return this.current.document}
 get choice(){return this.current.selection}
 get link(){return this.design.links[this.choice.link]}
 get part(){return this.link[this.choice.side]?.[this.choice.index]}
 select(link:number,side?:Selection['side'],index=0){
  const b=this.design.links[link]
  if(!b)throw Error('不存在该连杆')
  const key=side??(b.visual.length?'visual':'collision')
  this.current={...this.current,selection:{link,side:key,index:Math.max(0,Math.min(index,(b[key]?.length??0)-1))}}
 }
 replace(design:Project,choice=this.choice,density=this.current.density){
  const document=validateProject({...design,density},this.design)
  const value={document,selection:choice,density}
  this.move(value,this.previous)
  this.following=[]
 }
 move(v:Revision,stack:Revision[]){
  const compiled=compile(v.document,{density:v.density,proxy:'facets'})
  stack.push(this.current)
  if(stack.length>40)stack.shift()
  this.compiled=compiled
  this.current=v
  this.select(v.selection.link,v.selection.side,v.selection.index)
 }
 undo(){const v=this.previous.pop();if(v)this.move(v,this.following)}
 redo(){const v=this.following.pop();if(v)this.move(v,this.previous)}
 amend(changes:Partial<Link>,selection=this.choice){
  const links=this.design.links.slice()
  links[this.choice.link]={...this.link,...changes}
  this.replace({...this.design,links},selection)
 }
 modify(changes:Partial<Entity>){
  if(!this.part)throw Error('尚未选择几何件')
  const {side,index}=this.choice
  const list=[...this.link[side]??[]]
  list[index]={...list[index],...changes}
  this.amend({[side]:list})
 }
 remove(){
  if(!this.part)return
  const {side,index}=this.choice
  this.amend({[side]:this.link[side]!.filter((_,i)=>i!==index)})
 }
 add(g:Geometry,loc:V){
  const {side}=this.choice
  const list=this.link[side]??[],index=list.length
  const item=entity('新部件 '+(index+1),g,pose(loc))
  this.amend({[side]:[...list,item]},{...this.choice,index})
 }
 addLink(type:Motion['type'],size:number){
  const d=this.design,link=d.links.length
  const b=body(nextName(d,'连杆 '),this.choice.link,pose([size,0,0]))
  b.visual=[entity('连杆体 '+(link+1),shape('box',size),pose([size*.5,0,0]))]
  b.joint={type,name:'J'+link,axis:X,anchor:zero(),speed:type==='slider'?.25:2,effort:5}
  this.replace({...d,links:[...d.links,b]},{link,side:'visual',index:0})
 }
}
