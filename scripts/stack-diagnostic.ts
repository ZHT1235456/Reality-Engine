import {World} from '../src/dynamics/world.ts'
import {box,plane} from '../src/geometry/shapes.ts'
import {norm} from '../src/math/linear.ts'
const [count=8,iterations=24,skin=.0004,gap=0,steps=1200]=process.argv.slice(2).map(Number)
const w=new World({iterations,skin})
w.add({id:'g',shape:plane(),mass:0})
for(let i=0;i<count;i++)w.add({id:'b'+i,shape:box(.5,.5,.5),mass:1,p:[0,.25+.5*i+gap*(i+1),0],surface:{restitution:0}})
const start=performance.now()
for(let i=0;i<steps;i++){
 w.step(1/240)
 if(i<5||!((i+1)%120)){
  const top=w.bodies.at(-1)!
  console.log(i+1,w.stats.contacts,'maxPen[mm]',(w.stats.maxDepth*1e3).toFixed(5),'speed[mm/s]',(norm(top.v)*1000).toFixed(5),'pos',top.p.map(p=>p.toFixed(6)))
 }
}
console.log('ms',performance.now()-start)
