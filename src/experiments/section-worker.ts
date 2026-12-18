import {studySection,type SectionRequest,type SectionResult} from './cross-section.ts'
const send=(r:SectionResult)=>{
 const transfer=r.kind==='mesh'?r.data.flatMap(s=>[s.positions.buffer,s.plane.buffer,s.triangles.buffer]):[]
 self.postMessage(r,{transfer})
}
self.onmessage=(e:MessageEvent<SectionRequest>)=>{
 try{studySection(e.data,send)}
 catch(e){send({kind:'error',message:e instanceof Error?e.message:String(e)})}
}
