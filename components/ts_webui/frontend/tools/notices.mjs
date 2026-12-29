import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
import lock from './vendor.json' with {type:'json'}

// A plain, offline file is kept in the image even when JS comments are removed.
// Group identical license bodies but keep each package version and attribution.
export function writeNotices(outDir){
 const read=file=>readFileSync(file,'utf8').trim()
 const entries=new Map()
 const add=(title,body)=>{
  assert(body.length>500,'Incomplete notice: '+title)
  if(!entries.has(body))entries.set(body,[])
  entries.get(body).push(title)
 }
 add('Liquid Glass '+lock.commit,read('LICENSE.liquid-glass'))
 for(const file of Object.keys(lock.files)){
  if(!file.startsWith('src/components/liquid-glass/'))continue
  const source=read(file)
  if(!/Copyright \(c\)/i.test(source))continue
  const notice=source.match(/^\/\/\s*MIT License[\s\S]*?OTHER DEALINGS IN THE SOFTWARE\./m)
  assert(notice,'Review embedded notices: '+file)
  add(file,notice[0].replace(/^\/\/ */gm,''))
 }
 for(const name of ['react','react-dom','scheduler','@ui-sdk/core','@ui-sdk/react','tailwindcss']){
  const dir=join('node_modules',name)
  const pkg=JSON.parse(read(join(dir,'package.json')))
  const title=name+' '+pkg.version
  add(title,read(join(dir,'LICENSE')))
  for(const file of ['NOTICE','NOTICE.txt','NOTICE.md']){
   const path=join(dir,file)
   if(existsSync(path))entries.set(read(path),[title+' '+file])
  }
 }
 const body=Array.from(entries,([text,titles])=>titles.join('\n')+'\n\n'+text).join('\n\n-----\n\n')+'\n'
 const file='vendor/notices.txt'
 assert(Buffer.byteLength('/'+file)<32)
 writeFileSync(join(outDir,file),body)
}
