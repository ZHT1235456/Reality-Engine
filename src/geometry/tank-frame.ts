import type {V} from '../math/linear.ts'
import type {VolumeDisplay} from './liquid-surface.ts'
import {plateDimensions} from '../tracing/mesh.ts'

/** Rounded metal jaws backed by 2 mm pads, all outside the optical shell.
 * Coordinates are relative to the centre of the bed. The bounds include
 * every fillet. Neither the solver nor the water reconstruction depends on
 * this support layout. */
export type Fixture={name:string;finish:'base'|'cap'|'gasket';center:V;extent:V;fillet:number}
export function tankFrame(s:VolumeDisplay):Fixture[]{
 const {wall}=plateDimensions(s)
 const [L,H,D]=s.size
 const u=L/2+wall,v=D/2+wall
 const parts:Fixture[]=[]
 const pad=.002,h=Math.min(.045,H*.2)
 function block(name:string,finish:Fixture['finish'],extent:V,center:V,fillet:number){
  parts.push({name,finish,extent,center,fillet})
 }
 for(const i of [-1,1]){
  block('立柱','base',[.015,H+.014,.035],[i*(u+.0285),H/2,-v+.003],.003)
  for(const k of [-1,1]){
   const z=k*(v+pad/2)
   block('竖向压条','cap',[.013,H-h*2,.008],[i*(u-.0015),H/2,k*(v+pad+.004)],.0016)
   block('竖向胶条','gasket',[.008,H-h*2,pad],[i*(u-.004),H/2,z],.00045)
   for(const y of [h/2,H-h/2]){
    block('玻璃面垫','gasket',[.021,h,pad],[i*(u-.0105),y,z],.0004)
    block('玻璃侧垫','gasket',[pad,h,.016],[i*(u+pad/2),y,k*(v-.008)],.0004)
    block('角夹正面','base',[.042,h,.016],[i*u,y,k*(v+pad+.008)],.003)
    block('角夹侧面','base',[.019,h,.018],[i*(u+pad+.0095),y,k*(v+pad-.009)],.002)
    block('连接片','cap',[.011,h*.72,.0018],[i*(u+.012),y,k*(v+pad+.0169)],.0008)
   }
  }
 }
 return parts
}

/** Base stack. The printed floor is a zero-thickness coating at y=0
 * over the centre of the backing plate. Four strips fill the surrounding
 * annulus to exactly the underside of each pane. Clear aperture L by D.
 * Both the large and the capillary fixture are specified here in metres. */
export function tankSeat(s:VolumeDisplay){
 const {wall}=plateDimensions(s)
 const [L,,D]=s.size,small=!!s.capillary
 const width=small?.00105:.013
 const depth=small?.00023:.0025
 const top=small?.00055:.007
 const foot=small?.0004:.005
 const height=s.lo[1]
 if(!(height>top+foot&&width>=wall))throw Error('槽座尺寸不能容纳玻璃。')
 const pad:Fixture[]=[]
 for(const sign of [-1,1]){
  pad.push({name:'纵向密封垫',finish:'gasket',extent:[L+2*width,depth,width],
   center:[0,-depth/2,sign*(D+width)/2],fillet:0})
  pad.push({name:'端部密封垫',finish:'gasket',extent:[width,depth,D],
   center:[sign*(L+width)/2,-depth/2,0],fillet:0})
 }
 const foundation:Fixture[]=[
  {name:'承板',finish:'cap',extent:[L+(small?.009:.045),top-depth,D+(small?.006:.03)],
   center:[0,-(top+depth)/2,0],fillet:small?.00012:.0017},
  {name:'台座',finish:'base',extent:[L+(small?.010:.104),height-top-foot,D+(small?.007:.092)],
   center:[0,-(top+height-foot)/2,0],fillet:small?.00044:.008},
  {name:'支承胶层',finish:'gasket',extent:[L+(small?.009:.11),foot,D+(small?.006:.099)],
   center:[0,-height+foot/2,0],fillet:small?.00017:.002}
 ]
 return {pad,foundation,width,depth}
}
