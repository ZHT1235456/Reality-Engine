import {type V,zero,identity,scale,sub,add} from '../math/linear.ts'
import {Assembly,skin,block,tube} from '../geometry/assembly.ts'
import {loft,shell,requireClosed,type Skin} from '../geometry/loft.ts'
import {envelope} from '../geometry/envelope.ts'
import {type Collider,collider} from '../geometry/shapes.ts'
import {Compartment} from '../hydro/section.ts'
import {fittings} from './hardware.ts'

export const sideName=['左','右'],zoneName=['艉舱','中舱','艏舱']
export const hullT=.00145,halfSpacing=.258,foreFrame=.255,bow=.70,deck=.215
// X, half breadth and rise of keel in m. The profile has two hard chines.
type Station=[number,number,number]
const stations:Station[]=[[-.7,.062,.021],[-.61,.075,.008],[-.42,.084,0],[-.235,.086,0],[.04,.086,0],
 [foreFrame,.083,.002],[.4,.075,.008],[.52,.059,.018],[.62,.036,.035],[bow,.012,.055]]
const frames=[0,3,5,9]
export const sideZ=(i:number)=>(i?1:-1)*halfSpacing
function section([x,w,b]:Station,z:number,t=0):V[]{
 const a=w-t,u=b+t,h=deck-t-u
 return [[u,-.19*a],[u+.077*h,-.70*a],[u+.261*h,-a],[u+.92*h,-a],[u+h,-.82*a],
   [u+h,.82*a],[u+.92*h,a],[u+.261*h,a],[u+.077*h,.70*a],[u,.19*a]].map(([y,k])=>[x,y,z+k])
}
function trimmed(stations:Station[],d:number){
 return stations.map(([x,w,y],j):Station=>{
  if(j!==0&&j!==stations.length-1)return [x,w,y]
  const [xx,ww,yy]=stations[j===0?1:j-1],r=d/Math.abs(xx-x)
  return [x+r*(xx-x),w+r*(ww-w),y+r*(yy-y)]
 })
}
export type HullCell={
 name:string;side:number;zone:number;outer:Skin;cavity:Compartment
 min:number;max:number;opening:V;porosity:number;colliders:Collider[]
}
/** Two independent closed hulls. Bulkheads are the adjacent material end
 * caps. Internal equipment displacement is approximated by a void fraction. */
export function hulls(a:Assembly,thickness=hullT){
 const {part,strut,c}=fittings(a),cells:HullCell[]=[]
 for(let side=0;side<2;side++){
  const z=sideZ(side),prefix=sideName[side]+'舷'
  for(let zone=0;zone<3;zone++){
   const list=stations.slice(frames[zone],frames[zone+1]+1)
   const rings=list.map(s=>section(s,z))
   const outer=loft(rings,side===0),inside=loft(trimmed(list,thickness).map(s=>section(s,z,thickness)),side===0)
   requireClosed(outer);requireClosed(inside)
   const name=prefix+zoneName[zone],min=list[0][0],max=list.at(-1)![0]
   const p:V=[.5*(min+max),.5*deck,z]
   a.group(name)
   const material=shell(outer,inside)
   const panel=part(name,'铝合金水密壳',skin({...material,vertices:material.vertices.map(v=>sub(v,p))}),p,0xbaced9,'al6061','paint',undefined,identity(),'cover')
   const colliders:Collider[]=[]
   for(let i=0;i<rings.length-1;i++)colliders.push(collider(envelope([...rings[i],...rings[i+1]]),zero(),panel.name))
   const cath=zone===2?.075:.052
   const opening:V=[zone===2?max:zone===1?.01:min,cath,zone===2?z:z+(zone===1?.084:0)*(side?1:-1)]
   cells.push({name,side,zone,outer,cavity:new Compartment(inside),min,max,opening,porosity:[.88,.74,.91][zone],colliders})
   for(let face=-1;face<=1;face+=2){
    const strips=(y:number,h:number,d:number,out:number)=>{
     const R=list.map(([x,w]):V[]=>{
      const b=z+face*(w+out)
      return [[x,y,b-d],[x,y+h,b-d],[x,y+h,b+d],[x,y,b+d]]
     })
     const mesh=loft(R)
     return skin({...mesh,vertices:mesh.vertices.map(v=>sub(v,p))})
    }
    const n=face<0?'左':'右'
    part(name,n+'防擦胶条',strips(.161,.026,.003,.002),p,c.rubber,'rubber','rubber',.072*(max-min),identity(),'cover')
    part(name,n+'锁紧箍标线',strips(.169,.005,.0006,.0053),p,0x82bcc8,'pom','paint',0,identity(),'cover')
    part(name,n+'下缘涂层',strips(.115,.042,.0002,.0003),p,c.gun,'al6061','paint',0,identity(),'cover')
   }
   const width=zone===2?.055:.12
   part(name,'舱底龙骨',block((max-min)*.88,.012,.015,.0015),[p[0],zone===2?.057:.024,z],c.gun,'al6061','metal',.112*(max-min),identity(),'inner')
   for(let k=0;k<2;k++){
    const x=min+(max-min)*(.23+.41*k)
    part(name,'肋板 '+k,block(.005,.123,width,.002),[x,.128,z],c.gun,'al6061','metal',.073,identity(),'inner')
    for(let face=-1;face<=1;face+=2){
     strut(name,'侧纵材 '+k+' / '+face,[x,.125,z+.33*face*width],[x+.08,.125,z+.33*face*width],.003)
    }
   }
  }
  const top=prefix+'甲板'
  a.group(top)
  for(const [i,x] of [-.508,.105,.417].entries()){
   const r=i===2?.044:.058
   part(top,'检修环 '+i,tube(r,.009,r-.007),[x,deck+.004,z],c.gun,'al6061','metal',undefined,identity(),'cover')
   part(top,'旋锁盖 '+i,tube(r-.0075,.008),[x,deck+.006,z],c.graphite,'pom','matte',undefined,identity(),'cover')
   part(top,'锁舌 '+i,block(1.2*r,.006,.011,.002),[x,deck+.012,z],c.chrome,'ss304','brushed',undefined,identity(),'cover')
   for(const dir of [-1,1])part(top,'锁扣 '+i+' / '+dir,tube(.003,.003),[x+.46*dir*r,deck+.016,z],c.rubber,'ss304','metal')
  }
 }
 return cells
}
export function mountProxies(parts:HullCell[],center:V){
 return parts.flatMap(cell=>cell.colliders.map(c=>({...c,offset:add(c.offset,scale(center,-1))})))
}
