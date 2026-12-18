import * as T from 'three'

/** Symmetric low discrepancy pairs. A balanced prefix keeps both the
 * principal point and the centre of the entrance pupil fixed. */
function radical(i:number,b:number){
 let v=0,d=1
 while(i>0){
  d/=b;v+=d*(i%b);i=Math.floor(i/b)
 }
 return v
}
export function lensSample(k:number){
 const s=1-2*(k%2),i=1+Math.floor(k/2)
 const r=s*Math.sqrt(radical(i,5)),theta=Math.PI*radical(i,7)
 return {x:s*(radical(i,2)-.5),y:s*(radical(i,3)-.5),
  u:r*Math.cos(theta),v:r*Math.sin(theta)}
}

export function focalLength(camera:T.PerspectiveCamera,focus:number){
 // For a 24 mm picture height the image side distance is 12 mm/tan(FOV/2).
 // The lens equation yields the shorter effective focal length for macro.
 const image=.012*camera.projectionMatrix.elements[5]
 return image*focus/(image+focus)
}

/** Render a thin-lens sample without mutating the inspection camera,
 * including an off-axis frustum from the CAD workspace. All lengths in m. */
export function aimSample(src:T.PerspectiveCamera,out:T.PerspectiveCamera,k:number,w:number,h:number,focus:number,fStop:number){
 out.copy(src,false)
 const p=out.projectionMatrix.elements
 const {x,y,u,v}=lensSample(k)
 const aperture=fStop>0?focalLength(src,focus)/(2*fStop):0
 out.translateX(aperture*u)
 out.translateY(aperture*v)
 p[8]+=2*x/w-p[0]*aperture*u/focus
 p[9]+=2*y/h-p[5]*aperture*v/focus
 out.projectionMatrixInverse.copy(out.projectionMatrix).invert()
 out.updateMatrixWorld(true)
}
