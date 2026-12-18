import {plans} from '../missions/plans.ts'
import type {Values} from './lab.ts'
export function solo(id:string):Values|undefined{
 const plan=plans.find(v=>v.id===id)
 if(plan)return {...(id==="valveRun"?{pace:.68,stones:12}:{}),...(id==="tideLine"?{wave:0}:{}),survey:1,observation:0,deadline:plan.duration+90,allowance:plan.budget*2,rounds:1}
}
