import {writeNotices} from './notices.mjs'
import {bundleDevice} from './device.mjs'
import {build} from 'vite'
import {cpSync,copyFileSync} from 'node:fs'
import {resolve,join} from 'node:path'

const outDir=resolve(process.argv[2]||'dist')
await build({build:{outDir}})
for(const path of ['apple-touch-icon.png','css/style.css','favicon.ico','fonts','images','manifest.json','themes','vendor','js/lang','js/api.js','js/terminal.js','js/dragSort.js']){
  cpSync('../web/'+path,join(outDir,path),{recursive:true})
}
copyFileSync('index.html',join(outDir,'index.html'))
copyFileSync('src/router.js',join(outDir,'js/router.js'))
await bundleDevice(outDir)
writeNotices(outDir)
