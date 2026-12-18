import {ComputeDevice} from '../gpu/device.ts'
import {header} from './header.ts'
import type {Optics} from './interface.ts'
import type {Layout} from './scene.ts'
import intersect from './intersect.wgsl?raw'

export const intersections=header(intersect)

export class TraceBuffers{
 readonly gpu:ComputeDevice
 readonly data:GPUBuffer[]
 constructor(gpu:ComputeDevice,scene:Layout,opt:Optics){
  this.gpu=gpu
  const u=new Float32Array([0,scene.span,opt.index[1],opt.index[2],...opt.absorption,0])
  new Uint32Array(u.buffer)[0]=scene.root
  this.data=[gpu.upload('world',u,true),gpu.upload('nodes',scene.nodes),gpu.upload('instances',scene.instances),
   gpu.upload('vertices',scene.vertices),gpu.upload('faces',scene.faces)]
 }
 free(){for(const b of this.data)this.gpu.free(b)}
}
