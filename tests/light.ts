import {readFileSync} from 'node:fs'
import {OpticalCells,particleGrid} from '../src/geometry/water-path.ts'
import {LiquidSurface} from '../src/geometry/liquid-surface.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {Lab} from '../src/experiments/lab.ts'
import {twoPhase} from '../src/experiments/vof.ts'
import {tank} from '../src/experiments/tank.ts'
import {gateFlow} from '../src/experiments/gate.ts'
import {cubeFraction} from '../src/fluid/plic.ts'
import {pureAbsorption,transmittance,refractiveIndex,waterTension} from '../src/materials/water.ts'
import {dot,norm,type V} from '../src/math/linear.ts'
import {experiment} from './harness.ts'

export function testLight(){
 experiment(9,'水的折射率、表面张力与三波段透射率',check=>{
  const data=JSON.parse(readFileSync('data/water-optics.json','utf8')) as {rows:{nm:number;n:number;rho:number;celsius:number;tolerance:number}[]}
  const errors=data.rows.map(r=>Math.abs(refractiveIndex(r.celsius,r.rho,r.nm)-r.n)/r.tolerance)
  check('IAPWS R9-97 表 3 样本缺失',Math.abs(errors.length-48),0)
  check('三波长最大折射率误差',Math.max(...errors),.5,'表中末位')
  check('IAPWS R1-76 表 1 的 20 °C 计算值',Math.abs(waterTension(20)*1e3-72.74),.005,'mN/m')
  const a=transmittance(.11),b=transmittance(.19),q=transmittance(.30)
  check('三波段分段光程乘积',Math.max(...a.map((x,i)=>Math.abs(x*b[i]-q[i]))),1e-15)
  check('由 0.3 m 透射率回代吸收系数',Math.max(...q.map((v,i)=>Math.abs(-Math.log(v)/.3-pureAbsorption[i]))),1e-15,'1/m')
  let caught=0
  for(const invalid of [()=>transmittance(-.1),()=>refractiveIndex(0,998.2,0),()=>waterTension(500)])try{invalid()}catch{caught++}
  check('未拦截的域外输入',3-caught,0)
  return {n:refractiveIndex(20,998.2),transmission:q}
 })
 experiment(9,'分段穿水长度 · 倾斜截面、贯角射线、气隙',check=>{
  const spec={lo:[0,0,0] as V,size:[1,1,1] as V,pitch:1/8}
  const m=new OpticalCells(spec,[8,8,8]),f=new Float64Array(512),n=new Float64Array(3*f.length)
  f.fill(1);m.fromVolume(f,n)
  check('体对角线',Math.abs(m.path([-1,-1,-1],[1,1,1])-Math.sqrt(3)),1e-14,'m')
  check('三面贯角反向',Math.abs(m.path([1,1,1],[-1,-1,-1])-Math.sqrt(3)),1e-14,'m')
  check('恰从边界向外',m.path([1,.5,.5],[3,.2,-.1]),0,'m')
  check('平行且错开',m.path([1.1,1.2,0],[0,-1,1]),0,'m')
  for(let i=0;i<512;i++)f[i]=Number(i%3!==1)
  m.fromVolume(f,n)
  check('同一射线跳过三段空气',Math.abs(m.path([-1,.01,.01],[1,0,0])-5/8),1e-15,'m')
  const v:V=[.32,-.49,.19],a=.0265
  for(let i=0;i<512;i++){
   const p:V=[i%8,Math.floor(i/8)%8,Math.floor(i/64)]
   f[i]=cubeFraction(.32,.49,.19,a*8-dot(p,v)+.49);n.set(v,3*i)
  }
  m.fromVolume(f,n)
  const rnd=(i:number,x:number)=>i*x-Math.floor(i*x)
  let max=0,rms=0
  for(let i=1;i<=4096;i++){
   const p:V=[rnd(i,.372486),rnd(i,.882175),0],u:V=[.019*rnd(i,.73189),.07*rnd(i,.1457),1]
   const stop=Math.min(1,(1-p[0])/u[0],(1-p[1])/u[1])
   const analytic=norm(u)*Math.max(0,Math.min(stop,(a-dot(p,v))/dot(u,v)))
   const e=Math.abs(m.path(p,u)-analytic)
   max=Math.max(max,e);rms+=e*e
  }
  check('4096 条射线最大长度误差',max,1e-7,'m')
  check('4096 条射线 RMS',Math.sqrt(rms/4096),2e-8,'m')
  return {max,rms:Math.sqrt(rms/4096)}
 })
 experiment(9,'水槽三种离散 · 视线积分复算静水体积',check=>{
  const items=[]
  for(const [def,p] of [[twoPhase,{seed:1}],[gateFlow,{bed:18}],[gateFlow,{mesh:1}],[tank,{seed:1}]] as const){
   const l=new Lab(def,p),b=l.frame(),spec=l.rig.grid!.liquid!,field=b.field!
   const net=spec.plic?new PolyLiquid(spec):new LiquidSurface(spec)
   const light=new OpticalCells(spec,net instanceof PolyLiquid?net.dims:particleGrid(net))
   if(net instanceof PolyLiquid)light.fromVolume(field.scalars.fraction,field.vectors!.normal)
   else {net.update(field.x);light.fromParticles(net)}
   const {lo,size}=spec,[nx,,nz]=light.dims
   let volume=0,asymmetry=0
   for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
    const x=lo[0]+(i+.5)*size[0]/nx,z=lo[2]+(j+.5)*size[2]/nz
    const h=light.path([x,lo[1],z],[0,1,0]),down=light.path([x,lo[1]+size[1],z],[0,-1,0])
    asymmetry=Math.max(asymmetry,Math.abs(h-down));volume+=h*size[0]*size[2]/(nx*nz)
   }
   const name=def.id+' '+nx+'×'+nz
   check(name+' 正反向积分不对称度',asymmetry,1e-13,'m')
   check(name+' 体积误差',Math.abs(1000*volume/b.values.volume-1),spec.plic?1e-7:.03)
   items.push({name,litres:volume*1000,reference:b.values.volume})
  }
  return {items}
 })
}
