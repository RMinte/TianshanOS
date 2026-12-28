const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {root}=require('./harness.cjs')
const {capture,chroma}=require('./glass-pixels.cjs')
const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
const {chromium}=require('playwright')
let server,browser
before(async()=>{server=await startFixture(root);browser=await chromium.launch({channel:'chrome'})})
after(async()=>{await browser?.close();await server?.stop()})
for(const width of [390,1440])for(const theme of ['light','dark']){
 test('SDK press and LED spectrum geometry '+width+' '+theme,async()=>{
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<600,isMobile:width<600,reducedMotion:'no-preference'})
  const errors=[],writes=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(6500)
  await page.addInitScript(theme=>localStorage.setItem('ts_theme',theme),theme)
  await page.route('**/*',r=>{
   const url=new URL(r.request().url())
   if(url.origin!==server.origin)return r.abort()
   if(url.pathname.includes('/led/')&&r.request().method()==='POST'){
    writes.push([url.pathname,r.request().postDataJSON()])
    return r.fulfill({json:{code:0,data:{success:true}}})
   }
   return r.continue()
  })
  try{
   await page.goto(pageUrl(server.origin,'/',{lang:width<600?'zh-CN':'en-US',role:'root'}))
   await page.waitForSelector('#led-board-hue',{state:'attached'})
   await page.waitForTimeout(1300)
   assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme)
   assert.equal(await page.locator('.user-menu button [data-glass-host],.user-menu button[data-glass-host],.user-menu button canvas').count(),0)
   for(const id of ['services-trigger','login-btn']){
    const button=page.locator('#'+id)
    const state=()=>button.evaluate(el=>{
     const host=el.closest('[data-glass-host]'),style=getComputedStyle(host)
     return {matrix:style.transform,scale:style.scale,ready:host.hasAttribute('data-glass-ready')}
    })
    await button.hover()
    await page.waitForTimeout(450)
    const hover=await state()
    assert.equal(hover.matrix,'none',id+' hover')
    await page.mouse.down()
    await page.waitForTimeout(300)
    const press=await state()
    await page.mouse.move(2,2)
    await page.mouse.up()
    assert.equal(press.matrix,'none',id+' active')
    assert(press.ready&&parseFloat(press.scale)>1,JSON.stringify({id,hover,press}))
    console.log(id,hover,press)
   }
   const session=await page.context().newCDPSession(page)
   for(const id of ['brightness-board','led-board-hue','led-board-sat']){
    const input=page.locator('#'+id)
    await input.evaluate(el=>el.closest('.light-range').scrollIntoView({block:'center',behavior:'instant'}))
    await page.waitForTimeout(450)
    await page.mouse.move(1,1)
    const wrapper=page.locator('.light-range:has(#'+id+')')
    const result=await input.evaluate(el=>{
     const parent=el.closest('.light-range'),c=getComputedStyle(parent)
     const track=parent.querySelector('canvas').parentElement.getBoundingClientRect()
     const rect=parent.getBoundingClientRect()
     return {background:c.backgroundImage,padding:c.paddingBottom,height:track.height,center:rect.y+rect.height/2,
      start:+el.value,max:+el.max,left:track.x,width:track.width,y:track.y+track.height/2}
    })
    assert.deepEqual([result.background,result.padding],['none','0px'])
    assert.equal(result.center,result.y)
    const spectrum=id.startsWith('led-')
    assert.equal(result.height,33.5) // md thumb height plus the SDK's 8px hit padding
    const preview=()=>page.locator('#'+id+'-val').evaluate(el=>getComputedStyle(el).backgroundColor)
    if(spectrum){
     assert.equal(await wrapper.locator('.led-color-hint').count(),0)
     assert.equal(await preview(),'rgba(0, 0, 0, 0)')
     await page.waitForTimeout(350)
     const atRest=await capture(page,wrapper)
     // The resting track and thumb are both neutral.
     for(let y=0;y<atRest.height;y++)assert(chroma(atRest.rgb(atRest.width/2,y))<20,id+' resting colour at '+y)
    }
    const {start,max,left,width:w,y}=result,x=left+Math.max(15,Math.min(w-15,w*start/max))
    const touch=(type,at)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:at?[{x:at,y,id:1,radiusX:3,radiusY:3}]:[]})
    const count=writes.length
    if(width<600)await touch('touchStart',x)
    else {await page.mouse.move(x,y);await page.mouse.down()}
    for(let step=1;step<=14;step++){
     const at=x+w*(start/max<.6?.28:-.29)*step/14
     if(width<600)await touch('touchMove',at)
     else await page.mouse.move(at,y)
     await page.waitForTimeout(14)
    }
    await page.waitForTimeout(160)
    if(spectrum){
     await page.waitForTimeout(180)
     assert.notEqual(await preview(),'rgba(0, 0, 0, 0)')
     const painted=await capture(page,wrapper)
     const px=Math.floor(painted.width*(id.endsWith('hue')?.76:.36))
     const vivid=[]
     for(let row=0;row<painted.height;row++)if(chroma(painted.rgb(px,row))>45)vivid.push(row)
     assert(vivid.length>=11&&vivid.length<=13,id+' colour must occupy one md track '+JSON.stringify(vivid))
     assert.equal(vivid.at(-1)-vivid[0]+1,vivid.length)
     assert(Math.abs((vivid[0]+vivid.at(-1)+1)/2-(y-painted.top))<=1,id+' colour must be centered on the glass track')
    }
    assert.notEqual(+await input.inputValue(),start)
    assert.equal(writes.length,count)
    if(width<600)await touch('touchEnd')
    else await page.mouse.up()
    await page.waitForTimeout(550)
    if(spectrum)assert.equal(await preview(),'rgba(0, 0, 0, 0)')
    assert.equal(writes.length,count+1)
    console.log(id,result.height,writes.at(-1))
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
   assert.deepEqual(errors,[])
  }finally{await page.close()}
 })
}

test('LED palette focus and mutual exclusion in the real quick action editor',async()=>{
 const p=await browser.newPage({viewport:{width:1440,height:950}})
 try{
  await p.goto(pageUrl(server.origin,'/',{lang:'en-US',role:'root'}))
  await p.locator('#led-board-hue').waitFor({state:'attached'})
  await p.evaluate(async()=>{
   showAddActionModal()
   document.querySelector('input[name="action-type"][value="led"]').checked=true
   updateActionTypeFields()
   await loadLedDevicesForAction()
   updateActionLedTypeFields()
  })
  const hue=p.locator('#action-led-hue'),sat=p.locator('#action-led-sat')
  const bar=id=>p.locator('.light-range:has(#action-led-'+id+')')
  const strength=async id=>{
   const frame=await capture(p,bar(id))
   return chroma(frame.rgb(frame.width*.5,frame.height*.5))
  }
  await p.mouse.move(1,1)
  await hue.focus()
  await p.waitForTimeout(730)
  assert(await strength('hue')>165)
  assert(await strength('sat')<18)
  await bar('sat').hover()
  await p.waitForTimeout(400)
  assert(await strength('sat')>80)
  assert(await strength('hue')<18)
  await p.mouse.move(1,1)
  await sat.focus()
  await sat.press('End')
  await hue.press('End')
  await p.waitForTimeout(300)
  assert.equal(await hue.inputValue(),'359')
  assert.equal(await sat.inputValue(),'100')
  assert.equal(await p.locator('#action-led-color').inputValue(),'#ff0004')
  assert.equal(await p.locator('#action-led-params .led-color-hint').count(),0)
 }finally{await p.close()}
})

for(const [lang,colorScheme] of [['en-US','dark'],['zh-CN','light']]){
 test('All five LED matrix tabs stay inside their glass track and follow the lens '+lang, async()=>{
  const page=await browser.newPage({viewport:{width:320,height:844},hasTouch:true,isMobile:true,colorScheme})
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
   const request=r.request(),url=new URL(request.url())
   if(url.origin!==server.origin)return r.abort()
   if(url.pathname.includes('/led/')&&request.method()==='POST')writes.push(url.pathname)
   return r.continue()
  })
  try{
   await page.goto(pageUrl(server.origin,'/',{role:'root',lang}))
   await page.locator('#led-board-hue').waitFor({state:'attached'})
   await page.evaluate(()=>openLedModal('matrix','effect'))
   const rail=page.locator('#led-modal-tabs [role=radiogroup]'),options=rail.locator('[role=radio]')
   const chosen=n=>options.nth(n).locator('[data-glass-highlight]').waitFor({state:'attached',timeout:3500})
   const checkSelection=async group=>{
    const colors=await group.evaluate(el=>{
     const ink=checked=>getComputedStyle(el.querySelector('[aria-checked="'+checked+'"]')).color
     const sample=document.createElement('span')
     sample.style.color='var(--accent-text)'
     el.appendChild(sample)
     const accent=getComputedStyle(sample).color
     sample.remove()
     return {active:ink(true),idle:ink(false),accent}
    })
    assert.equal(colors.active,colors.accent)
    assert.notEqual(colors.active,colors.idle)
   }
   await chosen(0)
   const session=await page.context().newCDPSession(page)
   for(const width of [320,390,600,601,768,1440]){
    await page.setViewportSize({width,height:900})
    const mobile=width===320
    assert.equal(await rail.getAttribute('aria-orientation'),'horizontal')
    await page.waitForTimeout(680)
    const boxes=await rail.evaluate(host=>{
     const track=host.getBoundingClientRect(),view=host.parentElement.getBoundingClientRect()
     return [...host.querySelectorAll('[role=radio]')].map(item=>{
      const b=item.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2
      const text=document.createRange()
      text.selectNodeContents(item.lastElementChild)
      const caption=text.getBoundingClientRect()
      return {x,y,w:b.width,h:b.height,inside:b.left>=track.left&&b.right<=track.right,
       visible:b.left>=view.left&&b.right<=view.right,hit:item.contains(document.elementFromPoint(x,y)),
       fits:caption.width<=b.width+1&&caption.height<=b.height+1}
     })
    })
    const message=width+' '+JSON.stringify(boxes)
    assert.equal(boxes.length,5,message)
    assert(boxes.every(b=>b.inside&&b.fits&&b.h>=28&&(!b.visible||b.hit)),message)
    assert(boxes.every(b=>b.y===boxes[0].y),message)
    for(let i=1;i<5;i++)assert(boxes[i].x-boxes[i-1].x>=(boxes[i].w+boxes[i-1].w)/2-.5,message)
    assert(boxes.every(b=>b.visible&&b.hit),message)
    // The optical canvas extends beyond the edge for the rim and shadow.
    assert(await rail.evaluate(e=>{
     const r=e.getBoundingClientRect(),view=e.parentElement.getBoundingClientRect()
     return r.left>=view.left&&r.right<=view.right
    }))
    if(mobile)assert.equal(await options.locator('svg:visible').count(),5)
    if(width===320||width===1440){
     await chosen(0)
     await checkSelection(rail)
     const a=boxes[0],z=boxes.filter(b=>b.visible).at(-1)
     const move=async(type,i)=>{
      const x=a.x+(z.x-a.x)*i/12,y=a.y+(z.y-a.y)*i/12
      if(mobile)await session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]})
      else if(type==='touchStart'){await page.mouse.move(x,y);await page.mouse.down()}
      else if(type==='touchEnd')await page.mouse.up()
      else await page.mouse.move(x,y)
     }
     await move('touchStart',0)
     for(let i=1;i<=12;i++){await move('touchMove',i);await page.waitForTimeout(18)}
     await rail.locator('canvas').first().waitFor({state:'attached'})
     assert(await rail.evaluate(h=>h.hasAttribute('data-glass-moving')),message)
     await move('touchEnd',12)
     const last=boxes.indexOf(z)
     await chosen(last)
     assert.equal(last,4)
     await page.locator('#cc-enabled').waitFor({state:'attached'})
     await options.last().focus()
     for(let n=3;n>=0;n--){
      await page.keyboard.press('ArrowLeft')
      await chosen(n)
      assert(await options.nth(n).evaluate(e=>e===document.activeElement||e.contains(document.activeElement)))
      await page.waitForTimeout(370)
      if(n===1)await checkSelection(page.locator('#led-modal-pane [role=radiogroup]'))
     }
    }
   }
   assert.deepEqual(errors,[])
   assert.deepEqual(writes,[])
  }finally{await page.close()}
 })
}

test('The key type, including its recommendation, fits the visible English field',async()=>{
 const page=await browser.newPage({viewport:{width:320,height:844},colorScheme:'dark',isMobile:true})
 try{
  await page.goto(pageUrl(server.origin,'/security',{role:'root',lang:'en-US'}))
  await page.locator('.page-security').waitFor()
  await page.evaluate(()=>showGenerateKeyModal())
  const field=page.locator('#keygen-modal [role=combobox]')
  await field.waitFor()
  for(const width of [320,390,600,601,1440]){
   await page.setViewportSize({width,height:844})
   await page.waitForTimeout(380)
   const info=await field.evaluate(el=>{
    const span=el.querySelector('[data-slot=select-value]')
    const box=el.getBoundingClientRect(),row=el.closest('.row').getBoundingClientRect()
    return {caption:span.textContent,overflow:span.scrollWidth-span.clientWidth,space:Math.min(box.x-row.x,row.right-box.right)}
   })
   assert.equal(info.caption,'RSA 2048-bit (Recommended)')
   assert(info.space>=-0.1&&info.overflow===0,JSON.stringify({width,...info}))
  }
 }finally{await page.close()}
})

for(const width of [568,600]){
 test('Short landscape LED controls support a single drag, body scroll and one save at '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:320},isMobile:true,hasTouch:true,colorScheme:'dark'})
  const writes=[],errors=[]
  page.setDefaultTimeout(5900)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
   const request=r.request(),url=new URL(request.url())
   if(url.origin!==server.origin)return r.abort()
   if(!url.pathname.startsWith('/api/v1/led/'))return r.continue()
   if(request.method()==='POST')writes.push([url.pathname,request.postDataJSON()])
   const matrix={name:'matrix',layout:'matrix',brightness:80,effects:['solid','breathing'],current:{on:true,animation:'breathing',speed:73,color:{r:0,g:0,b:255}}}
   const data=url.pathname.endsWith('/list')?{devices:[matrix]}:{enabled:true,gamma:{value:1.35}}
   return r.fulfill({json:{code:0,data}})
  })
  try{
   await page.goto(pageUrl(server.origin,'/',{role:'root',lang:'en-US'}))
   const trigger=page.locator('.led-device-card[data-device=matrix] .led-quick-effect').first()
   await trigger.evaluate(e=>e.scrollIntoView({block:'center'}))
   await trigger.tap()
   const sheet=page.locator('#led-modal .sheet'),body=sheet.locator('.sb')
   const group=sheet.locator('#led-modal-tabs [role=radiogroup]')
   const tabs=group.locator('[role=radio]')
   await group.waitFor()
   await page.waitForTimeout(470)
   const geometry=async()=>{
    const state=await sheet.evaluate(el=>{
     const r=e=>e.getBoundingClientRect()
     const area=r(el.querySelector('.sb')),bar=r(el.querySelector('.sf')),rail=r(el.querySelector('#led-modal-tabs'))
     const buttons=[...el.querySelectorAll('.sf button')]
     const hit=e=>{const b=r(e);return e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}
     return {height:area.height,clearance:Math.min(bar.top-area.bottom,innerHeight-bar.bottom),barHeight:bar.height,
      controls:buttons.length,blocked:buttons.filter(e=>!hit(e)).map(e=>e.innerText),
      tabs:[...el.querySelectorAll('#led-modal-tabs [role=radio]')].map(e=>[r(e).x,r(e).right,r(e).y,hit(e)]),
      inset:Math.min(rail.top-area.top,area.bottom-rail.bottom),overflow:document.documentElement.scrollWidth-innerWidth}
    })
    assert(state.height>=132&&state.clearance>=0&&state.barHeight<=50&&state.inset>=0,JSON.stringify(state))
    assert.deepEqual(state.blocked,[])
    assert.equal(state.tabs.length,5)
    assert(state.tabs.every(([, ,y])=>y===state.tabs[0][2]),JSON.stringify(state))
    assert(state.tabs.every(([x,end,,hit])=>x>=0&&end<=width&&hit),JSON.stringify(state))
    assert.equal(state.overflow,0)
    return state.controls
   }
   assert.equal(await geometry(),1)
   assert.equal(await sheet.locator('.led-tools button').count(),2)
   const cdp=await page.context().newCDPSession(page)
   const swipe=async(x,y,dx,dy,lens)=>{
    const send=(type,t)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+t*dx,y:y+t*dy,id:1}]})
    await send('touchStart',0)
    for(let i=1;i<=14;i++){await send('touchMove',i/14);await page.waitForTimeout(21)}
    if(lens)assert(await group.evaluate(e=>e.hasAttribute('data-glass-moving')))
    await send('touchEnd',1)
   }
   const a=await tabs.first().boundingBox(),b=await tabs.nth(1).boundingBox()
   await swipe(a.x+a.width/2,a.y+a.height/2,b.x+b.width/2-a.x-a.width/2,0,true)
   await page.locator('#modal-tab-image').waitFor()
   await tabs.last().tap()
   await page.waitForFunction(()=>document.getElementById('cc-gamma')?.value==='135')
   await page.waitForTimeout(550)
   assert.equal(await tabs.last().getAttribute('aria-checked'),'true')
   assert.equal(await geometry(),2)
   const box=await body.boundingBox()
   await swipe(box.x+24,box.y+box.height-18,0,40-box.height,false)
   await page.waitForFunction(()=>document.querySelector('#led-modal .sb').scrollTop>32)
   assert.deepEqual(writes,[])
   await sheet.locator('[data-action=applyColorCorrection]').tap()
   await page.locator('#toast.toast-success.show').waitFor()
   assert.equal(writes.length,1)
   assert.equal(writes[0][0],'/api/v1/led/color_correction/set')
   assert.equal(writes[0][1].gamma.value,1.35)
   assert.equal(writes[0][1].preview,undefined)
   await page.keyboard.press('Escape')
   await sheet.waitFor({state:'hidden'})
   assert.equal(writes.length,1)
   assert.deepEqual(errors,[])
  }finally{await page.close()}
 })
}

for(const lang of ['zh-CN','en-US'])test('Both power dialogs keep the slide and cancel at the same height '+lang,async()=>{
 const page=await browser.newPage()
 const writes=[]
 try{
  await page.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==server.origin)return r.abort()
   if(url.pathname.endsWith('/device/status'))return r.fulfill({json:{code:0,data:{state:'on'}}})
   if(url.pathname.endsWith('/device/power')){writes.push(req.method());return r.abort()}
   return r.continue()
  })
  await page.goto(pageUrl(server.origin,'/',{role:'root',lang}))
  await page.locator('#agx-power-btn.ok').waitFor()
  for(const width of [320,390,1377]){
   await page.setViewportSize({width,height:844})
   const sizes=[]
   for(const id of ['agx','lpmu']){
    await page.locator('#'+id+'-power-btn').click()
    const box=page.locator('.power-confirm')
    await box.waitFor()
    sizes.push(await box.evaluate(el=>{
     const body=el.querySelector('.t-body'),label=el.querySelector('[data-glass-slide=label]')
     return {height:el.offsetHeight,slide:el.querySelector('[data-lg-slide]').offsetTop,
      cancel:el.querySelector('[data-r="0"]').offsetTop,full:body.scrollHeight<=body.clientHeight&&label.scrollWidth<=label.clientWidth+1}
    }))
    await box.locator('[data-r="0"]').click()
    await box.waitFor({state:'detached'})
   }
   assert.deepEqual(sizes[0],sizes[1],JSON.stringify({width,sizes}))
   assert(sizes[0].full,JSON.stringify({width,sizes}))
  }
  assert.deepEqual(writes,[])
 }finally{await page.close()}
})
