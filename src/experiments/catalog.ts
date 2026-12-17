import {rigidExperiments} from './rigid.ts'
import {hertzExperiment} from './contact.ts'
import {mechanisms} from './mechanisms.ts'
import {flightExperiments} from './flight.ts'
export const catalog=[...rigidExperiments,hertzExperiment,...mechanisms,...flightExperiments]
export function getExperiment(id:string){
 const def=catalog.find(d=>d.id===id)
 if(!def)throw Error('Unknown experiment '+id)
 return def
}
