import {add,scale,sub,norm2,diag,madd,type M} from '../math/linear.ts'
import {contract} from '../materials/constitutive.ts'
import {Tetrahedra,oriented,type Tet} from './tetra.ts'
import {vec,type Vec} from '../math/sparse.ts'

/** Volume-weighted recovered stress and a squared stress jump indicator per cell.
 * Dörfler marking by a fraction of total squared indicators. No guaranteed error bound. */
export function markStress(s:Tetrahedra,stresses:M[],portion=.5){
 if(!(portion>0&&portion<=1&&stresses.length===s.elements.length))throw Error('Invalid adaptive indicator')
 const values=s.mesh.nodes.map(()=>diag(0))
 s.elements.forEach((e,i)=>{
  for(const node of e.nodes)values[node]=madd(values[node],stresses[i],e.volume*s.rho/(4*s.mass[node]))
 })
 const indicators=s.elements.map((e,i)=>{
  let sum=0
  for(const node of e.nodes){const d=madd(stresses[i],values[node],-1);sum+=contract(d,d)}
  return {i,value:sum*e.volume/4}
 })
 const total=indicators.reduce((t,e)=>t+e.value,0),marked=new Set<number>()
 let cumulative=0
 for(const e of indicators.slice().sort((a,b)=>b.value-a.value)){
  if(cumulative>=portion*total)break
  cumulative+=e.value;marked.add(e.i)
 }
 return {marked,total,cumulative,indicators}
}
/** Mark the longest reference edge of each chosen element. Every tetrahedron
 * sharing a split edge is bisected in the same order to avoid hanging faces. */
export function bisect(s:Tetrahedra,marked:Set<number>){
 const nodes=s.mesh.nodes.slice()
 const edges=new Map<string,[number,number]>()
 for(const id of marked){
  const e=s.elements[id]
  if(!e)throw Error('Unknown cell in refinement set')
  let longest=0,a=-1,b=-1
  for(const i of e.nodes)for(const j of e.nodes)if(i<j){
   const l=norm2(sub(nodes[i],nodes[j]))
   if(l>longest){longest=l;a=i;b=j}
  }
  edges.set(a+'/'+b,[a,b])
 }
 const inserted:[number,number][]=[]
 let entries=s.elements.map((e,i)=>({ids:e.nodes,parent:i}))
 for(const [a,b] of edges.values()){
  const mid=nodes.length
  nodes.push(scale(add(nodes[a],nodes[b]),.5))
  inserted.push([a,b])
  const out:typeof entries=[]
  for(const e of entries){
   if(!e.ids.includes(a)||!e.ids.includes(b)){out.push(e);continue}
   for(const end of [a,b]){
    const tet=e.ids.map(i=>i===end?mid:i) as Tet
    out.push({ids:oriented(nodes,tet),parent:e.parent})
   }
  }
  entries=out
 }
 const solid=new Tetrahedra({nodes,cells:entries.map(e=>e.ids)},s.rho)
 solid.state=entries.map(e=>structuredClone(s.state[e.parent]))
 function interpolate(field:Vec,width=3){
  if(!(Number.isInteger(width)&&width>0&&field.length===s.mass.length*width))throw Error('Unexpected field width')
  const out=vec(width*nodes.length)
  out.set(field)
  inserted.forEach(([a,b],m)=>{
   for(let i=0;i<width;i++)out[field.length+width*m+i]=.5*(field[a*width+i]+field[b*width+i])
  })
  return out
 }
 return {solid,interpolate,parents:entries.map(e=>e.parent),inserted}
}
