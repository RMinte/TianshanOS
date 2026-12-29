const {test}=require('node:test')
const assert=require('node:assert/strict')
const {capture,urlFor,isLocal,newPage,chroma}=require('./glass-fixture.cjs')
async function open(width,scheme='light',lang='zh-CN'){
 const mobile=width<720
 const page=await newPage({viewport:{width,height:mobile?844:920},hasTouch:mobile,isMobile:mobile,colorScheme:scheme})
 page.setDefaultTimeout(6500)
 await page.goto(urlFor('/',lang))
 await page.locator('#services-trigger[data-glass-ready]').waitFor()
 await page.waitForTimeout(700)
 return page
}
const wait=async page=>page.waitForTimeout(540)
test('Appearance keeps its trigger and slider, refreshing the glass before the panel closes',async()=>{
 const page=await open(390)
 try{
  const button=page.locator('#theme-toggle'),panel=page.locator('#theme-menu')
  const track=panel.locator('[role=radiogroup]')
  // Tap without scrolling the document, which intentionally closes the panel.
  const tap=async target=>{
   const box=await target.boundingBox()
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
  }
  // Before the first painted frame the arriving flag is also absent.
  const settled=()=>page.waitForFunction(()=>document.querySelector(
   '#theme-menu[data-open]:not([data-glass-arriving]) > [data-glass-card-shadow]')?.style.opacity==='1')
  const samples=async()=>{
   await settled()
   await wait(page)
   const body=await capture(page,panel),rail=await capture(page,track)
   // Read empty areas of the heading and the track, away from text and rims.
   return [body.rgb(body.width*.75,32),rail.rgb(12,rail.height/2)]
  }
  await tap(button)
  await track.waitFor()
  assert.equal(await panel.locator('.xbtn').count(),0)
  // The popup glass moves inside the host. A second scale on the host
  // separates the lower rim from its shadow during the toolbar's recoil.
  assert.equal(await panel.evaluate(el=>getComputedStyle(el).scale),'none')
  for(const [index,theme] of [[1,'dark'],[0,'light']]){
   const slider=await track.elementHandle()
   await settled()
   await tap(track.locator('[role=radio]').nth(index))
   await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
   const switched=await samples()
   assert(await slider.evaluate(el=>el.isConnected),'theme change replaced the moving lens')
   assert.equal(await panel.locator('[data-glass-list]').evaluate(el=>getComputedStyle(el).opacity),'1')
   assert.equal(await button.getAttribute('aria-expanded'),'true')
   await page.touchscreen.tap(6,180)
   await panel.waitFor({state:'hidden'})
   await tap(button)
   await track.waitFor()
   const reopened=await samples()
   for(let i=0;i<switched.length;i++)for(let c=0;c<3;c++)
    assert(Math.abs(switched[i][c]-reopened[i][c])<16,JSON.stringify({theme,switched,reopened}))
  }
  await tap(button)
  await panel.waitFor({state:'hidden'})
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const [trigger,id] of [[button,'theme-menu'],[page.locator('.user-menu .utility-trigger:not(#theme-toggle)'),'lang-menu']]){
   await trigger.press('Enter')
   await page.waitForFunction(id=>{
    const list=document.querySelector('#'+id+' > [data-glass-list]')
    return list&&getComputedStyle(list).opacity==='1'
   },id)
   assert(await page.locator('#'+id).evaluate(panel=>{
    const box=panel.getBoundingClientRect(),list=panel.querySelector('[data-glass-list]').getBoundingClientRect()
    return list.left>=box.left&&list.top>=box.top&&list.right<=box.right&&list.bottom<=box.bottom
   }),id+' choices stay inside the glass')
   await page.keyboard.press('Escape')
   await page.locator('#'+id).waitFor({state:'hidden'})
  }
 }finally{await page.close()}
})
async function mode(page,target){
 await page.click('#theme-toggle')
 const choices=page.locator('#theme-menu [role=radio]')
 await choices.first().waitFor()
 await wait(page)
 const geometry=await choices.evaluateAll(items=>items.map(item=>item.offsetWidth))
 assert.equal(geometry.length,3)
 assert(Math.max(...geometry)-Math.min(...geometry)<=1,JSON.stringify(geometry))
 const track=await choices.first().evaluate(el=>el.parentElement.clientWidth)
 assert(geometry.reduce((n,v)=>n+v,0)>track-22,JSON.stringify({track,geometry}))
 await choices.nth(['light','dark','auto'].indexOf(target)).click()
 await page.waitForFunction(name=>tsTheme.getMode()===name,target)
 await wait(page)
 await page.keyboard.press('Escape')
 await page.mouse.move(2,2)
 await wait(page)
}
async function drag(page,scheme,mobile){
 const nav=page.locator('nav:visible').first()
 const tabs=nav.locator('[role=tab]')
 const from=await tabs.first().boundingBox(),to=await tabs.nth(1).boundingBox()
 const y=from.y+from.height/2,start=from.x+from.width/2,end=to.x+to.width/2
 const cdp=mobile?await page.context().newCDPSession(page):null
 const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]})
 if(mobile)await touch('touchStart',start)
 else{await page.mouse.move(start,y);await page.mouse.down()}
 await page.waitForTimeout(200)
 for(let i=1;i<=8;i++){
  const x=start+(end-start)*i/8
  if(mobile)await touch('touchMove',x)
  else await page.mouse.move(x,y)
  await page.waitForTimeout(18)
 }
 await page.waitForTimeout(130)
 assert(await nav.locator('[data-glass-moving]').count(),'the SDK lens must be active')
 const frame=await capture(page,nav)
 const values=[]
 let colouredInk=0
 const cx=Math.round(end-frame.left),cy=Math.round(y-frame.top)
 for(let j=-13;j<=13;j++)for(let i=-17;i<=17;i++){
  const [r,g,b]=frame.rgb(cx+i,cy+j)
  values.push((r+g+b)/3)
 }
 if(mobile){
  for(let j=-22;j<=0;j++)for(let i=-16;i<=16;i++){
   const rgb=frame.rgb(cx+i,cy+j)
   if(chroma(rgb)>24&&rgb[2]>rgb[0])colouredInk++
  }
  assert(colouredInk>10,'missing ink in the icon half of the moving lens: '+colouredInk)
 }
 const tone=values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
 console.log(scheme,'lens median',tone,'icon pixels',colouredInk)
 assert(scheme==='dark'?tone<150:tone>150,'inverted moving lens: '+tone)
 if(mobile)await touch('touchEnd')
 else await page.mouse.up()
 await page.waitForTimeout(800)
 if(mobile){
  await page.locator('.page-network').waitFor()
  const focus=await tabs.nth(1).evaluate(el=>[getComputedStyle(el).outlineStyle,getComputedStyle(el).boxShadow])
  assert.deepEqual(focus,['none','none'])
  await cdp.detach()
 }
}
for(const width of [390,1440])for(const target of ['light','dark']){
 test(width+'px: keep '+target+' optics on the first drag after theme and route changes',async()=>{
  const page=await open(width,target==='light'?'dark':'light')
  try{
   const errors=[]
   page.on('pageerror',err=>errors.push(err.message))
   const sizes=await page.locator('.user-menu .utility-trigger').evaluateAll(elements=>elements.map(el=>[el.offsetWidth,el.offsetHeight]))
   assert.equal(sizes.length,2)
   assert.deepEqual(sizes[0],sizes[1])
   assert(sizes[0][0]<=34&&sizes[0][0]===sizes[0][1])
   await mode(page,target)
   await drag(page,target,width<720)
   await page.evaluate(()=>{location.hash='/files'})
   await page.locator('.page-files').waitFor()
   await page.evaluate(()=>{location.hash='/'})
   await page.locator('.page-system').waitFor()
   await wait(page)
   await drag(page,target,width<720)
   await page.evaluate(()=>{location.hash='/'})
   await page.locator('.page-system').waitFor()
   await mode(page,'auto')
   await page.emulateMedia({colorScheme:target})
   await page.waitForFunction(s=>document.documentElement.dataset.theme===s,target)
   await wait(page)
   await drag(page,target,width<720)
   assert.deepEqual(errors,[])
  }finally{await page.close()}
 })
}
test('System card actions repaint their glass together after switching themes',async()=>{
 const page=await open(1377)
 try{
  await page.setViewportSize({width:1377,height:1500})
  const fan=page.locator('.fan-modes [aria-checked=true]').first()
  const controls=page.locator('.page-system .card-h [data-glass-host]:visible')
  for(const target of ['dark','light']){
   const previous=await fan.elementHandle()
   const selected=await previous.getAttribute('data-mode')
   await mode(page,target)
   assert(!await previous.evaluate(el=>el.isConnected),'fan lens retained the old palette')
   assert.equal(await fan.getAttribute('data-mode'),selected)
   const boxes=await controls.evaluateAll(nodes=>nodes.map(el=>{
    const r=el.getBoundingClientRect()
    return {x:r.x,y:r.y,width:r.width,height:r.height,round:el.classList.contains('icon'),
     name:el.id||el.getAttribute('aria-label'),tone:el.dataset.glassTone}
   }))
   assert(boxes.length>=10)
   const shot=await capture(page,page.locator('.page-system'))
   for(const box of boxes){
    assert.equal(box.height,32,box.name)
    if(box.round)assert.equal(box.width,32,box.name)
    assert.equal(box.tone,target,box.name)
    // The ink can already have changed while the canvas shows the previous card.
    const fill=shot.rgb(box.x-shot.left+5,box.y-shot.top+16)
    assert(target==='dark'?Math.max(...fill)<85:Math.min(...fill)>205,
      JSON.stringify({target,box,fill}))
   }
  }
  await page.setViewportSize({width:1377,height:800})
  await page.locator('#app-footer').scrollIntoViewIfNeeded()
  await page.waitForSelector('html[data-scrolled]')
  await page.evaluate(()=>router.navigate('/network'))
  await page.locator('.page-network').waitFor()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.header .brand')).opacity==='1')
 }finally{await page.close()}
})
test('Toolbar labels expose the original names on hover and keyboard focus only',async()=>{
 const p=await open(1440)
 try{
  assert(await p.evaluate(()=>Array.from(document.styleSheets).some(sheet=>
   Array.from(sheet.cssRules).some(rule=>rule.selectorText?.includes('.toast-close:focus-visible')&&rule.style?.boxShadow))))
  for(const selector of ['#login-btn','#services-trigger']){
   await p.locator(".nav-link.active").focus()
   await wait(p)
   const button=p.locator(selector)
   const size=()=>button.evaluate(el=>el.offsetWidth)
   const collapsed=await size()
   assert(collapsed<=38,selector+' rest '+collapsed)
   await button.hover()
   await wait(p)
   assert(await size()>collapsed+30)
   await p.mouse.move(1,1)
   await wait(p)
   assert.equal(await size(),collapsed)
   await p.keyboard.press('Tab')
   await button.focus()
   await wait(p)
   assert(await size()>collapsed+30)
   await p.keyboard.press('Tab')
   await wait(p)
   assert.equal(await size(),collapsed)
  }
 }finally{await p.close()}
})

test('Account reveal keeps six sections in place across all three widths',async()=>{
 const p=await open(768,'dark','en-US')
 try{
  const button=p.locator('#login-btn')
  const bounds=()=>p.locator('nav.nav').evaluate(nav=>{
   const box=e=>e.getBoundingClientRect(),row=nav.querySelector('[role=tablist]'),bar=box(row)
   const tools=box(document.querySelector('.user-menu')),name=document.querySelector('#user-name')
   const tabs=[...row.querySelectorAll('[role=tab]')]
   return {position:[bar.left,bar.right],gap:tools.left-bar.right,name:name.offsetWidth,
    full:tabs.length===6&&tabs.every(e=>box(e).left>=box(nav).left&&box(e).right<=box(nav).right)}
  })
  for(const [width,mode] of [[720,'hint'],[768,'hint'],[940,'label'],[1376,'full']]){
   await p.mouse.move(2,2)
   await p.setViewportSize({width,height:840})
   await wait(p)
   const before=await bounds()
   await button.hover()
   await wait(p)
   const after=await bounds()
   assert(after.full&&after.gap>=8,JSON.stringify({width,after}))
   assert.deepEqual(after.position,before.position)
   assert.equal(after.name>0,mode==='full')
   assert.equal((await button.boundingBox()).width>45,mode!=='hint')
   assert.equal(await p.getByRole('tooltip').filter({hasText:'Sign out'}).isVisible(),mode==='hint')
  }
  await p.mouse.move(2,2)
  await p.evaluate(()=>Tianshan.resources.account({username:'long-user-account-name'}))
  await p.setViewportSize({width:768,height:840})
  await p.keyboard.press('Tab')
  await button.focus()
  await p.getByRole('tooltip').filter({hasText:'long-user-account-name'}).waitFor()
  assert((await bounds()).gap>=8)
  await p.keyboard.press('Escape')
  await p.getByRole('tooltip').waitFor({state:'hidden'})
 }finally{await p.close()}
})

// Measure the rendered glyphs and hit areas: the SVG's CSS size alone misses
// both the sprite's inset and any legacy .i rule shrinking its actual paths.
for(const role of ['root','admin'])for(const lang of ['zh-CN','en-US']){
 test('Compact section bar fits every label without horizontal travel · '+role+' '+lang,async()=>{
  const page=await newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2})
  try{
   await page.goto(urlFor('/files',lang,role))
   const nav=page.locator('.mobile-sections')
   await nav.getByRole('tab').last().waitFor()
   const expected=role==='root'?6:4
   for(const scheme of ['light','dark']){
    await page.emulateMedia({colorScheme:scheme})
    for(const width of [320,390,719]){
     await page.setViewportSize({width,height:844})
     await nav.waitFor()
     await wait(page)
     const r=await nav.evaluate(root=>{
      const bar=root.querySelector('[role=tablist]'),b=bar.getBoundingClientRect()
      root.scrollLeft=100
      const tabs=Array.from(bar.querySelectorAll('[role=tab]'),tab=>{
       const box=tab.getBoundingClientRect(),label=tab.lastElementChild
       const caption=label.getBoundingClientRect(),style=getComputedStyle(label)
       const svg=tab.querySelector('svg'),size=svg.getBoundingClientRect(),ink=svg.getBBox()
       return {x:box.x,w:box.width,h:box.height,glyph:size.height,ink:ink.height*size.height/svg.viewBox.baseVal.height,
        text:label.textContent,right:box.right,overflow:Math.max(label.scrollWidth-label.clientWidth,caption.right-box.right,box.x-caption.left),
        font:parseFloat(style.fontSize),weight:+style.fontWeight,gap:caption.top-size.bottom,
        hit:[.2,.5,.8].every(k=>tab.contains(document.elementFromPoint(box.left+box.width*k,box.y+box.height/2)))}
      })
      return {tabs,theme:document.documentElement.dataset.theme,h:b.height,base:innerHeight-b.bottom,
       scroll:[root.scrollLeft,root.scrollWidth-root.clientWidth,document.documentElement.scrollWidth-innerWidth]}
     })
     assert.equal(r.theme,scheme)
     assert.equal(r.tabs.length,expected)
     assert.deepEqual(r.scroll,[0,0,0])
     assert.equal(r.h,62)
     assert(r.base>=12)
     for(const t of r.tabs){
      const info=JSON.stringify({width,...t})
      assert(t.hit&&t.w>=44&&t.h>=44&&t.x>=0&&t.right<=width,info)
      const compact=expected===6&&lang==='en-US'&&width<390
      assert(t.text&&t.overflow<=.5&&t.weight===600,info)
      assert(compact?t.font>=9&&t.font<10:t.font===10,info)
      assert(t.gap===1&&(compact?t.glyph>=25&&t.glyph<28:t.glyph===28),info)
      assert(t.ink>=t.glyph*.75&&t.ink<=26,info)
     }
     assert.equal(new Set(r.tabs.map(t=>t.text)).size,expected)
    }
    await page.setViewportSize({width:720,height:844})
    await nav.waitFor({state:'hidden'})
    const desk=page.locator('.header nav.nav')
    await desk.waitFor()
    assert.equal(await desk.getByRole('tab').count(),expected)
    assert.equal(await desk.locator('[role=tab] svg').count(),0)
    assert(await desk.evaluate(e=>e.getBoundingClientRect().y<70))
    const header=await page.locator('.header .header-glass').evaluateAll(hosts=>hosts.map(el=>{
     const r=el.getBoundingClientRect()
     return [r.y,r.height,!!el.querySelector(':scope > canvas')]
    }))
    assert.equal(header.length,2)
    assert.equal(header[0][1],40)
    assert(header[0][2])
    assert.deepEqual(header[0],header[1])
   }
  }finally{await page.close()}
 })
}

for(const [lang,colorScheme] of [['zh-CN','light'],['en-US','dark']]){
 test('Device panel toolbars never touch on power, service or keyboard reveal '+lang,async()=>{
  const page=await newPage({viewport:{width:1440,height:930},colorScheme})
  const writes=[]
  const holder=page.locator('.device-panel > .card-h')
  const left=holder.locator('.pw-group'),right=holder.locator('.device-tools')
  const a=left.locator('#agx-power-btn'),b=left.locator('#lpmu-power-btn'),service=right.locator('button').first()
  try{
   await page.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(!isLocal(u))return r.abort()
    if(r.request().method()!=='GET'&&u.pathname.startsWith('/api/v1/power/'))writes.push(u.pathname)
    return r.continue()
   })
   await page.goto(urlFor('/',lang))
   await a.waitFor()
   await left.getByRole('separator').waitFor()
   assert.equal(await left.locator('button').count(),2)
   assert.equal(await left.locator('[data-glass-host]').count(),0)
   for(const toolbar of [right,page.locator('.fan-panel .card-toolbar'),page.locator('.card-toolbar:has(.led-refresh-btn)')]){
    await toolbar.locator('button').last().waitFor()
    const row=await toolbar.evaluate(el=>[...el.querySelectorAll('button')].map(button=>{
     const host=button.closest('[data-glass-host]')
     return [host.querySelectorAll('button').length,host.offsetHeight]
    }))
    assert.deepEqual(row,[[1,32],[1,32]])
   }
   const clear=async()=>{
    await page.mouse.move(1,1)
    await page.evaluate(()=>document.activeElement?.blur())
    await page.waitForTimeout(420)
   }
   const verify=async(button,initial,phase)=>{
    const metrics=await button.evaluate(el=>{
     const head=el.closest('.card-h')
     const [a,b]=head.querySelectorAll('[role=toolbar]')
     const r=x=>x.getBoundingClientRect()
     const gap=(a,b)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)
     const box=r(head),title=r(head.querySelector('.t-section'))
     const left=r(a),right=r(b),card=r(head.closest('.card'))
     const s=getComputedStyle(el),word=el.querySelector('span[aria-hidden]:has(.pw-txt)')||el.querySelector('span[aria-hidden]:has(>span.w-max)')
     const text=word.firstElementChild
     return {width:innerWidth,gap:Math.min(gap(left,right),gap(left,title),gap(right,title)),
      outside:Math.max(left.right-card.right,right.right-card.right,card.left-left.left,card.left-right.left),
      height:box.height,ink:parseFloat(getComputedStyle(word).opacity),caption:r(word).width,full:r(text).width,
      bg:s.backgroundColor,radius:parseFloat(s.borderRadius),focus:el.matches(':focus-visible'),pressed:el.matches(':active')}
    })
    const message=phase+JSON.stringify(metrics)
    assert(metrics.gap>0&&metrics.outside<=0&&Math.abs(metrics.height-initial)<=1,message)
    assert(metrics.caption>=metrics.full-1&&metrics.caption>20&&metrics.ink>=.95,message)
    assert.equal(metrics.bg,'rgba(0, 0, 0, 0)',message)
    assert(metrics.radius>12,message)
    if(phase==='keyboard')assert(metrics.focus,message)
    if(phase==='pressed')assert(metrics.pressed,message)
   }
   // A long frame before the browser starts the transition is not part
   // of the 320ms reveal. Measure from its actual start, with every frame
   // checked for collisions, including the handoff to the next group.
   const keyboard=async(button,activate,delay,height)=>{
    await button.evaluate(el=>{
     const host=el.closest('.card-h'),title=host.querySelector('.t-section')
     const [left,right]=host.querySelectorAll('[role=toolbar]')
     const word=el.querySelector('span[aria-hidden]:has(.pw-txt)')||el.querySelector('span[aria-hidden]:has(>span.w-max)')
     const state=window.revealTiming={started:false,elapsed:null,frames:0,gap:Infinity}
     const transition=e=>{
      if(e.target!==word||e.propertyName!=='opacity')return
      if(e.type==='transitionstart')state.started=true
      if(e.type==='transitionend')state.elapsed=e.elapsedTime
     }
     word.addEventListener('transitionstart',transition)
     word.addEventListener('transitionend',transition)
     const gap=(a,b)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)
     const sample=()=>{
      const a=left.getBoundingClientRect(),b=right.getBoundingClientRect(),t=title.getBoundingClientRect()
      state.gap=Math.min(state.gap,gap(a,b),gap(a,t),gap(b,t))
      state.frames++
      state.request=requestAnimationFrame(sample)
     }
     sample()
     window.endRevealSample=()=>{
      cancelAnimationFrame(state.request)
      word.removeEventListener('transitionstart',transition)
      word.removeEventListener('transitionend',transition)
      return state
     }
    })
    await activate()
    await page.waitForFunction(()=>window.revealTiming.started,undefined,{timeout:3500})
    await page.waitForTimeout(delay)
    const timing=await page.evaluate(()=>window.endRevealSample())
    assert(timing.gap>0&&timing.frames>1,JSON.stringify(timing))
    assert.equal(timing.elapsed,.32,JSON.stringify(timing))
    await verify(button,height,'keyboard')
   }
   for(const width of [320,390,...(lang==='zh-CN'?[483,484]:[627,628]),1440]){
    await page.setViewportSize({width,height:930})
    await clear()
    await holder.scrollIntoViewIfNeeded()
    const h=(await holder.boundingBox()).height
    const active=width%2?a:b
    await active.hover()
    await page.waitForTimeout(420)
    await verify(active,h,'hover')
    if([320,390,1440].includes(width)){
     await page.mouse.down()
     await page.waitForTimeout(210)
     await verify(active,h,'pressed')
     await page.mouse.move(0,0)
     await page.mouse.up()
    }
    if(width!==390&&width!==1440)continue
    await clear()
    await keyboard(a,async()=>{await page.keyboard.press('Tab');await a.focus()},470,h)
    await keyboard(b,()=>page.keyboard.press('ArrowRight'),460,h)
    await keyboard(service,()=>service.focus(),500,h)
   }
   assert.deepEqual(writes,[])
  }finally{await page.close()}
 })
}

// Measure the composited caption and fill. Once the glass is ready its
// computed background is transparent, even when it is painted pale blue.
function loginContrast(frame){
 const luminance=rgb=>rgb.reduce((sum,byte,i)=>{
  const v=byte/255
  return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 },0)
 const x=Math.floor(frame.width/2),y=Math.floor(frame.height/2)
 const fill=[],ink=[]
 for(let j=y-5;j<=y+5;j++)for(let i=0;i<20;i++)fill.push(luminance(frame.rgb(Math.floor(x/2)+i,j)))
 const bg=fill.sort((a,b)=>a-b)[Math.floor(fill.length/2)]
 for(let j=y-9;j<=y+9;j++)for(let i=x-30;i<x+30;i++){
  const fg=luminance(frame.rgb(i,j))
  ink.push((Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05))
 }
 // Require a patch of real glyph pixels rather than a single outlier.
 return ink.sort((a,b)=>b-a)[15]
}
for(const lang of ['zh-CN','en-US']){
 test('Login primary caption stays legible across all palette changes '+lang,async()=>{
  const page=await newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,colorScheme:'dark',locale:lang})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='warning'&&e.text().includes('transition timed out'))errors.push(e.text())})
  try{
   await page.goto(urlFor('/',lang,'guest'))
   const submit=page.locator('#login-submit[data-glass-ready]')
   await submit.waitFor()
   await page.waitForFunction(()=>i18n.isReady())
   await page.waitForTimeout(1200)
   for(const pack of ['timberline','alpenglow','suncrest','basalt']){
    if(pack!=='timberline')await page.evaluate(async id=>{
     await tsTheme.selectPack(id)
     await document.activeViewTransition?.finished
    },pack)
    for(const theme of ['dark','light']){
     if(await page.evaluate(()=>document.documentElement.dataset.theme)!==theme)await page.evaluate(async mode=>{
      tsTheme.setMode(mode)
      await document.activeViewTransition?.finished
     },theme)
     await page.waitForFunction(([id,mode])=>tsTheme.getPackId()===id&&document.documentElement.dataset.theme===mode,[pack,theme])
     await wait(page)
     const frame=await capture(page,submit)
     const ratio=loginContrast(frame)
     const rgb=frame.rgb(frame.width*.25,frame.height*.5)
     console.log('Login pixels',lang,pack,theme,rgb,ratio.toFixed(2))
     assert(ratio>=4,[lang,pack,theme,'caption contrast',ratio].join(' '))
     if(pack==='basalt')assert(chroma(rgb)<32)
     else assert(rgb[2]>rgb[0]+95&&rgb[2]>rgb[1]+42,'expected blue primary fill '+rgb)
    }
   }
   assert.deepEqual(errors,[])
  }finally{await page.close()}
 })
}

// Follow the real ViewTransition promises. A correct final palette alone
// would miss Chrome discarding the snapshot on a changing viewport.
async function fileThemePage(){
 const page=await newPage({viewport:{width:320,height:700},locale:'en-US',colorScheme:'dark'})
 const errors=[],requests=[]
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='warning'&&e.text().includes('transition timed out'))errors.push(e.text())})
 await page.route('**/*',r=>{
  const url=new URL(r.request().url())
  if(['blob:','data:'].includes(url.protocol))return r.continue()
  if(!isLocal(url)){errors.push(url.origin);return r.abort()}
  if(url.pathname.startsWith('/themes/'))requests.push(url.pathname)
  return r.continue()
 })
 await page.goto(urlFor('/files','en-US'))
 await page.locator('.page-files [data-glass-ready]').first().waitFor()
 await page.evaluate(async()=>{
  await tsTheme.selectPack('basalt')
  await document.activeViewTransition?.finished
  window.transitions=[]
  window.applied=[]
  window.sizes=[]
  addEventListener('themeChanged',e=>applied.push([e.detail.pack,e.detail.theme]))
  addEventListener('resize',()=>sizes.push(innerWidth))
  const start=document.startViewTransition.bind(document)
  document.startViewTransition=(update,...rest)=>{
   const call={width:innerWidth}
   transitions.push(call)
   const vt=start((...args)=>{call.updatedAt=innerWidth;return update(...args)},...rest)
   vt.ready.then(()=>{
    const effects=document.getAnimations().filter(a=>a.effect?.pseudoElement?.includes('view-transition')||a.animationName?.startsWith('-ua-view-transition'))
    call.duration=effects.map(a=>a.effect.getTiming().duration)
    call.finished=[]
    effects.forEach((effect,i)=>effect.finished.then(()=>call.finished[i]=true,()=>call.finished[i]=false))
   },e=>call.error=e.name)
   vt.finished.then(()=>call.complete=true,e=>call.error=e.name)
   return vt
  }
 })
 return {page,errors,requests}
}
function checkCompleteFade(call){
 assert.equal(call.error,undefined)
 assert.equal(call.complete,true)
 assert(call.duration.includes(420),'missing the product theme fade')
 assert(call.duration.every((ms,i)=>ms!==420||call.finished[i]===true),'theme fade was interrupted')
}

test('Theme capture starts once at the painted size through a continuous mobile resize',async()=>{
 const {page,errors,requests}=await fileThemePage()
 try{
  // Deliver one real viewport resize per frame. The Playwright round-trip
  // can otherwise leave two idle frames between steps on a busy machine.
  await page.clock.install({time:0})
  for(const [widths,pack]of [[[330,350,370,390],'timberline'],[[380,360,340,320],'basalt']]){
   await page.clock.pauseAt(await page.evaluate(()=>Date.now()+250))
   await page.evaluate(id=>{
    sizes.length=transitions.length=applied.length=0
    addEventListener('resize',()=>tsTheme.selectPack(id),{once:true})
   },pack)
   for(const width of widths){
    await page.evaluate(()=>{window.resized=new Promise(done=>addEventListener('resize',()=>done(),{once:true}))})
    await page.setViewportSize({width,height:844})
    await page.evaluate(()=>resized)
    await page.clock.runFor(16)
   }
   await page.clock.resume()
   await page.waitForFunction(()=>sizes.length>=4&&transitions[0]?.complete)
   const result=await page.evaluate(()=>({sizes,transitions,applied,id:tsTheme.getPackId(),overflow:document.documentElement.scrollWidth-innerWidth}))
   assert.deepEqual(result.sizes,widths)
   assert.deepEqual(result.applied,[[pack,'dark']])
   assert.equal(result.id,pack)
   assert.equal(result.overflow,0)
   assert.equal(result.transitions.length,1)
   const call=result.transitions[0]
   assert.equal(call.width,widths.at(-1))
   assert.equal(call.updatedAt,widths.at(-1))
   checkCompleteFade(call)
  }
  assert.deepEqual(requests,['/themes/basalt.json'])
  assert.deepEqual(errors,[])
 }finally{await page.close()}
})

test('A pending viewport paint preserves the latest palette and mode across a late theme response',async()=>{
 const {page,errors,requests}=await fileThemePage()
 let release
 const held=new Promise(done=>{release=done})
 try{
  await page.route('**/themes/suncrest.json*',async r=>{await held;await r.fallback()})
  const read=page.waitForRequest(req=>new URL(req.url()).pathname==='/themes/suncrest.json')
  await page.evaluate(()=>{
   addEventListener('resize',()=>{
    tsTheme.setMode('light')
    tsTheme.setMode('auto')
    tsTheme.setMode('light')
    const late=tsTheme.selectPack('suncrest')
    const newer=tsTheme.selectPack('timberline')
    const last=tsTheme.selectPack('basalt')
    window.choices=Promise.all([late,newer,last])
   },{once:true})
  })
  await page.setViewportSize({width:390,height:844})
  await read
  await page.waitForFunction(()=>transitions.length&&transitions.at(-1).complete&&tsTheme.getPackId()==='basalt'&&document.documentElement.dataset.theme==='light')
  release()
  await page.evaluate(()=>choices)
  const state=await page.evaluate(()=>({applied,transitions,mode:tsTheme.getMode(),theme:document.documentElement.dataset.theme,id:tsTheme.getPackId()}))
  assert.equal(state.mode,'light')
  assert.equal(state.theme,'light')
  assert.equal(state.id,'basalt')
  assert(!state.applied.some(([id])=>id==='suncrest'))
  assert.deepEqual(state.applied.at(-1),['basalt','light'])
  assert(state.transitions.every(t=>!t.error||t.error==='AbortError'))
  checkCompleteFade(state.transitions.at(-1))
  assert.deepEqual(requests,['/themes/basalt.json','/themes/suncrest.json'])
  assert.deepEqual(errors,[])
 }finally{release();await page.close()}
})

test('Files keeps both native transitions when the palette changes zero to three frames after resizing',async()=>{
 const {page,errors,requests}=await fileThemePage()
 try{
  for(const frames of [2,1,0,3]){
   for(const width of [390,320]){
    const pack=width===390?'timberline':'basalt'
    const mode=width===390?'light':'dark'
    await page.setViewportSize({width,height:width===390?844:700})
    await page.evaluate(async([frames,pack,mode])=>{
     for(let i=0;i<frames;i++)await new Promise(requestAnimationFrame)
     await tsTheme.selectPack(pack)
     await document.activeViewTransition?.finished
     tsTheme.setMode(mode)
     await document.activeViewTransition?.finished
    },[frames,pack,mode])
    const state=await page.evaluate(()=>({
     calls:transitions.splice(0),applied:applied.splice(0),theme:document.documentElement.dataset.theme,
     pack:tsTheme.getPackId(),width:document.documentElement.scrollWidth
    }))
    assert.deepEqual([state.width,state.pack,state.theme],[width,pack,mode])
    assert.equal(state.calls.length,2)
    assert.equal(state.applied.length,2)
    assert.deepEqual(state.applied.at(-1),[pack,mode])
    for(const call of state.calls){
     assert.equal(call.width,width)
     assert.equal(call.updatedAt,width)
     checkCompleteFade(call)
    }
   }
  }
  assert.deepEqual(requests,['/themes/basalt.json'])
  assert.deepEqual(errors,[])
 }finally{await page.close()}
})
