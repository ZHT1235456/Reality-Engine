import * as T from 'three'

/** Analytic cyclorama. Each term represents a light panel as seen from
 * the centre of the product table. RGB values are relative linear radiance.
 * Bake once per lighting setup. No network access or external HDR assets. */
export function studioProbe(renderer:T.WebGLRenderer){
 const room=new T.Scene(),baker=new T.PMREMGenerator(renderer)
 const shell=new T.Mesh(new T.BoxGeometry(4,4,4),new T.ShaderMaterial({
  side:T.BackSide,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:`
   varying vec3 ray;
   void main(){
    ray=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec3 ray;
   // Half-sizes on the luminaire plane, divided by its distance.
   float panel(vec3 d,vec3 aim,vec2 size,float edge){
    vec3 z=normalize(aim),x=normalize(cross(vec3(0.,1.,0.),z));
    float f=dot(z,d);
    vec2 uv=vec2(dot(x,d),dot(cross(z,x),d))/max(.001,f);
    vec2 a=abs(uv)/size;
    float v=1.-smoothstep(1.-edge,1.,max(a.x,a.y));
    return max(0.,v*(.82+.18*uv.y/size.y))*step(.001,f);
   }
   void main(){
    vec3 d=normalize(ray);
    vec3 E=vec3(.038,.05,.072)+vec3(.21,.26,.35)*smoothstep(-.02,1.,d.y);
    E+=vec3(.134,.155,.21)*exp(-abs(d.y+.26)*4.);
    E+=vec3(.95,.98,1.)*panel(d,vec3(.88,1.43,-.22),vec2(.52,.76),.47)*6.;
    E+=vec3(.72,.86,1.)*panel(d,vec3(-1.1,.51,-1.2),vec2(.18,.82),.34)*8.7;
    E+=vec3(.83,.91,1.)*panel(d,vec3(-.54,.83,-1.1),vec2(1.1,.065),.28)*6.;
    E+=vec3(.44,.78,1.)*panel(d,vec3(-.9,.18,.62),vec2(.095,.72),.45)*6.5;
    E+=vec3(.91,.97,1.)*panel(d,vec3(.68,.35,1.),vec2(.56,.15),.57)*2.9;
    E+=vec3(.69,.84,1.)*panel(d,vec3(1.,-.18,.46),vec2(.062,.47),.42)*5.;
    E+=vec3(.9,.96,1.)*panel(d,vec3(-.15,-.31,1.),vec2(.54,.035),.48)*1.5;
    gl_FragColor=vec4(E,1.);
   }`}))
 room.add(shell)
 try{return baker.fromScene(room,0,.05,10,{size:256})}
 finally{shell.geometry.dispose();shell.material.dispose();baker.dispose()}
}
