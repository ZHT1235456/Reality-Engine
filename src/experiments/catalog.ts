import {rigidExperiments} from './rigid.ts'
import {hertzExperiment} from './contact.ts'
import {mechanisms} from './mechanisms.ts'
import {flightExperiments} from './flight.ts'
import {landing} from './landing.ts'
import {structural} from './structure.ts'
import {trampoline} from './shell.ts'
import {materialPoints} from './mpm.ts'
import {vehicle} from './vehicle.ts'
import {quadruped,humanoid} from './legged.ts'
import {trail,stair} from './trail.ts'
import {tank} from './tank.ts'
import {shoal} from './shoal.ts'
import {marine} from './marine.ts'
import {survey} from './survey.ts'
import {aerial} from './aerial.ts'
import {absorber} from './absorber.ts'
import {spin} from './spin.ts'
import {thermal,endurance} from './energy.ts'
export const catalog=[...rigidExperiments,hertzExperiment,...mechanisms,...flightExperiments,landing,...structural,trampoline,materialPoints,vehicle,quadruped,humanoid,tank,marine,survey,aerial,thermal,endurance,spin,absorber,trail,stair,shoal]
export function getExperiment(id:string){
 const def=catalog.find(d=>d.id===id)
 if(!def)throw Error('Unknown experiment '+id)
 return def
}
