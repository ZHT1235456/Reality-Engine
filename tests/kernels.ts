import {experiment} from './harness.ts'
import {createHash} from 'node:crypto'
import {Lab} from '../src/experiments/lab.ts'
import type {V} from '../src/math/linear.ts'
import {Liquid,freshwater,type ParticleLiquid} from '../src/fluid/liquid.ts'
import {tank} from '../src/experiments/tank.ts'
import {supportsParticleSIMD} from '../src/native/particles.ts'
import {digest,image} from '../src/native/particle-image.ts'
import {pointState} from '../src/fluid/state.ts'

function bytes(a:Float64Array|Uint8Array){
 return Buffer.from(a.buffer,a.byteOffset,a.byteLength)
}
function fields(s:Liquid){
 return [s.x,s.v,s.G,s.pressure,s.advect,s.speed,s.curl,s.grid.kind,s.grid.pressure,s.grid.phi,...s.grid.v,...s.weights,...s.old]
}
function diagnostics(s:Liquid){
 const m=s.remap
 return [s.steps,s.hits,s.maxDivergence,s.maxResidual,s.maxSpeed,s.bodyWork,s.viscousLoss,s.wallLoss,s.pressureWork,
  s.failed,s.volumeEstimate,s.projection,s.extra,m?.count,m?.loss,m?.total,m?.max,pointState(s,[0,-9.81,0],s.spec.rho,s.h/s.spec.subdivision,2)]
}
export function testKernels(){
 experiment(9,'WASM SIMD 粒网传递 · 二三维、梯度、自由面压力与边界',check=>{
  if(!supportsParticleSIMD())throw Error('WASM SIMD unavailable in Node runtime')
  const wasm=Buffer.from(image,'base64')
  check('模块摘要与外部导入',Number(createHash('sha256').update(wasm).digest('hex')!==digest)+WebAssembly.Module.imports(new WebAssembly.Module(wasm)).length,0)
  const cases:Partial<ParticleLiquid>[]=[
   {},{method:'flip'},{method:'pic'},{method:'flip',blend:.36,nu:0,extendAir:false,subdivision:1,linear:true},
   {method:'apic',sigma:.073,nu:.00043,subdivision:3},
   {method:'pic',nu:.002,subdivision:1,spacing:1},
   {method:'apic',blend:0,subdivision:2,spacing:.8,sigma:.033,extendAir:false},
   {method:'flip',blend:1,subdivision:4,spacing:.93,nu:.002}
  ]
  let mismatch=0,unstable=0,steps=0,contacts=0,pairs=0,total=0,views=0,shared=0,states=0
  for(const nz of [1,4])for(const [i,params] of cases.entries()){
   const region={lo:[-.1,.081,-.35] as V,cells:[8,6,nz] as V,dx:.0625}
   const init=(backend:'ts'|'simd')=>new Liquid(region,{...freshwater,spacing:.84,...params,backend},
    (x,y)=>x<.14&&y<.355||x>.34,(x,y,z)=>[.9*Math.sin(y*17),-.7*Math.cos(x*9),.8*Math.sin(z*26)])
   const a=init('ts'),b=init('simd')
   const buffers=fields(b)
   if(!b.kernel||buffers[0].buffer===a.x.buffer||b.air&&b.air.v!==b.grid.v)shared++
   if(i===1)b.kernel!.prune=false
   for(let j=0;j<11;j++){
    const g:V=[1.8*Math.cos(.73*j),-(i+3),.2]
    a.advance(.013,g);b.advance(.013,g)
    const x=fields(a),y=fields(b)
    for(let k=0;k<x.length;k++){
     if(!bytes(x[k]).equals(bytes(y[k])))mismatch++
     if(y[k].buffer!==buffers[k].buffer||!y[k].byteLength)views++
     total+=x[k].byteLength
    }
    if(JSON.stringify(diagnostics(a))!==JSON.stringify(diagnostics(b)))unstable++
    states++
   }
   steps+=a.steps;contacts+=a.hits;pairs+=a.remap?.count??0
  }
  check('状态字段不逐位一致',mismatch,0)
  check('守恒量或求解残差不一致',unstable,0)
  check('失效视图或错误的内存绑定',views+shared,0)
  check('未覆盖壁面和邻域事件',Number(!pairs||!contacts),0)
  return {states,steps,contacts,pairs,bytes:total,digest}
 })
 experiment(9,'水槽加速与历史恢复 · 混合操作、WASM 隔离与快照所有权',check=>{
  let leaks=0,error=0,replay=0,ticks=0
  for(let method=0;method<3;method++){
   const create=(kernel:number)=>new Lab(tank,{kernel,method,n:5,seed:method,sigma:method===1?55:0})
   const a=create(0),b=create(1)
   if(a.rig.compute||b.rig.compute!=='WASM SIMD')leaks++
   for(let k=0;k<12;k++){
    if(k===3||k===7)for(const l of [a,b])l.act('shake',k===3?55:0)
    a.step();b.step()
    const x=a.frame(),y=b.frame()
    const ux=x.field!,uy=y.field!
    if(JSON.stringify(x.values)!==JSON.stringify(y.values))error++
    for(const name of ['speed','pressure','curl'])if(ux.scalars[name].some((d,i)=>d!==uy.scalars[name][i]))error++
    if(ux.x.some((d,i)=>d!==uy.x[i]))error++
    // The production worker transfers ownership every frame.
    const arrays=[uy.x,...Object.values(uy.scalars),...Object.values(uy.vectors!)]
    structuredClone(uy,{transfer:arrays.map(x=>x.buffer as ArrayBuffer)})
    if(arrays.some(a=>a.byteLength!==0))leaks++
    ticks++
   }
   const saved=b.recipe(),c=Lab.restore(tank,saved)
   if(JSON.stringify(b.frame())!==JSON.stringify(c.frame()))replay++
  }
  check('帧读数与样本误差',error,0)
  check('快照分离与标识异常',leaks,0)
  check('恢复结果不一致',replay,0)
  return {ticks}
 })
}
