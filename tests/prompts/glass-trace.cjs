// Standalone, offline optical comparison. No fixture or probe ships on the device.
const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
const cases='button action-button tabs tab-bar badge slide-to-confirm card slider switch checkbox select button-group dropdown-menu popover menu search input dialog accordion toast date-reel sweep'.split(' ')
function probe(){
 const events=[],source=[],stats={draw:0,shader:0,errors:0,cpu:0},frames=[]
 const gl=WebGL2RenderingContext.prototype
 for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','shaderSource','compileShader']){
   const original=gl[key]
   gl[key]=function(...args){
     const start=performance.now()
     const result=original.apply(this,args)
     if(key==='shaderSource'){source.push(args[1]);stats.shader++}
     else if(key==='compileShader'){if(!this.getShaderParameter(args[0],this.COMPILE_STATUS))stats.errors++}
     else stats.draw++
     stats.cpu+=performance.now()-start
     return result
   }
 }
 for(const name of ['pointerdown','pointermove','pointerup','click','input','keydown'])window.addEventListener(name,e=>events.push([name,performance.now(),e.clientX,e.clientY]),true)
 const frame=time=>{
   const nodes=document.querySelectorAll('#subject > *,[data-glass-host],canvas,[data-glass-slide=thumb],[data-slot=toast-region],[role=dialog],[role=menu],[role=listbox]')
   frames.push([time,stats.draw,stats.cpu,Array.from(nodes,el=>{
      const r=el.getBoundingClientRect()
      return [el.tagName,el.getAttribute('data-slot'),...['x','y','width','height'].map(k=>Math.round(r[k]*100)/100)]
   })])
   requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
 window.trace={frames,events,source,stats}
}
const digest=s=>createHash('sha256').update(s).digest('hex')
async function sample(browser,build,name,dir){
 const page=await browser.newPage({viewport:{width:768,height:580},deviceScaleFactor:1,reducedMotion:'no-preference',locale:'en-US'})
 page.setDefaultTimeout(4500)
 const errors=[],calls=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('websocket',socket=>calls.push(socket.url()))
 await page.addInitScript(probe)
 await page.route('**/*',route=>{
   const url=new URL(route.request().url())
   if(url.origin!=='http://glass.invalid'||!/^\/(assets\/[\w.-]+)?$/.test(url.pathname)){
     calls.push(url.pathname);return route.abort()
   }
   return route.fulfill({path:path.join(build,url.pathname==='/'?'index.html':url.pathname)})
 })
 try{
  await page.goto('http://glass.invalid/?'+name)
  await page.locator('#subject > *').first().waitFor({state:'attached'})
  await page.waitForTimeout(900)
  const point=await page.evaluate(()=>({draw:trace.stats.draw,time:performance.now()}))
  await page.waitForTimeout(450)
  const idle=await page.evaluate(()=>({draw:trace.stats.draw,time:performance.now()}))
  const subject=page.locator('#subject')
  const target=subject.locator('button,input,[role=tab],[role=radio],[role=slider],[data-glass-host]').first()
  const box=(await target.count()?await target.boundingBox():null)||await subject.boundingBox()
  const x=box.x+box.width/2,y=box.y+box.height/2
  const readReel=()=>page.locator('[data-reel] input').evaluateAll(list=>list.map(el=>el.getAttribute('aria-valuenow')))
  const initialReel=name==='date-reel'?await readReel():null
  const snap=i=>page.screenshot({path:path.join(dir,name+'-'+i+'.png')})
  await snap(0)
  const mark=await page.evaluate(()=>performance.now())
  if(['slider','slide-to-confirm','tab-bar','button','date-reel'].includes(name)){
   const bar=await subject.locator('[data-glass-slide=track],[role=tablist],[data-slot=slider-track]').first().boundingBox({timeout:300}).catch(()=>null)||box
   const from=name==='slide-to-confirm'?bar.x+24:x
   const to=name==='button'?x+80:bar.x+bar.width+(name==='tab-bar'?45:-2)
   await page.mouse.move(from,y)
   await page.mouse.down()
   for(let step=1;step<=16;step++){
    await page.mouse.move(from+(to-from)*step/16,y-(name==='date-reel'?70:0)*step/16)
    await page.waitForTimeout(16)
   }
   await snap(1)
   await page.mouse.up()
  }else{
   if(['input','search'].includes(name))await subject.locator('input').first().fill('Net')
   else if(name==='tabs')await subject.locator('[role=radio]').last().click()
   else if(['switch','checkbox'].includes(name))await subject.locator('label').first().click({timeout:500}).catch(()=>page.mouse.click(384,290))
   else await page.mouse.click(x,y)
   await page.waitForTimeout(140)
   await snap(1)
  }
  await page.waitForTimeout(520);await snap(2)
  await page.waitForTimeout(name==='sweep'?2700:720);await snap(3)
  const reel=initialReel?[initialReel,await readReel()]:null
  const data=await page.evaluate(()=>({...trace,html:document.body.innerText.slice(0,250)}))
  const shaders=data.source.map(digest)
  delete data.source
  fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify({...data,mark,idle,point,shaders,calls,errors,reel}))
  const frames=data.frames.filter(f=>f[0]>=mark)
  const gaps=frames.slice(1).map((f,i)=>f[0]-frames[i][0]).sort((a,b)=>a-b)
  // The tab bar's display:contents wrapper has zero geometry. Measure the
  // actual rail, before its overscanned rendering canvases.
  const bounds=frames[0]?.[3].find(node=>node[4]>0&&node[5]>0)?.slice(2)
  const dim=bounds?.slice(-2)
  const input=data.events.map(([kind,,x,y])=>[kind,x,y])
  return {bounds,dim,input,reel,shaders:[...new Set(shaders)].sort(),draws:data.stats.draw-idle.draw,compileErrors:data.stats.errors,
   idleDraws:idle.draw-point.draw,msIdle:idle.time-point.time,frames:frames.length,p95gap:gaps[Math.floor(gaps.length*.95)],
   msInGLCalls:data.stats.cpu,events:data.events.length,calls,errors}
 }finally{await page.close()}
}
async function compare(){
 const base=path.resolve('components/ts_webui/frontend/dist-lab'),out=path.resolve(process.env.TS_GLASS_TRACE||'output/playwright/optics')
 const browser=await chromium.launch({channel:'chrome'})
 const report={browser:browser.version(),cases:{}}
 try{
  for(const name of process.argv.length>2?process.argv.slice(2):cases){
   const row=report.cases[name]={}
   for(const side of ['upstream','local']){
    const dir=path.join(out,side);fs.mkdirSync(dir,{recursive:true})
    row[side]=await sample(browser,path.join(base,side),name,dir).catch(e=>({errors:[e.message]}))
   }
   const alike=key=>JSON.stringify(row.upstream[key])===JSON.stringify(row.local[key])
   row.sameShaders=alike('shaders')&&(name==='date-reel'?row.local.shaders?.length===0:row.local.shaders?.length>0)
   row.sameSize=!!row.local.dim&&alike('bounds')
   row.sameInput=row.local.input?.length>0&&alike('input')
   const valid=s=>s.errors.length===0&&s.calls.length===0&&s.compileErrors===0&&s.frames>1&&
    (name==='date-reel'?s.draws===0&&s.reel[0].length>0&&s.reel[0].some((v,i)=>v&&s.reel[1][i]!==v):s.draws>0)
   row.passed=!!(row.sameShaders&&row.sameSize&&row.sameInput&&valid(row.upstream)&&valid(row.local))
   if(!row.passed)process.exitCode=1
   console.log(row.passed?'PASS':'FAIL',name,row.sameShaders,row.sameSize,row.sameInput,row.local.draws,row.local.frames,row.upstream.errors,row.local.errors)
   fs.writeFileSync(path.join(out,process.argv.length>2?'repeat.json':'report.json'),JSON.stringify(report,null,2))
  }
 }finally{await browser.close()}
}
if(require.main===module)compare().catch(e=>{console.error(e);process.exitCode=1})
module.exports={probe,cases}
