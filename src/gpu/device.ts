/** Short-lived compute jobs share a device only within one tool. GPU
 * errors are surfaced on the caller's panel, never treated as valid data. */
export class ComputeDevice{
 readonly device:GPUDevice
 readonly label:string
 readonly info:string
 readonly timers:boolean
 private owned=new Set<GPUBuffer|GPUTexture|GPUQuerySet>()
 private interrupted=''
 private released=false
 private buffers=new Map<string,GPUBuffer>()
 private allocations=0
 get bytes(){return this.allocations}
 get reason(){return this.interrupted}

 private constructor(d:GPUDevice,a:GPUAdapter,label:string){
  this.device=d;this.label=label
  const info=a.info
  this.info=info?[info.vendor,info.architecture,info.device,info.description].filter(Boolean).join(' '):''
  this.timers=d.features.has('timestamp-query')
  d.lost.then(e=>{if(!this.released)this.interrupted='GPU 设备已断开。'+(e.message||e.reason)})
  d.addEventListener('uncapturederror',ev=>{
   if(!this.released){this.interrupted=ev.error.message;ev.preventDefault()}
  })
 }
 static async open(label:string){
  if(!navigator.gpu)throw Error('当前环境未提供 WebGPU。')
  const a=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
  if(!a)throw Error('系统未返回可用的图形计算设备。')
  const requiredFeatures:GPUFeatureName[]=a.features.has('timestamp-query')?['timestamp-query']:[]
  const d=await a.requestDevice({label,requiredFeatures})
  return new ComputeDevice(d,a,label)
 }
 check(){
  if(this.released)throw Error('GPU 会话已释放。')
  if(this.interrupted)throw Error(this.interrupted)
 }
 dispose(){
  if(this.released)return
  this.released=true
  for(const b of this.owned)b.destroy()
  this.owned.clear();this.buffers.clear();this.allocations=0
  this.device.destroy()
 }
 own<T extends GPUBuffer|GPUTexture|GPUQuerySet>(t:T):T{this.owned.add(t);return t}
 free(b:GPUBuffer){
  if(this.owned.delete(b)){
   this.allocations-=b.size
   this.buffers.delete(b.label)
   b.destroy()
  }
 }
 buffer(label:string,bytes:number,usage:GPUBufferUsageFlags){
  this.check()
  const size=Math.ceil(bytes/4)*4
  if(!Number.isSafeInteger(size)||size<4||size>this.device.limits.maxBufferSize||
    ((usage&GPUBufferUsage.STORAGE)&&size>this.device.limits.maxStorageBufferBindingSize))
   throw Error(label+' 所需缓冲区超出设备限制。')
  if(this.buffers.has(label))throw Error('GPU 缓冲区重名 '+label)
  const b=this.own(this.device.createBuffer({label,size,usage}))
  this.buffers.set(label,b);this.allocations+=size
  return b
 }
 upload(label:string,data:ArrayBufferView<ArrayBuffer>,uniform=false){
  const usage=(uniform?GPUBufferUsage.UNIFORM:GPUBufferUsage.STORAGE)|GPUBufferUsage.COPY_DST
  const b=this.buffer(label,data.byteLength,usage)
  this.device.queue.writeBuffer(b,0,data)
  return b
 }
 async read(b:GPUBuffer,size=b.size,offset=0){
  const copy=this.buffer('readback-'+b.label,size,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ)
  try{
   const encoder=this.device.createCommandEncoder()
   encoder.copyBufferToBuffer(b,offset,copy,0,size)
   this.device.queue.submit([encoder.finish()])
   await copy.mapAsync(GPUMapMode.READ)
   this.check()
   const a=copy.getMappedRange().slice(0)
   copy.unmap()
   return a
  }finally{this.free(copy)}
 }
 async module(label:string,code:string){
  this.check()
  const d=this.device
  d.pushErrorScope('validation')
  const shader=d.createShaderModule({label,code})
  const status=d.popErrorScope()
  const info=await shader.getCompilationInfo()
  const errors=info.messages.filter(m=>m.type==='error').slice(0,4)
  const failed=await status
  if(errors.length)throw Error(errors.map(m=>label+' '+m.lineNum+':'+m.linePos+' '+m.message).join('\n'))
  if(failed)throw Error(failed.message)
  return shader
 }
 async compute(label:string,code:string,entryPoint='main'){
  const module=await this.module(label,code)
  const pipeline=await this.device.createComputePipelineAsync({label,layout:'auto',compute:{module,entryPoint}})
  this.check()
  return pipeline
 }
 group(p:GPUComputePipeline|GPURenderPipeline,index:number,buffers:GPUBuffer[]){
  return this.device.createBindGroup({layout:p.getBindGroupLayout(index),
   entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))})
 }
}

/** One optional timestamp pair. Times exclude uploads, CPU queueing and
 * mapped readback. WebGPU implementations can quantize these values. */
export class MeasureGPU{
 gpu:ComputeDevice
 private query?:GPUQuerySet
 private resolved?:GPUBuffer
 private label:string
 constructor(gpu:ComputeDevice,label:string){
  this.gpu=gpu;this.label=label
  if(gpu.timers){
   this.query=gpu.own(gpu.device.createQuerySet({label,type:'timestamp',count:2}))
   this.resolved=gpu.buffer(label+'-timestamps',16,GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC)
  }
 }
 begin(encoder:GPUCommandEncoder,part:'only'|'first'|'last'='only'){
  const querySet=this.query
  const timestampWrites=querySet?{querySet,
    beginningOfPassWriteIndex:part==='last'?undefined:0,
    endOfPassWriteIndex:part==='first'?undefined:1}:undefined
  return encoder.beginComputePass({label:this.label,timestampWrites})
 }
 finish(e:GPUCommandEncoder){
  if(this.query&&this.resolved)e.resolveQuerySet(this.query,0,2,this.resolved,0)
 }
 async milliseconds(){
  if(!this.resolved)return
  const [start,end]=new BigUint64Array(await this.gpu.read(this.resolved))
  return end>start?Number(end-start)*1e-6:undefined
 }
}
