import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert'
import lock from './vendor.json' with { type: 'json' }

const base = 'src/components/liquid-glass/'
const upstream = process.argv[2]
const expected = {...lock.files}
if(upstream){
  process.chdir(upstream)
  expected.LICENSE = expected['LICENSE.liquid-glass']
  delete expected['LICENSE.liquid-glass']
  for(const [file,change] of Object.entries(lock.patches))expected[file]=change.upstream
}
const paths = readdirSync(base, {recursive:true}).map(p=>base+p.replaceAll('\\','/')).filter(p=>statSync(p).isFile())
paths.push(upstream?'LICENSE':'LICENSE.liquid-glass')
const manifest = Object.fromEntries(paths.sort().map(path=>[path, createHash('sha256').update(readFileSync(path)).digest('hex')]))
const version = lock.commit+(upstream?'':' + local patches')
deepStrictEqual(manifest, expected, 'Liquid Glass sources differ from '+version)
console.log(paths.length+' verified against '+version)
