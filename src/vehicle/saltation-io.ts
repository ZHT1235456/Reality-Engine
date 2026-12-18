import {parcelStride as stride,parcelFields} from './saltation.ts'

export function* particleVtk(p:Float32Array,time:number){
 const n=p.length/stride
 if(!Number.isInteger(n))throw Error('扬砂状态长度无效')
 yield '# vtk DataFile Version 3.0\nReality Engine - mobile sand - '+time+' s\nASCII\nDATASET POLYDATA\nPOINTS '+n+' float\n'
 function* data(start:number,width=1){
  let row=''
  for(let i=0,k=start;i<n;i++,k+=stride){
   for(let j=0;j<width;j++)row+=p[k+j]+(j===width-1?'\n':' ')
   if(row.length>65536){yield row;row=''}
  }
  if(row)yield row
 }
 yield* data(0,3)
 yield 'VERTICES '+n+' '+2*n+'\n'
 let buf=''
 for(let i=0;i<n;i++){
  buf+='1 '+i+'\n'
  if(buf.length>65536){yield buf;buf=''}
 }
 yield buf+'POINT_DATA '+n+'\nVECTORS velocity_m_s float\n'
 yield* data(3,3)
 for(let j=6;j<stride;j++){
  yield 'SCALARS '+parcelFields[j]+' float 1\nLOOKUP_TABLE default\n'
  yield* data(j)
 }
}
