declare module 'gltf-validator' {
 export type GLTFReport={validatorVersion:string;issues:{numErrors:number;numWarnings:number;numInfos:number;numHints:number;messages:{code:string;message:string;severity:number;pointer:string}[]}}
 const validator:{validateBytes:(data:Uint8Array,options?:{maxIssues?:number})=>Promise<GLTFReport>}
 export default validator
}
