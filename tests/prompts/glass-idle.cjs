// A/B against an archived gzip build, using a fresh isolated local page per window.
// Run with baseline web_optimized, production web_optimized, output JSON.
const fs=require('node:fs'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
const [baseline,production,file]=process.argv.slice(2)
const sorted=list=>list.map(x=>JSON.stringify(x)).sort()
async function sample(browser,origin,active){
 const page=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'})
 try{
  const errors=[],requests=[],gzip=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.headers()['content-encoding']==='gzip')gzip.push(new URL(r.url()).pathname)})
  await page.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==origin){errors.push(url.origin);return r.abort()}
   if(url.pathname.startsWith('/api/'))requests.push([req.method(),url.pathname])
   return r.continue()
  })
  await page.addInitScript(()=>{
   window.messages=[]
   window.__fixtureSend=(...args)=>messages.push(args)
  })
  const session=await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  const point=async()=>Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]))
  const initialPing=page.waitForResponse('**/api/v1/device/ping')
  const initialNetwork=page.waitForResponse('**/api/v1/network/status')
  const t=Date.now()
  await page.goto(pageUrl(origin,'/',{role:'root',lang:'en-US'}))
  await page.waitForFunction(()=>messages.some(([,topic])=>topic==='system.dashboard')&&document.querySelector('.page-system'))
  const bootMs=Date.now()-t
  await Promise.all([initialNetwork,initialPing,page.waitForTimeout(1750)])
  const boot=requests.splice(0),subscriptions=await page.evaluate(()=>messages.splice(0))
  const first=await point()
  const frames=await page.evaluate(async active=>{
   const start=performance.now(),times=[]
   if(active)for(const delay of [0,350,4000,4400,8000,8450])setTimeout(()=>showToast('Fixture '+delay,'success',1900),delay)
   await new Promise(resolve=>{
    function frame(t){
     times.push(t-start)
     if(t-start<11000)requestAnimationFrame(frame)
     else resolve()
    }
    requestAnimationFrame(frame)
   })
   return times
  },active)
  const last=await point(),ws=await page.evaluate(()=>messages)
  const gaps=frames.slice(1).map((v,i)=>v-frames[i]).sort((a,b)=>a-b)
  const ms=k=>Math.round((last[k]-first[k])*1000)
  assert.deepEqual(errors,[])
  assert(gzip.includes('/js/api.js'))
  return {active,bootMs,boot,subscriptions,gzip,elapsed:ms('Timestamp'),tasks:ms('TaskDuration'),scripts:ms('ScriptDuration'),
   layout:ms('LayoutDuration'),heap:last.JSHeapUsedSize,frames:frames.length,p95:gaps[Math.floor(.95*gaps.length)],requests,ws}
 }finally{await page.close()}
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 const data={version:browser.version()}
 try{
  for(const [key,root] of Object.entries({baseline,production})){
   const fixture=await startFixture(root)
   try{
    data[key]={}
    for(const active of [false,true]){
     const sampleData=await sample(browser,fixture.origin,active)
     data[key][active?'motion':'idle']=sampleData
     fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')
     console.log(key,active,sampleData.tasks,sampleData.requests.length,sampleData.ws.length)
    }
   }finally{await fixture.stop()}
  }
  for(const key of ['boot','subscriptions','requests','ws']){
   const before=sorted(data.baseline.idle[key])
   for(const sample of [data.baseline.motion,data.production.idle,data.production.motion])
    // The new footer has no version label. Never reintroduce that read.
    if(key==='boot' && sample!==data.baseline.motion){
     assert(!sample.boot.some(([,path])=>path==='/api/v1/ota/version'))
     assert.deepEqual(sorted(sample.boot),sorted(data.baseline.idle.boot.filter(([,path])=>path!=='/api/v1/ota/version')),key)
    }else assert.deepEqual(sorted(sample[key]),before,key)
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
