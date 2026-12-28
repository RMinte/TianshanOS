const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
if(process.env.TS_NAMES_WEB){
 assert(path.isAbsolute(process.env.TS_NAMES_WEB));
 require('./harness.cjs').root=process.env.TS_NAMES_WEB;
}
const kit=require('./pagekit.cjs');
const {fixture}=require('./configuration-fixture.cjs');
kit.install();
function device(){const d=fixture();return call=>{
 if(call.endpoint==='ui/widgets/get')return {code:0,data:{widgets:[],refresh_interval:5000,source:'default'}};
 if(call.endpoint==='device/usb/status')return {code:0,data:{configured:true,target:'lpmu'}};
 if(call.endpoint==='device/status')return {code:0,data:{state:'on'}};
 if(call.endpoint==='device/ping')return {code:0,data:{reachable:true}};
 if(call.endpoint==='network/lpmu_access/status')return {code:0,data:{stage:'idle',running:false,run_id:0}};
 if(call.endpoint==='automation/actions/execute')return {code:0,data:{output:'AGX reset complete\nuser LPMU <script>literal</script>'}};
 return d.respond(call);
};}
async function login(page){await page.evaluate(async()=>{api.token='fixture';api.username='root';api.level='root';updateAuthUI();router.appReady=true;await router.navigate();});}
async function overflow(page,selector){return page.locator(selector).evaluateAll(nodes=>nodes.flatMap(el=>{
 const box=el.getBoundingClientRect(),card=el.closest('.card,.sheet')?.getBoundingClientRect(),grp=el.closest('[role=toolbar].pw-group')?.getBoundingClientRect();const errors=[];
 if(card&&(box.left<card.left-1||box.right>card.right+1))errors.push(el.id+' outside card');
 if(grp&&(box.left<grp.left-1||box.right>grp.right+1))errors.push(el.id+' clipped by btn-group');
 const range=document.createRange();const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;while((node=walker.nextNode())){range.selectNodeContents(node);
 for(const r of range.getClientRects())if(r.left<box.left-1||r.right>box.right+1||r.bottom>box.bottom+1)errors.push(el.id+' clipped text');}
 return errors;
}));}
async function verifyPowerReveal(page,selector,nameRe,statusRe){
 const btn=page.locator(selector);
 assert.match((await btn.getAttribute('aria-label'))||'',nameRe);
 const collapsed=await btn.evaluate(el=>{
  const box=el.getBoundingClientRect(),card=el.closest('.card')?.getBoundingClientRect(),head=el.closest('.card-h')?.getBoundingClientRect(),lbl=el.querySelector('span[aria-hidden]:has(.pw-txt)')?.getBoundingClientRect();
  return {inGroup:!!el.closest('[role=toolbar].pw-group'),outside:!!(card&&(box.left<card.left-1||box.right>card.right+1)),lblWidth:lbl?lbl.width:-1,relY:card?box.top-card.top:0,headH:head?head.height:0};
 });
 assert.equal(collapsed.inGroup,true);assert.equal(collapsed.outside,false);assert(collapsed.lblWidth>=0&&collapsed.lblWidth<2);
 await btn.hover();
 await page.waitForFunction(sel=>{
  const el=document.querySelector(sel),lbl=el?.querySelector('span[aria-hidden]:has(.pw-txt)'),inner=lbl?.firstElementChild;
  return lbl&&inner&&parseFloat(getComputedStyle(lbl).opacity)>0.95&&lbl.getBoundingClientRect().width>=inner.scrollWidth-1&&lbl.getBoundingClientRect().width>20;
 },selector);
 const text=await btn.innerText();
 assert.match(text,nameRe);assert.match(text,statusRe);
 const expanded=await btn.evaluate(el=>{
  const box=el.getBoundingClientRect(),card=el.closest('.card')?.getBoundingClientRect(),head=el.closest('.card-h')?.getBoundingClientRect();
  return {transform:getComputedStyle(el).transform,relY:card?box.top-card.top:0,headH:head?head.height:0};
 });
 assert.equal(expanded.transform,'none');
 assert(Math.abs(expanded.relY-collapsed.relY)<=1,'power reveal must not shift vertically on hover');
 assert(Math.abs(expanded.headH-collapsed.headH)<=1,'power reveal must not reflow card header height');
 assert.deepEqual(await overflow(page,selector),[]);
 await page.mouse.move(0,0);
 await page.waitForFunction(sel=>{
  const lbl=document.querySelector(sel)?.querySelector('span[aria-hidden]:has(.pw-txt)');
  return lbl&&lbl.getBoundingClientRect().width<0.5&&parseFloat(getComputedStyle(lbl).opacity)<0.05;
 },selector);
}
for(const language of ['zh-CN','en-US'])for(const width of [375,768,1440])test(`${language} ${width}px: computer controls and network dialog retain complete names`,async()=>{
 const d=await kit.open(language,device(),{viewport:{width,height:1000}});
 try{
  await login(d.page);await d.page.locator('#agx-power-btn').waitFor();
  const heading=d.page.locator('.sys-res-card .t-section').first();
  assert.equal(await heading.innerText(),language==='zh-CN'?'带外管理计算机':'OOB Management Computer');
  assert(await heading.evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.equal(await d.page.evaluate(()=>document.getElementById('agx-power-btn')?.closest('[role=toolbar].pw-group')===document.getElementById('lpmu-power-btn')?.closest('[role=toolbar].pw-group')),true);
  await verifyPowerReveal(d.page,'#agx-power-btn',language==='zh-CN'?/推理计算机/:/Inference Computer/,language==='zh-CN'?/运行中/:/Running/);
  await verifyPowerReveal(d.page,'#lpmu-power-btn',language==='zh-CN'?/应用计算机/:/Application Computer/,language==='zh-CN'?/在线/:/Online/);
  await d.page.evaluate(()=>{lpmuState='detecting';updateLpmuPowerButton(55);});
  await verifyPowerReveal(d.page,'#lpmu-power-btn',language==='zh-CN'?/应用计算机/:/Application Computer/,language==='zh-CN'?/55s/:/55 s/);
  await d.page.evaluate(()=>{lpmuState='online';updateLpmuPowerButton();});
  assert.deepEqual(await overflow(d.page,'#usb-mux-btn'),[]);
  if(width===1440){
   await d.page.locator('#lpmu-power-btn').click();
   await d.page.locator('.confirm-sheet [data-lg-slide]').waitFor();
   assert(await d.page.locator('.confirm-sheet [data-glass-slide=label]').evaluate(el=>el.scrollWidth<=el.clientWidth), 'the complete power button action is visible');
   assert.match(await d.page.locator('.confirm-sheet h2').innerText(),language==='zh-CN'?/应用计算机电源/:/Application Computer power/);
   await d.page.locator('.confirm-sheet button[data-r="0"]').click();
   assert.equal(d.calls.filter(c=>c.endpoint==='device/power').length,0);
  }
  if(process.env.NAME_SCREENSHOTS){fs.mkdirSync(process.env.NAME_SCREENSHOTS,{recursive:true});await d.page.screenshot({path:path.join(process.env.NAME_SCREENSHOTS,`${language}-${width}-system.png`),fullPage:true});}
  await d.page.evaluate(()=>router.navigate('/network'));await d.page.locator('#network-lpmu-access-btn').waitFor();
  assert.deepEqual(await overflow(d.page,'#network-lpmu-access-btn'),[]);
  await d.page.locator('#network-lpmu-access-btn').click();
  assert(!/AGX|LPMU/.test(await d.page.locator('#network-lpmu-password-modal').innerText()));
  assert.equal(await d.page.locator('#network-lpmu-password-modal .access-footer button').count(),2);
  assert.deepEqual(await overflow(d.page,'#network-lpmu-password-modal .access-footer button'),[]);
  if(process.env.NAME_SCREENSHOTS)await d.page.screenshot({path:path.join(process.env.NAME_SCREENSHOTS,`${language}-${width}-password.png`),fullPage:true});
  assert.deepEqual(d.errors,[]);
 }finally{await d.close();}
});
test('language switch uses new names and does not submit an open password dialog',async()=>{
 const d=await kit.open('zh-CN',device());
 try{
  await login(d.page);await d.page.evaluate(()=>selectLanguage('en-US'));
  await d.page.waitForFunction(()=>document.querySelector('#usb-mux-target')?.textContent==='Application Computer');
  await d.page.evaluate(()=>router.navigate('/network'));await d.page.locator('#network-lpmu-access-btn').click();
  await d.page.locator('#network-lpmu-sudo-password').fill('LOCAL_ONLY');
  await d.page.evaluate(()=>selectLanguage('zh-CN'));
  await d.page.waitForFunction(()=>!document.getElementById('network-lpmu-password-modal'));
  await d.page.locator('#network-lpmu-access-btn').click();
  assert.equal(await d.page.locator('#network-lpmu-sudo-password').inputValue(),'');
  assert.match(await d.page.locator('#network-lpmu-password-modal').innerText(),/应用计算机/);
  assert.equal(d.calls.filter(c=>c.endpoint==='network/lpmu_access/start').length,0);assert.deepEqual(d.errors,[]);
 }finally{await d.close();}
});
for(const language of ['zh-CN','en-US'])test(`${language}: user names and command output remain intact behind details`,async()=>{
 await kit.withPage(language,device(),async({page})=>{
  await page.evaluate(async()=>{api.level='root';await loadAutomationPage();actionNames.set('a1','User AGX / LPMU');await testAction('a1');});
  assert.match(await kit.toastText(page),/User AGX \/ LPMU/);
  assert(!(await kit.toastText(page)).includes('AGX reset complete'));
  assert.equal(await page.locator('#toast').getAttribute('role'),'status');
  assert.equal(await page.locator('.toast-detail').isVisible(),false);
  await page.locator('.toast-more').click();
  assert.match(await page.locator('.toast-detail').innerText(),/AGX reset complete\nuser LPMU <script>literal<\/script>/);
  assert.equal(await page.locator('#toast script').count(),0);
  await page.evaluate(()=>{document.getElementById('toast').classList.remove('show');showAddRuleModal();addInlineStep("cli");});
  const quick=page.locator('[data-preset]').filter({hasText:language==='zh-CN'?'推理计算机上电':'Turn on the Inference Computer'});
  await quick.click();assert.equal(await page.locator('[data-step=command]').inputValue(),'device --power on --target agx --agx');
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: admin sees the same product names without root-only navigation`,async()=>{
 const d=await kit.open(language,device());
 try{
  await d.page.evaluate(async()=>{api.token='fixture';api.username='admin';api.level='admin';updateAuthUI();router.appReady=true;await router.navigate();});
  await d.page.locator('#lpmu-power-btn').hover();
  await d.page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('#lpmu-power-btn span[aria-hidden]:has(.pw-txt)')).opacity)>0.95);
  assert.match(await d.page.locator('#lpmu-power-btn').innerText(),language==='zh-CN'?/应用计算机/:/Application Computer/);
  assert.equal(await d.page.locator('a[href="#/automation"]').isVisible(),false);
  assert.equal(await d.page.locator('#toast.toast-error.show').count(),0);
  assert.deepEqual(d.errors,[]);
 }finally{await d.close();}
});

for(const language of ['zh-CN','en-US'])test(`${language}: unavailable log preserves original failure and output tail in details`,async()=>{
 await kit.withPage(language,device(),async({page})=>{
  await page.evaluate(()=>{
   api.lpmuAccessLog=async()=>({code:2,error:'Execution log for this run is no longer available'});
   showNetworkLpmuAccessResult(normalizeNetworkLpmuAccessStatus({run_id:29,stage:'failed',running:false,reason:'access_script_failed',
    last_error:'setup-smart-route failed (exit=1): remote script failed',output_tail:'LPMU diagnostic <literal>\nAGX context'}));
  });
  assert(!/LPMU|AGX|remote script failed/.test(await page.locator('#network-lpmu-result-modal .t-body').innerText()));
  await page.locator('#network-lpmu-result-modal summary').click();
  await page.waitForFunction(()=>document.querySelector('#network-lpmu-result-modal pre').textContent.includes('AGX context'));
  const raw=await page.locator('#network-lpmu-result-modal pre').textContent();
  assert(raw.includes('setup-smart-route failed (exit=1): remote script failed'));
  assert(raw.includes('LPMU diagnostic <literal>\nAGX context'));
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: disconnected USB is explicit and the failure stage stays in details`,async()=>{
 const respond=device();
 await kit.withPage(language,call=>call.endpoint==='device/usb/status'?{code:0,data:{configured:true,target:'disconnected'}}:respond(call),async({page})=>{
  await login(page);
  await page.waitForFunction(expected=>document.querySelector('#usb-mux-target')?.textContent===expected,language==='zh-CN'?'已断开':'Disconnected');
  await page.evaluate(()=>{
   api.lpmuAccessLog=async()=>({code:2,error:'Execution log for this run is no longer available'});
   showNetworkLpmuAccessResult(normalizeNetworkLpmuAccessStatus({run_id:39,stage:'failed',running:false,reason:'access_unpack_failed',failure_stage:'extracting',last_error:'remote extract failed (exit=1): tar command failed'}));
  });
  assert(!/失败阶段|Failed stage/.test(await page.locator('#network-lpmu-result-modal .t-body').innerText()));
  await page.locator('#network-lpmu-result-modal summary').click();
  const phase=language==='zh-CN'?'失败阶段：解包项目':'Failed stage: Extracting the setup files';
  await page.waitForFunction(text=>document.querySelector('#network-lpmu-result-modal pre').textContent.includes(text),phase);
  assert((await page.locator('#network-lpmu-result-modal pre').textContent()).includes(phase));
  assert(!/extracting/.test(await page.locator('#network-lpmu-result-modal pre').textContent()));
 });
});
