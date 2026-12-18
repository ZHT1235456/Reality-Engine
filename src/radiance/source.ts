export function studioProgram(intersections:string,light:string,bsdf:string,path:string){
 return [intersections,light,bsdf,path].join('\n').replaceAll('\r\n','\n')
}
