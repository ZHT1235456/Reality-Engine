import {Triangle,Vector3} from 'three'
import type {V} from '../math/linear.ts'
import {medium,surface,type Medium} from '../tracing/interface.ts'
import type {TraceMesh} from '../tracing/mesh.ts'
import {outside,type Offshore,type Pupil} from './exterior.ts'

/** For either an open sea or a tank closed by an opaque bed. The first
 * crossing along +Y determines the side containing the optical centre.
 * Its winding is outward for water and glass, even at a shared wet face.
 * A surrounding ball gives a conservative bound for a thin-lens pupil. */
export function locatePupil(eye:V,interfaces:TraceMesh[],bottom:number,sea?:Offshore):Pupil{
 const [x,y,z]=eye
 const center=new Vector3(...eye),triangle=new Triangle(),near=new Vector3()
 let distance=Infinity,clearance=Infinity,inside:Medium=medium.air
 if(sea){
  const far=outside(sea,x,z)
  const gap=far?0:Math.min(x-sea.x0,sea.x1-x,z-sea.z0,sea.z1-z)
  clearance=Math.hypot(gap,sea.level-y)
  if(far&&y<sea.level&&y>=bottom)inside=medium.water
 }
 for(const mesh of interfaces){
  const {position:p,index}=mesh
  for(let j=0;j<index.length;j+=3){
   const i=3*index[j],k=3*index[j+1],l=3*index[j+2]
   const xmin=Math.min(p[i],p[k],p[l]),xmax=Math.max(p[i],p[k],p[l])
   const zmin=Math.min(p[i+2],p[k+2],p[l+2]),zmax=Math.max(p[i+2],p[k+2],p[l+2])
   if(x>=xmin-clearance&&x<=xmax+clearance&&z>=zmin-clearance&&z<=zmax+clearance){
    triangle.a.fromArray(p,i);triangle.b.fromArray(p,k);triangle.c.fromArray(p,l)
    triangle.closestPointToPoint(center,near)
    clearance=Math.min(clearance,near.distanceTo(center))
   }
   if(y<bottom||x<xmin||x>xmax||z<zmin||z>zmax)continue
   const ax=p[i]-x,bx=p[k]-x,cx=p[l]-x,az=p[i+2]-z,bz=p[k+2]-z,cz=p[l+2]-z
   const A=bz*cx-bx*cz,B=cz*ax-cx*az,C=az*bx-ax*bz
   if((A<0||B<0||C<0)&&(A>0||B>0||C>0))continue
   const det=A+B+C
   if(!det)continue
   const d=(A*(p[i+1]-y)+B*(p[k+1]-y)+C*(p[l+1]-y))/det
   const tag=mesh.tags?.[j/3]??mesh.tag
   if(d<=0||d>distance||d===distance&&tag!==surface.wet)continue
   if(tag===surface.glass)inside=det>0?medium.glass:medium.air
   else if(tag===surface.wet)inside=det>0?medium.water:medium.glass
   else if(tag===surface.free)inside=det>0?medium.water:medium.air
   else continue
   distance=d
  }
 }
 if(sea||inside!==medium.air)clearance=Math.min(clearance,Math.abs(y-bottom))
 if(clearance<1e-8)throw Error('相机正好处在介质界面上。请稍微移动镜头。')
 return {medium:inside,clearance}
}
