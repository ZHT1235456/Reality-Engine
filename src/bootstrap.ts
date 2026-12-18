// Independent workspaces share the installed application, not a rendering loop.
const recovery=location.hash==='#recovery'
window.addEventListener('hashchange',()=>{
 if(recovery!==(location.hash==='#recovery'))location.reload()
})
if(recovery)void import('./recovery/desk.ts')
else void import('./main.ts')
