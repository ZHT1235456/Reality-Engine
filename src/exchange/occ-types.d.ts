declare module 'occt-import-js' {
 type Node={name?:string;meshes:number[];children:Node[]}
 type Model={name?:string;color?:number[];attributes:{position:{array:number[]}};index:{array:number[]};brep_faces?:{color?:number[]}[]}
 type Decoder=(data:Uint8Array,settings:{linearUnit:'meter';linearDeflectionType:'absolute_value';linearDeflection:number;angularDeflection:number})=>{success:boolean;meshes:Model[];root:Node}
 export type OpenCascade={ReadStepFile:Decoder;ReadBrepFile:Decoder;ReadIgesFile:Decoder}
 export default function init(config?:{wasmBinary?:ArrayBuffer;print?:(s:string)=>void}):Promise<OpenCascade>
}
