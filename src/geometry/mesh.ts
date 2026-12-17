import {cross,norm2,plus,sub,unit,type V} from '../math/linear.ts'
import {collider,type Collider,type Hull} from './shapes.ts'
/** One-sided triangle soup with explicit positive material thickness along inward normals. */
export function triangleShell(v:V[],faces:number[][],thickness:number,tag='shell'):Collider[]{
 if(!(thickness>0))throw Error('Specify positive shell thickness')
 return faces.map((f,i)=>{
  if(f.length!==3||f.some(k=>!v[k]))throw Error('Invalid triangle indices')
  const [a,b,c]=f.map(k=>v[k]),r=cross(sub(b,a),sub(c,a))
  if(norm2(r)<1e-24)throw Error('Degenerate triangle')
  const n=unit(r)
  const prism:Hull={kind:'hull',vertices:[a,b,c,plus(a,n,-thickness),plus(b,n,-thickness),plus(c,n,-thickness)],
   faces:[[0,1,2],[5,4,3],[1,0,3,4],[2,1,4,5],[0,2,5,3]]}
  return collider(prism,[0,0,0],tag+'.'+i)
 })
}
