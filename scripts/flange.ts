import {readFileSync,writeFileSync} from 'node:fs'
import {deflateSync} from 'fflate'
import {readEngineering} from '../src/exchange/import.ts'
import {analyzeSkin} from '../src/exchange/topology.ts'

const name='public/models/F-116.step',bytes=readFileSync(name)
const levels=[]
for(const um of [100,10,1]){
 const doc=await readEngineering([{name,bytes}],{deflection:um*1e-6})
 const g=doc.links[0].visual[0].geometry
 if(g.kind!=='mesh'||doc.links[0].visual.length!==1)throw Error('Missing STEP part')
 const {skin,warning,report}=analyzeSkin(g.skin)
 if(warning||skin.vertices.length>=65536)throw Error(warning??'Too many points')
 const n=skin.vertices.length,m=skin.faces.length,buffer=new ArrayBuffer(24*n+6*m)
 const p=new Float64Array(buffer,0,3*n),t=new Uint16Array(buffer,24*n,3*m)
 for(const [i,[x,y,z]] of skin.vertices.entries())p.set([x,z,-y],i*3)
 t.set(skin.faces.flat())
 const packed=Buffer.from(deflateSync(new Uint8Array(buffer),{level:9})).toString('base64')
 console.log(um,n,m,packed.length)
 levels.push({source:doc.provenance![0].sha256,um,n,m,volume:report.volume,packed})
}
writeFileSync('data/flange.json',JSON.stringify(levels,null,2)+'\n')
