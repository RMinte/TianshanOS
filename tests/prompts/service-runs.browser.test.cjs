const {savePreview} = require('./browser-launch.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const kit=require('./pagekit.cjs'),{serviceFixture,OLD,NEW,START}=require('./service-runs-fixture.cjs');
kit.install();
const row=(page,id)=>page.locator(`#service-runs-body [data-run="${id}"]`);
for(const lang of ['zh-CN','en-US'])test(lang+': locked service history is local and read-only',async()=>{
 const d=serviceFixture();
 Object.assign(d.state.runs.get(OLD),{state:'running',confirmed_ms:4200});
 await kit.withPage(lang,call=>{
  const reply=d.respond(call);
  if(call.endpoint==='automation/services/list')reply.data.maintenance_locked=true;
  return reply;
 },async({page})=>{
  await page.evaluate(()=>showServiceRuns());
  for(const op of ['verify','stop']) assert(await row(page,OLD).locator('[data-run-action="'+op+'"]').isDisabled());
  assert.match(await row(page,OLD).innerText(),lang==='zh-CN'?/上次确认/:/Last confirmed/i);
  assert.equal(d.state.controls.length,0);
 });
});
for(const lang of ['zh-CN','en-US'])test(`${lang}: runs survive deleted definitions and same-ID replacement`,async()=>{
 const d=serviceFixture();
 await kit.withPage(lang,d.respond,async({page,calls})=>{
  await page.evaluate(()=>showServiceRuns());
  assert.equal(await page.locator('#service-runs-body [data-run]').count(),2);
  assert.equal(d.state.controls.length,0);
  assert.match(await row(page,OLD).innerText(),/192\.0\.2\.1/);assert.match(await row(page,NEW).innerText(),/192\.0\.2\.2/);
  await row(page,OLD).locator('[data-run-action="verify"]').click();
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='running',OLD);
  assert.equal(d.state.controls.length,1);assert.equal(d.state.controls[0].run_id,OLD);assert.equal(d.state.controls[0].command_id,undefined);
  await row(page,OLD).locator('[data-run-action="stop"]').click();
  await kit.confirmSheet(page);
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='stopped',OLD);
  assert.equal(d.state.runs.get(NEW).state,'unknown');
  assert.equal(d.state.controls.at(-1).run_id,OLD);
  assert.equal(calls.filter(c=>c.endpoint==='ssh/services/start').length,0);
 });
});
test('failed verification reports the original account and leaves the run controllable',async()=>{
 const d=serviceFixture();d.state.failVerify=true;
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>showServiceRuns());await row(page,OLD).locator('[data-run-action="verify"]').click();
  await kit.toastIs(page,'warning');
  assert.match(await kit.toastText(page),/original-user/);
  assert.match(await row(page,OLD).innerText(),/original-user/);
  await page.waitForFunction(id=>document.querySelector(`[data-run="${id}"] [data-run-action="verify"]:enabled:not([aria-disabled=true])`)!=null,OLD);
  assert.match(await row(page,OLD).locator('[data-run-status]').innerText(),/Remote status unknown/i);
 });
});
for(const index of [0,1])test(`${index===0?'ordinary':'ready-pattern'} background command uses managed admission and its run ID`,async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page,calls})=>{
  await page.evaluate(()=>loadCommandsPage());
  await page.waitForFunction(()=>configurationList('commands')?.version);
  await page.evaluate(()=>selectHost('host-one'));
  await page.evaluate(i=>executeCommand(i),index);
  assert.equal(d.state.starts.length,1);assert.equal(d.state.starts[0].command_id,d.commands[index].id);
  assert.equal(d.state.starts[0].active_version,'00000000000000000000000000000001');
  assert.equal(await page.locator('#exec-result').getAttribute('data-service-run'),START);
  assert.equal(calls.filter(c=>c.endpoint==='ssh/exec_stream').length,0);
  // Selecting another host cannot retarget controls/logs for the accepted run.
  await page.evaluate(()=>selectHost('host-two'));
  await page.evaluate(()=>nohupViewLog());
  await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('frozen-target'));
  assert.equal(d.state.logs.at(-1).host,'192.0.2.10');assert.equal(d.state.logs.at(-1).keyid,'original-key');
  assert.match(d.state.logs.at(-1).command,new RegExp(START));
 });
});
for(const action of ['view','tail'])test(`first ${action} log waits for the list requested after admission`,async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page,calls})=>{
  await page.evaluate(async()=>{
   const original=api.call.bind(api);
   window.releaseList=[];
   api.call=async(...args)=>{
    const result=await original(...args);
    if(args[0]==='automation.services.list')await new Promise(resolve=>releaseList.push(resolve));
    return result;
   };
   await loadCommandsPage();
   stopServiceStatusRefresh();
   window.oldList=serviceStatusRead.promise;
  });
  await page.waitForFunction(()=>releaseList.length===1);
  await page.evaluate(()=>{window.started=executeCommand(0);});
  await page.waitForFunction(id=>document.getElementById('exec-result').dataset.serviceRun===id,START);
  assert(await page.evaluate(()=>serviceStatusRead.promise!==oldList));
  await page.waitForFunction(()=>releaseList.length===2);
  await page.locator(`#nohup-${action}-log`).click();
  assert.equal(d.state.logs.length,0);
  await page.evaluate(async()=>{
   selectHost('host-two');
   releaseList[1]();
   await started;
   releaseList[0]();
   await oldList;
  });
  await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('frozen-target'));
  assert(await page.evaluate(id=>serviceRuns.has(id),START));
  const label=await page.evaluate(key=>serviceRunText(key),action==='tail'?'stopFollow':'follow');
  assert.equal(await page.locator('[data-log-follow] [data-follow-label]').innerText(),label);
  assert.equal(calls.filter(c=>c.endpoint==='automation/services/list').length,2);
  assert.deepEqual(d.state.logs.map(log=>log.host),['192.0.2.10']);
  assert.match(d.state.logs[0].command,new RegExp(START));
 });
});
test('foreground commands keep the streaming execution path',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page,calls})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));await page.evaluate(()=>executeCommand(2));
  assert.equal(d.state.starts.length,0);
  const stream=calls.find(c=>c.endpoint==='ssh/exec_stream');assert.equal(stream.params.command,'printf direct');
  assert.equal(stream.params.command_id,'foreground');assert.equal(stream.params.command_instance,'0000000000000011');
 });
});
test('cached refresh preserves open details and keyboard focus, without remote verification',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>showServiceRuns());await row(page,OLD).locator('summary').click();
  await row(page,OLD).locator('[data-run-action="log"]').focus();
  await page.evaluate(()=>refreshServiceStates());
  assert.equal(await row(page,OLD).locator('details').getAttribute('open'),'');
  assert.equal(await row(page,OLD).locator('[data-run-action="log"]').evaluate(el=>el===document.activeElement),true);
  assert.equal(d.state.controls.length,0);
 });
});
test('late cached results cannot overwrite a newer explicit verification',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>showServiceRuns());
  let pending,signal;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/automation/services/list',route=>{pending=route;signal();});
  await page.evaluate(()=>{refreshServiceStates();});await seen;
  await row(page,OLD).locator('[data-run-action="verify"]').click();
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='running',OLD);
  await pending.fulfill({json:{code:0,data:{items:[{...d.state.runs.get(OLD),state:'unknown'}]}}});
  assert.match(await row(page,OLD).locator('[data-run-status]').innerText(),/running/i);
 });
});
test('both languages fit a phone and desktop with separate runs and long original names',async()=>{
 const dir=path.resolve('output/playwright');fs.mkdirSync(dir,{recursive:true});
 for(const lang of ['zh-CN','en-US'])for(const width of [390,1440]){
  const d=serviceFixture();d.state.runs.get(OLD).name='长名称 with quotes “<&>” '.repeat(5);
  const run=await kit.open(lang,d.respond,{viewport:{width,height:900}});
  try{
   await run.page.evaluate(()=>showServiceRuns());
   assert.equal(await run.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.equal(await run.page.locator('#service-runs-modal .sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
   await savePreview(run.page, {path:path.join(dir,`service-runs-${lang}-${width}.png`)});
   assert.deepEqual(run.errors,[]);
  }finally{await run.close();}
 }
});
test('fast streamed output is adopted only after its matching admission',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));
  let pending,signal;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/ssh/exec_stream',route=>{pending=route;signal();});
  await page.evaluate(()=>{window.testStream=executeCommand(2);});await seen;
  await page.evaluate(()=>{
   handleSshExecMessage({type:'ssh_exec_output',session_id:8,data:'FOREIGN_OUTPUT'});
   handleSshExecMessage({type:'ssh_exec_output',session_id:71,data:'CURRENT_OUTPUT'});
   handleSshExecMessage({type:'ssh_exec_done',session_id:71,status:'success',exit_code:0});
  });
  await pending.fulfill({json:{code:0,data:{session_id:71}}});await page.evaluate(()=>window.testStream);
  const text=await page.locator('#exec-result').innerText();assert.match(text,/CURRENT_OUTPUT/);assert.doesNotMatch(text,/FOREIGN_OUTPUT/);
 });
});
test('late foreground acknowledgement cannot replace a newer managed run',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));
  let pending,signal;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/ssh/exec_stream',route=>{pending=route;signal();});
  await page.evaluate(()=>{window.testStream=executeCommand(2);});await seen;await page.evaluate(()=>executeCommand(0));
  const original=await page.locator('#exec-result').innerText();
  await pending.fulfill({json:{code:0,data:{session_id:71}}});await page.evaluate(()=>window.testStream);
  await page.evaluate(()=>handleSshExecMessage({type:'ssh_exec_output',session_id:71,data:'OLD_FOREGROUND'}));
  assert.equal(await page.locator('#exec-result').innerText(),original);assert.equal(await page.locator('#exec-result').getAttribute('data-service-run'),START);
 });
});
test('closing a followed log ends its reads and ignores its late response',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>showServiceRuns());
  let pending,signal,oldReads=0;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/ssh/exec',async route=>{
   if(route.request().postDataJSON().host==='192.0.2.1'){++oldReads;pending=route;signal();}else await route.continue();
  });
  await page.evaluate(id=>{showServiceRunLog(id,true);},OLD);await seen;
  await page.locator('[data-log-close]').click();
  await row(page,NEW).locator('[data-run-action="log"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('frozen-target'));
  await pending.fulfill({json:{code:0,data:{exit_code:0,stdout:'OLD_LOG_RESPONSE'}}});
  await new Promise(resolve=>setTimeout(resolve,2100));
  assert.equal(oldReads,1);assert.doesNotMatch(await page.locator('[data-run-log]').innerText(),/OLD_LOG_RESPONSE/);
 });
});
test('expired or replaced operations never submit a second verification',async()=>{
 for(const mode of ['expired','replaced']){
  const d=serviceFixture();
  await kit.withPage('en-US',call=>{
   if(call.endpoint==='automation/services/status'&&!call.params.verify){
    const run=d.state.runs.get(OLD);run.operation_phase=mode==='expired'?'expired':'succeeded';if(mode==='replaced')++run.operation_id;
    return {code:0,data:{...run,operation_reason:'service_not_started'}};
   }
   return d.respond(call);
  },async({page,calls})=>{
   await page.evaluate(()=>showServiceRuns());await row(page,OLD).locator('[data-run-action="verify"]').click();await kit.toastIs(page,'warning');
   assert.equal(d.state.controls.length,1);
   assert.equal(calls.filter(c=>c.endpoint==='automation/services/status'&&!c.params.verify).length,1);
  });
 }
});
test('a failed new start cannot leave controls bound to the preceding run',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));await page.evaluate(()=>executeCommand(0));
  ++d.configuration.revision;
  await page.evaluate(()=>executeCommand(1));
  assert.equal(await page.locator('#exec-result').getAttribute('data-service-run'),null);
  assert.equal(await page.locator('#nohup-check-process').isDisabled(),true);
  assert.equal(await page.locator('#nohup-stop-process').isDisabled(),true);
  assert.equal(await page.locator('#nohup-view-log').isDisabled(),true);
  assert.equal(d.state.runs.get(START).state,'running');
  await page.evaluate(()=>showServiceRuns());assert.equal(await row(page,START).isVisible(),true);
 });
});
test('clearing a pending display removes its run binding while the independent run remains',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));
  let pending,signal;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/automation/services/status**',route=>{pending=route;signal();});
  await page.evaluate(()=>{window.testManaged=executeCommand(0);});await seen;
  await page.evaluate(()=>clearExecResult());
  const item=d.state.runs.get(START);item.state='running';item.operation_phase='succeeded';
  await pending.fulfill({json:{code:0,data:{...item}}});await page.evaluate(()=>window.testManaged);
  await page.evaluate(()=>refreshServiceStates());
  assert.equal(await page.locator('#exec-result').innerText(),'');
  assert.equal(await page.locator('#exec-result').getAttribute('data-service-run'),null);
  assert.equal(d.state.runs.get(START).state,'running');
 });
});
test('Escape closes the service window without cancelling an unrelated foreground command',async()=>{
 const d=serviceFixture();
 await kit.withPage('en-US',d.respond,async({page,calls})=>{
  await page.evaluate(()=>loadCommandsPage());await page.evaluate(()=>selectHost('host-one'));await page.evaluate(()=>executeCommand(2));
  await page.evaluate(()=>showServiceRuns());await page.keyboard.press('Escape');
  await page.locator('#service-runs-modal').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>currentExecSessionId),71);
  assert.equal(calls.filter(c=>/cancel/.test(c.endpoint)).length,0);
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: a missing command icon is shown as unavailable without changing its configuration`,async()=>{
 const d=serviceFixture();d.commands[0].icon='/sdcard/images/missing.png';
 await kit.withPage(language,d.respond,async({page,calls})=>{
  await page.route('**/api/v1/file/download?*',route=>route.fulfill({status:404,contentType:'application/json',body:'{"code":2,"error":"File not found"}'}));
  await page.evaluate(()=>loadCommandsPage());await page.waitForFunction(()=>configurationList('commands')?.version);
  await page.evaluate(()=>selectHost('host-one'));
  const card=page.locator('.command-card').first();
  await card.locator('[data-command-image-note]:not([hidden])').waitFor();
  assert.match(await card.locator('[data-command-image-note]').innerText(),language==='zh-CN'?/图片.*读取/:/image unavailable/);
  assert.equal(await card.locator('[data-command-image-note]').getAttribute('title'),'/sdcard/images/missing.png');
  assert.equal(d.commands[0].icon,'/sdcard/images/missing.png');
  assert(!calls.some(call=>call.endpoint==='ssh/commands/add'||call.endpoint==='automation/config/backup'));
 });
});

for(const lang of ['zh-CN','en-US'])test(`${lang}: dashboard log shortcut uses the original run without triggering the rule`,async()=>{
 const d=serviceFixture();d.state.runs.delete(NEW);d.state.runs.get(OLD).rule_id=''; // Legacy records have no rule link.
 await kit.withPage(lang,call=>call.endpoint==='automation/rules/list'?{code:0,data:{active_version:'00000000000000000000000000000001',loaded:true,rules:[{id:'model-rule',name:'Model',enabled:true,manual_trigger:true,allow_manual_trigger:true,show_on_dashboard:true,runtime_active:true,ssh_commands:['model']}]}}:d.respond(call),async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  const button=page.locator('#quick-actions-grid [data-quick-action="log"]');
  await button.click();await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('frozen-target'));
  assert.equal(d.state.logs.at(-1).host,'192.0.2.1');assert.equal(d.state.controls.length,0);
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
  assert.equal(calls.filter(c=>c.endpoint==='ssh/services/start').length,0);
 });
});

for(const lang of ['zh-CN','en-US'])test(lang+': locked admin can trigger the saved SSH rule but cannot control an unrelated run',async()=>{
 const d=serviceFixture(), dashboard=dashboardFixture(d);
 Object.assign(d.state.runs.get(OLD),{state:'running',rule_id:'other-rule',can_stop:true});
 Object.assign(d.state.runs.get(NEW),{state:'running',rule_id:'model-rule',can_stop:true});
 d.state.runs.set(START,{...d.state.runs.get(NEW),run_id:START,can_stop:false});
 await kit.withPage(lang,call=>{
  const reply=dashboard(call);
  if(call.endpoint==='automation/services/list')reply.data.maintenance_locked=true;
  if(call.endpoint==='automation/rules/list'){
   const [rule]=reply.data.rules;
   rule.actions=[{template_id:'shared-ssh'}];
   reply.data.rules.push({...rule,id:'blocked',allow_manual_trigger:false},{...rule,id:'disabled',enabled:false});
  }
  if(call.endpoint==='automation/rules/trigger')return {code:0};
  return reply;
 },async({page,calls})=>{
  await page.evaluate(async()=>{
   api.token='fixture';api.username=api.level='admin';
   await loadSystemPage();await refreshQuickActions();await refreshServiceStates();
  });
  const card=page.locator('#quick-action-model-rule'),button=op=>card.locator('[data-quick-action="'+op+'"]');
  assert(await button('start').isEnabled());
  assert(await button('stop').isEnabled());
  assert(await button('log').isDisabled());
  for(const id of ['disabled','blocked']) for(const op of ['start','stop'])
   assert(await page.locator('#quick-action-'+id+' [data-quick-action="'+op+'"]').isDisabled());
  await page.evaluate(()=>showServiceRuns());
  for(const op of ['verify','log'])assert(await row(page,NEW).locator('[data-run-action="'+op+'"]').isDisabled());
  assert(await row(page,START).locator('[data-run-action="stop"]').isDisabled());
  assert(await row(page,NEW).locator('[data-run-action="stop"]').isEnabled());
  await page.click('[data-service-close]');
  await page.locator('#service-runs-modal').waitFor({state:'detached'});
  await button('stop').click();
  await kit.confirmSheet(page);
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='stopped',NEW);
  assert.deepEqual(d.state.controls,[{endpoint:'automation/services/stop',run_id:NEW}]);
  assert.equal(d.state.runs.get(OLD).state,'running');
  await card.locator('.quick-action-name').click();
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
  await button('start').click();
  await page.waitForFunction(()=>!document.getElementById('quick-action-model-rule').classList.contains('triggering'));
  const saved={id:'model-rule',active_version:'00000000000000000000000000000001'};
  assert.deepEqual(calls.filter(c=>c.endpoint==='automation/rules/trigger').map(c=>c.params),[saved]);
  assert(!calls.some(c=>c.endpoint==='automation/actions/list'));
  assert.equal(d.state.starts.length+d.state.logs.length,0);
 });
});

function dashboardFixture(d) {
 return call=>call.endpoint==='automation/rules/list'?{code:0,data:{active_version:'00000000000000000000000000000001',loaded:true,rules:[{id:'model-rule',name:'Qwen model with a long name',enabled:true,manual_trigger:true,allow_manual_trigger:true,show_on_dashboard:true,runtime_active:true,ssh_commands:['model']}]}}:d.respond(call);
}
function withQuickOrder(ids,run){
 const d=serviceFixture();
 const rules=ids.map(id=>({id,name:id,show_on_dashboard:true}));
 let order=[],revision=0;
 return kit.withPage('en-US',call=>{
  if(call.endpoint==='automation/rules/list')return {code:0,data:{loaded:true,rules}};
  if(call.endpoint==='ui/quick_order/get')return {code:0,data:{order,revision}};
  if(call.endpoint==='ui/quick_order/set'){
   order=call.params.order;
   return {code:0,data:{revision:++revision,nvs_saved:true}};
  }
  return d.respond(call);
 },run);
}
test('a tall quick action stays in its new row as the pointer moves inside the slot',()=>
 withQuickOrder(['a','b','c','d'],async({page})=>{
  await page.setViewportSize({width:985,height:960});
  await page.evaluate(async()=>{
   api.token='fixture';api.level='admin';
   await router.navigate();
   renderAutomaticStarts([{id:'a',state:'waiting',retry_after_ms:9200}]);
  });
  const grid=page.locator('#quick-actions-grid');
  await grid.evaluate(g=>g.scrollIntoView({block:'center',behavior:'instant'}));
  await grid.locator('#quick-action-a').hover({position:{x:90,y:32}});
  await page.mouse.down();
  const slot=grid.locator('.drag-active-source');
  await slot.waitFor();
  const target=await grid.locator('#quick-action-d').boundingBox();
  const x=target.x+target.width*.83;
  await page.mouse.move(x,target.y+target.height*.78);
  const moved=await slot.boundingBox();
  assert(moved.y<target.y);
  await page.mouse.move(x,moved.y+17);
  const saved=page.waitForRequest('**/api/v1/ui/quick_order/set');
  await page.mouse.up();
  assert.deepEqual((await saved).postDataJSON().order,['b','c','d','a']);
 }));
test('dashboard saves the last queued drag before reading the order on return',()=>
 withQuickOrder(['a','b','c'],async({page,calls})=>{
  const release=Promise.withResolvers();
  await page.route('**/api/v1/ui/quick_order/set',async route=>{
   await release.promise;
   await route.continue();
  },{times:1});
  await page.evaluate(()=>{api.token='fixture';api.level='admin';location.hash='/';});
  const grid=page.locator('#quick-actions-grid'),cards=grid.locator('.quick-action-card');
  for(let i=0;i<2;i++){
   await cards.nth(2).hover({position:{x:30,y:24}});
   await page.mouse.down();
   await grid.locator('.drag-active-source').waitFor();
   await cards.first().hover({position:{x:30,y:24}});
   await page.mouse.up();
  }
  await page.evaluate(()=>router.navigate('/network'));
  await grid.waitFor({state:'detached'});
  await page.evaluate(()=>router.navigate('/'));
  await grid.waitFor({state:'attached'});
  release.resolve();
  await cards.nth(2).waitFor();
  assert.deepEqual(calls.filter(c=>c.endpoint.startsWith('ui/quick_order/')).map(c=>c.params.order||'get'),
   ['get',['c','a','b'],['b','c','a'],'get']);
  assert.deepEqual(await cards.evaluateAll(els=>els.map(el=>el.dataset.ruleId)),['b','c','a']);
 }));
for(const lang of ['zh-CN','en-US'])test(`${lang}: dashboard has explicit controls and start clicks submit exactly once`,async()=>{
 const d=serviceFixture();const respond=dashboardFixture(d);
 await kit.withPage(lang,respond,async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  const card=page.locator('#quick-action-model-rule');
  assert.deepEqual(await card.locator('[data-quick-action]').allTextContents(),lang==='zh-CN'?['启动','停止','查看日志']:['Start','Stop','View log']);
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:1000});
   assert.equal(await card.evaluate(el=>el.scrollWidth>el.clientWidth),false);
   await card.locator('.quick-action-name').click();
   await card.locator('.service-lamp').click();
   await card.locator('.quick-action-foot').click();
   await card.click({position:{x:10,y:10}});
   for(const button of await card.locator('[data-quick-action]').all())assert.equal(await button.isVisible(),true);
   await savePreview(card, {path:path.resolve('output/playwright',`dashboard-controls-${lang}-${width}.png`)});
  }
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
  const triggered=page.waitForRequest('**/api/v1/automation/rules/trigger');
  await card.locator('[data-quick-action="start"]').click();
  assert.equal((await triggered).headers()['x-ts-dispatch'],'background');
  await page.waitForFunction(()=>!document.getElementById('quick-action-model-rule').classList.contains('triggering'));
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,1);
  assert.equal(calls.find(c=>c.endpoint==='automation/rules/trigger').params.active_version,'00000000000000000000000000000001');
  await card.locator('[data-quick-action="start"]').press('Enter');
  await page.waitForFunction(()=>!document.getElementById('quick-action-model-rule').classList.contains('triggering'));
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,2);
  assert.equal(d.state.controls.length,0);
 });
});
for(const lang of ['zh-CN','en-US'])test(`${lang}: dashboard stop targets the original run and does not start the rule`,async()=>{
 const d=serviceFixture();d.state.runs.get(OLD).rule_id='';d.state.runs.get(NEW).state='stopped';
 await kit.withPage(lang,dashboardFixture(d),async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  const button=page.locator('#quick-action-model-rule [data-quick-action="stop"]');
  await button.click();await kit.confirmSheet(page,false);
  assert.equal(d.state.controls.length,0);
  await button.click();await kit.confirmSheet(page);
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='stopped',OLD);
  assert.equal(d.state.controls.length,1);
  assert.equal(d.state.controls[0].endpoint,'automation/services/stop');
  assert.equal(d.state.controls[0].run_id,OLD);
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
  assert.equal(calls.filter(c=>c.endpoint==='ssh/services/start').length,0);
 });
});
test('dashboard stop asks which run to stop when there are multiple related records',async()=>{
 const d=serviceFixture();d.state.runs.set('unrelated',{...d.state.runs.get(OLD),run_id:'unrelated',command_id:'other',rule_id:'other-rule'});
 await kit.withPage('zh-CN',dashboardFixture(d),async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  await page.locator('#quick-action-model-rule [data-quick-action="stop"]').click();
  await page.locator('#service-runs-body [data-run]').first().waitFor();
  assert.equal(await page.locator('#service-runs-body [data-run]').count(),2);
  assert.equal(d.state.controls.length,0);
  await row(page,NEW).locator('[data-run-action="stop"]').click();await kit.confirmSheet(page);
  await page.waitForFunction(id=>serviceRuns.get(id)?.state==='stopped',NEW);
  assert.equal(d.state.controls.length,1);assert.equal(d.state.controls[0].run_id,NEW);
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
 });
});
test('dashboard stop explains an empty list and refuses to use stale records after a read failure',async()=>{
 const d=serviceFixture();const respond=dashboardFixture(d);let fail=false;
 d.state.runs.clear();
 await kit.withPage('zh-CN',call=>fail&&call.endpoint==='automation/services/list'?{code:4,error:'ssh_connection_failed'}:respond(call),async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  const button=page.locator('#quick-action-model-rule [data-quick-action="stop"]');
  await button.click();await kit.toastIs(page,'info');assert.match(await kit.toastText(page),/没有需要停止的任务/);
  await page.evaluate(()=>serviceRuns.set('stale',{run_id:'stale',command_id:'model',state:'unknown'}));fail=true;
  await button.click();await kit.toastIs(page,'warning');assert.match(await kit.toastText(page),/暂时无法读取运行记录/);
  assert.equal(await page.locator('.confirm-sheet').count(),0);
  assert.equal(d.state.controls.length,0);
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
 });
});
test('retained records are labelled as records, and an absent remote log has a clear explanation',async()=>{
 const d=serviceFixture();
 await kit.withPage('zh-CN',call=>call.endpoint==='ssh/exec'?{code:0,data:{exit_code:44,stdout:''}}:d.respond(call),async({page,calls})=>{
  await page.evaluate(()=>showServiceRuns());
  assert.match(await page.locator('#service-runs-modal').innerText(),/运行记录/);
  assert.match(await page.locator('#service-runs-modal').innerText(),/不代表它们仍在运行/);
  await row(page,OLD).locator('[data-run-action="log"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('已没有这次运行的日志'));
  assert.equal(await page.locator('[data-run-log-error]').innerText(),'');
  assert.equal(calls.filter(c=>c.endpoint==='ssh/services/start').length,0);
 });
});

for(const lang of ['zh-CN','en-US'])test(`${lang}: automatic retry status stays on the card without resubmitting a start`,async()=>{
 const d=serviceFixture();const respond=dashboardFixture(d);
 await kit.withPage(lang,respond,async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();});
  await page.waitForFunction(()=>!automaticStartPoll || document.querySelector('[data-rule-start-status]'));
  const note=page.locator('#quick-action-model-rule [data-rule-start-status]');
  await page.evaluate(()=>renderAutomaticStarts([{id:'model-rule',state:'waiting',reason:'service_outcome_unknown',retry_after_ms:30000}]));
  assert.match(await note.innerText(),lang==='zh-CN'?/30 秒后再检查，确认前不会重复启动/:/Checking again in 30 s before starting another instance/);
  await page.evaluate(()=>renderAutomaticStarts([{id:'model-rule',state:'failed',reason:'ssh_auth_failed'}]));
  assert.match(await note.innerText(),lang==='zh-CN'?/自动启动已停止/:/Automatic startup stopped/);
  assert.doesNotMatch(await note.innerText(),/ssh_auth_failed|failure\.reasons/);
  await page.evaluate(()=>renderAutomaticStarts([{id:'model-rule',state:'failed',reason:'automatic_start_timeout'}]));
  assert.match(await note.innerText(),lang==='zh-CN'?/已等待 6 分钟/:/Could not start within 6 minutes/);
  assert.equal(await page.locator('#toast.show').count(),0);
  assert.equal(calls.filter(c=>['automation/rules/trigger','ssh/services/start'].includes(c.endpoint)).length,0);
  await page.setViewportSize({width:390,height:1000});
  assert.equal(await page.locator('#quick-action-model-rule').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  await savePreview(page.locator('#quick-action-model-rule'), {path:path.resolve('output/playwright',`automatic-start-timeout-${lang}.png`)});
 });
});

test('command tags fit beside a long service status or the controls wrap as a group',async()=>{
 const d=serviceFixture();
 d.state.runs.set(NEW,{run_id:NEW,command_id:'managed',current:true,state:'timeout'});
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(()=>loadCommandsPage());
  const card=page.locator('.command-card:has(.service-lamp[data-state="timeout"])');
  await card.waitFor();
  for(const width of [601,390,1280]){
   await page.setViewportSize({width,height:800});
   assert(await card.evaluate(row=>{
    const tags=row.querySelector('.command-tags').getBoundingClientRect();
    const tools=row.querySelector('.command-tools').getBoundingClientRect();
    return tags.right<=tools.left || tags.bottom<=tools.top;
   }),'tags overlap the controls at '+width);
  }
 });
});

for(const lang of ['zh-CN','en-US'])test(`${lang}: dashboard and command list share live readiness lamps without SSH polling`,async()=>{
 const d=serviceFixture();d.state.runs.clear();
 const current={run_id:NEW,command_id:'managed',name:'Ready-pattern background',rule_id:'model-rule',host_id:'host-one',host:'192.0.2.10',port:22,username:'original-user',keyid:'original-key',current:true,state:'ready',operation_phase:'succeeded',operation_kind:'start',operation_id:1};
 d.state.runs.set(NEW,current);
 d.state.runs.set(OLD,{...current,run_id:OLD,current:false,host:'192.0.2.2',state:'ready'});
 d.state.runs.set('failed-request',{...current,run_id:'failed-request',current:false,state:'stopped',operation_phase:'failed'});
 const respond=call=>call.endpoint==='automation/rules/list'?{code:0,data:{active_version:'00000000000000000000000000000001',loaded:true,rules:[{id:'model-rule',name:'Qwen3.8-27B-NVFP4 long model name — AGX service',enabled:true,manual_trigger:true,allow_manual_trigger:true,show_on_dashboard:true,runtime_active:true,ssh_commands:['managed']}]}}:d.respond(call);
 await kit.withPage(lang,respond,async({page,calls})=>{
  await page.evaluate(async()=>{await loadSystemPage();await refreshQuickActions();await refreshServiceStates();});
  const lamp=page.locator('#quick-action-model-rule [data-service-commands]');
  assert.equal(await lamp.getAttribute('data-state'),'ready');assert.equal(await lamp.innerText(),lang==='zh-CN'?'已就绪':'Ready');
  assert.equal(await lamp.evaluate(el=>getComputedStyle(el,'::before').backgroundColor),'rgb(52, 199, 89)');
  const statusPosition=async(element,heading,name)=>{
   const bounds=await element.evaluate((e,args)=>{const row=e.closest(args.heading),n=row.querySelector(args.name),r=row.getBoundingClientRect(),s=e.getBoundingClientRect(),t=n.getBoundingClientRect();return {right:Math.abs(r.right-s.right),gap:s.left-t.right,center:Math.abs(s.y+s.height/2-t.y-t.height/2)};},{heading,name});
   assert(bounds.right<1&&bounds.gap>=11&&bounds.center<1,'status has its own top-right position without overlapping the name');
  };
  await statusPosition(lamp,'.quick-action-head','.quick-action-name');
  for(const state of ['checking','running','unknown','failed','timeout','stopped','ready']){
   current.state=state;await page.evaluate(()=>refreshServiceStates());
   assert.equal(await lamp.getAttribute('data-state'),state);
   await statusPosition(lamp,'.quick-action-head','.quick-action-name');
   assert.equal(await lamp.evaluate(el=>el.classList.contains('ok')),state==='ready');
  }
  await savePreview(page.locator('#quick-action-model-rule'), {path:path.resolve('output/playwright',`status-top-right-home-desktop-${lang}.png`)});
  await page.setViewportSize({width:390,height:1000});
  await statusPosition(lamp,'.quick-action-head','.quick-action-name');
  assert.equal(await page.locator('#quick-action-model-rule').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  await savePreview(page.locator('#quick-action-model-rule'), {path:path.resolve('output/playwright',`service-ready-home-${lang}.png`)});
  await page.evaluate(async()=>{await loadCommandsPage();selectHost('host-one');await refreshServiceStates();});
  const commandLamp=page.locator('#commands-list [data-service-commands]');
  assert.equal(await commandLamp.getAttribute('data-state'),'ready');
  const cmdBounds=await commandLamp.evaluate(e=>{
   const row=e.closest('.command-header'),n=row.querySelector('.cmd-name'),act=row.querySelector('.act');
   const r=row.getBoundingClientRect(),s=e.getBoundingClientRect(),t=n.getBoundingClientRect(),a=act.getBoundingClientRect();
   const sameRow=Math.abs(s.y+s.height/2-(t.y+t.height/2))<2;
   return {within:s.right<=r.right+1&&s.right<=a.left+1,sameRow,gap:s.left-t.right,below:s.top>=t.bottom-1};
  });
  assert(cmdBounds.within&&(cmdBounds.sameRow?cmdBounds.gap>=8:cmdBounds.below),'command status lamp aligns cleanly in header beside actions without overlapping the name');
  await savePreview(commandLamp.locator('xpath=ancestor::*[contains(@class,"command-card")][1]'), {path:path.resolve('output/playwright',`status-top-right-command-${lang}.png`)});
  current.state='stopped';await page.evaluate(()=>refreshServiceStates());
  assert.equal(await commandLamp.getAttribute('data-state'),'stopped');assert.equal(await commandLamp.evaluate(el=>el.classList.contains('ok')),false);
  assert.equal(d.state.controls.length,0);assert.equal(d.state.starts.length,0);assert.equal(d.state.logs.length,0);
  assert.equal(calls.filter(c=>c.endpoint==='automation/rules/trigger').length,0);
 });
});

async function withDashboardStatus(check){
 const d=serviceFixture(),run=d.state.runs.get(NEW);
 Object.assign(run,{current:true,state:'checking',generation:8,confirmed_ms:500});
 await kit.withPage('en-US',dashboardFixture(d),async({page})=>{
  await page.evaluate(async()=>{
   api.token='fixture';api.username=api.level='admin';
   router.beginNavigation();
   window.reconnect=()=>{ws.ws=new WebSocket('ws://fixture');ws.ws.readyState=WebSocket.OPEN;};
   reconnect();
   await loadSystemPage();await refreshQuickActions();await refreshServiceStates();
   stopServiceStatusRefresh();
   const original=api.call.bind(api);
   window.reads=0;
   api.call=async(...args)=>{
    if(args[0]!=='automation.services.list')return original(...args);
    ++reads;
    const result=await original(...args);
    if(reads<=window.burst){notify();notify();}
    if(window.hold || reads===window.pauseAt)await new Promise(resolve=>window.releaseRead=resolve);
    return result;
   };
   window.notify=(type='data',success=true)=>handleEvent({type,success,topic:'automation.services.changed',data:{state:'failed'}});
  });
  const lamp=page.locator('#quick-action-model-rule [data-service-commands]');
  const hold=async()=>{
   await page.evaluate(()=>{window.hold=true;window.releaseRead=null;notify();});
   await page.waitForFunction(()=>!!window.releaseRead);
   await page.evaluate(()=>window.hold=false);
  };
  assert.equal(await lamp.getAttribute('data-state'),'checking');
  await check({run,page,lamp,hold,d});
  assert.equal(d.state.controls.length,0);
 });
}
test('dashboard coalesces overlapping notifications and recovers missed updates',()=>withDashboardStatus(async({run,page,lamp,hold})=>{
 await page.evaluate(()=>advanceServiceState('retired'))
 await hold();run.state='ready';
 await page.evaluate(async()=>{notify();notify();releaseRead();await serviceStatusRead.promise;await serviceStatusRead?.promise;});
 assert.equal(await page.evaluate(()=>reads),2);
 assert.equal(await page.evaluate(()=>serviceStateVersions.has('retired')),false);
 assert.equal(await lamp.getAttribute('data-state'),'ready');
 run.state='timeout';
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});notify();});
 assert.equal(await page.evaluate(()=>reads),2);
 await page.evaluate(async()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));await serviceStatusRead.promise;});
 assert.equal(await lamp.getAttribute('data-state'),'timeout');
 run.state='stopped';
 await page.evaluate(async()=>{notify('subscribed');await serviceStatusRead.promise;});
 assert.equal(await lamp.getAttribute('data-state'),'stopped');
 await page.clock.install();
 run.state='ready';
 await page.evaluate(()=>startServiceStatusRefresh());
 const tick=async ms=>{await page.clock.fastForward(ms);await page.evaluate(()=>serviceStatusRead?.promise);};
 await tick(3001);assert.equal(await lamp.getAttribute('data-state'),'stopped');
 await tick(12020);assert.equal(await lamp.getAttribute('data-state'),'ready');
 await page.evaluate(()=>{notify('unsubscribed');notify('subscribed',false);});
 run.state='checking';await tick(3001);assert.equal(await lamp.getAttribute('data-state'),'checking');
 await page.evaluate(async()=>{notify('subscribed');await serviceStatusRead.promise;});
 run.state='ready';await tick(3001);assert.equal(await lamp.getAttribute('data-state'),'ready');
}));
test('dashboard rejects older results on one socket and releases listeners on navigation',()=>withDashboardStatus(async({run,page,lamp,hold})=>{
 await page.evaluate(()=>notify('subscribed',false));
 assert.equal(await page.evaluate(()=>reads),0);
 for(const [generation,confirmed_ms] of [[7,501],[8,499]]){
  Object.assign(run,{generation,confirmed_ms,state:'ready'});
  await page.evaluate(async()=>{notify();await serviceStatusRead.promise;});
  assert.equal(await lamp.getAttribute('data-state'),'checking');
 }
 for(const [generation,operation_id,operation_phase,confirmed_ms,accepted] of [
  [8,3,'executing',20,true],[8,3,'queued',999,false],[8,3,'succeeded',10,true],
  [8,3,'executing',999,false],[8,4,'queued',1,true],[8,3,'failed',999,false],[9,1,'queued',0,true]
 ]){
  Object.assign(run,{generation,operation_id,operation_phase,confirmed_ms});
  const phase=await page.evaluate(async id=>{notify();await serviceStatusRead.promise;return serviceRuns.get(id).operation_phase;},NEW);
  assert.equal(phase===operation_phase,accepted);
 }
 Object.assign(run,{generation:1,operation_id:1,operation_phase:'failed',confirmed_ms:1,state:'failed'});
 await page.evaluate(async()=>{reconnect();notify('subscribed');await serviceStatusRead.promise;});
 assert.equal(await lamp.getAttribute('data-state'),'failed');
 await hold();
 assert.deepEqual(await page.evaluate(async()=>{
  const before=reads, pending=serviceStatusRead.promise;
  notify();router.navigation.dispose();releaseRead();await pending;
  notify();document.dispatchEvent(new Event('visibilitychange'));
  return [reads-before,subscriptionManager.subscriptions.has('automation.services.changed')];
 }),[0,false]);
}));
test('a burst returns immediately, caps follow-ups at three and reconciles on the next tick',()=>withDashboardStatus(async({run,page,lamp})=>{
 await page.clock.install();
 await page.evaluate(async()=>{notify('subscribed');await serviceStatusRead.promise;startServiceStatusRefresh();});
 run.state='ready';
 assert.deepEqual(await page.evaluate(async()=>{
  window.burst=4;reads=0;
  const ok=await refreshServiceStates(),first=reads;
  while(serviceStatusRead)await serviceStatusRead.promise;
  return [ok,first,reads];
 }),[true,2,4]);
 assert.equal(await lamp.getAttribute('data-state'),'ready');
 await page.clock.fastForward(3001);assert.equal(await page.evaluate(()=>reads),5);
}));
test('quick logs wait for one fresh target even when the follow-up is dirty',()=>withDashboardStatus(async({page,hold,d})=>{
 const next=d.state.runs.get(NEW);d.state.runs.delete(NEW);
 await hold();await page.locator('[data-quick-action="log"]').first().click();
 d.state.runs.clear();d.state.runs.set(NEW,next);
 await page.evaluate(()=>{window.burst=2;window.pauseAt=3;notify();releaseRead();});
 await page.waitForFunction(()=>document.querySelector('[data-run-log]')?.textContent.includes('frozen-target'));
 await page.waitForFunction(()=>reads===3);
 assert.deepEqual(d.state.logs.map(r=>r.host),[next.host]);
 await page.evaluate(async()=>{releaseRead();await serviceStatusRead.promise;});
 assert.equal(await page.locator('#service-runs-modal').count(),0);
}));
for(const mode of ['offline','new generation','busy'])test('service log background dispatch: '+mode,async()=>{
 const d=serviceFixture();d.state.runs.get(OLD).generation=10;
 await kit.withPage('zh-CN',d.respond,async({page})=>{
  await page.evaluate(()=>showServiceRuns());
  await page.clock.install();
  let pending,signal,reads=0;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/ssh/exec',route=>{reads++;pending=route;signal();});
  await page.evaluate(id=>{void showServiceRunLog(id,true)},OLD);
  await seen;
  assert.equal(pending.request().headers()['x-ts-dispatch'],'background');
  await page.locator('[data-log-refresh]').click();
  if(mode==='offline')await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  if(mode==='new generation')await page.evaluate(id=>{
   const r=serviceRuns.get(id);
   serviceRuns.set(id,{...r,generation:r.generation+1});
  },OLD);
  await pending.fulfill(mode==='busy'?{status:409,json:{error:'busy'}}:{json:{code:0,data:{exit_code:0,stdout:'STALE_OUTPUT'}}});
  await page.waitForFunction(()=>!document.querySelector('[data-run-log]') || document.querySelector('[data-run-log-error]')?.textContent.trim());
  await page.clock.fastForward(2200);
  assert.equal(reads,1);
  assert.doesNotMatch(await page.locator('body').innerText(),/STALE_OUTPUT/);
  if(mode==='new generation')assert.equal(await page.locator('[data-run-log]').count(),0);
  else assert((await page.locator('[data-run-log-error]').innerText()).trim());
 });
});
