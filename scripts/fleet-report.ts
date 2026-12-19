import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

const read=(file:string)=>readFileSync('reports/'+file,'utf8')
const records=(file:string)=>read(file).trim().split(/\r?\n/).slice(1).map(line=>line.split(','))
const compact=(x:number)=>+x.toPrecision(7)
const pair:Record<string,number[][][]>={}
for(const row of records('fleet-coupling.csv')){
 const [mode,offset,gap,t,x,z,h,speed,roll,pitch,yaw,level,jet,force]=row.map(Number)
 const data=pair[gap+'/'+offset]??=Array.from({length:4},()=>[])
 data[mode].push([t,speed,roll,pitch,yaw,h*1000,level*1000,jet,force,x,z].map(compact))
}
assert.ok(Object.values(pair).length===3&&Object.values(pair).every(list=>list.every(a=>a.length===240)))
const stations:Record<string,number[][]>={}
for(const [id,dx,time,gauge,recorded,predicted] of records('surf-gauges.csv')){
 const key=id+'/'+gauge
 const values=stations[key]??=[]
 if(+dx>.1)values.push([+time,compact(+recorded*1000),compact(+predicted*1000)])
 else{
  const row=values.find(a=>a[0]===+time)
  assert.ok(row)
  row.push(compact(+predicted*1000))
 }
}
assert.ok(Object.values(stations).length===18&&Object.values(stations).every(list=>list.length===281&&list.every(row=>row.length===4)))
const html=readFileSync('scripts/fleet-report.html','utf8')
writeFileSync('reports/fleet-water.html',html.replace('/*DATA*/',JSON.stringify({pair,stations})))
