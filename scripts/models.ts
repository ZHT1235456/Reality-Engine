import {readFileSync,statSync,openSync,closeSync,writeFileSync} from 'node:fs'
import {basename,dirname,relative} from 'node:path'
import {type ReadOptions,budgets} from '../src/exchange/model.ts'
import {readEngineering} from '../src/exchange/import.ts'
import {chunks,type Payload} from '../src/exchange/transfer.ts'
import {modelFile,type OutputFormat} from '../src/exchange/output.ts'
import type {Lab,Frame} from '../src/experiments/lab.ts'

export type ModelArgs={model?:string;assets?:string[];unit?:string;up?:string;deflection?:number}
export async function projectFrom(args:ModelArgs){
 if(!args.model)return
 const file=args.model
 const paths=[file,...args.assets??[]]
 if(paths.length>budgets.files||paths.reduce((n,p)=>n+statSync(p).size,0)>budgets.total)throw Error('工程文件过多或超过 96 MiB')
 const unit=args.unit as ReadOptions['unit'],up=args.up as ReadOptions['up']
 if(unit&&!['m','mm','cm','inch'].includes(unit)||up&&!['Y','Z'].includes(up))throw Error('unit=m|mm|cm|inch, up=Y|Z')
 return readEngineering(paths.map(f=>({name:relative(dirname(file),f).replaceAll('\\','/'),bytes:readFileSync(f)})),{
  unit,up,entry:basename(file),deflection:args.deflection===undefined?undefined:args.deflection*.001,
 })
}
export function save(base:string,content:Payload){
 const file=openSync(base,'w')
 try{for(const chunk of chunks(content))writeFileSync(file,chunk)}
 finally{closeSync(file)}
}
export function saveGeometry(base:string,l:Lab,frame:Frame,formats:string,selected?:string){
 const input=l.rig.engineering
 if(input)save(base+'-inspection.json',JSON.stringify({name:input.design.name,provenance:input.design.provenance,notes:input.design.notes,
  report:input.compiled.report,designToLab:input.shift,static:input.static},null,2)+'\n')
 if(!formats)return
 for(const key of new Set(formats.split(','))){
  const {suffix,data}=modelFile(l,frame,key as OutputFormat,selected)
  save(base+suffix,data)
 }
}
