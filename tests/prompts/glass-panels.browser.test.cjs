const {test}=require('node:test')
const assert=require('node:assert/strict')
const {open,primary,capture,urlFor}=require('./glass-fixture.cjs')
for(const [width,scheme] of [[390,'dark'],[1376,'light']]){
 test('Pointer focus stays quiet across dialog, input and keyboard transitions '+width,async()=>{
  const page=await open('/',width,scheme,'zh-CN')
  const press=el=>width<600?el.tap():el.click()
  const quiet=async el=>{
   const styles=await el.evaluate(e=>{
    const s=getComputedStyle(e)
    return [s.outlineStyle,s.boxShadow]
   })
   assert.deepEqual(styles,['none','none'])
  }
  try{
   const trigger=page.locator('#memory-details')
   await press(trigger)
   const panel=page.locator('#memory-detail-modal')
   const close=panel.locator('[data-action=close]')
   await close.waitFor()
   await page.waitForFunction(()=>document.activeElement?.matches('[data-action=close]'))
   await quiet(close)
   await page.keyboard.press('Tab')
   const refresh=panel.locator('[data-action=refresh]')
   assert(await refresh.evaluate(e=>e===document.activeElement&&getComputedStyle(e).outlineStyle==='solid'))
   await press(close)
   await panel.waitFor({state:'detached'})
   await quiet(trigger)
   await press(page.locator('[data-device=matrix] .led-quick-effect').nth(1))
   const path=page.locator('#modal-image-path')
   await path.waitFor()
   await press(path)
   await quiet(path)
   await quiet(path.locator('..'))
   await page.keyboard.type('sample')
   await quiet(path.locator('..'))
   await press(page.locator('[data-action=modal-tab-qr]'))
   await page.locator('#modal-qr-text').waitFor()
   await quiet(page.locator('#led-modal-pane [role=radio][aria-checked=true]'))
   await page.keyboard.press('Escape')
   await page.locator('#led-modal[role=dialog]').waitFor({state:'hidden'})
  }finally{await page.close()}
 })
}
test('Memory: refresh, translated time, retry and late response after dismissal',async()=>{
 const page=await open()
 const release=Promise.withResolvers(),pending=Promise.withResolvers()
 let n=0
 try{
  await page.route('**/api/v1/system/memory_detail',async r=>{
   const seq=++n
   if(seq===4){pending.resolve();await release.promise}
   await r.fulfill({json:seq===3?{code:7,message:'read unavailable'}:{code:0,data:{dram:{used_percent:20+seq,total:65536,used:16000},tips:['Observation '+seq]}}})
  })
  const details=page.locator('#memory-details')
  assert.equal(await details.textContent(),'内存')
  assert.equal(await details.getAttribute('aria-label'),'内存详情')
  assert.equal(await details.locator('svg[aria-hidden=true]').count(),1)
  assert.equal(await details.locator('canvas').count(),0)
  const panel=page.locator('#memory-detail-modal')
  const stamp=panel.locator('#memory-detail-timestamp')
  const refresh=panel.locator('[data-action=refresh]')
  const close=panel.locator('[data-action=close]')
  await details.click()
  await panel.getByText(/21%/).first().waitFor()
  const before=await stamp.innerText()
  assert(before.length>5)
  await page.waitForTimeout(1100)
  await primary(page,refresh)
  await refresh.click()
  await panel.getByText(/22%/).first().waitFor()
  assert.notEqual(await stamp.innerText(),before)
  const updated=await stamp.innerText()
  await refresh.click()
  await panel.locator('.state.bad').first().waitFor()
  assert.equal(await stamp.innerText(),updated)
  await refresh.click()
  await pending.promise
  assert(await refresh.isDisabled())
  assert.equal(n,4)
  await close.click()
  await panel.waitFor({state:'detached'})
  await details.click()
  await panel.getByText(/25%/).first().waitFor()
  const delayed=page.waitForResponse('**/api/v1/system/memory_detail')
  release.resolve()
  await delayed
  await page.waitForTimeout(300)
  assert.equal(n,5)
  assert(!/24%/.test(await panel.innerText()))
  assert.match(await panel.innerText(),/25%/)
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'detached'})
  assert(await details.evaluate(el=>el===document.activeElement))
 }finally{release.resolve();await page.close()}
})
for(const [width,mode] of [[320,'dark'],[390,'light'],[1280,'light']]){
 test('Wi-Fi scan keeps each Connect action inside the result for long SSIDs '+width,async()=>{
  const page=await open('/network',width,mode)
  const networks=Array.from({length:10},(_,i)=>({ssid:i?'Room'+i:'0123456789ABCDEFGHIJKLMNOPQRSTUV',rssi:-32-i*6,auth:i%2?'open':'wpa2',channel:i+1}))
  networks[9].ssid='山'.repeat(10)+'AB'
  const writes=[]
  page.on('request',r=>{if(r.url().endsWith('/network/wifi/connect'))writes.push(r.method())})
  try{
   await page.route('**/api/v1/network/wifi/scan',r=>r.fulfill({json:{code:0,data:{networks}}}))
   await page.locator('.net-interface [role=radio]').nth(1).click()
   await page.locator('#wifi-scan-btn').click()
   const scan=page.locator('#wifi-scan-section')
   const settled=dialog=>dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
   const actions=scan.locator('.cols-wifi .act button')
   await actions.last().waitFor()
   assert.equal(await actions.count(),networks.length)
   await settled(scan)
   const widths=await actions.evaluateAll(list=>list.map(e=>{
    const rect=e.getBoundingClientRect(),row=e.closest('.tr'),card=row.closest('.network-table')
    const {left,right}=card.getBoundingClientRect(),name=row.firstElementChild.getBoundingClientRect()
    return [rect.left>=name.right,rect.left>=left,rect.right<=right,rect.right<=innerWidth,rect.width>=60,card.scrollWidth<=card.clientWidth+1]
   }))
   assert(widths.flat().every(Boolean),JSON.stringify(widths))
   for(const i of [0,9]){
    const connect=actions.nth(i)
    await connect.scrollIntoViewIfNeeded()
    const scroll=await scan.locator('.network-body').evaluate(el=>el.scrollTop)
    if(width<720)await connect.tap()
    else await connect.click()
    const prompt=page.locator('#wifi-connect-modal')
    await prompt.waitFor()
    await settled(prompt)
    assert.equal(await page.locator('[role=dialog]:visible').count(),1)
    assert.equal(await prompt.locator('input[type=password]').count(),i===0?1:0)
    assert((await prompt.innerText()).includes(networks[i].ssid))
    assert(await prompt.locator('form button[type=submit]').isDisabled())
    assert.match(await prompt.getByRole('alert').innerText(),/32 \/ 31 B/)
    if(i===0)await prompt.locator('input[type=password]').press('Enter')
    else await prompt.locator('form').evaluate(form=>form.requestSubmit())
    assert(await prompt.evaluate(el=>{
     const name=el.querySelector('h2')
     return name.scrollWidth<=name.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth
    }))
    await page.keyboard.press('Escape')
    await prompt.waitFor({state:'detached'})
    assert(await scan.isVisible())
    assert(await connect.evaluate(el=>el===document.activeElement))
    await settled(scan)
    assert.equal(await scan.locator('.network-body').evaluate(el=>el.scrollTop),scroll,'return to row '+i)
   }
   await page.keyboard.press('Escape')
   await scan.waitFor({state:'detached'})
   assert.deepEqual(writes,[])
  }finally{await page.close()}
 })
}

test('Wi-Fi joins an open network or a manually named hidden network only after confirmation',async()=>{
 const page=await open('/network',320,'dark')
 const requests=[]
 const release=Promise.withResolvers()
 const noticeClearsActions=()=>page.waitForFunction(()=>{
  const notice=document.querySelector('#toast.show')?.closest('[data-glass-toast]')?.getBoundingClientRect()
  const footer=document.querySelector('.network-dialog .network-footer')?.getBoundingClientRect()
  return notice&&footer&&(notice.bottom<=footer.top||notice.top>=footer.bottom)
 })
 try{
  await page.setViewportSize({width:320,height:568})
  const guest='客'.repeat(10)+'A'
  const networks=[{ssid:guest,auth:'open',rssi:-60,channel:6}]
  await page.route('**/api/v1/network/wifi/scan',r=>r.fulfill({json:{code:0,data:{networks}}}))
  await page.route('**/api/v1/network/wifi/connect',async r=>{
   requests.push(r.request().postDataJSON())
   if(requests.length===2)await release.promise
   return r.fulfill({json:{code:0}})
  })
  await page.locator('.net-interface [role=radio]').nth(1).click()
  await page.locator('#wifi-scan-btn').click()
  await page.locator('#wifi-scan-results .act button').tap()
  const form=page.locator('#wifi-connect-modal form')
  await form.waitFor()
  assert.equal(await form.locator('input').count(),0)
  assert.equal(requests.length,0)
  await form.locator('button[type=submit]').tap()
  await page.locator('#toast.show').waitFor()
  await page.locator('.wifi-manual').tap()
  const name=page.locator('#wifi-connect-ssid')
  assert(await form.locator('button[type=submit]').isDisabled())
  await noticeClearsActions()
  const ssid='山'.repeat(10)+'A',password='密'.repeat(21)
  await name.fill(ssid+'B')
  assert(await form.locator('button[type=submit]').isDisabled())
  await name.fill(ssid)
  await page.locator('#wifi-connect-password').fill(password+'a')
  assert(await form.locator('button[type=submit]').isDisabled())
  await page.locator('#wifi-connect-password').fill(password)
  assert(await form.locator('button[type=submit]').isEnabled())
  await page.keyboard.press('Escape')
  networks.push({ssid:'',auth:'open',rssi:-70,channel:1})
  await page.locator('#wifi-scan-section').getByRole('button',{name:'Refresh'}).tap()
  await page.locator('#wifi-scan-results .act button').nth(1).tap()
  await name.fill(ssid)
  await page.locator('#wifi-connect-password').fill(password)
  await Promise.all([page.waitForRequest('**/api/v1/network/wifi/connect'),page.keyboard.press('Enter')])
  await form.waitFor({state:'detached'})
  assert.deepEqual(requests,[{ssid:guest,password:''},{ssid,password}])
  await page.keyboard.press('Escape')
  await page.locator('#wifi-scan-section').waitFor({state:'detached'})
  const status={wifi_mode:'sta',wifi_sta:{connected:true,ssid}}
  await page.route('**/api/v1/network/status',r=>r.fulfill({json:{code:0,data:status}}))
  release.resolve()
  await page.locator('#network-lpmu-access-btn').tap()
  await page.locator('#network-lpmu-password-modal').waitFor()
  await noticeClearsActions()
  await page.waitForFunction(name=>document.getElementById('net-wifi-sta-ssid').textContent===name,ssid)
 }finally{release.resolve();await page.close()}
})

test('Hotspot validates UTF-8 bytes and keeps the device draft on rejection',async()=>{
 const page=await open('/network',390)
 const writes=[]
 try{
  await page.route('**/api/v1/network/wifi/ap/config',r=>{
   writes.push(r.request().postDataJSON())
   return r.fulfill({json:{code:8}})
  })
  await page.locator('.net-interface [role=radio]').last().click()
  await page.locator('#ap-config-btn').tap()
  const ssid=page.locator('#ap-ssid-input'),password=page.locator('#ap-password-input')
  const apply=page.locator('#ap-config-modal button[type=submit]')
  const name='山'.repeat(10)+'A'
  await ssid.fill(name+'B')
  assert(await apply.isDisabled())
  await ssid.fill(name)
  assert(await apply.isEnabled(),'an open hotspot has no password')
  await password.fill('密码a')
  assert(await apply.isDisabled(),'7 bytes')
  await page.setViewportSize({width:375,height:375})
  await page.waitForFunction(()=>{
   const field=document.activeElement
   if(field.id!=='ap-password-input')return false
   const box=field.getBoundingClientRect(),body=field.closest('.network-body').getBoundingClientRect()
   return box.top>=body.top&&box.bottom<=body.bottom
  })
  await page.setViewportSize({width:390,height:900})
  const error=page.locator('.ap-password-row [role=alert]')
  assert.equal(await error.count(),0)
  await ssid.focus()
  assert.match(await error.innerText(),/7 \/ 8 B/)
  await password.fill('密'.repeat(21)+'a')
  assert(await apply.isDisabled(),'64 bytes')
  assert.match(await error.innerText(),/64 \/ 63 B/)
  await password.press('Enter')
  await password.fill('密'.repeat(21))
  assert(await apply.isEnabled(),'63 bytes')
  await password.fill('密码ab')
  await apply.tap()
  await page.locator('#toast.show').waitFor()
  assert.deepEqual(writes.map(x=>[x.ssid,x.password]),[[name,'密码ab']])
  assert.equal(await password.inputValue(),'密码ab')
 }finally{await page.close()}
})

test('Hotspot channel scrolls in a short viewport at 24px and the dialog fades out',async()=>{
 const page=await open('/network',568)
 try{
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Page.setFontSizes',{fontSizes:{standard:24}})
  await page.setViewportSize({width:568,height:320})
  await page.locator('.net-interface [role=radio]').last().click()
  await page.locator('#ap-config-btn').tap()
  const panel=page.locator('#ap-config-modal'),channel=panel.getByRole('combobox')
  assert(await channel.evaluate(el=>{
   const body=el.closest('.network-body').getBoundingClientRect(),box=el.getBoundingClientRect()
   return box.top>=body.top&&box.bottom<=body.bottom
  }))
  await channel.tap()
  const list=panel.getByRole('listbox')
  await list.waitFor()
  assert(await list.evaluate(el=>{
   const rect=el.closest('[data-slot=select-content]').getBoundingClientRect()
   return rect.top>=0&&rect.bottom<=innerHeight&&el.clientHeight>=el.firstElementChild.offsetHeight&&el.scrollHeight>el.clientHeight
  }))
  await list.getByRole('option',{name:'11',exact:true}).tap()
  assert.equal(await channel.innerText(),'11')
  await panel.evaluate(el=>el.addEventListener('transitionrun',e=>{
   if(e.target===el&&el.matches('.network-dialog[data-ending-style]')&&e.propertyName==='opacity')window.networkExit=true
  }))
  await panel.locator('.network-footer button').first().tap()
  await panel.waitFor({state:'detached'})
  assert(await page.evaluate(()=>window.networkExit))
 }finally{await page.close()}
})

const keyboardRoutes={
 '/':[
  ['button:has(use[href="#ri-shut-down-line"])','#shutdown-settings-modal'],
  ['button:has(use[href="#ri-time-line"])','#timezone-modal'],
  ['#memory-details','#memory-detail-modal'],['#services-trigger','#services-modal'],
  ['button:has(use[href="#ri-apps-line"])','#widget-manager-modal'],
  ['button:has(use[href="#ri-settings-line"])','#fan-settings-modal'],
  ['#system-led-cc-btn','#led-modal']
 ],
 '/files':[
  ['.files-write-group button:has(use[href="#ri-folder-add-line"])','#newfolder-modal'],
  ['.files-write-group button:has(use[href="#ri-upload-line"])','#upload-modal'],
  ['#file-list button:has(use[href="#ri-edit-line"])','#rename-modal'],
  ['#file-list button:has(use[href="#ri-eye-line"])','#file-preview-modal']
 ],
 '/terminal':[['.page-terminal button:has-text("系统日志")','#terminal-logs-modal']],
 '/automation':[['#rule-create,.auto-bar .primary','#add-rule-modal']],
 '/commands':[['#command-create,.auto-bar .primary','#command-modal']]
}
async function enter(p,selector,id){
 const trigger=p.locator(selector).filter({visible:true}).first()
 await trigger.focus()
 await p.keyboard.press('Enter')
 const dialog=p.locator(id)
 await dialog.waitFor()
 await p.waitForFunction(id=>document.querySelector(id)?.contains(document.activeElement),id)
 await p.waitForTimeout(400)
 return {dialog,trigger}
}
async function leave(p,{dialog,trigger},key='Escape'){
 await p.keyboard.press(key)
 await dialog.waitFor({state:'hidden'})
 await p.waitForTimeout(260)
 assert(await trigger.evaluate(e=>e===document.activeElement),'focus did not return to '+trigger)
}
test('Home dialogs dismiss only the top layer on a backdrop press and retain the glass through exit',async()=>{
 const p=await open()
 try{
  await p.evaluate(()=>{
   window.homeExits=[]
   document.addEventListener('transitionrun',e=>{
    if(e.target.matches('.home-dialog[data-ending-style]')&&e.propertyName==='opacity')window.homeExits.push(e.target.id)
   })
  })
  async function outside(id){
   // A dialog that has not painted its opening frame cannot fade out yet.
   await p.waitForFunction(id=>{
    const pane=document.getElementById(id)
    return pane?.hasAttribute('data-open')&&getComputedStyle(pane).opacity==='1'
   },id)
   await p.mouse.click(5,5)
  }
  const fan=p.locator('#fan-settings-modal')
  await p.locator('.fan-settings-btn').click()
  await fan.locator('#temp-source-help-btn').click()
  const help=p.locator('#fan-temp-help-modal')
  await help.waitFor()
  await outside('fan-temp-help-modal')
  await help.waitFor({state:'detached'})
  assert(await fan.isVisible())
  assert.equal(await fan.locator('.sh button').count(),0)
  await outside('fan-settings-modal')
  await fan.waitFor({state:'detached'})
  await p.locator('#system-led-cc-btn').click()
  const led=p.locator('#led-modal[role=dialog]')
  await led.waitFor()
  assert.equal(await led.locator('.sh button').count(),0)
  await outside('led-modal')
  await led.waitFor({state:'detached'})
  assert.deepEqual(await p.evaluate(()=>window.homeExits),['fan-temp-help-modal','fan-settings-modal','led-modal'])
 }finally{await p.close()}
})

test('Time zone: aligned fields, failed save keeps the draft and both exits animate',async()=>{
 const p=await open()
 const writes=[]
 try{
  await p.route('**/api/v1/time/set_timezone',r=>{
   writes.push(r.request().postDataJSON().timezone)
   return r.fulfill({json:writes.length===1?{code:7,message:'failed'}:{code:0,data:{success:true,local_time:'12:00'}}})
  })
  await p.evaluate(()=>{
   window.timezoneExits=0
   document.addEventListener('transitionrun',e=>{
    if(e.target.id==='timezone-modal'&&e.target.hasAttribute('data-ending-style')&&e.propertyName==='opacity')window.timezoneExits++
   })
  })
  const [button,id]=keyboardRoutes['/'].find(([,id])=>id==='#timezone-modal')
  const {dialog}=await enter(p,button,id)
  const actions=dialog.locator('.sf button')
  await actions.first().click()
  await dialog.waitFor({state:'detached'})
  assert.equal(writes.length,0)
  await enter(p,button,id)
  const select=dialog.getByRole('combobox'),custom=dialog.locator('#timezone-custom')
  const fields=await dialog.locator('.rc>[data-glass-host], [role=combobox]').evaluateAll(es=>es.map(e=>[e.offsetWidth,e.offsetHeight]))
  assert.deepEqual(fields.map(f=>f[1]),[40,48,40])
  assert.equal(await dialog.getByRole('heading',{name:'时间与时区'}).count(),1)
  assert.equal(fields[1][0],fields[2][0])
  await select.click()
  await p.getByRole('option',{name:/日本标准时间/}).click()
  await p.getByRole('listbox').waitFor({state:'hidden'})
  assert.match(await select.innerText(),/日本标准时间/)
  await custom.fill(' XYZ-3 ')
  await custom.press('Enter')
  await p.getByText(/设置时区失败/).first().waitFor()
  assert.equal(await custom.inputValue(),' XYZ-3 ')
  await custom.fill('')
  await actions.last().click()
  await dialog.waitFor({state:'detached'})
  assert.deepEqual(writes,['XYZ-3','JST-9'])
  assert.equal(await p.evaluate(()=>window.timezoneExits),2)
 }finally{await p.close()}
})

for(const [route,targets] of Object.entries(keyboardRoutes)){
 test('Keyboard activation, tab loop, Escape and return focus '+route,async()=>{
  const p=await open(route)
  try{
   for(const [selector,id] of targets){
    const opened=await enter(p,selector,id)
    const {dialog}=opened
    for(const reverse of [false,true]){
     const end=await dialog.evaluate((root,reverse)=>{
      const list=[...root.querySelectorAll('button,input,textarea,a[href],summary,select,[tabindex]')].filter(el=>
       el.tabIndex>=0&&!el.closest('[inert],[hidden],.hidden')&&!el.matches(':disabled')&&el.checkVisibility({visibilityProperty:true}))
      const e=reverse?list[0]:list.at(-1)
      e?.focus()
      return list.length>0&&document.activeElement===e
     },reverse)
     assert(end,id+' focusable boundary')
     await p.keyboard.press(reverse?'Shift+Tab':'Tab')
     assert(await dialog.evaluate(el=>el.contains(document.activeElement)),id+' focus escaped')
    }
    await leave(p,opened)
   }
  }finally{await p.close()}
 })
}
test('Nested key management, select and sheet each consume one dismissal',async()=>{
 const p=await open('/security')
 try{
  await p.locator('#sec-ssh-lock summary').click()
  const outer=await enter(p,'#btn-keys-modal','#sec-ssh-trust')
  const key=await enter(p,'#sec-ssh-trust .sec-h button:has(use[href="#ri-add-line"])','#keygen-modal')
  const type=key.dialog.locator('.choice-field button[aria-expanded]').first()
  await type.click()
  await p.locator('[role=listbox]').first().waitFor()
  await p.keyboard.press('Escape')
  await p.locator('[role=listbox]').first().waitFor({state:'hidden'})
  assert(await key.dialog.isVisible()&&await outer.dialog.isVisible())
  assert(await key.dialog.locator('#keygen-close canvas').count()>0)
  await leave(p,key)
  assert(await outer.dialog.isVisible())
  await leave(p,outer,'Control+.')
 }finally{await p.close()}
})
test('Escape still targets the top sheet when a rerender sent focus to body',async()=>{
 const p=await open()
 try{
  const opened=await enter(p,'button:has(use[href="#ri-shut-down-line"])','#shutdown-settings-modal')
  await p.evaluate(()=>document.activeElement.blur())
  assert(await p.evaluate(()=>document.activeElement===document.body))
  await leave(p,opened)
 }finally{await p.close()}
})

for(const mode of ['light','dark']){
 test('Composited dropdown covers the row tools beneath it · '+mode,async()=>{
  const p=await open('/',1440,mode)
  try{
   const opened=await enter(p,'button:has(use[href="#ri-apps-line"])','#widget-manager-modal')
   const trigger=opened.dialog.locator('.choice-field button[aria-expanded]').first()
   const behind=await capture(p,opened.dialog.locator('#dw-manager-list'))
   await trigger.focus()
   await p.keyboard.press('Enter')
   const menu=p.locator('[data-glass-popup][data-open]')
   await menu.waitFor()
   await p.waitForTimeout(860)
   const canvas=menu.locator('> canvas').first()
   assert(await canvas.evaluate(el=>el.width>80&&el.height>80&&getComputedStyle(el).clipPath!=='inset(50%)'))
   const front=await capture(p,menu)
   const ink=rgb=>mode==='light'?Math.max(...rgb)<136:Math.min(...rgb)>154
   let icons=0,leaks=0
   // The right third has no foreground text. Count actual dark (or light)
   // strokes of the row buttons in that area before and after opening.
   for(let y=16;y<front.height-16;y++)for(let x=~~(front.width*.66);x<front.width-15;x++){
    const bx=x+front.left-behind.left,by=y+front.top-behind.top
    if(bx>=0&&by>=0&&bx<behind.width&&by<behind.height&&ink(behind.rgb(bx,by))){
     icons++
     if(ink(front.rgb(x,y)))leaks++
    }
   }
   assert(icons>30&&leaks<icons*.12,JSON.stringify({mode,icons,leaks}))
   await p.keyboard.press('Escape')
   await menu.waitFor({state:'hidden'})
   assert(await opened.dialog.isVisible())
   await leave(p,opened)
  }finally{await p.close()}
 })
 test('Log toolbar is a single row, uses the current surface and has a visible Close action · '+mode,async()=>{
  const p=await open('/terminal',1440,mode)
  try{
   const logs=p.locator('.page-terminal button:has-text("系统日志")')
   const clear=p.locator('#terminal-clear')
   const l=await logs.boundingBox(),r=await clear.boundingBox()
   assert(l.x+l.width+7<r.x)
   const opened=await enter(p,'.page-terminal button:has-text("系统日志")','#terminal-logs-modal')
   const tools=opened.dialog.locator('.terminal-logs-filters')
   const boxes=await tools.locator(':scope > :visible').evaluateAll(children=>children.filter(e=>e.offsetHeight>1).map(el=>{
    const b=el.getBoundingClientRect()
    return [b.y+b.height/2,b.height]
   }))
   assert.equal(boxes.length,4)
   assert(boxes.every(([y])=>Math.abs(y-boxes[0][0])<=1))
   assert(boxes.slice(0,3).every(([,h])=>Math.abs(h-40)<=1))
   const trigger=tools.locator('[aria-expanded]').first()
   const img=await capture(p,trigger)
   const color=img.rgb(img.width-34,10)
   assert(mode==='dark'?Math.max(...color)<140:Math.min(...color)>182,JSON.stringify(color))
   await primary(p,opened.dialog.locator('#terminal-logs-close'))
   await leave(p,opened)
  }finally{await p.close()}
 })
}
for(const width of [320,390,1280]){
 test('Centered confirmation keeps the entire notification below its message and actions '+width,async()=>{
  const p=await open('/',width,width===390?'dark':'light')
  try{
   await p.locator('.page-system button[aria-label].dg').first().click()
   const dialog=p.locator('.confirm-sheet')
   await dialog.waitFor()
   await p.evaluate(()=>showToast('Unrelated notice','success',9000))
   const notice=p.locator('[data-glass-toast]:has(#toast.show)')
   await notice.waitFor()
   await p.waitForTimeout(800)
   const a=await notice.boundingBox(),d=await dialog.boundingBox()
   assert(a.y>=d.y+d.height+10&&a.y+a.height<=p.viewportSize().height,JSON.stringify({a,d}))
   await p.keyboard.press('Escape')
   await dialog.waitFor({state:'detached'})
   assert(await notice.isVisible())
  }finally{await p.close()}
 })
}
function openWithConfigFailure(width,mode){
 return open('/automation',width,mode,undefined,page=>page.route('**/api/v1/automation/config/status',
  r=>r.fulfill({status:501,json:{code:'NOT_SUPPORTED',message:'Configuration status unavailable'}})))
}
test('Inline configuration failure keeps the details without obscuring the editor footer or its choice list',async()=>{
 const p=await openWithConfigFailure(390,'dark')
 try{
  await p.locator('#toast .toast-msg').waitFor()
  const opened=await enter(p,'.auto-bar .primary,#rule-create','#add-rule-modal')
  const note=opened.dialog.locator('.configuration-edit-note')
  await note.waitFor()
  await p.locator('#toast.show').waitFor({state:'hidden'})
  await note.locator('summary').click()
  assert.match(await note.locator('pre').innerText(),/automation.config.status/)
  await note.locator('summary').click()
  await p.evaluate(()=>showToast('Unrelated notice','success',9000))
  const notice=p.locator('[data-glass-toast]:has(#toast.show)')
  await notice.waitFor()
  await p.waitForTimeout(600)
  const sf=opened.dialog.locator('.sf')
  const top=(await sf.boundingBox()).y
  const a=await notice.boundingBox()
  assert(a.y+a.height+5<=top,JSON.stringify({a,top}))
  const field=opened.dialog.locator('button[aria-haspopup=listbox]:visible,button[role=combobox]:visible').first()
  await field.scrollIntoViewIfNeeded()
  await field.focus()
  await p.keyboard.press('Enter')
  const choices=p.locator('[data-glass-popup][data-open]')
  await choices.waitFor()
  await p.waitForTimeout(700)
  const b=await notice.boundingBox(),c=await choices.boundingBox()
  assert(b.y+b.height<=c.y||b.y>=c.y+c.height,JSON.stringify({b,c}))
  await p.keyboard.press('Escape')
  await choices.waitFor({state:'hidden'})
  assert(await opened.dialog.isVisible())
  await leave(p,opened)
 }finally{await p.close()}
})

for(const width of [320,390]){
 test('Narrow settings keep the entire variable, weight, both file actions and certificate choices in reach '+width,async()=>{
  const mode=width===320?'dark':'light'
  const p=await open('/',width,mode)
  try{
   await p.locator('button:has(use[href="#ri-settings-line"])').filter({visible:true}).first().tap()
   const fan=p.locator('#fan-settings-modal')
   const trigger=fan.locator('.fan-bind-row [aria-expanded]').first()
   await trigger.waitFor()
   await fan.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)))
   await p.waitForTimeout(100)
   const pick=await trigger.boundingBox(),weight=await fan.locator('.fan-weight-wrap').first().boundingBox()
   const del=await fan.locator('[data-remove-binding]').first().boundingBox()
   assert(pick.width>=width-76&&weight.y>=pick.y+pick.height,JSON.stringify({pick,weight,width}))
   assert(Math.abs(weight.y-del.y)<3)
   assert(await trigger.evaluate(el=>[...el.querySelectorAll('span')].every(e=>e.scrollWidth<=e.clientWidth+1)))
   const group=await fan.locator('.fan-config-actions').boundingBox()
   for(const id of ['#fan-import-btn','#fan-export-btn']){
    const result=await fan.locator(id).evaluate(el=>{
     const b=el.getBoundingClientRect(),r=document.createRange()
     r.selectNodeContents(el)
     // Measure the icon and caption, excluding the kit's oversized optics canvas.
     r.setStartBefore(el.querySelector('svg'))
     const word=r.getBoundingClientRect()
     const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)
     return {left:b.left,right:b.right,textFits:word.left>=b.left-1&&word.right<=b.right+1,hit:el.disabled||el.contains(hit)}
    })
    assert(result.left>=group.x&&result.right<=group.x+group.width&&result.right<=width&&result.textFits&&result.hit,JSON.stringify({result,group}))
   }
   await trigger.tap()
   const choices=p.locator('[role=listbox]:visible')
   await choices.waitFor()
   await p.waitForTimeout(750)
   const bounds=await choices.boundingBox()
   assert(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.width>=width-94,JSON.stringify(bounds))
   assert(await choices.locator('[role=option]').evaluateAll(options=>options.length>=2&&options.every(e=>{
    const r=document.createRange()
    r.selectNodeContents(e)
    const b=r.getBoundingClientRect()
    return b.height<=e.clientHeight-10&&b.width<=e.clientWidth-10
   })))
   await p.keyboard.press('Escape')
   await choices.waitFor({state:'hidden'})
   assert(await fan.isVisible())
   await p.keyboard.press('Escape')
   await fan.waitFor({state:'hidden'})
   await p.goto(urlFor('/security','en-US'))
   await p.locator('#sec-https summary').tap()
   const tabs=p.locator('#cert-source [role=radio]')
   await tabs.last().scrollIntoViewIfNeeded()
   await p.waitForTimeout(450)
   assert.equal(await tabs.count(),2)
   assert(await tabs.evaluateAll(list=>list.every(e=>{
    const b=e.getBoundingClientRect(),card=e.closest('.grp').getBoundingClientRect()
    return b.left>=card.left&&b.right<=card.right&&b.right<=innerWidth&&e.scrollWidth<=e.clientWidth+1
   })))
   await tabs.nth(1).tap()
   assert.equal(await tabs.nth(1).getAttribute('aria-checked'),'true')
   await tabs.nth(0).tap()
   assert.equal(await tabs.nth(0).getAttribute('aria-checked'),'true')
  }finally{await p.close()}
 })
 test('Log messages use a full line on a phone '+width,async()=>{
  const p=await open('/terminal',width,'dark')
  try{
   const panel=await enter(p,'.page-terminal button:has(use[href="#ri-file-text-line"])','#terminal-logs-modal')
   const messages=panel.dialog.locator('.log-entry .log-message')
   await messages.first().waitFor()
   assert(await messages.evaluateAll(list=>list.length>0&&list.every(e=>e.offsetWidth>=innerWidth-90&&e.scrollWidth<=e.offsetWidth+1)))
   const body=panel.dialog.locator('#modal-log-container')
   await p.evaluate(()=>{ws.ws.logHistory=Array.from({length:40},(_,i)=>({
    timestamp:1790611200000+i*1000,level:i%3+1,tag:'measure-'+i,task:'fixture',
    message:'Local scroll test '+i+'. Fan readings refreshed, data available.'
   }))})
   await panel.dialog.locator('button:has(use[href="#ri-refresh-line"])').click()
   await body.getByText(/Local scroll test 39/).waitFor()
   const scroll=await body.evaluate(e=>{
    const bottom=e.scrollHeight-e.clientHeight,start=e.scrollTop
    e.scrollTop=bottom*.38
    return [e.scrollWidth-e.clientWidth,bottom,start,e.scrollTop]
   })
   assert(scroll[0]===0&&scroll[1]>0&&Math.abs(scroll[1]-scroll[2])<=1&&scroll[3]>0&&scroll[3]<scroll[2],JSON.stringify(scroll))
   assert(await messages.evaluateAll(list=>list.length===40&&list.every(e=>e.offsetWidth>=innerWidth-90&&e.scrollWidth<=e.offsetWidth+1)))
   await leave(p,panel)
  }finally{await p.close()}
 })
}

async function clearOfPanel(p,selector,width){
 const panel=p.locator(selector+' .sheet').first()
 await panel.waitFor()
 const notice=p.locator('[data-glass-toast]:has(#toast.show)')
 await notice.waitFor()
 await p.waitForTimeout(825)
 const b=await panel.boundingBox(),n=await notice.boundingBox()
 const above=n.y+n.height+6<=b.y,below=n.y>=b.y+b.height+6
 assert(n.y>=10&&n.y+n.height<=p.viewportSize().height&&(above||below),JSON.stringify({selector,width,n,b}))
 if(width>=720)assert(below,selector+' should leave the sheet unobstructed from below')
}
async function ring(p,control){
 const frame=await capture(p,control)
 const blue=(x,y)=>{
  const [r,g,b]=frame.rgb(x,y)
  return b>136&&b-r>65&&b-g>17
 }
 const w=frame.width,h=frame.height
 const edges=[0,1,2,3].map(axis=>{
  let hits=0
  const length=axis<2?h:w
  for(let i=Math.floor(length*.28);i<Math.ceil(length*.72);i++){
   if([0,1,2,3,4].some(d=>axis<2?blue(axis===0?d:w-1-d,i):blue(i,axis===2?d:h-1-d)))hits++
  }
  return hits/length
 })
 assert(edges.every(n=>n>.32),JSON.stringify({edges,w,h}))
 assert(!blue(2,2)&&!blue(w-3,h-3),'focus must follow the rounded corners')
}
for(const [width,mode]of [[320,'dark'],[390,'light'],[1440,'light']]){
 test('Short sheets keep notices off their content and deduplicate the original configuration failure '+width,async()=>{
  const p=await openWithConfigFailure(width,mode)
  try{
   await p.locator('#toast .toast-msg').waitFor()
   const hide=async selector=>{
    await p.keyboard.press('Escape')
    await p.locator(selector).waitFor({state:'hidden'})
    await p.waitForTimeout(310)
   }
   await p.locator('#auto-settings').click()
   const note=p.locator('#automation-config-modal .configuration-edit-note')
   await note.waitFor()
   await p.locator('#toast.show').waitFor({state:'hidden'})
   await note.locator('summary').click()
   assert.match(await note.locator('pre').innerText(),/automation.config.status/)
   await note.locator('summary').click()
   await p.evaluate(()=>showToast('A different operation completed','success',60000))
   await clearOfPanel(p,'#automation-config-modal',width)
   await hide('#automation-config-modal')
   await p.locator('#auto-services').click()
   await clearOfPanel(p,'#service-runs-modal',width)
   await hide('#service-runs-modal')
   await p.locator('#auto-sources').click()
   await clearOfPanel(p,'#sources-modal',width)
   await p.locator('#sources-modal [data-source-action=variables]').first().click()
   await clearOfPanel(p,'#source-variables-modal',width)
   await hide('#source-variables-modal')
   await p.locator('#sources-modal .sf button').nth(1).click()
   await clearOfPanel(p,'#user-variables-modal',width)
   await hide('#user-variables-modal')
   await hide('#sources-modal')
  }finally{await p.close()}
 })
 test('Variable search and upload focus have four continuous rounded edges '+width,async()=>{
  const p=await open('/automation',width,mode)
  try{
   await p.locator('#rule-create').click()
   await p.locator('#add-rule-modal').waitFor()
   await p.evaluate(()=>{addConditionRow()})
   await p.evaluate(()=>{openConditionVarSelector(0)})
   const input=p.locator('#var-search input')
   await input.waitFor()
   await p.waitForFunction(()=>document.activeElement?.matches('#var-search input'))
   await p.waitForTimeout(900)
   const host=p.locator('#var-search [data-glass-host]:has(input)').first()
   const state=await input.evaluate(el=>[getComputedStyle(el).boxShadow,getComputedStyle(el).outlineStyle])
   assert.deepEqual(state,['none','none'])
   assert.equal(await host.evaluate(el=>getComputedStyle(el).outlineStyle),'none')
   await p.keyboard.press('Tab')
   await p.keyboard.press('Shift+Tab')
   assert(await input.evaluate(el=>document.activeElement===el))
   await ring(p,host)
   await p.keyboard.press('Escape')
   await p.locator('#variable-select-modal').waitFor({state:'detached'})
   assert(await p.locator('#add-rule-modal').isVisible())
   await p.goto(urlFor('/files',width>=720?'zh-CN':'en-US'))
   const upload=p.locator('.files-write-group button').first()
   await upload.focus()
   await p.keyboard.press('Enter')
   const zone=p.locator('#upload-area')
   await zone.waitFor()
   await zone.focus()
   await p.waitForTimeout(650)
   await ring(p,zone)
   await p.keyboard.press('Escape')
   await p.locator('#upload-modal').waitFor({state:'hidden'})
  }finally{await p.close()}
 })
}

// Deliberate stacking at rest belongs to the kit. Once listed, every message
// must have its own space and the underlying form actions must still work.
test('Three notices, details and fan footer stay usable across landscape and portrait resizes',async()=>{
 const p=await open('/',1280,'dark','en-US')
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 try{
  await p.locator('button:has(use[href="#ri-settings-line"])').filter({visible:true}).first().click()
  const footer=p.locator('#fan-settings-modal .sf')
  await footer.waitFor()
  const hits=()=>footer.locator('button').evaluateAll(list=>list.map(el=>{
   const r=el.getBoundingClientRect()
   return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&
    el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }))
  for(const [width,height,n] of [[1280,720,1],[667,375,3],[390,640,2],[320,568,3],[412,900,1],[1440,930,2]]){
   await p.mouse.move(0,0)
   await p.evaluate(()=>clearAllToasts())
   await p.setViewportSize({width,height})
   await p.waitForTimeout(490)
   await p.evaluate(()=>{
    for(let j=1;j<=3;j++)showFailureToast('Failed to save fan settings because the device rejected the configuration payload on line '.repeat(2)+j,
     'Diagnostic data '.repeat(44)+'END',{id:'fixture-'+j,duration:60000})
   })
   await p.waitForTimeout(780)
   assert.deepEqual(await hits(),[true,true,true,true],width+' collapsed')
   await p.locator('#toast .toast-msg').hover()
   const stack=p.locator('[data-slot=toast-region][data-listed]')
   await stack.waitFor()
   await p.waitForTimeout(820)
   const messages=stack.locator('[data-glass-toast]:has(.device-notice.show)')
   const list=await messages.evaluateAll(items=>items.map(el=>{
    const r=el.getBoundingClientRect()
    return [r.top,r.bottom]
   }).sort((a,b)=>a[0]-b[0]))
   const bottom=(await footer.boundingBox()).y
   assert.equal(list.length,3)
   assert(list.every(([y,end],i)=>y>=0&&end<=bottom&&(!i||y>=list[i-1][1])),JSON.stringify({width,list,bottom}))
   assert.deepEqual(await hits(),[true,true,true,true],width+' expanded')
   const chosen=messages.filter({has:p.locator('.toast-msg',{hasText:new RegExp('line '+n+'$')})})
   await chosen.locator('.toast-more').click()
   const details=chosen.locator('.toast-detail')
   await details.waitFor()
   await p.waitForTimeout(680)
   const b=await chosen.boundingBox()
   assert(b.y>6&&b.y+b.height<=bottom,JSON.stringify({width,b,bottom}))
   const close=chosen.locator(':scope > button[aria-label]')
   assert((await close.boundingBox()).y>=0)
   await details.focus()
   await p.keyboard.press('End')
   await p.waitForFunction(()=>{
    const el=document.activeElement
    return el.matches('.toast-detail')&&el.scrollHeight>el.clientHeight&&el.scrollTop+el.clientHeight>=el.scrollHeight-1
   })
   assert((await details.innerText()).endsWith('END'))
   assert.deepEqual(await hits(),[true,true,true,true],width+' reading details')
   await close.click()
   await chosen.waitFor({state:'detached'})
   assert.equal(await p.locator('.device-notice.show').count(),2)
  }
  assert.deepEqual(errors,[])
 }finally{await p.close()}
})

test('A blocked first paint cannot consume the three-second warning',async()=>{
 const p=await open()
 try{
  await p.evaluate(()=>clearAllToasts())
  const sample=await p.evaluate(()=>new Promise(resolve=>{
   const message=t('fan.modeAppliedNotSaved')
   const issued=performance.now()
   let first=null,readable=0,exact=false
   function frame(){
    const now=performance.now(),text=document.querySelector('#toast.toast-warning.show')
    if(text){
     const box=text.getBoundingClientRect()
     let alpha=1
     for(let el=text;el;el=el.parentElement)alpha*=Number(getComputedStyle(el).opacity)
     if(box.width>0&&box.height>0&&box.bottom>0&&box.y<innerHeight&&alpha>0){
      first??=now
      if(alpha>=.95){readable++;exact=text.textContent===message}
     }
    }
    if((!text&&first!==null)||now-issued>12000)
     return resolve({first,readable,exact,duration:first===null?0:now-first})
    requestAnimationFrame(frame)
   }
   showToast(message,'warning',3000)
   // Reproduce a single long mount task. The real browser cannot paint
   // during this interval. Neither its clock nor the SDK is mocked.
   const start=performance.now()
   while(performance.now()-start<3350){}
   requestAnimationFrame(frame)
  }))
  assert(sample.readable>1&&sample.exact&&sample.duration>=2990&&sample.duration<6000,JSON.stringify(sample))
  assert.equal(await p.locator('#toast.toast-warning.show').count(),0)
 }finally{await p.close()}
})

for(const width of [568,600]){
 test('Short landscape sheets leave usable body space and a reachable keyboard footer '+width,async()=>{
  const p=await open('/',width,'dark','en-US')
  const check=async({dialog},count)=>{
   const state=await dialog.locator('.sheet:visible').first().evaluate(sheet=>{
    const area=sheet.querySelector('.sb').getBoundingClientRect()
    const bar=sheet.querySelector('.sf').getBoundingClientRect()
    const controls=[...sheet.querySelectorAll('.sf button')].filter(e=>e.offsetWidth)
    const hits=controls.map(e=>{
     const b=e.getBoundingClientRect()
     return b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&
      e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    })
    return {id:sheet.parentElement.id,body:area.height,gap:bar.top-area.bottom,hits}
   })
   assert(state.body>=128&&state.gap>=0&&state.hits.length===count&&state.hits.every(Boolean),JSON.stringify(state))
   await p.keyboard.press('Tab')
   assert(await dialog.evaluate(e=>e.contains(document.activeElement)))
  }
  try{
   await p.setViewportSize({width,height:320})
   for(const [trigger,id,count] of [
    ['button:has(use[href="#ri-shut-down-line"])','#shutdown-settings-modal',2],
    ['button:has(use[href="#ri-settings-line"])','#fan-settings-modal',4],
    ['button:has(use[href="#ri-apps-line"])','#widget-manager-modal',1]
   ]){
    const parent=await enter(p,trigger,id)
    await check(parent,count)
    if(id==='#widget-manager-modal'){
     const child=await enter(p,'#dw-manager-list button:has(use[href="#ri-edit-line"])','#widget-edit-modal')
     await check(child,2)
     await leave(p,child)
     assert(await parent.dialog.isVisible())
    }
    await leave(p,parent)
   }
   await p.goto(urlFor('/terminal','en-US'))
   const logs=await enter(p,'.terminal-tools button:has(use[href="#ri-file-text-line"])','#terminal-logs-modal')
   await check(logs,3)
   await leave(p,logs)
  }finally{await p.close()}
 })
}
