const {test}=require('node:test')
const assert=require('node:assert/strict')
const {open,primary,capture}=require('./glass-fixture.cjs')

const widths=[320,360,390,768,1440]
for(const width of widths){
 test('Wi-Fi and NAT stay within their cards after switching and scrolling '+width,async()=>{
  const ssid='StudyRoom-A0123456789BCDEFGHIJKL'
  const p=await open('/network',width,width===320?'dark':'light','en-US',page=>page.route('**/api/v1/network/status',r=>r.fulfill({json:{
   code:0,data:{wifi_mode:'apsta',wifi_sta:{ssid,connected:true,ip:'192.0.2.173',rssi:-78},wifi_ap:{ssid,ip:'192.0.2.175',started:true},ethernet:{ip:'192.0.2.123',link_up:true}}
  }})))
  try{
   const nat=p.locator('.nat-row')
   const host=p.locator('#hostname-input')
   await host.focus()
   await host.fill('draft')
   const clear=p.locator('.text-field:has(#hostname-input) button[data-glass-drop][tabindex="0"]')
   await clear.waitFor()
   await p.keyboard.press('Tab')
   assert(await clear.evaluate(el=>el===document.activeElement))
   await p.keyboard.press('Tab')
   const action=p.locator('#hostname-set-btn')
   assert(await action.evaluate(el=>el===document.activeElement))
   await p.waitForTimeout(820)
   const focused=await action.boundingBox()
   assert(focused.width>130&&focused.x+focused.width<=width,JSON.stringify(focused))
   await p.keyboard.press('Tab')
   await p.waitForTimeout(880)
   assert((await action.boundingBox()).width<=40)
   await p.locator('.net-interface [role=radio]').nth(1).click()
   await p.locator('#wifi-scan-btn').waitFor()
   await p.waitForTimeout(420)
   assert.equal(await p.locator('#net-wifi-sta-ssid').innerText(),ssid)
   const bad=await p.locator('.net-interface').evaluate(card=>{
    const b=card.getBoundingClientRect()
    const els=card.querySelectorAll('.kv, .kv>span, .kv .state, .wifi-mode-field, button, .net-wifi .acts, #net-tab-wifi')
    return [...els].filter(e=>e.getClientRects().length&&!e.closest('[hidden]')).flatMap(e=>{
     const r=e.getBoundingClientRect()
     return r.left<b.left||r.right>b.right||r.right>innerWidth?[[e.id||e.tagName,r.left,r.right,b.right]]:[]
    })
   })
   assert.deepEqual(bad,[])
   for(const id of ['#wifi-scan-btn','#ap-config-btn','#ap-stations-btn','#network-lpmu-access-btn']){
    const button=p.locator(id)
    await button.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
    await p.waitForTimeout(160)
    const visible=await button.evaluate(e=>{
     const b=e.getBoundingClientRect(),card=e.closest('.card').getBoundingClientRect()
     return b.left>=card.left&&b.right<=card.right&&b.right<=innerWidth&&
      [b.left+8,b.x+b.width/2,b.right-8].every(x=>e.contains(document.elementFromPoint(x,b.y+b.height/2)))
    })
    assert(visible,id+' clipped at '+width)
   }
   const links=await nat.locator('.nat-links').boundingBox()
   const label=await nat.getByText('Enable',{exact:true}).boundingBox()
   const toggle=await nat.getByRole('switch',{name:'Enable'}).boundingBox()
   const save=await nat.getByRole('button',{name:'Save'}).boundingBox()
   const aligned=(a,b)=>Math.abs(a.y+a.height/2-b.y-b.height/2)<3
   assert(aligned(label,toggle)&&aligned(toggle,save))
   assert(label.x+label.width<=toggle.x&&save.x-toggle.x-toggle.width>=8)
   if(width<=390)assert(label.y>=links.y+links.height)
   if(width===1440)assert(aligned(links,toggle))
   assert.equal(await host.inputValue(),'draft')
   if(width===390){
    const writes=[]
    p.on('request',r=>{if(r.url().endsWith('/network/wifi/mode')&&r.postData())writes.push(r.postData())})
    await p.setViewportSize({width:375,height:812})
    await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}))
    await p.locator('.wifi-mode-field button').tap()
    const menu=p.locator('#net-tab-wifi [data-slot=select-content]')
    await menu.waitFor()
    await p.setViewportSize({width:375,height:667})
    await p.waitForFunction(()=>document.querySelector('#net-tab-wifi [data-slot=select-content]').getBoundingClientRect().bottom
     <=document.querySelector('.mobile-sections [role=tablist]').getBoundingClientRect().top)
    await menu.getByRole('option').last().tap({trial:true})
    await p.keyboard.press('Escape')
    await menu.waitFor({state:'hidden'})
    assert.deepEqual(writes,[])
   }
  }finally{await p.close()}
 })
}

async function paintedCaption(button){
 const result=await button.evaluate(element=>{
  const bounds=element.getBoundingClientRect()
  const mask=element.querySelector('.box-content')
  const m=mask.getBoundingClientRect()
  const caption=mask.lastElementChild
  const range=document.createRange()
  range.selectNodeContents(caption)
  const text=range.getBoundingClientRect()
  const icon=element.querySelector('[data-glass-drop] svg').getBoundingClientRect()
  return {name:caption.textContent,buffer:Math.min(text.left-m.left,m.right-text.right),
   gap:icon.left-text.right,x:bounds.x,right:bounds.right,w:innerWidth}
 })
 assert(result.name&&result.buffer>=7&&result.gap>=1&&result.x>=0&&result.right<=result.w+1,JSON.stringify(result))
}
// Sample a full rotation. An axis-aligned SVG at a single instant can
// hide clipping when the spinner's diagonal crosses the last letter.
async function spinningCaption(button){
 const samples=await button.evaluate(async element=>{
  const data=[],start=performance.now()
  do{
   await new Promise(requestAnimationFrame)
   const mask=element.querySelector('.box-content')
   const b=element.getBoundingClientRect(),m=mask.getBoundingClientRect()
   const text=document.createRange()
   text.selectNodeContents(mask.lastElementChild)
   const r=text.getBoundingClientRect()
   const i=element.querySelector('[data-glass-spin]').getBoundingClientRect()
   data.push([i.left-r.right,i.width,Math.min(r.left-m.left,m.right-r.right),b.left,innerWidth-b.right])
  }while(performance.now()-start<920)
  return data
 })
 const widths=samples.map(s=>s[1])
 assert(samples.length>3&&Math.max(...widths)-Math.min(...widths)>2,'wait glyph did not rotate')
 for(const [gap,w,buffer,x,end] of samples)assert(gap>=1&&buffer>=7&&x>=0&&end>=-1,JSON.stringify({gap,w,buffer,x,end}))
}
for(const width of [320,390,1440]){
 test('OTA preserves caption, role colors, accordion direction and pending, failure and retry states '+width,async()=>{
  const p=await open('/ota',width,width===320?'dark':'light')
  let calls=0
  const release=Promise.withResolvers()
  try{
   await p.route('**/firmware/version',async r=>{
    calls++
    if(calls===1)await release.promise
    await r.fulfill({status:calls===1?503:200,headers:{'Access-Control-Allow-Origin':'*'},json:{version:'1.0.0',size:800000}})
   })
   const check=p.locator('#ota-check-btn')
   await check.scrollIntoViewIfNeeded()
   await p.waitForTimeout(500)
   await paintedCaption(check)
   await primary(p,check)
   await check.click()
   await p.locator('#ota-check-btn[data-state=pending] [data-glass-spin]').waitFor()
   await check.evaluate(e=>e.click())
   await p.waitForTimeout(840)
   await paintedCaption(check)
   await spinningCaption(check)
   assert.equal(calls,1)
   release.resolve()
   await p.locator('#ota-update-status.error').waitFor()
   await p.locator('#ota-check-btn[data-state=idle]').waitFor()
   await p.waitForTimeout(650)
   await paintedCaption(check)
   await check.click()
   await p.locator('#ota-check-btn[data-state=success] [data-glass-draw]').waitFor()
   await p.waitForTimeout(720)
   await paintedCaption(check)
   assert.equal(calls,2)
   const upgrade=p.locator('#ota-server-start')
   await upgrade.scrollIntoViewIfNeeded()
   await p.waitForTimeout(360)
   await primary(p,upgrade)
   for(const item of await p.locator('.partition-card').all()){
    const ok=await item.evaluate(card=>{
     const tip=card.querySelector('.part-foot-desc').getBoundingClientRect()
     const act=card.querySelector('button').getBoundingClientRect()
     const outer=card.getBoundingClientRect()
     return (tip.right+3<=act.left||tip.bottom+3<=act.top)&&act.right<=outer.right+1&&act.left>=outer.left&&tip.width>=80
    })
    assert(ok,'partition action obscures the description')
   }
   const fold=p.locator('#ota-manual button[aria-expanded]')
   const arrow=()=>fold.locator('svg').evaluate(el=>getComputedStyle(el).rotate)
   assert.equal(await fold.getAttribute('aria-expanded'),'false')
   assert.equal(await arrow(),'-90deg')
   await fold.click()
   await p.waitForTimeout(880)
   assert.equal(await fold.getAttribute('aria-expanded'),'true')
   assert.equal(await arrow(),'0deg')
   for(const id of ['#ota-url-start','#ota-file-start']){
    const start=p.locator(id)
    await start.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await p.waitForTimeout(380)
    await primary(p,start)
   }
  }finally{release.resolve();await p.close()}
 })
}

test('NAT serializes writes and accepts label and keyboard input after a pointer change',async()=>{
 const initial=Promise.withResolvers(),change=Promise.withResolvers(),save=Promise.withResolvers()
 let enabled=false
 const writes=[]
 const p=await open('/network',1440,'light','en-US',page=>page.route('**/api/v1/nat/*',async route=>{
  const op=route.request().url().split('/').pop()
  if(op==='status'){
   await initial.promise
   return route.fulfill({json:{code:0,data:{enabled,wifi_connected:true,eth_up:true}}})
  }
  writes.push(op)
  if(op==='save')await save.promise
  else{await change.promise;enabled=op==='enable'}
  await route.fulfill({json:{code:0,data:{}}})
 }))
 try{
  const row=p.locator('.nat-row'),toggle=row.getByRole('switch'),persist=row.getByRole('button',{name:'Save'})
  const ready=checked=>row.locator('[role=switch]:enabled[aria-checked='+checked+']').waitFor()
  assert(await persist.isDisabled())
  initial.resolve()
  await ready(false)
  const canvas=await toggle.locator('canvas').elementHandle()
  await toggle.click()
  assert(await persist.isDisabled())
  change.resolve()
  await ready(true)
  await row.getByText('Enable',{exact:true}).click()
  await ready(false)
  await toggle.click()
  await ready(true)
  await toggle.press('Space')
  await ready(false)
  assert(await canvas.evaluate(el=>el.isConnected))
  await persist.click()
  assert(await toggle.isDisabled()&&await persist.isDisabled())
  save.resolve()
  await ready(false)
  assert.deepEqual(writes,['enable','disable','enable','disable','save'])
 }finally{initial.resolve();change.resolve();save.resolve();await p.close()}
})

test('An unread access status cannot offer a second start on entry or return',async()=>{
 let pending=Promise.withResolvers()
 const p=await open('/network',390,'light','zh-CN',page=>page.route('**/api/v1/network/lpmu_access/status',async route=>{
  await pending.promise
  await route.fulfill({json:{code:0,data:{run_id:6,stage:'execute',running:true}}})
 }))
 try{
  const action=p.locator('#network-lpmu-access-btn'),status=p.locator('#network-lpmu-access-current')
  assert.equal(await status.innerText(),await p.evaluate(()=>t('common.loading')))
  assert(await action.isDisabled())
  pending.resolve()
  await status.getByText(await p.evaluate(()=>t('networkPage.lpmuAccessRunning'))).waitFor()
  const running=await status.innerText()
  await p.evaluate(()=>location.hash='#/files')
  await p.locator('#file-list').waitFor()
  pending=Promise.withResolvers()
  await p.evaluate(()=>location.hash='#/network')
  await action.waitFor()
  assert.equal(await status.innerText(),running)
  assert(await action.isDisabled())
 }finally{pending.resolve();await p.close()}
})

test('Host name action reveals the whole label, then waits for exactly one real save',async()=>{
 const p=await open('/network',1440,'light','en-US')
 const release=Promise.withResolvers(),calls=[]
 try{
  await p.route('**/api/v1/network/hostname',async r=>{
   calls.push(r.request().postDataJSON())
   if(calls.length===1)await release.promise
   await r.fulfill({json:calls.length===1?{code:9,error:'invalid_arg'}:{code:0,data:{success:true}}})
  })
  const field=p.locator('#hostname-input'),action=p.locator('#hostname-set-btn')
  await field.fill('sample-host')
  assert((await action.boundingBox()).width<=40)
  await action.hover()
  await p.waitForTimeout(1100)
  await paintedCaption(action)
  await action.click()
  await p.locator('#hostname-set-btn[data-state=pending] [data-glass-spin]').waitFor()
  await action.evaluate(el=>el.click())
  await p.waitForTimeout(680)
  await paintedCaption(action)
  await spinningCaption(action)
  assert(await field.isDisabled())
  const clear=p.locator('.text-field:has(#hostname-input) button[data-glass-drop]')
  assert.equal(await clear.getAttribute('tabindex'),'-1')
  assert.equal(await clear.getAttribute('aria-hidden'),'true')
  assert.deepEqual(calls,[{hostname:'sample-host'}])
  release.resolve()
  await p.locator('#hostname-set-btn[data-state=idle]').waitFor()
  assert.equal(await field.inputValue(),'sample-host')
  assert.equal(await clear.getAttribute('tabindex'),'0')
  await action.click()
  await p.locator('#hostname-set-btn[data-state=success] [data-glass-draw]').waitFor()
  assert.equal(await field.inputValue(),'')
  assert.equal(await clear.getAttribute('tabindex'),'-1')
  assert.equal(await clear.getAttribute('aria-hidden'),'true')
  assert.equal(calls.length,2)
  await p.mouse.move(0,0)
  await p.waitForTimeout(2250)
  const chrome=await p.context().newCDPSession(p)
  for(const standard of [16,20,24]){
   await chrome.send('Page.setFontSizes',{fontSizes:{standard}})
   const size=(await p.locator('.text-field:has(#hostname-input)').boundingBox()).height
   for(const part of [action,action.locator('[data-glass-drop]')]){
    const box=await part.boundingBox()
    assert.equal(box.width,size)
    assert.equal(box.height,size)
   }
  }
 }finally{release.resolve();await p.close()}
})

for(const [width,mode,lang]of [[320,'dark','en-US'],[390,'light','zh-CN'],[1440,'light','zh-CN']]){
 test('Automation and commands retain button roles, switch alignment and reachable source actions '+width,async()=>{
  const cfg=require('./configuration-fixture.cjs').fixture()
  const p=await open('/automation',width,mode,lang,async page=>{
   await page.route('**/api/v1/**',async r=>{
    const url=new URL(r.request().url())
    const endpoint=url.pathname.slice('/api/v1/'.length)
    if(!['automation/config/status','automation/sources/list'].includes(endpoint))return r.fallback()
    const json=cfg.respond({endpoint,params:Object.fromEntries(url.searchParams)})
    if(endpoint==='automation/sources/list')json.data.sources=[{id:'source-1',label:'Inlet temperature sensor',type:'rest',enabled:true,poll_interval_ms:10000}]
    await r.fulfill({json})
   })
  })
  const press=async target=>width<720?target.tap():target.click()
  const close=async dialog=>{
   await p.keyboard.press('Escape')
   await dialog.waitFor({state:'hidden'})
  }
  const checkCreate=async id=>{
   const add=p.locator(id)
   await p.locator(id+':enabled').waitFor()
   await p.waitForTimeout(550)
   await primary(p,add)
   const details=await add.evaluate(el=>{
    const b=el.getBoundingClientRect(),right=el.closest('.auto-bar').getBoundingClientRect().right
    const icon=el.querySelector('svg.i').getBoundingClientRect()
    // The glass extends outside the hit box. Compare the caption itself
    // with the icon and the right inset, excluding the optical canvas.
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    const ranges=[]
    for(let node=walker.nextNode();node;node=walker.nextNode())if(node.textContent.trim()){
     const range=document.createRange()
     range.selectNodeContents(node)
     ranges.push(...range.getClientRects())
    }
    const textLeft=Math.min(...ranges.map(r=>r.left))
    const textRight=Math.max(...ranges.map(r=>r.right))
    return [b.height,Math.abs(b.right-right),icon.width,textLeft-icon.right,b.right-textRight,ranges.length]
   })
   assert(details[0]>=32&&details[1]<=1&&details[2]>=14&&details[3]>=4&&details[4]>=6&&details[5]===1,JSON.stringify(details))
   return add
  }
  try{
   const create=await checkCreate('#rule-create')
   const engine=p.locator('#automation-status [role=switch]')
   assert.equal(await engine.getAttribute('aria-checked'),'true')
   const panel=await p.locator('.sc-engine').boundingBox(),knob=await engine.boundingBox()
   assert(panel.x+panel.width-knob.x-knob.width<=24)
   const img=await capture(p,engine)
   let green=0
   for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
    const [r,g,b]=img.rgb(x,y)
    if(g-r>35&&g-b>32)green++
   }
   assert(green>img.width*img.height*.15,'missing green switch '+green)
   await press(create)
   const rule=p.locator('#add-rule-modal')
   await rule.waitFor()
   await p.waitForTimeout(500)
   await primary(p,rule.locator('.sf .primary'))
   const steps=rule.locator('[data-add-step]')
   const bounds=await steps.evaluateAll(list=>list.map(el=>{
    const b=el.getBoundingClientRect()
    return [b.height,b.left,b.right]
   }))
   assert(bounds.length===6&&bounds.every(([h,left,right])=>h>=32&&left>=0&&right<=width),JSON.stringify(bounds))
   await press(rule.locator('[data-add-step=cli]'))
   await rule.locator('[data-step=command]').waitFor()
   await close(rule)
   await press(p.locator('#auto-sources'))
   const table=p.locator('#sources-list .data-table')
   await table.waitFor()
   await p.waitForTimeout(400)
   await primary(p,p.locator('#sources-add'))
   await table.evaluate(el=>{el.scrollLeft=el.scrollWidth})
   await p.waitForTimeout(300)
   const actions=table.locator('button[data-source-action]')
   assert.deepEqual(await actions.evaluateAll(list=>list.map(el=>{
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
    return el.contains(document.elementFromPoint(x,y))?el.dataset.sourceAction:null
   })),['variables','edit','delete'])
   await close(p.locator('#sources-modal'))
   await press(p.locator('.auto-bar [role=radio]').last())
   await press(await checkCreate('#command-create'))
   const command=p.locator('#command-modal')
   await command.waitFor()
   await command.locator('#cmd-nohup [role=switch]').click()
   await command.locator('#cmd-service-mode [role=switch]').waitFor()
   const switches=await command.locator('.command-toggle-row [role=switch]:visible').evaluateAll(list=>list.map(el=>{
    const row=el.closest('.command-toggle-row').getBoundingClientRect(),b=el.getBoundingClientRect()
    return [row.right-b.right,b.right]
   }))
   assert(switches.length>=3&&switches.every(([gap,end])=>gap>=-1&&gap<=20&&end<width),JSON.stringify(switches))
   await close(command)
  }finally{await p.close()}
 })
}

for(const [width,mode] of [[320,'dark'],[1440,'light']]){
 test('Security actions preserve their hierarchy, leading icons and disabled import '+width,async()=>{
  const p=await open('/security',width,mode,undefined,async page=>{
   await page.route('**/api/v1/license/status',r=>r.fulfill({json:{code:0,data:{
    result:'TS_LIC_OK',identity:{status:'registered',model_no:'RM-01',sn:'TEST-01',issued_at:'2026-12-19'},os_version:'0.9.0',features:[]
   }}}))
  })
  const check=async(button,active)=>{
   await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
   await p.waitForTimeout(470)
   if(active)await primary(p,button)
   assert(await button.evaluate(el=>{
    const icon=el.querySelector('svg.i').getBoundingClientRect()
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    for(let n=walker.nextNode();n;n=walker.nextNode()){
     if(!n.textContent.trim())continue
     const r=document.createRange()
     r.selectNodeContents(n)
     const text=r.getBoundingClientRect()
     if(text.width)return icon.width>0&&text.left>icon.right&&text.right<=el.getBoundingClientRect().right
    }
    return false
   }),'missing leading icon or clipped caption')
  }
  try{
   await p.locator('#sec-account summary').click()
   const buttons=p.locator('#sec-account button[type=submit]')
   await buttons.last().waitFor()
   assert.equal(await buttons.count(),2)
   for(const button of await buttons.all())await check(button,true)
   const restore=p.locator('.account-security-reset button')
   assert(await restore.evaluate(b=>b.classList.contains('dg')&&!b.classList.contains('primary')))
   await check(restore,false)
   const upload=p.locator('#btn-import-tslic')
   await check(upload,true)
   await upload.click()
   await p.locator('#license-import-modal').waitFor()
   await check(p.locator('#license-import-modal .acts button').first(),false)
   assert(await p.locator('#lic-confirm-btn').isDisabled())
   await p.keyboard.press('Escape')
   await p.locator('#license-import-modal').waitFor({state:'hidden'})
  }finally{await p.close()}
 })
}
