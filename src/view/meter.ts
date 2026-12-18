import type {WebGLRenderer} from 'three'
type Timer={TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number}
type Pending={q:WebGLQuery;id:number;still:boolean;generation:number}
export type RenderSample={id:number;still:boolean;ms:number;generation:number}

/** Asynchronous GPU intervals. No gl.finish / stalls waiting for a query.
 * A disjoint interval invalidates the whole pending ring. */
export class RenderMeter{
 private gl:WebGL2RenderingContext
 private ext:Timer|null
 private ring:Pending[]=[]
 private current?:Pending
 private n=0
 generation=0
 latest?:RenderSample
 onGPU?:(sample:RenderSample)=>void
 constructor(r:WebGLRenderer){
  this.gl=r.getContext() as WebGL2RenderingContext
  this.ext=this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
  r.domElement.addEventListener('webglcontextrestored',()=>{
   this.ring=[];this.latest=undefined
   this.ext=this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
  })
 }
 get available(){return !!this.ext}
 poll(){
  if(!this.ext||!this.ring.length)return
  const gl=this.gl
  const drop=gl.getParameter(this.ext.GPU_DISJOINT_EXT)
  while(this.ring.length){
   const head=this.ring[0]
   if(!drop&&!gl.getQueryParameter(head.q,gl.QUERY_RESULT_AVAILABLE))break
   this.ring.shift()
   if(!drop){
    const time=Number(gl.getQueryParameter(head.q,gl.QUERY_RESULT))*1e-6
    if(Number.isFinite(time)&&time>0){
     const {still,id,generation}=head
     this.latest={id,still,ms:time,generation}
     this.onGPU?.(this.latest)
    }
   }
   gl.deleteQuery(head.q)
  }
 }
 begin(still:boolean){
  const id=++this.n
  if(!this.ext||this.ring.length>=8||this.gl.isContextLost())return id
  const q=this.gl.createQuery()
  if(q){
   this.current={id,q,still,generation:this.generation}
   this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT,q)
  }
  return id
 }
 end(){
  if(!this.current||!this.ext)return
  this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
  this.ring.push(this.current);this.current=undefined
 }
}
