// Run after npm run product-pair. Only synthetic fixture data is ever submitted.
const fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {launch,startFixture,pageUrl}=require('../webui/fixture.cjs')
const {probe}=require('./glass-trace.cjs')
const base=path.resolve(__dirname,'../../components/ts_webui/frontend/dist-lab/product')
const out=process.env.TS_GLASS_PRODUCT?path.resolve(process.env.TS_GLASS_PRODUCT):path.resolve(__dirname,'../../output/playwright/product')
const hash=v=>createHash('sha256').update(v).digest('hex')
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data))
const plans={
 login:['/','guest',['card','input','button','sweep']],
 system:['/','root',['badge','button-group','dialog','slide-to-confirm','slider','toast']],
 nav:['/','root',['tab-bar']],
 tools:['/network','root',['popover','menu','tabs','select','switch']],
 ota:['/ota','root',['accordion','checkbox','action-button']],
 files:['/files','root',['dropdown-menu']],
 variables:['/automation','root',['search']]
}
// The SDK renders many controls into one WebGL sheet. Match each 2D copy
// by its source rectangle to the last viewport on that same WebGL canvas.
// Keep draw IDs and shader indices so shared draws cannot be counted as
// exclusive GPU time for the subject.
function optics(){
 const gl=WebGL2RenderingContext.prototype,ctx=CanvasRenderingContext2D.prototype
 const attached=new WeakMap(),sources=new WeakMap(),states=new WeakMap(),canvasIds=new WeakMap()
 let serial=0
 const canvasId=c=>{if(!canvasIds.has(c))canvasIds.set(c,++serial);return canvasIds.get(c)}
 const deviceGroups='.page-system .device-tools > [role=group]'
 const layers={
  card:'#auth-card-shell > [data-glass-host]',input:'#login-form [data-glass-host]:has(#username)',button:'#login-submit',
  sweep:'[data-sweep-band],[data-glass-gather]',badge:'.lg-badge-anchor [role=status]','button-group':deviceGroups+':first-child',
  dialog:'.confirm-sheet','slide-to-confirm':'[data-lg-slide]',slider:'.fan-slider',toast:'[data-glass-toast]',
  'tab-bar':'.mobile-sections',popover:'.user-menu,#theme-menu',menu:'.user-menu,#lang-menu',
  tabs:'.page-network [data-glass-host]:has([role=radio])',select:'#net-tab-wifi [data-slot=select-trigger],#net-tab-wifi [data-slot=select-content]',
  switch:'.nat-switch [role=switch]',accordion:'#ota-manual[data-glass-host][data-glass-accordion-item]',
  checkbox:'#ota-url-include-www','action-button':'#ota-check-btn','dropdown-menu':'#storage-controls,#sd-manage-menu',
  search:'#var-search'
 }
 const data=window.optical={name:'',draws:[],copies:[],samples:[],mounted:[],frames:0}
 const scoped=new Set(['card','dialog','select','popover','menu','accordion'])
 const subject=canvas=>{
  if(!canvas.isConnected||!canvas.closest||!data.name)return false
  // Exclude panel descendants. The item's own canvas must still go
  // through the same host check and ownership record as every draw.
  if(data.name==='accordion'&&canvas.closest('[data-glass-accordion-panel]'))return false
  // A pane may contain its own independent glass inputs, sliders and
  // tabs. Attribute only the nearest glass surface. A Select paints the
  // popup itself next to its listbox, never inside the option list.
  const host=scoped.has(data.name)?canvas.closest('[data-glass-host],[data-glass-popup]'):canvas.closest(layers[data.name])
  const gather=canvas.hasAttribute('data-glass-gather')
  if(!((host&&host.matches(layers[data.name]))||(data.name==='toast'&&gather)))return false
  const role=gather?'gather':host.hasAttribute('data-glass-popup')?'popup':host.dataset.slot||host.id||host.getAttribute('role')||data.name
  data.owners[canvasId(canvas)]=role
  return true
 }
 const locations=new WeakMap()
 const periodic=[]
 const schedule=window.setInterval
 window.setInterval=function(fn,ms,...args){
  periodic.push([performance.now(),ms,fn?.name||'anonymous',data.name,new Error().stack?.split('\n').slice(2,5).join(' ')])
  return schedule.call(this,fn,ms,...args)
 }
 window.intervalHistory=periodic
 const wrap=(type,key,hook)=>{
  const original=type[key]
  type[key]=function(...args){const result=original.apply(this,args);hook(this,...args);return result}
 }
 function state(g){
  if(!states.has(g.canvas))states.set(g.canvas,{slots:new Map(),box:[0,0,g.canvas.width,g.canvas.height]})
  return states.get(g.canvas)
 }
 // Source rectangles in the shared atlas are reused. Keep the blob
 // parameters with the exact draw before another program can replace them.
 const blobValues=new WeakMap()
 for(const method of ['uniform2f','uniform4f'])wrap(gl,method,(g,loc,...values)=>{
  const key=locations.get(loc)
  if(!key||!['uBlob','uBlobShape','uBlobNeck'].includes(key))return
  const program=state(g).program
  if(!program)return
  if(!blobValues.has(program))blobValues.set(program,{})
  blobValues.get(program)[key]=values
 })
 wrap(ctx,'fillText',(c,text,x,y)=>{
  if(data.name==='badge'&&text==='New')data.badge.push([performance.now(),canvasId(c.canvas),x,y])
 })
 const location=gl.getUniformLocation
 gl.getUniformLocation=function(program,key){
  const loc=location.call(this,program,key)
  if(loc)locations.set(loc,key)
  return loc
 }
 wrap(gl,'uniform1f',(g,loc,value)=>{
  const name=locations.get(loc)
  if(data.name&&name&&/^u(Gather|Ring|Front|Haze|Progress|Time|Bridge|Spring|Strength|Mix|Sweep|Phase)/i.test(name))
   data.uniforms.push([performance.now(),canvasId(g.canvas),name,value])
 })
 wrap(gl,'uniform1fv',(g,loc,values)=>{
  if(data.name==='sweep'&&locations.get(loc)==='uF'&&values.length===19)
   data.wave.push([performance.now(),canvasId(g.canvas),...values])
 })
 wrap(gl,'shaderSource',(g,s)=>sources.set(s,trace.source.length-1))
 wrap(gl,'attachShader',(g,p,s)=>{
  if(!attached.has(p))attached.set(p,[])
  attached.get(p).push(sources.get(s))
 })
 wrap(gl,'useProgram',(g,p)=>state(g).program=p)
 wrap(gl,'viewport',(g,...bounds)=>state(g).box=bounds)
 wrap(gl,'bindFramebuffer',(g,type,fbo)=>{if(type!==g.READ_FRAMEBUFFER)state(g).offscreen=!!fbo})
 for(const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])wrap(gl,method,g=>{
  const s=state(g)
  if(s.offscreen)return
  const draw=[performance.now(),trace.stats.draw,canvasId(g.canvas),...s.box,attached.get(s.program)||[]]
  s.slots.set(s.box.join(','),draw)
  if(data.name){
   data.draws.push([...draw,subject(g.canvas)])
   const values=blobValues.get(s.program)
   if(values?.uBlobShape)data.blobs.push([draw[1],values.uBlob,values.uBlobShape,values.uBlobNeck])
  }
 })
 wrap(ctx,'drawImage',(c,origin,...coords)=>{
  const s=states.get(origin)
  if(!s||!subject(c.canvas))return
  let match=null
  if(coords.length===8){
   const [x,y,w,h]=coords
   const bottom=origin.height-y-h
   for(const draw of s.slots.values()){
    const [time,id,canvas,l,b,width,height]=draw
    if(x>=l&&bottom>=b&&x+w<=l+width&&bottom+h<=b+height&&(!match||id>match[1]))match=draw
   }
  }
  data.copies.push([performance.now(),canvasId(c.canvas),canvasId(origin),coords,match?.[1]??null,match?.[7]??[]])
 })
 function frame(time){
  if(data.name){
   // Track both buttons' motion, but count only the pressed button's glass draws.
   const hosts=[...document.querySelectorAll(data.name==='button-group'?deviceGroups:layers[data.name])]
   const found=[...document.querySelectorAll('canvas')].filter(subject)
   const rect=el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(n=>Math.round(n*100)/100)}
   data.samples.push([time,hosts.map(rect),found.map(c=>[canvasId(c),c.width,c.height,...rect(c)])])
   data.motion.push([time,hosts.map(el=>{
    const c=getComputedStyle(el)
    return [c.scale,c.transform,c.opacity,c.translate,el.getAttribute('data-state'),el.getAttribute('data-glass-tone')]
   }),document.documentElement.hasAttribute('data-sweep'),!!document.querySelector('[data-glass-gather]'),!!document.querySelector('[data-sweep-band]')])
   if(data.name==='slide-to-confirm'){
    const thumb=document.querySelector('[data-glass-slide=thumb]')
    const track=document.querySelector('[data-glass-slide=track]')
    if(thumb&&track)data.slide.push([time,parseFloat(thumb.style.translate),...rect(track)])
   }
   data.frames++
  }
  requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}

async function run(browser,srv,dir,group){
 const [route,role,names]=plans[group]
 const page=await browser.newPage({viewport:group==='nav'?{width:390,height:844}:{width:1280,height:900},deviceScaleFactor:1,locale:'en-US',reducedMotion:'no-preference'})
 const network=[],errors=[],external=[],rows={}
 const fan={id:0,mode:'manual',enabled:true,duty:40,requested_duty:40}
 const nat={enabled:true}
 const routes={slider:['fan/set','fan/status'],switch:['nat/disable','nat/status']}
 const replies=[]
 let action='boot',stream
 page.on('response',response=>{
  const endpoint=new URL(response.url()).pathname.split('/api/v1/')[1]
  if(routes[action]?.includes(endpoint))replies.push({endpoint,response})
 })
 page.setDefaultTimeout(4200)
 page.on('pageerror',e=>errors.push(e.message))
 // Install in one call to guarantee shader source and draw IDs are assigned before attribution.
 await page.addInitScript({content:'('+probe.toString()+')();('+optics.toString()+')();'+
  'window.messages=[];window.__fixtureSend=(type,topic)=>messages.push([performance.now(),type,topic]);'})
 await page.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url())
  if(url.origin!==srv.origin){
   if(url.hostname==='fixture.invalid'&&url.pathname.endsWith('/version')){
    network.push([action,req.method(),'fixture/version'])
    await new Promise(done=>setTimeout(done,460))
    return r.fulfill({json:{version:'9.9.9',size:1024}})
   }
   external.push(url.origin)
   return r.abort()
  }
  if(url.pathname.startsWith('/api/')){
   const endpoint=url.pathname.split('/api/v1/').at(-1)
   network.push([action,req.method(),endpoint])
   if(req.method()==='POST'&&endpoint==='fan/set'){
    const {id,duty}=req.postDataJSON()
    if(id!==fan.id||!Number.isInteger(duty)||duty<0||duty>100)return r.fulfill({status:400})
    fan.duty=fan.requested_duty=duty
    return r.fulfill({json:{code:0,data:fan}})
   }
   if(req.method()==='POST'&&endpoint==='nat/disable'){
    nat.enabled=false
    return r.fulfill({json:{code:0,data:nat}})
   }
   const mock={
    'nat/status':nat,
    'automation/variables/list':{variables:[{name:'cpu.temp',source_id:'system',type:'float'},{name:'fan.duty',source_id:'fan',type:'int'}]},
    'fan/status':{temperature:45,temp_valid:true,fans:[fan]}
   }[endpoint]
   if(mock)return r.fulfill({json:{code:0,data:mock}})
  }
  return r.continue()
 })
 try{
  await page.goto(pageUrl(srv.origin,route,{role,lang:'en-US'}))
  await page.waitForFunction(()=>window.i18n?.isReady?.()&&typeof showFailureToast==='function')
  await page.waitForTimeout(1900)
  if(role==='root'&&group==='system'&&!await page.evaluate(()=>messages.some(([,kind,topic])=>kind==='subscribe'&&topic==='system.dashboard')))throw Error('Missing fixture WebSocket subscription control')
  const session=await page.context().newCDPSession(page)
  session.on('Page.screencastFrame',event=>{
   session.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
   if(stream)stream.push([event.metadata.timestamp,Buffer.from(event.data,'base64')])
  })
  const point=()=>page.evaluate(()=>({time:performance.now(),ws:messages.length,frames:trace.frames.length,events:trace.events.length,...trace.stats}))
  for(const name of names){
   const snap=async stage=>page.screenshot({path:path.join(dir,name+'-'+stage+'.png')})
   try{
    let selector
    action='setup-'+name
    if(name==='sweep'){
     await page.fill('#username','root');await page.fill('#password','fixture-password')
    }
    if(name==='select'&&await page.locator('#net-tab-wifi').isHidden())await page.locator('.page-network [role=radio]').nth(1).click()
    if(name==='variables'||name==='search')await page.evaluate(()=>showVariableSelectModal('rule-name'))
    selector=({
     card:'#auth-card-shell [data-glass-host]',input:'#username',button:'#login-submit',sweep:'#login-submit',
     badge:'#sys-ota-btn','button-group':'.page-system .device-tools > [role=group]:first-child button',
     dialog:'.page-system button[aria-label].dg','slide-to-confirm':'[data-glass-slide=track]',
     slider:'.fan-slider',toast:'#services-trigger','tab-bar':'.mobile-sections [role=tab][aria-selected=true]',
     popover:'#theme-toggle',menu:'#lang-switch button',tabs:'.page-network [role=radio]',select:'#net-tab-wifi [role=combobox]',
     switch:'.nat-switch [role=switch]',accordion:'#ota-manual [aria-expanded]',checkbox:'#ota-url-include-www [role=checkbox]',
     'action-button':'#ota-check-btn','dropdown-menu':'#sd-manage-btn',search:'#var-search input'
    })[name]
    const target=page.locator(selector).nth(name==='tabs'?1:0)
    await target.waitFor()
    await target.scrollIntoViewIfNeeded()
    // Let the previous pointer attraction settle before recording coordinates.
    await page.mouse.move(2,2)
    // Allow asynchronous shader prewarming to finish before measuring the rail and tiles.
    // Search reveals its scope droplets after a pause, changing its input width.
    await page.waitForTimeout(['accordion','tab-bar'].includes(name)?13000:name==='search'?4700:name==='input'?2600:1100)
    await page.evaluate(name=>Object.assign(optical,{name,draws:[],copies:[],samples:[],frames:0,uniforms:[],motion:[],wave:[],owners:{},blobs:[],badge:[],slide:[]}),name)
    const idle=await point()
    await page.waitForTimeout(1100)
    if(name==='slide-to-confirm'){
     // The real idle nudge occurs 4200ms from mount. Observe it and its
     // full return before measuring the press, including its moving rail.
     await page.waitForFunction(()=>{
      const frames=optical.slide
      return frames.some(([,x])=>x>1)&&frames.length>=5&&frames.slice(-5).every(([,x])=>x===0)
     },undefined,{timeout:8500})
    }
    await snap(0)
    // Use the actual box at the end of the idle window. A press begins
    // here, after pointer attraction to the previous target has settled.
    const xy=await target.boundingBox()
    if(!xy||!xy.height||!xy.width)throw Error('Missing control bounds')
    const x=Math.round(xy.x+xy.width/2),y=Math.round(xy.y+xy.height/2)
    const start=await point()
    replies.length=0
    action=name
    stream=[]
    await session.send('Page.startScreencast',{format:'jpeg',quality:86,maxWidth:1280,maxHeight:900,everyNthFrame:1})
    if(['button','button-group','slider','tab-bar','slide-to-confirm','card'].includes(name)){
     const dx=name==='tab-bar'?47:name==='slider'?32:name==='slide-to-confirm'?Math.round(xy.width*.59):15
     const from=name==='slide-to-confirm'?Math.round(xy.x+28):x
     await page.mouse.move(from,y)
     // Record the resting rail under the pointer before lifting its lens.
     // A move and press within one paint can coalesce the two programs.
     if(name==='tab-bar')await page.waitForTimeout(240)
     await page.mouse.down()
     for(let i=1;i<=12;i++){await page.mouse.move(from+Math.round(dx*i/12),y+(name==='button'?5:0));await page.waitForTimeout(14)}
     if(name==='button-group')await page.waitForTimeout(600)
     await snap(1)
     if(name==='button'||name==='button-group')await page.mouse.move(2,2)
     await page.mouse.up()
    }else{
     if(name==='toast'){
      await page.evaluate(()=>showFailureToast('Fixture event','Diagnostic detail',{id:'optics'}))
      await page.waitForTimeout(380)
      await page.evaluate(()=>showToast('Fixture complete','success',4500))
     }
     else if(name==='badge')await page.evaluate(()=>setOtaUpdateHint({serverVersion:'9.9.9'}))
     else if(name==='input'){
      // The prefilled username already has a detached droplet. Merge it, then type to separate it again.
      await page.locator('#login-form [data-glass-host]:has(#username) [data-glass-drop]').click()
      if(await target.inputValue()!=='')throw Error('Clear action failed')
      await page.waitForTimeout(650)
      await target.pressSequentially('root',{delay:35})
     }
     else if(name==='search'){await target.focus();await page.waitForTimeout(2300);await page.keyboard.type('cpu',{delay:70})}
     else await target.click()
     await page.waitForTimeout(95)
     await snap(1)
    }
    // The login button and its card each have a settling spring.
    await page.waitForTimeout(name==='button'||name==='card'?2100:850)
    if(name==='button-group'){
     // A released group has separate translation and scale springs. Wait
     // for the engine to remove both instead of taking a moving frame.
     await page.waitForFunction(()=>optical.motion.slice(-4).every(([,hosts])=>
      hosts[0]?.[0]==='none'&&hosts[0][3]==='none'))
    }
    if(name==='sweep'){
     await page.waitForFunction(()=>document.querySelector('.page-system')&&!document.querySelector('[data-sweep],[data-sweep-band],[data-glass-gather]'))
     await page.waitForTimeout(400)
    }
    await snap(2)
    await session.send('Page.stopScreencast')
    const end=await point()
    const {events,frames,source,ws,gl,intervals}=await page.evaluate(({start,idle})=>({
     events:trace.events.slice(start.events),frames:trace.frames.slice(idle.frames),source:trace.source,ws:messages.slice(idle.ws),gl:optical,intervals:intervalHistory.filter(item=>item[0]>=start.time)
    }),{start,idle})
    await page.evaluate(()=>optical.name='')
    const shaders=path.join(dir,'shaders')
    fs.mkdirSync(shaders,{recursive:true})
    for(const shader of source)fs.writeFileSync(path.join(shaders,hash(shader)+'.glsl'),shader)
    const folder=path.join(dir,name)
    fs.mkdirSync(folder,{recursive:true})
    const video=stream.map(([ts,bytes],i)=>{fs.writeFileSync(path.join(folder,i+'.jpg'),bytes);return [ts,hash(bytes)]})
    stream=null
    write(path.join(folder,'frames.json'),{start,idle,end,events,frames,video,ws,gl,intervals,shaderIndex:source.map(hash)})
    const times=frames.slice(1).map((v,i)=>[v[0],v[0]-frames[i][0]]).filter(v=>v[0]>=start.time).map(v=>v[1]).sort((a,b)=>a-b)
    const hits=gl.copies.filter(c=>c[0]>=start.time&&c[4]>start.draw).map(c=>[c[4],c[5]])
    for(const draw of gl.draws)if(draw[0]>=start.time&&draw[8])hits.push([draw[1],draw[7]])
    const programs=[...new Set(hits.flatMap(hit=>hit[1]).map(index=>source[index]).filter(Boolean).map(hash))].sort()
    const row=rows[name]={intervals:intervals.map(entry=>entry.slice(1,4)),componentDraws:new Set(hits.map(hit=>hit[0])).size,programs,
      wsEvents:ws.filter(([time])=>time>=start.time).map(([,kind,topic])=>[kind,topic]),selector,xy,shaders:[...new Set(source.map(hash))].sort(),compileErrors:end.errors,draws:end.draw-start.draw,
     actionMs:end.time-start.time,idleDraws:start.draw-idle.draw,idleMs:start.time-idle.time,glMs:end.cpu-start.cpu,
     frames:end.frames-start.frames,captures:video.length,p95:times[Math.floor(times.length*.95)],
     ws:end.ws-start.ws,requests:network.filter(item=>item[0]===name),events:events.map(([key,,x,y])=>[key,x,y])}
    if(routes[name]){
     const slider=name==='slider'
     assert.deepEqual(replies.map(r=>r.endpoint),routes[name])
     const [write,read]=replies.map(r=>r.response)
     assert.equal(write.request().method(),'POST')
     assert.equal(read.request().method(),'GET')
     const requested=slider?write.request().postDataJSON().duty:false
     const status=await read.json()
     const confirmed=slider?status.data.fans[0].duty:status.data.enabled
     const visible=slider?await target.locator('input[type=range]').inputValue():await target.getAttribute('aria-checked')
     row.confirmation={requested,confirmed,visible,http:[write.status(),read.status()],code:[(await write.json()).code,status.code]}
    }
    console.log(group,name,row.draws,row.componentDraws,row.captures,row.programs.length,row.ws)
   }catch(error){
    rows[name]={error:String(error).slice(0,250)}
    console.log(name,rows[name].error)
    await session.send('Page.stopScreencast').catch(()=>{})
    await snap('error').catch(()=>{})
   }finally{
    action='cleanup'
    if(['popover','menu','select','slide-to-confirm','dropdown-menu'].includes(name)){
     await page.keyboard.press('Escape')
     await page.waitForTimeout(650)
    }
   }
  }
 }finally{
  write(path.join(dir,group+'.json'),{errors,external,network,rows,messages:await page.evaluate(()=>messages)})
  await page.close()
 }
 return {errors,external,network,rows}
}
;(async()=>{
 const selected=process.argv.slice(2)
 const build=JSON.parse(fs.readFileSync(path.join(base,'inputs.json')))
 for(const [file,pair] of Object.entries(build))if(file!=='commit'){
  assert.equal(pair[0],pair[1],file+' differs from the clean build')
  assert.equal(hash(fs.readFileSync(path.join(base,'production',file))),pair[1],file+' changed since build')
 }
 const dir=path.join(out,'production')
 fs.mkdirSync(dir,{recursive:true})
 const browser=await launch()
 const production={}
 try{
  const srv=await startFixture(path.join(base,'production'))
  try{
   for(const group of selected.length?selected:Object.keys(plans))production[group]=await run(browser,srv,dir,group)
  }finally{await srv.stop()}
 }finally{
  await browser.close()
  write(path.join(out,selected.length?'partial.json':'report.json'),{browser:browser.version(),build,production})
  for(const group of Object.values(production)){
   if(group.errors.length||group.external.length||Object.values(group.rows).some(row=>row.error||!row.componentDraws||!row.captures||row.compileErrors))process.exitCode=1
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1})
