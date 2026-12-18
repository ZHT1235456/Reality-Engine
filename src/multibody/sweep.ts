import {Joint,type Row} from './joints.ts'
import type {Body} from '../dynamics/body.ts'
import type {V} from '../math/linear.ts'

type Term=Row['J'][number]
type Equation={solve():void}

/** Fixed visitation order PGS for the ordinary two-body joint rows.
 * Momentum is the primary angular state. Recompute w from the updated L
 * just as the scalar reference does, instead of accumulating delta-w. */
function speed(j:Term){
 const v=j.body.v,w=j.body.w,p=j.v,q=j.w
 return (p[0]*v[0]+p[1]*v[1]+p[2]*v[2])+(q[0]*w[0]+q[1]*w[1]+q[2]*w[2])
}
function update(j:Term,step:number){
 const b=j.body
 if(!b.mass)return
 const p=j.v,q=j.w,v=b.v,w=b.w,L=b.L,m=b.invI,s=step*b.invMass
 v[0]+=p[0]*s;v[1]+=p[1]*s;v[2]+=p[2]*s
 const x=L[0]+=q[0]*step,y=L[1]+=q[1]*step,z=L[2]+=q[2]*step
 w[0]=m[0]*x+m[1]*y+m[2]*z
 w[1]=m[3]*x+m[4]*y+m[5]*z
 w[2]=m[6]*x+m[7]*y+m[8]*z
}
function relax(rows:Row[]){
 for(let i=0;i<rows.length;i++){
  const row=rows[i],a=row.J[0],b=row.J[1]
  const err=row.bias+row.softness*row.lambda+speed(a)+speed(b)
  const next=Math.min(row.hi,Math.max(row.lo,row.lambda-err/row.denom))
  const step=next-row.lambda
  row.lambda=next
  if(step===0)continue
  update(a,step);update(b,step)
 }
}
const copy=(v:V):V=>[v[0],v[1],v[2]]
/** Clone the three mutable vectors once per participating body so that
 * observers, pre-step acceleration and midpoint snapshots retain values.
 * Mixed constraints and overridden solvers must retain their own updates. */
export function pairSweep(groups:Equation[],contacts:Equation[],iterations:number){
 const rows:Row[]=[],touched=new Set<Body>()
 for(const group of groups){
  if(!(group instanceof Joint)||group.solve!==Joint.prototype.solve)return false
  for(const row of group.rows){
   if(row.J.length!==2)return false
   rows.push(row)
   touched.add(row.J[0].body);touched.add(row.J[1].body)
  }
 }
 for(const b of touched)if(b.invMass){
  b.v=copy(b.v);b.L=copy(b.L);b.w=copy(b.w)
 }
 for(let k=0;k<iterations;k++){
  relax(rows)
  for(let i=0;i<contacts.length;i++)contacts[i].solve()
 }
 return true
}

/** Interleave eligible blocks with custom mechanisms. This is opt-in:
 * custom solvers must not keep borrowed references to the three velocity
 * vectors across iterations or swap in shared arrays during solve(). */
export function mixedSweep(groups:Equation[],contacts:Equation[],iterations:number){
 const touched=new Set<Body>(),blocks:(Row[]|Equation)[]=[]
 let batch:Row[]|undefined
 for(const group of groups){
  if(group instanceof Joint&&group.solve===Joint.prototype.solve&&group.rows.every(r=>r.J.length===2)){
   if(!batch)blocks.push(batch=[])
   for(const row of group.rows){
    batch.push(row)
    touched.add(row.J[0].body);touched.add(row.J[1].body)
   }
  }else{
   blocks.push(group);batch=undefined
  }
 }
 if(!touched.size)return false
 for(const b of touched)if(b.invMass){
  b.v=copy(b.v);b.L=copy(b.L);b.w=copy(b.w)
 }
 for(let k=0;k<iterations;k++){
  for(let i=0;i<blocks.length;i++){
   const block=blocks[i]
   if(Array.isArray(block))relax(block)
   else block.solve()
  }
  for(let i=0;i<contacts.length;i++)contacts[i].solve()
 }
 return true
}
