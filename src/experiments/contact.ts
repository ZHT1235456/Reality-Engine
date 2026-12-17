import {World} from '../dynamics/world.ts'
import {sphere} from '../geometry/shapes.ts'
import {hertz,hertzStep} from '../constraints/hertz.ts'
import {channel,param,type Experiment} from './lab.ts'
export const hertzExperiment:Experiment={
 id:'hertz',name:'赫兹弹性接触',stage:1,category:'刚体与接触',description:'球与半空间 · 小压入 · 仅法向柔性',duration:.04,hz:12000,
 inputs:[param('m','球体质量','kg',1,.5,2,.1),param('v','法向入射速率','m/s',.5,.1,1,.05),param('E','等效模量','MPa',20,10,80,.5),param('eta','阻尼因子','s/m',0,0,1,.02)],
 channels:[channel('force','法向力','N'),channel('indent','局部压入','mm',5),channel('peak','中心压力','MPa',5),channel('contactRadius','接触半径','mm'),channel('balance','动能与弹性能','J',6)],
 camera:()=>({eye:[.32,.19,.36],look:[0,.09,0],span:.4}),
 setup(p){
  const world=new World({gravity:[0,0,0]}),r=.09
  const primary=world.add({id:'elastic',shape:sphere(r),p:[0,r+.001,0],v:[0,-p.v,0],mass:p.m})
  function contact(){return hertz(r,p.E*1e6,r-primary.p[1],-primary.v[1],p.eta)}
  return {world,primary,visuals:[{id:'elastic',label:'弹性球',color:0x59c9bb,style:'ball'}],
   before(dt){primary.applyForce([0,hertzStep(r,p.E*1e6,r-primary.p[1],-primary.v[1],p.eta,p.m,dt),0])},
   read(){
    const {force,contactRadius,peakPressure,energy}=contact()
    return {force,indent:Math.max(0,r-primary.p[1])*1000,peak:peakPressure*1e-6,contactRadius:contactRadius*1000,balance:primary.energy()+energy}
   }}
 }
}
