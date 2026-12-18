import {type V,norm} from '../math/linear.ts'
import {plane} from '../geometry/shapes.ts'
import {bodyFromAssembly} from '../geometry/assembly.ts'
import {World} from '../dynamics/world.ts'
import {flangeInfo,clearanceHeight,flangeAssembly,probeAssembly} from '../models/flange.ts'
import {type Experiment,channel,param} from './lab.ts'

const base=clearanceHeight,top=base+.027
export const clearance:Experiment={
 id:'clearance',stage:9,category:'工程装配',name:'孔缘碰撞',description:'F-116  /  通孔、键槽与高速接触',
 duration:.65,hz:480,rates:[120,240,480,960,1920,3840],speed:.1,
 inputs:[
  param('offsetX','球心 X','mm',-8.55,-60,60,.05),param('offsetZ','球心 Z','mm',0,-60,60,.05),
  param('radius','测球半径','mm',5,.5,16,.05),
  {...param('mesh','弦偏差','',1,0,2,1),choices:['100 μm','10 μm','1 μm']},
  {...param('proxy','接触模型','',0,0,1,1),choices:['三角面','外包']},
  param('gap','初始净高','mm',28,1,180,.5),param('speed','初始下落速率','m/s',0,0,250,.1),
  param('side','水平初速 X','m/s',0,-5,5,.1),param('spin','初始自转 Z','rad/s',0,-200,200,1),
  param('e','恢复系数','',.48,0,1,.01),param('mu','动摩擦系数','',.19,0,1,.01),
  param('g','重力加速度','m/s²',9.81,0,30,.01)
 ],
 channels:[
  channel('height','球心高度','mm',3),channel('speed','测球速率','m/s',5),
  channel('forceTime','累积法向冲量','mN·s',4),channel('radial','圆孔径向余量','mm',4),
  channel('first','初碰时刻','ms',5),channel('incidence','初碰法向仰角','°',3),
  channel('impacts','碰撞次数',''),channel('points','冲击接触点数',''),channel('depth','最大穿透','μm',3),channel('splits','分步次数',''),
  channel('vy','竖直速度','m/s',5),channel('spin','自转 Z','rad/s',4),
  channel('total','机械能','J',7),channel('loss','净能量损失','mJ',6),
  channel('cx','球心 X','mm',3),channel('cz','球心 Z','mm',3),channel('mass','测球质量','g',3),
  channel('triangles','试件三角面','')
 ],
 camera:p=>{
  const h=top+.001*(p.gap+2*p.radius),d=Math.max(.29,2.55*h),look:V=[0,.49*h,0]
  return {span:Math.max(.16,h),look,eye:[.46*d,look[1]+.52*d,.73*d]}
 },
 setup(p){
  const fixture=flangeAssembly(p.mesh,!!p.proxy),r=p.radius*.001,probe=probeAssembly(r)
  const world=new World({gravity:[0,-p.g,0],iterations:28,positionIterations:4,skin:Math.min(2e-5,r*.01),slop:1e-7,bounceThreshold:.025,maxSplits:4096,sweepPlanes:true})
  const surface={friction:p.mu,staticFriction:p.mu*1.1,restitution:p.e}
  const frame=bodyFromAssembly(fixture,'fixture',[0,base,0])
  world.add({...frame,surface,mass:0})
  const ball=world.add({...bodyFromAssembly(probe,'probe',[.001*p.offsetX,top+r+p.gap*.001,.001*p.offsetZ]),
   v:[p.side,-p.speed,0],w:[0,0,p.spin],surface})
  world.add({id:'floor',mass:0,shape:plane(),surface})
  const start=world.diagnostics().total
  let impulse=0,first=-.001,angle=-181,depth=0,impacts=0,splits=0,points=0,last=-Infinity
  return {world,primary:ball,visuals:[{id:'fixture',label:'F-116 法兰与支座',color:0xabbcc9},{id:'probe',label:'测量球',color:0xd5fc53},
    {id:'floor',label:'实验地面',color:0x30373f,style:'ground'}],
   assemblies:{fixture,probe},
   after(){
    depth=Math.max(depth,world.stats.maxDepth)
    splits+=world.stats.splits
    for(const e of world.events){
     if(e.tagA!=='法兰'&&e.tagB!=='法兰')continue
     impulse+=e.jn
     if(e.impact){
      if(!impacts){
       first=e.time
       angle=Math.asin(Math.min(1,Math.max(-1,e.n[1]*(e.tagA==='法兰'?1:-1))))*180/Math.PI
      }
      if(e.time-last>1e-10)impacts++
      last=e.time;points++
     }
    }
   },
   read:()=>({height:ball.p[1]*1000,cx:ball.p[0]*1e3,cz:ball.p[2]*1e3,
    speed:norm(ball.v),spin:ball.w[2],forceTime:impulse*1e3,impacts,points,first:first*1e3,incidence:angle,
    radial:13-p.radius-1000*Math.hypot(ball.p[0],ball.p[2]),depth:depth*1e6,splits,mass:1000*ball.mass,
    loss:1000*(start-world.diagnostics().total),triangles:flangeInfo[p.mesh].m})}
 }
}
