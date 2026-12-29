import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert'
import lock from './vendor.json' with { type: 'json' }

const base = 'src/components/liquid-glass/'
const paths = readdirSync(base, {recursive:true}).map(p=>base+p.replaceAll('\\','/')).filter(p=>statSync(p).isFile())
paths.push('LICENSE.liquid-glass')
const manifest = Object.fromEntries(paths.sort().map(path=>[path, createHash('sha256').update(readFileSync(path)).digest('hex')]))
deepStrictEqual(manifest, lock.files, 'Liquid Glass sources differ from '+lock.commit)
console.log(paths.length+' verified against '+lock.commit)
