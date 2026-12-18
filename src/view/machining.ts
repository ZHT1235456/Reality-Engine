import * as T from 'three'
import type {Component} from '../geometry/assembly.ts'

export function grain(part:Component){
 if(part.finish!=='brushed')return ''
 const s=part.stock
 return part.grain??(s.kind==='lathe'||s.kind==='tube'&&(s.sides??40)>16?'turned':'linear')
}

/** Object-space cutter feed vector. No dependence on seams, camera motion
 * or the screen origin. The perturbed normal never enters collision tests. */
export function brushedMaterial(part:Component,turn:boolean){
 const pbr=part.pbr
 const mat=new T.MeshPhysicalMaterial({color:part.color,metalness:pbr?.metal??.83,roughness:pbr?.roughness??.30,
  side:pbr?.twoSided?T.DoubleSide:T.FrontSide,anisotropy:turn?.67:.49})
 mat.customProgramCacheKey=()=>turn?'finish:turned-v1':'finish:brushed-v1'
 mat.onBeforeCompile=shader=>{
  const vars='varying vec3 toolDir; varying vec3 partPos; varying float cap;\n'
  shader.vertexShader=vars+shader.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   partPos=position;
   cap=abs(normal.y);
   vec3 axis;
   ${turn?`
    axis=cap>.72?vec3(position.x,0.,position.z):vec3(0.,1.,0.);
   `:`
    axis=abs(normal.z)<.8?vec3(0.,0.,1.):vec3(1.,0.,0.);
    cap=axis.x;
   `}
   #ifdef USE_BATCHING
    axis=mat3(batchingMatrix)*axis;
   #endif
   #ifdef USE_INSTANCING
    axis=mat3(instanceMatrix)*axis;
   #endif
   toolDir=mat3(modelViewMatrix)*axis;
  `)
  shader.fragmentShader=vars+`
   float striation(float s,float period,float phase){
    float cycles=s/period;
    float attenuation=1.-smoothstep(.20,.55,fwidth(cycles));
    return attenuation*sin(6.2831853*cycles+phase);
   }
  `+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
   #include <normal_fragment_maps>
   vec3 T=toolDir-normal*dot(toolDir,normal);
   float len=length(T);
   T=len>1.e-7?T/len:normalize(cross(normal,abs(normal.z)<.8?vec3(0.,0.,1.):vec3(1.,0.,0.)));
   float feed=${turn?'cap>.72?length(partPos.xz):partPos.y':'cap>.5?partPos.x:partPos.z'};
   // The millimetre-scale feed and finer harmonics fade out at Nyquist.
   float lines=.36*striation(feed,.00091,1.7)+.57*striation(feed,.00053,.8)
       +.8*striation(feed,.000274,0.)+.53*striation(feed,.000162,2.3)
       +.48*striation(feed,.000091,.4)+.37*striation(feed,.000043,1.4);
   roughnessFactor=clamp(roughnessFactor+.031*lines,.12,.72);
   normal=normalize(normal+T*(.026*lines));
   vec3 B=normalize(cross(normal,T));
   tbn=mat3(cross(B,normal),B,normal);
  `)
 }
 return mat
}

/** Angle-weighted display normals across the small facets of a turned part.
 * Exact vertex indices preserve disconnected shells. Cut edges stay sharp. */
export function smoothFacets(s:import('../geometry/loft.ts').Skin,g:T.BufferGeometry){
 const corners:number[][]=s.vertices.map(()=>[]),p=g.getAttribute('position'),n=g.getAttribute('normal')
 const result=new T.BufferAttribute(new Float32Array(n.count*3),3)
 const angle=new Float32Array(n.count)
 let index=0
 for(const f of s.faces)for(let j=1;j+1<f.length;j++)
  for(const i of [f[0],f[j],f[j+1]])corners[i].push(index++)
 if(n.count!==index||g.index)throw Error('车削面顶点映射无效')
 const a=new T.Vector3(),b=a.clone(),c=a.clone(),sum=a.clone()
 for(let k=0;k<n.count;k++){
  a.fromBufferAttribute(p,k)
  b.fromBufferAttribute(p,k+(k%3===2?-2:1)).sub(a)
  c.fromBufferAttribute(p,k+(k%3===0?2:-1)).sub(a)
  angle[k]=b.angleTo(c)
 }
 const threshold=Math.cos(28*Math.PI/180)
 for(const ids of corners)for(const k of ids){
  sum.set(0,0,0);a.fromBufferAttribute(n,k)
  for(const i of ids){
   b.fromBufferAttribute(n,i)
   if(a.dot(b)>threshold)sum.addScaledVector(b,angle[i])
  }
  sum.normalize()
  result.setXYZ(k,sum.x,sum.y,sum.z)
 }
 g.setAttribute('normal',result)
}
