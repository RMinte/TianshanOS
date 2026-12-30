const {test}=require('node:test')
const assert=require('node:assert/strict')
const {capture,urlFor,isLocal,newPage}=require('./glass-fixture.cjs')

// Check the field, password visibility and clear actions separately.
// Probe the edges too: a small SVG can be clickable while its button isn't.
async function target(button,side){
 const state=await button.evaluate(el=>{
  const b=el.getBoundingClientRect(),css=getComputedStyle(el)
  const x=b.left+b.width/2,y=b.top+b.height/2
  return {size:[b.width,b.height].map(Math.round),keyboard:el.matches(':focus-visible'),
   outline:css.outlineStyle,radius:css.borderRadius,hit:[[x,y],[x,b.top+4],[b.right-4,y],[x,b.bottom-4],[b.left+4,y]]
    .every(([a,b])=>el.contains(document.elementFromPoint(a,b)))}
 })
 assert.deepEqual(state.size,[side,side])
 assert(state.hit&&state.keyboard,JSON.stringify(state))
 assert.equal(state.outline,'solid')
 assert(state.radius==='50%'||parseFloat(state.radius)>=side/2,state.radius)
}
async function eyeInk(page,button){
 const {width:w,height:h,rgb}=await capture(page,button)
 // Use the same accent threshold as glass-panels. Dark glass also reflects blue.
 const blue=([r,g,b])=>b>136&&b-r>65&&b-g>17
 const edge=(x,y)=>[0,1,2,3].some(d=>blue(rgb(x===0?d:x===w?w-1-d:x,y===0?d:y===h?h-1-d:y)))
 assert(edge(0,h/2)&&edge(w,h/2)&&edge(w/2,0)&&edge(w/2,h),'four sides of the eye focus ring')
 assert(!blue(rgb(2,2))&&!blue(rgb(w-3,h-3)),'round corners on the composited focus ring')
}
async function checkPassword(page,id,drop,shared=false){
 const input=page.locator('#'+id)
 await input.waitFor()
 const group=page.locator('[data-glass-host]:has(> #'+id+')')
 const eye=group.locator('button[aria-pressed]'),clear=group.locator('button[data-glass-drop]')
 const side=id==='password'?34:28
 const icon=shared?18:16
 await input.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
 await input.focus()
 assert.equal(await input.inputValue(),'')
 assert.equal(await clear.getAttribute('tabindex'),'-1')
 await page.keyboard.press('Tab')
 await target(eye,side)
 assert.equal(await eye.getAttribute('aria-controls'),id)
 assert.deepEqual(await eye.locator('svg').evaluate(el=>[el.getBoundingClientRect().width,el.getBoundingClientRect().height].map(Math.round)),[icon,icon])
 await eyeInk(page,eye)
 await page.keyboard.press('Shift+Tab')
 assert(await input.evaluate(el=>el===document.activeElement))
 const value=id==='ap-password-input'?'Example1':'Example'
 await input.fill(value)
 if(id==='ap-password-input')assert(await page.locator('#ap-config-modal button[type=submit]').isEnabled())
 await clear.waitFor({state:'visible'})
 await page.waitForFunction(key=>document.getElementById(key).parentElement.querySelector('[data-glass-drop]').tabIndex===0,id)
 await group.evaluate(async el=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  await Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a.effect?.getComputedTiming().endTime<1000).map(a=>a.finished))
 })
 if(shared){
  await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keyup',{key:'A',modifierCapsLock:true,bubbles:true})))
  const cap=page.locator('.pwf:has(#'+id+') .pw-caps')
  await cap.waitFor()
  const c=await cap.boundingBox(),i=await input.boundingBox()
  assert(c.x+c.width<=i.x&&i.width>0,id+' Caps Lock must not cover text, eye or clear')
 }
 await input.evaluate(el=>el.setSelectionRange(1,5))
 await page.keyboard.press('Tab')
 await target(eye,side)
 const e=await eye.boundingBox(),c=await clear.boundingBox(),i=await input.boundingBox()
 assert(i.width>0&&i.x+i.width<=e.x+.1&&e.x+e.width<c.x,id+' separate text and actions')
 await page.keyboard.press('Enter')
 assert.deepEqual(await input.evaluate(el=>[el.type,el.selectionStart,el.selectionEnd,el===document.activeElement]),['text',1,5,true])
 const x=e.x+4,y=e.y+e.height/2
 if(page.viewportSize().width<720)await page.touchscreen.tap(x,y)
 else await page.mouse.click(x,y)
 assert.equal(await input.getAttribute('type'),'password')
 assert.equal(await input.inputValue(),value)
 assert.equal(await eye.getAttribute('aria-pressed'),'false')
 await page.keyboard.press('Tab')
 await page.keyboard.press('Tab')
 if(id==='password'){
  assert.equal(await page.evaluate(()=>document.activeElement.id),'login-submit')
  await page.keyboard.press('Shift+Tab')
  assert(await eye.evaluate(el=>el===document.activeElement))
  await clear.click()
 }else{
  await target(clear,drop)
  await page.keyboard.press('Shift+Tab')
  assert(await eye.evaluate(el=>el===document.activeElement))
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
 }
 await page.waitForFunction(key=>{
  const el=document.getElementById(key)
  return el.value===''&&document.activeElement===el&&el.parentElement.querySelector('[data-glass-drop]').tabIndex===-1
 },id)
}

for(const [width,height,colorScheme,lang] of [[320,568,'light','en-US'],[390,844,'dark','zh-CN'],[568,320,'dark','en-US'],[1440,900,'light','zh-CN']]){
 test('Password controls retain separate tap and keyboard targets '+width+' '+lang,async t=>{
  const touch=width<720
  const page=await newPage({viewport:{width,height},isMobile:touch,hasTouch:touch,colorScheme,locale:lang})
  page.setDefaultTimeout(6000)
  t.after(()=>page.close())
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
   const r=route.request(),u=new URL(r.url())
   if(!isLocal(u))return route.abort()
   const endpoint=u.pathname.replace('/api/v1/','')
   if(r.method()==='POST'&&/^(auth\/login|security\/lock|ssh\/(deploy|revoke)|network\/(wifi\/connect|wifi\/ap\/config|lpmu_access\/start))$/.test(endpoint))writes.push(endpoint)
   if(endpoint==='security/lock')return route.fulfill({json:{code:0,data:{locked:true,complete:true}}})
   if(endpoint==='ssh/hosts/list')return route.fulfill({json:{code:0,data:{hosts:[{id:'local',host:'192.0.2.1',port:22,username:'root',keyid:'demo'}]}}})
   return route.continue()
  })
  async function visit(route,ready,role='root'){
   await page.goto('about:blank')
   await page.goto(urlFor(route,lang,role))
   await page.locator(ready).waitFor()
   await page.waitForTimeout(550)
  }
  async function inspect(id,size,shared=false){
   const field=page.locator('#'+id)
   await field.waitFor()
   // Capture the ring at rest, after the dialog's scale transition.
   await field.evaluate(async el=>{
    const pane=el.closest('[role=dialog]')
    if(!pane)return
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    await Promise.allSettled(pane.getAnimations().map(a=>a.finished))
   })
   await t.test(id,()=>checkPassword(page,id,size,shared))
  }
  async function dismiss(id){
   await page.keyboard.press('Escape')
   await page.locator('#'+id).waitFor({state:'hidden'})
  }
  await visit('/','#password','guest')
  await inspect('password',48)
  await visit('/','#services-trigger')
  await page.evaluate(()=>showPasswordChangeReminder())
  for(const part of ['old','new','confirm'])await inspect('change-'+part+'-pwd',40,true)
  await page.locator('#password-change-modal .sf button:not(.primary)').click()
  await page.locator('#password-change-modal').waitFor({state:'hidden'})
  await visit('/network','#network-lpmu-access-btn')
  await page.evaluate(()=>showApConfig())
  await page.locator('#ap-ssid-input').fill('Test-AP')
  await inspect('ap-password-input',40)
  await dismiss('ap-password-input')
  await page.evaluate(()=>showApStations())
  const close=page.locator('#ap-stations-section button')
  await close.waitFor()
  await page.waitForTimeout(540)
  await close.focus()
  assert.deepEqual(await close.evaluate(el=>[el.offsetWidth===el.parentElement.clientWidth,el.offsetHeight]),[true,48])
  await close.press('Enter')
  await close.waitFor({state:'hidden'})
  await page.evaluate(()=>showWifiScan())
  await page.locator('#wifi-scan-section .act button').first().click()
  await inspect('wifi-connect-password',40)
  await dismiss('wifi-connect-password')
  await dismiss('wifi-scan-section')
  await page.locator('#network-lpmu-access-btn').click()
  assert.equal(await page.locator('#network-lpmu-sudo-password').getAttribute('placeholder'),null)
  await inspect('network-lpmu-sudo-password',40)
  await dismiss('network-lpmu-sudo-password')
  await visit('/security','#sec-account summary')
  await page.locator('#sec-account summary').click()
  for(const role of ['root','admin'])for(const key of ['new','confirm'])await inspect(role+'-'+key+'-password',40,true)
  await page.locator('#sec-ssh-lock summary').click()
  await page.locator('#sw-admin-lock [role=switch][aria-checked=true]').click()
  await inspect('u-pwd',40)
  await dismiss('u-pwd')
  await page.evaluate(()=>showDeployKeyModal('demo'))
  await inspect('deploy-password',40,true)
  await dismiss('deploy-password')
  await page.evaluate(()=>showRevokeKeyModal('demo'))
  await inspect('revoke-password',40,true)
  await dismiss('revoke-password')
  await page.evaluate(async()=>{await refreshSshHostsList();revokeKeyFromHost(0)})
  await inspect('revoke-host-password',32,true)
  await dismiss('revoke-host-password')
  assert.deepEqual(writes,[])
  assert.deepEqual(errors,[])
 })
}

test('Clear actions track prefilled values, resets, reopened editors and picker results',async t=>{
 const page=await newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'})
 page.setDefaultTimeout(6000)
 t.after(()=>page.close())
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(!isLocal(u))return route.abort()
  const endpoint=u.pathname.slice('/api/v1/'.length)
  if(endpoint==='ssh/hosts/list')return route.fulfill({json:{code:0,data:{hosts:[{id:'local',host:'192.0.2.1',port:22,username:'root',keyid:'demo'}]}}})
  if(endpoint==='ssh/commands/list')return route.fulfill({json:{code:0,data:{commands:[{id:'local-check',host_id:'local',name:'Local display',desc:'Saved example',command:'example',expect_pattern:'OK',fail_pattern:'test',extract_pattern:'value',var_name:'sample',timeout:30}]}}})
  return route.continue()
 })
 async function visit(route,ready){
  await page.goto('about:blank')
  await page.goto(urlFor(route,'en-US'))
  await page.locator(ready).first().waitFor()
  await page.waitForTimeout(650)
 }
 async function check(id,filled,erase=false){
  const input=page.locator('#'+id),drop=page.locator('[data-glass-host]:has(> #'+id+') > button[data-glass-drop]')
  assert.equal(!!await input.inputValue(),filled,id)
  await page.waitForFunction(([id,out])=>{
   const input=document.getElementById(id)
   const d=input.parentElement.querySelector('[data-glass-drop]')
   return out?d.tabIndex===0&&!d.hasAttribute('aria-hidden'):d.tabIndex===-1&&d.getAttribute('aria-hidden')==='true'
  },[id,filled])
  if(!erase)return
  await input.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await page.waitForTimeout(550)
  await drop.tap()
  assert.equal(await input.inputValue(),'',id)
  assert(await input.evaluate(el=>document.activeElement===el),id)
  await check(id,false)
 }
 await visit('/security','#sec-account')
 await page.evaluate(()=>showGenerateKeyModal())
 await check('keygen-id',true,true)
 await page.evaluate(()=>suggestKeyId())
 await check('keygen-id',true)
 await page.fill('#keygen-alias','sample')
 await page.evaluate(()=>hideGenerateKeyModal())
 await page.evaluate(()=>showGenerateKeyModal())
 await check('keygen-alias',false)
 await page.evaluate(()=>hideGenerateKeyModal())
 await page.evaluate(()=>showDeployKeyModal('demo'))
 await check('deploy-user',true,true)
 await page.fill('#deploy-host','192.0.2.1')
 await page.fill('#deploy-password','Example')
 await page.evaluate(()=>hideDeployKeyModal())
 await page.evaluate(()=>showDeployKeyModal('demo'))
 await check('deploy-host',false)
 await check('deploy-password',false)
 await check('deploy-user',true)
 await visit('/files','#file-list')
 await page.locator('#file-list button:has(use[href="#ri-edit-line"])').first().click()
 await check('rename-input',true,true)
 await visit('/automation','.page-automation')
 await page.evaluate(()=>showAddRuleModal({id:'fixture-rule',name:'Fixture rule',conditions:[{variable:'cpu.avg_usage',operator:'gt',value:80}],actions:[{template_id:'fx'}]}))
 await check('rule-name',true,true)
 await check('rule-emoji-input',true)
 await check(await page.locator('#add-rule-modal .cond-value').first().getAttribute('id'),true)
 await page.keyboard.press('Escape')
 await page.locator('#add-rule-modal').waitFor({state:'hidden'})
 await visit('/commands','#commands-list')
 await page.evaluate(()=>{selectHost('local');editCommand(0)})
 const command=['name','desc','expect-pattern','fail-pattern','extract-pattern','var-name']
 for(const name of command)await check('cmd-'+name,true)
 await page.keyboard.press('Escape')
 await page.locator('#command-modal').waitFor({state:'hidden'})
 await page.evaluate(()=>showAddCommandModal())
 for(const name of command)await check('cmd-'+name,false)
 await visit('/ota','#ota-server-input')
 await check('ota-server-input',true,true)
 assert.deepEqual(errors,[])
})
