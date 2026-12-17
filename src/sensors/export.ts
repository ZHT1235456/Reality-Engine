import type {EchoFrame,EchoSpec} from './sonar.ts'
import type {ElevationFrame} from './elevation.ts'
import {type SensorBundle,type SensorConfig} from './rig.ts'
import {type LaserSpec,type Sweep,lidarPoint,sampleTime} from './lidar.ts'
import {type Calibration,type CameraFrame} from './camera.ts'

export function lastSensors(frames:{sensors?:SensorBundle}[],index=frames.length-1){
 const a:SensorBundle={}
 for(let i=index;i>=0&&(!a.sweep||!a.image);i--){
  const b=frames[i].sensors
  if(b){a.sweep??=b.sweep;a.image??=b.image}
 }
 return a
}
export function lastEcho(frames:{sensors?:SensorBundle}[],index=frames.length-1){
 for(let i=index;i>=0;i--){
  const m=frames[i]?.sensors?.echo
  if(m)return m
 }
}
export function echoPLY(s:EchoSpec,f:EchoFrame){
 const rows:string[]=[]
 for(let i=0;i<f.time.length;i++)if(f.time[i]){
  rows.push([f.point[3*i],f.point[3*i+1],f.point[3*i+2],f.time[i],f.range[i],f.errors[i],Math.floor(i/s.columns),i%s.columns].join(' '))
 }
 return ['ply','format ascii 1.0','comment Reality Engine. Measured seabed. World m. Y up. ID '+f.id,
  'comment Emission '+f.start+' s. Delivered after '+f.available+' s. Estimated sound speed '+s.estimate+' m/s',
  'comment reference_error_y_m = measured world Y minus reference world Y. Invalid returns omitted.',
  'element vertex '+rows.length,'property float x','property float y','property float z','property float tof_s','property float range_m',
  'property float reference_error_y_m','property ushort row','property ushort column','end_header',...rows,''].join('\n')
}
export function lastElevation(frames:{sensors?:SensorBundle}[],index=frames.length-1){
 for(let i=index;i>=0;i--){
  const m=frames[i]?.sensors?.elevation
  if(m)return m
 }
}
export function elevationPLY(f:ElevationFrame){
 const lines:string[]=[]
 for(let i=0;i<f.mean.length;i++){
  if(!(f.sigma[i]>0))continue
  const u=Math.floor(i/f.nz),v=i%f.nz
  lines.push([f.x0+f.spacing*u,f.mean[i],f.z0+f.spacing*v,f.sigma[i],f.age[i],u,v].join(' '))
 }
 return ['ply','format ascii 1.0','comment Reality Engine. Estimated elevation in world m. Y up. Map '+f.id+' t='+f.start+' s',
  'comment Unobserved cells omitted. Spacing '+f.spacing+' m. Local origin XZ '+f.x0+' '+f.z0,
  'element vertex '+lines.length,'property double x','property float y','property double z','property float sigma_m','property float age_s',
  'property uint i','property uint j','end_header',...lines,''].join('\n')
}
export function rgbPPM(c:Calibration,f:CameraFrame,right=false){
 const data=right?f.right:f.rgb
 if(!data||data.length!==c.width*c.height*3)throw Error('缺少该视图的彩色数据。')
 const out=['P3','# Frame '+f.id+' t='+f.start+' s. RGB sRGB',c.width+' '+c.height,'255']
 for(let j=0;j<data.length;j+=15)out.push(data.subarray(j,j+15).join(' '))
 return out.join('\n')+'\n'
}
export function depthPGM(c:Calibration,f:CameraFrame,truth=false){
 const depth=truth?f.truth:f.depth
 if(depth.length!==c.width*c.height)throw Error('缺少该视图的深度数据。')
 const out=['P2','# Frame '+f.id+' t='+f.start+' s. '+(truth?'reference':'measured')+' axial depth mm, 0 invalid',c.width+' '+c.height,'65535']
 for(let j=0;j<depth.length;j+=10){
  out.push(Array.from(depth.subarray(j,j+10),x=>Math.max(0,Math.min(65535,Math.round(x*1000)))).join(' '))
 }
 return out.join('\n')+'\n'
}
export function sweepPLY(s:LaserSpec,f:Sweep,deskew=true){
 const lines:string[]=[]
 for(let k=0;k<f.range.length;k++){
  const p=lidarPoint(f,s,k,false,deskew)
  if(!p)continue
  lines.push([...p,...[f.intensity[k],f.range[k],f.truth[k],sampleTime(f,s,k)],Math.floor(k/s.angles.length),k%s.angles.length,f.objects[k]].join(' '))
 }
 return ['ply','format ascii 1.0','comment Reality Engine. x y z in world m. y up. Scan '+f.id,
  'comment '+(deskew?'Registered with reference poses at firing times':'All measurements placed with the last column pose'),
  'element vertex '+lines.length,'property double x','property double y','property double z','property float intensity',
  'property float range_m','property float true_range_m','property double time_s','property uint column','property ushort ring',
  'property ushort reference_id','end_header',...lines,''].join('\n')
}
export function sensorFiles(c:SensorConfig,p:SensorBundle,save:(name:string,text:string)=>void){
 const {image,sweep}=p
 if(image){
  const k='-camera-'+image.id
  save(k+'.ppm',rgbPPM(c.camera.intrinsics,image))
  if(image.right)save(k+'-right.ppm',rgbPPM(c.camera.intrinsics,image,true))
  save(k+'.pgm',depthPGM(c.camera.intrinsics,image))
  save(k+'-reference.pgm',depthPGM(c.camera.intrinsics,image,true))
 }
 if(p.echo&&c.sonar)save('-sonar-'+p.echo.id+'.ply',echoPLY(c.sonar,p.echo))
 if(p.elevation)save('-map-'+p.elevation.id+'.ply',elevationPLY(p.elevation))
 if(sweep)save('-scan-'+sweep.id+'.ply',sweepPLY(c.laser,sweep))
}
/** Raw sensor arrays are binary encoded with their exact element type and
 * length. Fields with different schemas elsewhere in a frame remain readable. */
const littleEndian=new Uint8Array(Uint16Array.of(1).buffer)[0]===1
export function binaryArray(v:ArrayBufferView&{length:number}){
 const b=new Uint8Array(v.buffer,v.byteOffset,v.byteLength)
 let text=''
 for(let i=0;i<b.length;i+=24576)text+=btoa(String.fromCharCode(...b.subarray(i,i+24576)))
 return {dtype:v.constructor.name,length:v.length,byteOrder:littleEndian?'LE':'BE',base64:text}
}
export function binaryFrame(s:SensorBundle){
 const packed:Record<string,unknown>={}
 for(const [type,data] of Object.entries(s))if(data){
  const obj:Record<string,unknown>={}
  for(const [k,v] of Object.entries(data))obj[k]=ArrayBuffer.isView(v)&&'length' in v?binaryArray(v as ArrayBufferView&{length:number}):v
  packed[type]=obj
 }
 return packed
}
