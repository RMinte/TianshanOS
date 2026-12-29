// Real compiled UI, isolated local fixtures. No device addresses or credentials.
const fs=require('node:fs')
const path=require('node:path')
const {chromium,webkit}=require('playwright')
const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
const root=path.resolve(process.env.TS_TEST_WEB_ROOT||'components/ts_webui/frontend/dist')
const out=path.resolve(process.env.TS_GLASS_RESULTS||'output/playwright/viewports')
const routes={login:'/',system:'/',network:'/network',files:'/files',terminal:'/terminal',automation:'/automation',commands:'/automation?view=commands',security:'/security',ota:'/ota'}
const packs=['timberline','suncrest','alpenglow','basalt']
const engines=process.argv.slice(2)
async function measure(page){
 return page.evaluate(()=>{
  const html=document.documentElement
  const active=document.activeElement
  const box=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)}
  const nav=document.querySelector('nav.nav'),tools=document.querySelector('.user-menu')
  const overlap=nav&&tools?Math.max(0,nav.getBoundingClientRect().right-tools.getBoundingClientRect().left):0
  const activeTab=document.querySelector('nav [aria-selected=true]')
  const onScreen=el=>{
   const b=el.getBoundingClientRect()
   const parent=el.closest('nav')?.getBoundingClientRect()
   return b.width>0&&b.height>0&&b.left>=Math.max(0,parent?.left||0)-1&&b.right<=Math.min(innerWidth,parent?.right||innerWidth)+1
  }
  const controls=[...document.querySelectorAll('button[data-glass-host],.text-field input,[role=tab],[role=switch]')].filter(e=>e.getClientRects().length>0)
  const zero=controls.filter(e=>!e.offsetHeight||!e.offsetWidth).map(e=>e.id||e.className)
  const widths=controls.map(e=>[e.id||e.dataset.slot||e.tagName,box(e)])
  const focus=active&&active!==document.body?{id:active.id||active.dataset.slot||active.tagName,box:box(active),keyboard:active.matches(':focus-visible')}:null
  const glass=document.querySelectorAll('[data-glass-ready]').length
  const motion=matchMedia('(prefers-reduced-motion:reduce)').matches
  const transparency=matchMedia('(prefers-reduced-transparency:reduce)').matches
  const theme=html.dataset.theme,pack=tsTheme.getPackId(),lang=i18n.getLanguage()
  window.scrollTo(45,0)
  const x=scrollX
  window.scrollTo(0,0)
  return {theme,pack,lang,x,width:html.scrollWidth,inner:innerWidth,overlap,selected:activeTab?onScreen(activeTab):null,focus,zero,widths,glass,motion,transparency}
 })
}
async function check(browser,engine,srv,name,lang){
 const role=name==='login'?'guest':'root'
 const isWebKit=engine==='webkit'
 const compact=engine==='compact'
 const settings=engine==='preferences'
 const fallback=engine==='fallback'
 const sizes=isWebKit?[390,768]:compact?[320,390]:settings||fallback?[390]:[320,390,768,1440]
 const context=await browser.newContext({viewport:{width:sizes[0],height:844},isMobile:isWebKit,hasTouch:isWebKit||compact,locale:lang,reducedMotion:settings?'reduce':'no-preference'})
 const errors=[],warnings=[]
 const page=await context.newPage()
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{
  if(r.status()>=500)errors.push(r.status()+' '+r.request().method()+' '+new URL(r.url()).pathname)
 })
 page.on('console',entry=>{if(entry.type()==='warning'&&entry.text().includes('transition timed out'))warnings.push(entry.text())})
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(['data:','blob:'].includes(u.protocol)||u.origin===srv.origin)return r.continue()
  errors.push('external '+u.origin)
  return r.abort()
 })
 if(settings){
  const cdp=await context.newCDPSession(page)
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-reduced-transparency',value:'reduce'}]})
 }
 if(fallback)await page.addInitScript(()=>{
  const original=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:original.call(this,type,...args)}
 })
 const dir=path.join(out,engine,lang,name)
 fs.mkdirSync(dir,{recursive:true})
 const report=[]
 try{
  await page.goto(pageUrl(srv.origin,routes[name],{lang,role}))
  await page.waitForSelector(name==='login'?'#login-submit':'.page-'+name)
  await page.waitForTimeout(name==='login'?5500:1200)
  for(const w of sizes){
   await page.setViewportSize({width:w,height:w===320?700:w===390?844:w===768?1024:960})
   // View transitions snapshot the viewport. Finish the resize paint before
   // the ordinary pack switch. Simultaneous resize + transition is a separate stress case.
   if(!process.env.TS_THEME_RESIZE_RACE)await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
   for(const pack of engine==='chrome'?packs:['timberline']){
    // Finish one real transition before requesting the next one. Record
    // aborted transitions as well as successful theme changes.
    await page.evaluate(async pack=>{
     await tsTheme.selectPack(pack)
     if(document.activeViewTransition)await document.activeViewTransition.finished
    },pack)
    for(const theme of settings||fallback?['light']:['light','dark']){
     await page.evaluate(async theme=>{
      tsTheme.setMode(theme)
      if(document.activeViewTransition)await document.activeViewTransition.finished
     },theme)
     await page.waitForFunction(([a,b])=>tsTheme.getPackId()===a&&document.documentElement.dataset.theme===b,[pack,theme])
     await page.waitForTimeout(520)
     if(pack==='timberline'&&theme==='light'){
      await page.keyboard.press('Tab')
      // A tab from the last field may enter browser chrome; continue the cycle.
      if(await page.evaluate(()=>!document.activeElement||document.activeElement===document.body))await page.keyboard.press('Tab')
     }
     const m=await measure(page)
     const key=w+'-'+pack+'-'+theme
     await page.screenshot({path:path.join(dir,key+'.jpg'),quality:85})
     const record={engine,name,w,lang,pack,theme,errors:errors.splice(0),warnings:warnings.splice(0),m}
     record.fail=!!(m.x||m.width!==m.inner||m.inner!==w||m.lang!==lang||m.zero.length||record.errors.length||record.warnings.length||
       (role==='root'&&(m.overlap>1||m.selected===false))||(settings&&(!m.motion||!m.transparency))||
       (theme==='light'&&pack==='timberline'&&!m.focus?.keyboard))
     report.push(record)
     fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(report))
     if(record.warnings.length)console.log('WARNING',engine,name,lang,key,...record.warnings)
     if(record.fail)console.log('FAIL',engine,name,lang,key,JSON.stringify({...m,widths:undefined,errors:record.errors}).slice(0,550))
    }
   }
  }
 }catch(e){
  console.log('ERROR',engine,lang,name,e.message.slice(0,200),errors.slice(0,2))
  fs.writeFileSync(path.join(dir,'error.log'),String(e.stack)+'\n'+JSON.stringify(errors))
  return {total:report.length,failed:1}
 }finally{await context.close()}
 console.log('checked',engine,lang,name,report.length)
 return {total:report.length,failed:report.filter(x=>x.fail).length}
}
async function main(){
 const srv=await startFixture(root)
 const summary={}
 try{
  for(const engine of engines.length?engines:['chrome','webkit','compact','preferences','fallback']){
   const browser=engine==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome'})
   const counts={total:0,failed:0,version:browser.version()}
   summary[engine]=counts
   try{
    for(const name of Object.keys(routes))for(const lang of ['en-US','zh-CN']){
     const r=await check(browser,engine,srv,name,lang)
     counts.total+=r.total;counts.failed+=r.failed
     fs.writeFileSync(path.join(out,engine,'summary.json'),JSON.stringify(counts))
    }
   }finally{await browser.close()}
  }
 }finally{await srv.stop()}
 console.log(summary)
 if(Object.values(summary).some(v=>v.failed))process.exitCode=1
}
main().catch(e=>{console.error(e);process.exitCode=1})
