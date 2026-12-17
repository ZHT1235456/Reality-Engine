export const themes={
 graphite:{name:'石墨黑 · 琥珀橙',accent:'#ff9758',chart:'#ffab71',compare:'#9ebfff',floor:0x303236,sky:0x232429,fog:0x303136,grid:0x525459,minor:0x3b3d42,mark:'#ffd09b',halo:'#e2b582',stroke:'#34363c',label:'#9b9da7',point:'#ffe9cd'},
 cobalt:{name:'铂灰 · 钴蓝',accent:'#275bdc',chart:'#225bd4',compare:'#bb5d1d',floor:0x82878e,sky:0xd7dbe2,fog:0xcdd3de,grid:0x646d79,minor:0x78808b,mark:'#9cc8ff',halo:'#4979cd',stroke:'#d9dfe7',label:'#58657a',point:'#20489e'},
 ice:{name:'深空灰 · 冰川蓝',accent:'#7ab6ff',chart:'#83bcff',compare:'#ffbf87',floor:0x282f3c,sky:0x171d2a,fog:0x252e40,grid:0x445067,minor:0x343d4d,mark:'#a6d3ff',halo:'#91bff8',stroke:'#2c3546',label:'#9ca9bf',point:'#d8e9ff'}
}
export type Theme=keyof typeof themes
export function theme(){return themes[document.documentElement.dataset.theme as Theme]??themes.graphite}
export function setTheme(key:Theme){
 document.documentElement.dataset.theme=key
 try{localStorage.setItem('reality-theme',key)}catch{/* Optional browser preference. */}
}
export function restoreTheme(){
 let key=''
 try{key=localStorage.getItem('reality-theme')??''}catch{/* Private browsing. */}
 document.documentElement.dataset.theme=Object.hasOwn(themes,key)?key:'graphite'
}
