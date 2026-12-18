import {tileSide,type SandTile} from '../../environment/sand.ts'

// A quadtree leaf always has 32×32 intervals. Integer coordinates are in
// units of one solver tile. Levels meet at the SAME boundary samples.
export const divisions=2*tileSide
export type Patch={x:number;z:number;s:number;id:number;edges:number[]}
export const fieldKey=(x:number,z:number,s:number)=>(s*65536+x)*65536+z
export function sandGrid(i:number,j:number,tracks:SandTile[],inspect=false,scale=1){
 const visited=new Set<number>()
 // Keep the same world extent on successively finer solver lattices.
 // Distant recorded tracks are sampled at <=25 mm in inspection and
 // <=50 mm in perspective. The moving contact region keeps full detail.
 const smallest=(inspect?2:4)*scale,root=512*scale
 for(const tile of tracks)for(let s=smallest*2;s<=root;s*=2){
  const id=fieldKey(Math.floor(tile.i/s)*s,Math.floor(tile.j/s)*s,s)
  if(visited.has(id))break
  visited.add(id)
 }
 const leaves=new Map<number,Patch>()
 function visit(x:number,z:number,s:number){
  const id=fieldKey(x,z,s)
  const dx=Math.max(0,x-i-.5,i+.5-x-s),dz=Math.max(0,z-j-.5,j+.5-z-s)
  const radius=s*.72+.24*scale+(scale-1)*(inspect?.46:.32)
  if(s===1||!visited.has(id)&&dx*dx+dz*dz>radius**2){
   leaves.set(id,{x,z,s,id,edges:[1,1,1,1]})
   return
  }
  const h=s/2
  visit(x,z,h);visit(x+h,z,h);visit(x,z+h,h);visit(x+h,z+h,h)
 }
 for(const x of [-root,0])for(const z of [-root,0])visit(x,z,root)
 // Edge rank = neighbour step / patch step. A ratio <= 1 needs no
 // stitching on this side. All ranks are powers of two.
 function rank(x:number,z:number,s:number){
  for(let v=s*2;v<=root;v*=2){
   if(leaves.has(fieldKey(Math.floor(x/v)*v,Math.floor(z/v)*v,v)))return v/s
  }
  return 1
 }
 let changed=true
 while(changed){
  changed=false
  for(const q of leaves.values()){
   const {x,z,s}=q
   for(const [side,[i,j]] of [[x-1,z],[x+s,z],[x,z-1],[x,z+s]].entries()){
    const r=rank(i,j,s)
    q.edges[side]=r
    if(r<=4)continue
    const w=r*s,a=Math.floor(i/w)*w,b=Math.floor(j/w)*w,h=w/2
    leaves.delete(fieldKey(a,b,w))
    visit(a,b,h);visit(a+h,b,h);visit(a,b+h,h);visit(a+h,b+h,h)
    changed=true
   }
  }
 }
 return leaves
}
const indices=new Map<number,Uint16Array>()
export const stitchKey=([l,r,t,b]:number[])=>l*64**3+r*4096+t*64+b
export function sandIndices(edges:number[]){
 const key=stitchKey(edges)
 if(!indices.has(key)){
  const [l,r,t,b]=edges,N=divisions,idx:number[]=[]
  if(edges.some(r=>r>N||N%r!==0))throw Error('不兼容的砂面采样间距')
  const snap=(x:number,r:number)=>Math.round(x/r)*r
  function p(x:number,z:number){
   const i=z===0?snap(x,t):z===N?snap(x,b):x
   const j=x===0?snap(z,l):x===N?snap(z,r):z
   return i+j*(N+1)
  }
  function tri(i:number,j:number,k:number){
   if(i!==j&&j!==k&&i!==k)idx.push(i,j,k)
  }
  for(let z=0;z<N;z++)for(let x=0;x<N;x++){
   const a=p(x,z),b=p(x,z+1),c=p(x+1,z),d=p(x+1,z+1)
   // Connect a doubly stitched corner to its interior neighbour. The
   // opposite diagonal can pass through that vertex on a 2:1 seam.
   if(x===0&&z===0||x===N-1&&z===N-1){tri(a,b,d);tri(a,d,c)}
   else{tri(a,b,c);tri(c,b,d)}
  }
  indices.set(key,Uint16Array.from(idx))
 }
 return indices.get(key)!
}
