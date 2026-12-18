/** Reusable encoders for the desktop IPC, browser Blob path and CLI.
 * No intermediate JSON string spans the complete experiment. */
export type Piece=string|Uint8Array
export type Payload=Piece|Iterable<Piece>
export const unitBytes=1024*1024
const utf8=new TextEncoder()
function* pieces(content:Payload){
 if(typeof content==='string'||content instanceof Uint8Array)yield content
 else yield*content
}
export function* chunks(content:Payload,limit=unitBytes):Generator<Uint8Array<ArrayBuffer>>{
 if(!Number.isSafeInteger(limit)||limit<4||limit>unitBytes)throw Error('无效数据块大小')
 let buffer=new Uint8Array(limit),used=0,surrogate=''
 function* flush(){
  if(!used)return
  yield buffer.subarray(0,used)
  buffer=new Uint8Array(limit);used=0
 }
 function* encode(value:string){
  for(let i=0;i<value.length;){
   let end=Math.min(i+limit,value.length)
   const last=value.charCodeAt(end-1)
   if(end<value.length&&last>=0xd800&&last<=0xdbff)end--
   const r=utf8.encodeInto(value.slice(i,end),buffer.subarray(used))
   i+=r.read;used+=r.written
   if(!r.read||used===limit)yield*flush()
  }
 }
 for(const part of pieces(content)){
  if(typeof part==='string'){
   let text=surrogate+part
   const last=text.charCodeAt(text.length-1)
   surrogate=''
   if(last>=0xd800&&last<=0xdbff){surrogate=text.at(-1)!;text=text.slice(0,-1)}
   yield*encode(text)
  }else{
   if(surrogate){yield*encode(surrogate);surrogate=''}
   for(let i=0;i<part.length;){
    const n=Math.min(limit-used,part.length-i)
    buffer.set(part.subarray(i,i+n),used);used+=n;i+=n
    if(used===limit)yield*flush()
   }
  }
 }
 if(surrogate)yield*encode(surrogate)
 yield*flush()
}
export function packet(id:number,count:number,bytes:Uint8Array){
 const buf=new Uint8Array(bytes.length+8)
 const v=new DataView(buf.buffer)
 v.setUint32(0,id,true);v.setUint32(4,count,true);buf.set(bytes,8)
 return buf
}

export async function saveTransfer(id:number,content:Payload,send:(part:Uint8Array<ArrayBuffer>)=>Promise<void>,
 end:(commit:boolean,count:number,bytes:number)=>Promise<void>,progress?:(size:number)=>void,signal?:AbortSignal){
 let bytes=0,count=0
 try{
  for(const chunk of chunks(content)){
   signal?.throwIfAborted()
   await send(packet(id,count,chunk))
   count++;bytes+=chunk.length;progress?.(bytes)
  }
  signal?.throwIfAborted()
  if(!bytes)throw Error('导出内容为空')
  await end(true,count,bytes)
 }catch(err){
  await end(false,count,bytes).catch(()=>{})
  throw err
 }
 return bytes
}

/** Read just the recipe from the native jsonParts prefix. Escaped braces,
 * quotations and non-ASCII characters inside imported part names are data.
 * Standalone recipes and small JSON with different key order are accepted. */
export async function readRecipe(file:Blob){
 const ceiling=256*unitBytes
 const decoder=new TextDecoder('utf-8',{fatal:true})
 const parts:string[]=[]
 const step=128*1024
 let depth=0,inString=false,escape=false,mode:'prefix'|'single'='prefix'
 for(let pos=0;pos<file.size;pos+=step){
  if(pos>=ceiling)throw Error('工程或存档头超过 256 MiB，无法读取')
  const final=pos+step>=file.size
  let p=decoder.decode(await file.slice(pos,pos+step).arrayBuffer(),{stream:!final})
  if(pos===0){
   const match=/^\s*\{\s*"schema"\s*:\s*"reality-engine\/1"\s*,\s*"units"\s*:\s*"SI"\s*,\s*"recipe"\s*:\s*(?=\{)/.exec(p)
   if(match)p=p.slice(match[0].length)
   else mode='single'
  }
  if(mode==='prefix')for(let i=0;i<p.length;i++){
   const x=p[i]
   if(inString){
    if(escape)escape=false
    else if(x==='\\')escape=true
    else if(x==='"')inString=false
   }else if(x==='"')inString=true
   else if(x==='{')depth++
   else if(x==='}'&&--depth===0){parts.push(p.slice(0,i+1));return parts.join('')}
  }
  parts.push(p)
 }
 if(mode==='prefix')throw Error('实验初值或操作记录不完整')
 return parts.join('')
}
