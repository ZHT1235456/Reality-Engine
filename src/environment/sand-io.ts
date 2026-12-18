import {terrainHeight,type TerrainSpec} from './terrain.ts'
import {SandMap,sinkageAt,tileSide,type SandTile} from './sand.ts'

/** One shared vertex per grid location, including an uncompressed halo.
 * The quadratic basis sums to one on this lattice, so integrating the rut
 * depths by the cell trapezoid rule recovers the compressed volume.
 * Export the starting area as well, even before the first tire load. */
export function* sandVtk(t:TerrainSpec,tiles:SandTile[],time:number){
 const bed=new SandMap(tiles),d=t.sand!.dx
 const vertices=new Map<number,number>(),base:number[]=[],rut:number[]=[],values:number[]=[]
 const cells=new Set<number>(),stride=1048576,key=(i:number,j:number)=>i*stride+j
 const region=(x:number,z:number,n:number,m:number)=>{
  for(let i=x;i<x+n;i++)for(let j=z;j<z+m;j++)cells.add(key(i,j))
 }
 const ratio=Math.round(.025/d)
 region(-32*ratio,-24*ratio,64*ratio,48*ratio)
 for(const tile of tiles){
  for(let i=0;i<tileSide;i++)for(let j=0;j<tileSide;j++){
   if(tile.d[i*tileSide+j]>0)region(tile.i*tileSide+i-2,tile.j*tileSide+j-2,4,4)
  }
 }
 for(const id of cells)for(const k of [id,id+1,id+stride+1,id+stride]){
  if(!vertices.has(k))vertices.set(k,vertices.size)
 }
 yield '# vtk DataFile Version 3.0\nReality Engine - dry sand - SI - '+time+' s\nASCII\nDATASET POLYDATA\nPOINTS '+vertices.size+' double\n'
 let block=''
 for(const id of vertices.keys()){
  const i=Math.round(id/stride),j=id-i*stride,x=i*d,z=j*d
  const y=terrainHeight(t,x,z),s=sinkageAt(bed,d,x,z)
  base.push(y);rut.push(s);values.push(bed.get(i,j))
  block+=x+' '+(y-s)+' '+z+'\n'
  if(block.length>65536){yield block;block=''}
 }
 yield block+'POLYGONS '+cells.size+' '+cells.size*5+'\n'
 block=''
 for(const k of cells){
  block+='4 '+vertices.get(k)+' '+vertices.get(k+1)+' '+vertices.get(k+stride+1)+' '+vertices.get(k+stride)+'\n'
  if(block.length>65536){yield block;block=''}
 }
 yield block+'POINT_DATA '+vertices.size+'\n'
 for(const [name,field] of Object.entries({rut_m:rut,virgin_height_m:base,control_sinkage_m:values})){
  yield 'SCALARS '+name+' double 1\nLOOKUP_TABLE default\n'
  for(let i=0;i<field.length;i+=4096)yield field.slice(i,i+4096).join('\n')+'\n'
 }
}
