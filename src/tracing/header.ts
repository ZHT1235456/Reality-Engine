import {surface,medium} from './interface.ts'

export function header(intersect:string){
 return `
const GLASS=${surface.glass}u;
const FREE=${surface.free}u;
const WET=${surface.wet}u;
const BED=${surface.bed}u;
const SOLID=${surface.solid}u;
const AIR=${medium.air}u;
const WATER=${medium.water}u;
const PLATE=${medium.glass}u;
`+intersect+'\n'
}
