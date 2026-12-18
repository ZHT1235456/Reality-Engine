import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import type {Trial} from '../src/recovery/compare.ts'
import type {RecoveryFile,StationFrame} from '../src/recovery/run.ts'
import {hz,outlets,type IncidentLog} from '../src/recovery/spec.ts'

const dir='reports/recovery/'
const runs:Trial[]=[]
for(const id of ['east54','west54','storm','surge','clear','jam','signal','reserve','west','interrupt','relief','stall','reliefWest','service','lowHead','manual']){
 const prefix=dir+id
 if(!existsSync(prefix+'.json'))continue
 const obj:{id:string;title:string;passed:boolean;file:RecoveryFile;result:StationFrame;logs:IncidentLog[];maxResidual:number}=JSON.parse(readFileSync(prefix+'.json','utf8'))
 if(!obj.passed||obj.id!==id)throw Error(id+' 不符合验收，不能加入对照组')
 const {file,result:s}=obj
 const time=(title:string)=>{const a=obj.logs.find(v=>v.title===title);return a?a.tick/hz:-1}
 const [h,...rows]=readFileSync(prefix+'.csv','utf8').trim().split(/\r?\n/)
 const keys=h.split(',')
 const idx=['time_s','fore_m','soc','aux_m3s','main_m3s','cabinet_C','well_m'].map(k=>keys.indexOf(k))
 if(idx.includes(-1))throw Error('Missing column in '+id)
 const thermal=keys.indexOf('reverse_C'),back=keys.indexOf('reverse_m')
 const data=rows.map(line=>{
  const values=line.split(',')
  const [t,x,soc,a,m,c,y]=idx.map(i=>Number(values[i]))
  return [t,+x.toFixed(5),+(soc*100).toFixed(3),+((a+m)*1e3).toFixed(3),+c.toFixed(3),+((x-y)*1e3).toFixed(3),...thermal>=0&&back>=0&&values[thermal]?[+Number(values[thermal]).toFixed(3),+(Number(values[back])*1e3).toFixed(3)]:[]]
 })
 if(data.at(-1)?.[0]!==s.t||Math.abs(data.at(-1)![1]-s.fore)>1e-5||data.some((row,i)=>row.some(v=>!Number.isFinite(v))||i>0&&data[i-1][0]>=row[0]))throw Error('Inconsistent observations in '+id)
 const obs=[s.sight?.fore??0,s.sight?.inlet??0,s.tail??0,s.secondC]
 runs.push({id,title:obj.title,file,success:s.phase==='success',route:outlets[s.route?.branch??0],end:s.why,water:s.acVolume+s.dcVolume,pack:s.soc*100,use:s.wh,
  time:s.t,dock:time('供电车接驳完成'),reset:time('主泵复位触板释放'),home:time('R-620 撤回完成'),peak:s.crest,error:obj.maxResidual,obs,data})
}
for(const [a,b,equalThrough] of [['east54','west54',56.4],['storm','west',56.4],['west','interrupt',97.6],['relief','stall',461.1],['manual','stall',461.1],['relief','reliefWest',56.4]] as const){
 const x=runs.find(q=>q.id===a),y=runs.find(q=>q.id===b)
 if(!x||!y)continue
 // An intervention creates its own event sample. Only the prefix strictly
 // before it belongs to both paths, including every earlier event frame.
 const signature=(v:Trial)=>JSON.stringify([v.obs,v.data.filter(row=>row[0]<equalThrough).map(row=>row.slice(0,6))])
 if(signature(x)!==signature(y))throw Error('前序工况不一致 '+a+' / '+b)
}
const script=stripTypeScriptTypes(readFileSync('src/recovery/compare.ts','utf8')).replace('export function comparison','function comparison').split('\n').map(line=>line.trimEnd()).join('\n').trim()
const css=readFileSync('src/recovery/compare.css','utf8'),payload=JSON.stringify(runs)
const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>南湾泵站 · 决策对照实验</title>
<style>*{box-sizing:border-box}body{margin:0;background:#0c1520;color:#e3eef9;font:14px/1.55 'Microsoft YaHei UI',sans-serif;color-scheme:dark}
main{width:min(840px,96%);margin:28px auto 55px;padding:clamp(16px,3vw,34px);background:#121f2d;border:1px solid #2d435b;border-radius:22px}
h1{font-size:24px;margin:8px 0 22px}header{font:12px Consolas,monospace;letter-spacing:.12em;color:#70e2ce}${css}</style></head>
<body><main><header>REALITY ENGINE　 /　 SB 03</header><h1>南湾泵站 · 决策对照实验</h1><div id="lab"></div></main>
<script>${script}
comparison(document.getElementById('lab'),${payload.replaceAll('<','\\u003c')})</script></body></html>`
writeFileSync(dir+'comparison.json',payload+'\n')
writeFileSync(dir+'index.html',html)
console.log(runs.length+' 条试验记录 · '+dir+'index.html')
