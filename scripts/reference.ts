import {Beam,rectangle} from '../src/fem/beam.ts'
import {property} from '../src/materials/database.ts'
import {Tetrahedra,regularBox} from '../src/fem/tetra.ts'
import {FastElastic} from '../src/fem/assembly.ts'
import {vec} from '../src/math/sparse.ts'
import {World} from '../src/dynamics/world.ts'
import {GroundPad} from '../src/constraints/pad.ts'
import {sphere} from '../src/geometry/shapes.ts'
import {writeFileSync,mkdirSync} from 'node:fs'
const E=property('al6061','E'),rho=property('al6061','rho'),nu=property('al6061','nu')
const beams=[4,8,16].map(n=>{
 const L=.55,t=.006,w=.038,tip=.043,b=new Beam(L,n,rectangle(w,t,E,rho),'cantilever',tip)
 return {L,n,t,w,tip,E,rho,eigenHz:b.modes(4).map(m=>m.hz!),pcr:b.modes(1,true)[0].value,static:b.static(b.pointLoad(-12)).x[n*2]}
})
const mesh=regularBox([.125,.039,.025],[6,2,2]),s=new Tetrahedra(mesh,rho),fixed=new Map<number,number>(),f=vec(s.size)
mesh.nodes.forEach(([x,y,z],i)=>{
 if(x===0)for(let j=0;j<3;j++)fixed.set(3*i+j,j===2?.0001*y:0)
 else if(x>.124){
  f[3*i]=125/9;f[3*i+1]=12.3*z-4;f[3*i+2]=5.9*y+2
 }
})
const sol=new FastElastic(s).solve({E,nu},f,fixed)
const tet={mesh,E,nu,rho,f:Array.from(f),fixed:[...fixed],u:Array.from(sol.x),reaction:Array.from(sol.reactions)}
const pad=[1200,2400,4800,9600,19200,38400].map(hz=>{
 const m=.35,v=-3,r=.009,area=Math.PI*.011**2,modulus=4e6,eta=.24
 const w=new World({gravity:[0,0,0],iterations:8,midpointConstraints:true})
 const b=w.add({id:'test',mass:m,p:[0,.011,0],v:[0,v,0],shape:sphere(r)})
 const p=new GroundPad(b,b.p,r,area,modulus,eta,0)
 w.constraints.push(p)
 for(let i=0;i<hz*.016;i++)w.step(1/hz)
 return {m,v,r,area,modulus,eta,hz,peak:p.peak,rebound:b.v[1],maximum:p.maximum}
})
mkdirSync('reports/runs',{recursive:true})
writeFileSync('reports/runs/ref-input.json',JSON.stringify({beams,tet,pad}))
