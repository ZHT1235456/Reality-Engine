import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {header} from '../src/tracing/header.ts'
import {studioProgram} from '../src/radiance/source.ts'
import {standards,compare,type PhotonCheck} from '../src/radiance/standards.ts'
import {experiment} from './harness.ts'

export function fingerprint(){
 const read=(f:string)=>readFileSync('src/'+f+'.wgsl','utf8')
 const source=studioProgram(header(read('tracing/intersect')),read('radiance/light'),read('radiance/bsdf'),read('radiance/path'))
 return createHash('sha256').update(source).digest('hex')
}
export function verifyReadings(file:string,sha=fingerprint()){
 const data:PhotonCheck=JSON.parse(readFileSync(file,'utf8')),presets=standards()
 assert.equal(data.schema,'re.studio.1')
 assert.equal(data.sha,sha,'Shader revision differs from measured executable')
 assert.equal(data.results.length,presets.length)
 const results=presets.map((s,i)=>compare(s,data.results[i].reading))
 return {...data,results}
}

export function testCameraCalibration(){
 experiment(9,'WebGPU 归档 · 光照、水下相机、封闭腔传输和吸收试验重算',check=>{
  const files=['first','repeat'].map(id=>verifyReadings('data/imaging-'+id+'.json'))
  const [a,b]=files
  let worst=0,repeated=0
  const total=a.results.reduce((t,{reading:r})=>t+r.n*r.quality.width*r.quality.height,0)
  for(const [i,v] of a.results.entries()){
   const s=b.results[i]
   const delta=Math.max(...v.reading.stats.rgb.map((x,k)=>Math.abs(x-s.reading.stats.rgb[k])))
   repeated=Math.max(repeated,delta)
   assert.ok(v.passed&&s.passed,v.name)
   assert.deepEqual(v.reading.counts,s.reading.counts)
   check(v.name,Math.max(v.error,s.error),v.tolerance)
   worst=Math.max(worst,v.error,s.error)
  }
  check('同 GPU 两次分通道最大差',repeated,1e-7)
  return {sha:a.sha,adapter:a.results[0].reading.adapter,total,worst,repeated,elapsed:files.map(f=>f.elapsed)}
 })
}
