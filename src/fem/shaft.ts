import {type V} from '../math/linear.ts'
import {Tetrahedra,type Tet,type Triangle,oriented} from './tetra.ts'
import type {Elastic} from '../materials/constitutive.ts'
import {isotropic} from '../materials/database.ts'
import {vec} from '../math/sparse.ts'
import {FastElastic} from './assembly.ts'

/** Circular cross-section extruded along +X. Same vertex ordering on both sides
 * of every prism interface keeps the diagonal conforming. */
export function cylinderMesh(length:number,radius:number,axial:number,radial:number,around:number){
 if(!(length>0&&radius>0&&around>2&&[axial,radial,around].every(x=>Number.isInteger(x)&&x>0)))throw Error('Invalid shaft mesh')
 const plane:V[]=[[0,0,0]],tri:Triangle[]=[]
 const id=(k:number,j:number)=>1+(k-1)*around+(j%around)
 for(let i=1;i<=radial;i++)for(let j=0;j<around;j++){
  const a=2*Math.PI*j/around,r=radius*i/radial
  plane.push([0,r*Math.cos(a),r*Math.sin(a)])
  if(i===1)tri.push([0,id(i,j),id(i,j+1)])
  else tri.push([id(i-1,j),id(i,j),id(i,j+1)],[id(i,j+1),id(i-1,j+1),id(i-1,j)])
 }
 const n=plane.length,nodes:V[]=[],cells:Tet[]=[]
 for(let i=0;i<=axial;i++)for(const [,y,z] of plane)nodes.push([length*i/axial,y,z])
 for(let i=0;i<axial;i++)for(const t of tri){
  const [a,b,c]=t.map(j=>n*i+j).sort((a,b)=>a-b)
  cells.push(oriented(nodes,[a,b,c,c+n]),oriented(nodes,[a,b,b+n,c+n]),oriented(nodes,[a,a+n,b+n,c+n]))
 }
 return {nodes,cells,perLayer:n}
}
export function torsion(length:number,radius:number,axial:number,radial:number,around:number,angle:number,law:Elastic,rho:number){
 const mesh=cylinderMesh(length,radius,axial,radial,around),solid=new Tetrahedra(mesh,rho)
 const fixed=new Map<number,number>(),n=mesh.perLayer
 for(let i=0;i<n;i++){
  const j=i+n*axial,[,y,z]=mesh.nodes[j]
  for(let k=0;k<3;k++)fixed.set(3*i+k,0)
  fixed.set(3*j,0);fixed.set(3*j+1,-z*angle);fixed.set(3*j+2,y*angle)
 }
 const r=new FastElastic(solid).solve(law,vec(solid.size),fixed)
 const torque=(layer:number)=>{
  let T=0
  for(let j=n*layer;j<n*(layer+1);j++){
   const [,y,z]=mesh.nodes[j]
   T+=y*r.reactions[3*j+2]-z*r.reactions[3*j+1]
  }
  return T
 }
 const J=.5*Math.PI*radius**4,G=isotropic(law.E,law.nu).G
 const expected=G*J*angle/length
 const T=torque(axial),root=torque(0),field=solid.response(r.x,{...law,kind:'linear'})
 return {solid,field,r,T,root,expected}
}
