import type {VolumeDisplay,WaterSurface} from '../geometry/liquid-surface.ts'
import type {WaterSnapshot} from '../geometry/water-section.ts'
import {bedMesh,glassMesh,liquidMesh,type TraceMesh} from './mesh.ts'
import {buildScene,type Placement} from './scene.ts'

/** Common optical test volume. Excludes brackets, lamps and the gate
 * actuator. Suitable for ray verification and unoccluded beam studies. */
export function vessel(volume:VolumeDisplay,liquid:TraceMesh):Placement[]{
 return [
  {mesh:glassMesh(volume),material:0,name:'玻璃壳'},
  {mesh:liquid,material:1,name:'水体'},
  {mesh:bedMesh(volume),material:2,name:'底板'}
 ]
}
export function fromWater(source:WaterSurface|WaterSnapshot){
 const net='positions' in source?{
  spec:source.spec,xyz:source.positions,drawIndices:source.triangles,drawVertices:source.positions.length/3,
  length:source.triangles.length,wall:(i:number)=>source.plane[i/3]
 }:source
 return buildScene(vessel(source.spec,liquidMesh(net)),Math.max(...source.spec.size))
}
