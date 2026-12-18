import {defineConfig} from 'vite'

export default defineConfig({
 // Keep restart and preview times independent of the size of local research
 // archives. Include lazy worker libraries to avoid a reload on first STEP import.
 optimizeDeps:{entries:['index.html'],include:['saxes','occt-import-js','fflate']},
 server:{watch:{ignored:['**/.venv/**','**/.local/**','**/target/**','**/reports/runs/**']}},
 worker:{format:'es'},
 build:{target:'es2023'},
})
