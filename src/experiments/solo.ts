import {plans} from '../missions/plans.ts'
import type {Values} from './lab.ts'
export function solo(id:string):Values|undefined{
 const plan=plans.find(v=>v.id===id)
 if(plan)return {...(id==="tideLine"?{wave:0}:{}),observation:60,deadline:plan.duration+90,allowance:plan.budget*2,rounds:1}
}
