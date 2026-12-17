import {norm,sub,zero,identity,type V} from '../math/linear.ts'
import {regularSheet,sheet} from '../soft/shell.ts'
import {Particles,sphereTriangle,planeRule} from '../soft/xpbd.ts'
import {sphere} from '../geometry/shapes.ts'
import {flat} from '../fem/tetra.ts'
import {scalar} from './fields.ts'
import {param,gravity,channel,type Experiment, type BodyFrame} from './lab.ts'
import {fieldRig,structureGroup} from './structure.ts'

export const trampoline:Experiment={
 id:'shell',category:structureGroup,stage:4,name:'薄壳冲击',description:'双向法向接触 · 离散弯曲 · XPBD 面内应变 · 等效膜材',duration:1.6,hz:240,
 inputs:[param('n','每边划分数','',8,6,18,1),param('E','杨氏模量','MPa',6,1,50,.1),param('nu','泊松比','',.3,.1,.45,.01),
 param('t','薄壳厚度','mm',1.4,.5,5,.1),param('height','球底净高','m',.17,0,.4,.01),param('offset','落点偏移','m',.015,-.14,.14,.005),
 param('mass','冲头质量','kg',.14,.03,.5,.01),param('iter','约束迭代','',3,2,16,1),param('cfl','波传播步长比','',.65,.2,1,.05),param('foundation','接触地基系数','MN/m³',6,1,30,.5),param('drag','速度阻尼','s⁻¹',.55,0,4,.05,true),gravity],
 channels:[channel('force','法向合力竖向分量','N'),channel('peak','子步峰值 · 未收敛','N'),channel('meanPeak','4.17 ms 窗峰值','N'),channel('impulse','累计竖向冲量','N·s',6),channel('tip','中心下挠','mm'),channel('height','球心高度','m',5),
  channel('vy','球体速度','m/s'),channel('stress','膜应力峰值','MPa'),channel('kinetic','动能','J',5),channel('elastic','应变能','J',5),channel('total','总机械能','J',6),channel('gap','接触层最大压缩','mm',4),channel('penetration','约束残差峰值','mm',5),channel('internal','内部频率','Hz',0)],
 commands:[{id:'hit',name:'向下冲量 0.08 N·s',arg:.08}],
 camera:()=>({eye:[.77,.855,.93],look:[0,.345,0],span:1.08}),
 setup(p,h){
  const L=.54,y=.29,r=.061,mesh=regularSheet(L,L,p.n,p.n,y),count=mesh.nodes.length
  const shell=sheet(mesh.nodes,mesh.faces,{E:p.E*1e6,nu:p.nu,rho:1050,t:p.t*.001})
  const ball:V=[p.offset,y+r+.0005*p.t+p.height,0]
  const sys=new Particles([...mesh.nodes,ball],[...shell.mass,p.mass],mesh.rim)
  const contacts=mesh.faces.map((t,i)=>sphereTriangle(count,r+p.t*.0005,t,1/(p.foundation*1e6*shell.elements[i].area))),ground=mesh.nodes.map((_,i)=>planeRule(i,p.t*.0005))
  sys.rules.push(...shell.rules,...shell.folds,...contacts,...ground,planeRule(count,r))
  const center=Math.round(p.n/2)*(p.n+2)
  let peak=0,force=0,impulse=0,meanPeak=0,window=0,nextBin=1/240,gap=0,penetration=0,a=zero(),state=shell.recover(sys.x),pressure=new Float64Array(count)
  const down=():V=>[0,-p.g,0]
  const sysEnergy=()=>sys.energy(down())
  let energies=sysEnergy()
  const fixtures=[-1,1].flatMap(sign=>[
   {p:[sign*(L+.018)/2,y-.015,0] as V,size:[.018,.03,L+.036] as V,label:'长边固定轨 '+sign},
   {p:[0,y-.015,sign*(L+.018)/2] as V,size:[L,.03,.018] as V,label:'短边固定轨 '+sign}])
  const rig=fieldRig('薄壳与接触面',{type:'surface',faces:mesh.faces.flat(),count,defaultMode:'field:deflection',
   scalars:[scalar('deflection','竖向挠度','mm',1000,undefined,true),scalar('pressure','接触压力','kPa',.001),
    scalar('stress','等效膜应力','MPa',1e-6),scalar('strain','面内应变','%',100),scalar('energy','面内应变能密度','kJ/m³',.001)],
   glyphs:[{key:'v',label:'节点速度',unit:'m/s',scale:1.25}]},
   ()=>({x:flat(sys.x.slice(0,count)),scalars:{deflection:Float64Array.from(mesh.nodes,(_,i)=>sys.x[i][1]-y),stress:state.vm,
    pressure:pressure.slice(),strain:state.strain,energy:state.density},vectors:{v:flat(sys.v.slice(0,count))}}),fixtures)
  rig.world.add({id:'punch',mass:0,p:ball,shape:sphere(r)})
  rig.visuals.push({id:'punch',label:'光滑球形冲头',style:'ball',color:0xd8dde3})
  // The ball is a translational degree of freedom of the particle system.
  // Its only contact impulses are central, so its angular momentum remains zero.
  const frame=():BodyFrame=>({mass:p.mass,p:[...sys.x[count]],v:[...sys.v[count]],a:[...a],q:identity(),w:zero(),L:zero()})
  const wave=Math.sqrt(1e6*p.E/(1050*(1-p.nu**2)))
  const substeps=Math.max(1,Math.ceil(h*Math.max(240,wave*p.n/(L*p.cfl))-1e-9))
  return {...rig,bodyFrames:()=>({punch:frame()}),before(dt){
   const old=sys.v[count],d=dt/substeps
   pressure=new Float64Array(count);force=0
   for(let j=0;j<substeps;j++){
    sys.step(d,down(),p.iter,undefined,p.drag)
    let value=0
    for(const c of contacts){
     if(!c.lambda&&c.cull?.(sys.x))continue
     const r=c.get(sys.x),F=c.lambda/(d*d)
     penetration=Math.max(penetration,c.lambda?Math.abs(r.value+c.compliance*F):-r.value)
     value+=r.g[0][1]*F;gap=Math.max(gap,-r.value)
     for(let m=1;m<4;m++){
      const i=c.ids[m]
      pressure[i]+=F*norm(r.g[m])/(shell.area[i]*substeps)
     }
    }
    peak=Math.max(peak,value);force+=value/substeps;impulse+=value*d
    const end=rig.world.time+(j+1)*d
    if(end>=nextBin-1e-13){
     window+=value*(nextBin-(end-d))
     meanPeak=Math.max(meanPeak,window*240)
     window=value*Math.max(0,end-nextBin);nextBin+=1/240
    }else window+=value*d
   }
   state=shell.recover(sys.x);energies=sysEnergy()
   a=sub(sys.v[count],old).map(v=>v/dt) as V
  },read:()=>({force,peak,meanPeak,impulse,height:sys.x[count][1],tip:(y-sys.x[center][1])*1000,vy:sys.v[count][1],
    stress:Math.max(...state.vm)/1e6,gap:gap*1000,penetration:penetration*1000,internal:substeps/h,...energies}),command:(_,x)=>sys.impulse(count,[0,-x,0])}
 }
}
