export const themes={
 mono:{name:'黑白 · 中性灰',accent:'#f6f6f6',chart:'#f5f5f5',compare:'#949494',floor:0x202020,sky:0x191919,fog:0x202020,grid:0x393939,minor:0x292929,mark:'#f0f0f0',halo:'#dfdfdf',stroke:'#292929',label:'#aaaaaa',point:'#ffffff'},
 graphite:{name:'石墨黑 · 琥珀橙',accent:'#ff9758',chart:'#ffab71',compare:'#9ebfff',floor:0x282a2f,sky:0x232429,fog:0x24262b,grid:0x494b51,minor:0x323439,mark:'#ffd09b',halo:'#e2b582',stroke:'#34363c',label:'#9b9da7',point:'#ffe9cd'},
 cobalt:{name:'铂灰 · 钴蓝',accent:'#275bdc',chart:'#225bd4',compare:'#bb5d1d',floor:0x82878e,sky:0xd7dbe2,fog:0xcdd3de,grid:0x646d79,minor:0x78808b,mark:'#9cc8ff',halo:'#4979cd',stroke:'#d9dfe7',label:'#58657a',point:'#20489e'},
 ice:{name:'深空灰 · 冰川蓝',accent:'#7ab6ff',chart:'#83bcff',compare:'#ffbf87',floor:0x282f3c,sky:0x171d2a,fog:0x252e40,grid:0x445067,minor:0x343d4d,mark:'#a6d3ff',halo:'#91bff8',stroke:'#2c3546',label:'#9ca9bf',point:'#d8e9ff'}
}
export type Theme=keyof typeof themes
export function theme(){return themes[document.documentElement.dataset.theme as Theme]??themes.mono}
export function setTheme(key:Theme){
 document.documentElement.dataset.theme=key
 try{localStorage.setItem('reality-theme/v2',key)}catch{/* Optional browser preference. */}
}
export function restoreTheme(){
 let key=''
 try{key=localStorage.getItem('reality-theme/v2')??''}catch{/* Private browsing. */}
 document.documentElement.dataset.theme=Object.hasOwn(themes,key)?key:'mono'
}
export function monochrome(){return theme()===themes.mono}
