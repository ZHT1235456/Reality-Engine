import {Inflate} from 'fflate'
import {type Source,budgets} from './model.ts'

const crcTable=Uint32Array.from({length:256},(_,i)=>{
 let n=i
 for(let k=0;k<8;k++)n=(n>>>1)^((n&1)?0xedb88320:0)
 return n
})
function crc32(data:Uint8Array){
 let crc=0xffffffff
 for(const byte of data)crc=(crc>>>8)^crcTable[(crc^byte)&255]
 return (crc^0xffffffff)>>>0
}
/** Single-volume classic ZIP for local CAD assets, no file IO. Check the
 * complete central directory before inflating anything. Output is bounded
 * independently of the declared uncompressed sizes. */
export function fromZip(file:Source):Source[]{
 const b=file.bytes,n=b.length
 const fail=()=>{throw Error('工程 ZIP 文件损坏或使用了不支持的格式')}
 if(n>budgets.total||n<22)fail()
 const v=new DataView(b.buffer,b.byteOffset,n)
 const u=(i:number)=>v.getUint32(i,true),s=(i:number)=>v.getUint16(i,true)
 let end=n-22
 for(;end>=Math.max(0,n-65557);end--)if(u(end)===0x06054b50&&end+22+s(end+20)===n)break
 if(end<Math.max(0,n-65557)||u(end+4)||s(end+8)!==s(end+10))fail()
 const files=s(end+10),dir=u(end+16)
 if(files>budgets.files||files<1||dir+u(end+12)!==end)fail()
 const decoder=new TextDecoder('utf-8',{fatal:true}),names=new Set<string>()
 const list:{name:string;method:number;start:number;stop:number;size:number;crc:number}[]=[]
 let p=dir,total=0
 for(let i=0;i<files;i++){
  if(p+46>end||u(p)!==0x02014b50||s(p+34)!==0)fail()
  const method=s(p+10),flags=s(p+8),len=s(p+28),compressed=u(p+20),size=u(p+24)
  if((method!==0&&method!==8)||(flags&~0x80e)||!len||len>2048)fail()
  const name=decoder.decode(b.subarray(p+46,p+46+len)).normalize('NFC')
  if(/^[\\/]|[:\\\x00-\x1f]/.test(name)||name.split('/').includes('..')||names.has(name))fail()
  names.add(name)
  const local=u(p+42)
  if(local+30>dir||u(local)!==0x04034b50||s(local+8)!==method||s(local+6)!==flags||s(local+26)!==len)fail()
  if(!b.subarray(p+46,p+46+len).every((c,j)=>b[local+30+j]===c))fail()
  const start=local+30+len+s(local+28),stop=start+compressed
  if(stop>dir||method===0&&size!==compressed||list.some(a=>a.stop>local&&a.start<stop))fail()
  if((total+=size)>budgets.total)throw Error('解包后的工程数据超过 96 MiB')
  if(name.endsWith('/')){if(size)fail()}
  else list.push({name,method,start,stop,size,crc:u(p+16)})
  p+=46+len+s(p+30)+s(p+32)
 }
 if(p!==end)fail()
 return list.map(({name,method,start,stop,size,crc})=>{
  const bytes=method===0?b.subarray(start,stop):new Uint8Array(size)
  if(method===8){
   let offset=0
   const stream=new Inflate(block=>{
    if(offset+block.length>size)fail()
    bytes.set(block,offset);offset+=block.length
   })
   const chunk=4096
   for(let k=start;k<stop;k+=chunk)stream.push(b.subarray(k,Math.min(stop,k+chunk)),k+chunk>=stop)
   if(offset!==size)fail()
  }
  if(crc32(bytes)!==crc)throw Error('ZIP 数据校验失败 '+name)
  return {name,bytes}
 })
}
