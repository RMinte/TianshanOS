import {build} from 'vite'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {deepStrictEqual} from 'node:assert'
import tailwind from '@tailwindcss/vite'
import lock from './vendor.json' with {type:'json'}
const upstream=process.argv[2]
if(!upstream)throw Error('Pass a checkout of '+lock.commit)
deepStrictEqual(execFileSync('git',['-C',upstream,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),lock.commit)
execFileSync(process.execPath,['tools/vendor.mjs'],{stdio:'inherit'})
execFileSync(process.execPath,['tools/vendor.mjs',upstream],{stdio:'inherit'})
for(const [name,path] of [['upstream',upstream],['local','.']]){
  await build({configFile:false,root:resolve('lab'),plugins:[tailwind()],publicDir:false,
    resolve:{alias:{'@':resolve(path,'src')},dedupe:['react','react-dom','@ui-sdk/core','@ui-sdk/react']},
    build:{outDir:resolve('dist-lab',name),emptyOutDir:true,target:'es2022'}})
}
