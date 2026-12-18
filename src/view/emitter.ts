/** Integral of cos(theta) dOmega for a rectangle normal to the axis.
 * w and h are the half sizes divided by distance. By symmetry, for a
 * tilted receiver seeing the full rectangle, multiply by axis dot normal. */
export function projectedSolidAngle(w:number,h:number){
 if(!(Number.isFinite(w+h)&&w>0&&h>0))throw RangeError('Invalid panel aspect.')
 const u=Math.hypot(1,w),v=Math.hypot(1,h)
 return 2*(w/u*Math.atan(h/u)+h/v*Math.atan(w/v))
}
// Narrow rear strip centred on the rear luminous panel in studioProbe.
// The direction is fixed in the lab, independent of camera pose.
export const rimPanel={w:.18,h:.31,axis:[-1.1,.51,-1.2] as const}
