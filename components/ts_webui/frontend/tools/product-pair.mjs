// Build the identical product twice. The reference uses a clean upstream git
// archive rather than the component directory of the product under test.
import {execFileSync} from 'node:child_process'
import {cpSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import lock from './vendor.json' with {type:'json'}

const checkout=process.argv[2]
assert(checkout,'Pass the Liquid Glass checkout')
const out=resolve('dist-lab/product')
const root=join(out,'source')
assert.equal(execFileSync('git',['-C',checkout,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),lock.commit)
rmSync(out,{force:true,recursive:true})
mkdirSync(root,{recursive:true})
for(const file of ['src','vite.config.ts','package.json'])cpSync(file,join(root,file),{recursive:true})
const vendor='src/components/liquid-glass'
rmSync(join(root,vendor),{recursive:true})
const archive=execFileSync('git',['-C',checkout,'archive',lock.commit,vendor],{maxBuffer:16*1024**2})
execFileSync('tar',['-xf','-','-C',root],{input:archive})
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
for(const [file,change] of Object.entries(lock.patches)){
  assert.equal(digest(join(root,file)),change.upstream)
  execFileSync('patch',['-p1','-i',resolve(change.patch)],{cwd:root})
}
for(const [file,sha] of Object.entries(lock.files))if(file.startsWith(vendor+'/'))assert.equal(digest(join(root,file)),sha)
const build=resolve('node_modules/vite/bin/vite.js')
execFileSync(process.execPath,['tools/build.mjs',join(out,'production')],{stdio:'inherit'})
cpSync(join(out,'production'),join(out,'reference'),{recursive:true})
execFileSync(process.execPath,[build,'build','--outDir',join(out,'reference-assets')],{cwd:root,stdio:'inherit'})
cpSync(join(out,'reference-assets'),join(out,'reference'),{recursive:true})
const hashes={commit:lock.commit}
for(const file of ['js/workbench.js','css/glass.css','css/style.css','js/controllers.js','js/api.js','js/terminal.js','js/router.js','js/dragSort.js','index.html']){
 hashes[file]=['reference','production'].map(name=>digest(join(out,name,file)))
 assert.equal(hashes[file][0],hashes[file][1],file+' differs after swapping vendor source')
}
writeFileSync(join(out,'inputs.json'),JSON.stringify(hashes,null,2))
console.log(hashes)
