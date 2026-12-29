const {choose}=require('./choice.cjs');
const {savePreview} = require('./browser-launch.cjs');
const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const kit = require('./pagekit.cjs');
const {fixture, version, named} = require('./configuration-fixture.cjs');
kit.install();
for (const lang of ['zh-CN','en-US']) test(lang+': locked automation displays settings without editing them', async () => {
    const d=fixture();
    await kit.withPage(lang,call=>call.endpoint==='automation/config/status'
        ? {code:0,data:d.status({maintenance_locked:true})} : d.respond(call), async ({page})=>{
        await automation(page);
        await page.locator('#automation-config-summary').getByText(lang==='zh-CN'?'配置只读':'Read-only').waitFor({timeout:4000});
        assert(await page.locator('#rules-list [role=switch]').first().isDisabled());
        assert.doesNotMatch(await page.locator('#sources-list').innerText(),/Select Add|点击.*添加/);
        assert(await page.locator('#rule-create').isDisabled());
        await page.evaluate(()=>showAutomationConfig());
        assert(await page.locator('[data-config-operation=backup]').isDisabled());
        assert(await page.locator('[data-config-operation=check]').isEnabled());
    });
});
for (const language of ['zh-CN','en-US']) test(`${language}: rule tiles and source sheet fit the viewport`, async () => {
    const d = fixture();
    const respond = call => call.endpoint === 'automation/sources/list'
        ? {code:0,data:{...d.status(),sources:[{id:'source-with-a-long-name-for-alignment',label:'Source label',type:'rest',enabled:true,poll_interval_ms:1000}]}}
        : d.respond(call);
    await kit.withPage(language, respond, async ({page}) => {
        for (const width of [320,390,1440]) {
            await page.setViewportSize({width,height:900});
            await automation(page);
            const en = language === 'en-US';
            const rule = page.getByRole('switch',{name:en?'Rule “Rule <one>”':'Rule <one>',exact:true});
            assert.equal(await rule.getAttribute('aria-checked'),'false');
            assert(await page.locator('.sc-play').isDisabled());
            assert.equal(await page.locator('.sc-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),width>1020?3:1);
            await page.click('#auto-sources');
            const source = page.getByRole('switch',{name:en?'Data source “Source label”':'Source label',exact:true});
            assert.equal(await source.getAttribute('aria-checked'),'true');
            if(en)assert.equal(await source.getAttribute('title'),'Disable data source');
            await page.click('#sources-modal .xbtn');
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'table scrolling stays within the page');
        }
    });
});
async function automation(page) {
    await page.evaluate(() => loadAutomationPage());
    await page.waitForFunction(() => configurationList('actions')?.version);
}
for (const lang of ['zh-CN','en-US']) {
    test(`${lang}: SD backup, card choice and preview cancellation`, async () => {
        const d = fixture();
        await kit.withPage(lang, d.respond, async ({page}) => {
            await automation(page);await page.evaluate(() => showAutomationConfig());
            await page.locator('[data-config-operation="backup"]').click();
            await page.waitForFunction(() => automationConfigStatus?.internal_exists);
            assert.equal(d.state.calls.filter(c => c.endpoint === 'automation/config/backup').length, 1);
            const body = await page.locator('#automation-config-body').innerText();
            assert.match(body, /SSH/);assert.match(body, lang === 'zh-CN' ? /密钥.*图片.*字体.*日志/ : /Excludes keys, images, fonts, and logs/);
            await page.evaluate(() => closeModal('automation-config-modal'));
            d.state.source = 'internal';
            await page.evaluate(() => showAutomationConfig());
            assert.equal(d.state.calls.filter(c => c.endpoint === 'automation/config/apply').length, 0);
            await page.locator('[data-config-operation="use_sd"]').click();
            await page.locator('.confirm-sheet').waitFor();
            assert.match(await page.locator('.confirm-sheet').innerText(), /Card rule/);
            assert.equal(await page.locator('.modal:not(.hidden), .confirm-sheet').count(), 1);
            await kit.confirmSheet(page, false);
            assert.equal(d.state.source, 'internal');
            await page.locator('[data-config-operation="save_to_sd"]').click();
            await kit.confirmSheet(page);
            await page.waitForFunction(() => automationConfigStatus?.source === 'sd');
            const write = d.state.calls.find(c => c.endpoint === 'automation/config/apply');
            assert.deepEqual(write.params, {operation: 'save_to_sd', active_version: version(1), target_version: 'target-one'});
        });
    });
    test(`${lang}: named references, replacement and force independent of a failed preview`, async () => {
        const d = fixture();
        await kit.withPage(lang, d.respond, async ({page}) => {
            await automation(page);
            await page.evaluate(() => {deleteAction('act');});
            await page.locator('.choice-field:has(#configuration-delete-replacement) button[aria-expanded]').waitFor();
            assert.match(await page.locator('#configuration-delete-modal').innerText(), /Rule <one>/);
            assert.match(await page.locator('#configuration-delete-modal .st').innerText(), /Quoted “模板” <&>/);
            await choose(page.locator('#configuration-delete-replacement'),'replacement');
            await page.locator('[data-delete-submit]').click();
            await page.waitForFunction(() => !document.getElementById('configuration-delete-modal'));
            const applied = d.state.calls.find(c => c.endpoint === 'automation/actions/delete' && !c.params.preview);
            assert.equal(applied.params.replacement_id, 'replacement');
            d.state.deleted = false;d.state.previewError = true;d.state.forceNeedsPause = true;
            await page.evaluate(() => refreshActions());
            await page.evaluate(() => {deleteAction('act');});
            await page.locator('[data-delete-mode="force"]').click();
            await page.locator('[data-delete-submit]').click();
            await page.locator('#configuration-delete-pause').waitFor();
            assert.equal(d.state.deleted, false);
            await page.locator('#configuration-delete-pause [role=checkbox]').check();
            await page.locator('[data-delete-submit]').click();
            await page.waitForFunction(() => !document.getElementById('configuration-delete-modal'));
            assert.equal(d.state.paused, true);
            assert.equal(d.state.calls.filter(c => c.params.verify || c.endpoint === 'automation/services/stop').length, 0);
        });
    });
    test(`${lang}: editors retain input and original version when configuration changes`, async () => {
        const d = fixture();
        await kit.withPage(lang, d.respond, async ({page}) => {
            await automation(page);await page.evaluate(() => editAction('act'));
            await page.locator('#action-name').fill('Keep my input');
            ++d.state.revision;
            await page.locator('#action-modal .sf .primary').click();
            await kit.toastIs(page, 'error');
            assert.equal(await page.locator('#action-name').inputValue(), 'Keep my input');
            const writes = d.state.calls.filter(c => c.endpoint === 'automation/actions/update');
            assert.equal(writes.length, 1);assert.equal(writes[0].params.active_version, version(1));
        });
    });
}
test('English and Chinese configuration panels fit a phone and desktop', async () => {
    const dir=path.resolve('output/playwright');fs.mkdirSync(dir,{recursive:true});
    for (const lang of ['zh-CN','en-US']) for (const width of [390,1440]) {
        const d=fixture();d.state.source='internal';d.state.backup=true;
        const run=await kit.open(lang,d.respond,{viewport:{width,height:900}});
        try {
            await automation(run.page);await run.page.evaluate(()=>showAutomationConfig());
            await run.page.locator('[data-config-operation="save_to_sd"]').waitFor();
            assert.equal(await run.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
            assert.equal(await run.page.locator('#automation-config-modal .sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
            await savePreview(run.page, {path:path.join(dir,`configuration-${lang}-${width}.png`)});
            assert.deepEqual(run.errors,[]);
        } finally {await run.close();}
    }
});
test('force deletion stays available while impact preview is still pending', async () => {
    const d=fixture();
    await kit.withPage('en-US',d.respond,async({page})=>{
        await automation(page);
        let pending, signal;const seen=new Promise(resolve=>signal=resolve);
        await page.route('**/api/v1/automation/actions/delete',async route=>{
            if (route.request().postDataJSON()?.preview) {pending=route;signal();}
            else await route.continue();
        });
        await page.evaluate(()=>{deleteAction('act');});
        await seen;
        await page.locator('[data-delete-mode="force"]').click();
        await page.locator('[data-delete-submit]').click();
        await page.waitForFunction(()=>!document.getElementById('configuration-delete-modal'));
        assert.equal(d.state.deleted,true);
        await pending.fulfill({json:{code:0,data:{...d.status(),impact:{rules:[{id:'r1',name:'Late impact'}]}}}});
        assert.equal(await page.locator('#configuration-delete-modal').count(),0);
    });
});
test('an old save response cannot close or fill a newly opened editor', async () => {
    const d=fixture();
    const respond=call=>call.endpoint==='auth/status' ? {code:0,data:{valid:true}} : d.respond(call);
    await kit.withPage('en-US',respond,async({page})=>{
        // Start with a valid session before bootstrap. An unauthenticated navigate() opens
        // Login and schedules focus there, which can steal the next editor's input.
        await page.addInitScript(()=>{
            localStorage.setItem('ts_token','fixture');
            localStorage.setItem('ts_username','root');
            localStorage.setItem('ts_level','root');
            localStorage.setItem('ts_expires',String(Date.now()+3600000));
        });
        await page.reload();
        await page.waitForFunction(()=>i18n.isReady() && router.appReady && api.isRoot());
        await page.evaluate(()=>{
            const navigate=router.navigate.bind(router);
            router.navigate=(...args)=>window.configurationNavigation=navigate(...args);
            const submit=submitAction;
            submitAction=(...args)=>window.oldActionSave=submit(...args);
        });
        const navigate=async path=>{
            await page.evaluate(path=>router.navigate(path),path);
            await page.waitForFunction(path=>router.currentPage===router.routes[path] &&
                (location.hash.slice(1)||'/')===path,path);
            await page.evaluate(()=>configurationNavigation);
        };
        await navigate('/automation');
        await page.evaluate(()=>editAction('act'));
        let pending,reply,signal;const seen=new Promise(resolve=>signal=resolve);
        await page.route('**/api/v1/automation/actions/update',async route=>{
            reply=d.respond({endpoint:'automation/actions/update',params:route.request().postDataJSON()});pending=route;signal();
        });
        await page.locator('#action-name').fill('First draft');
        await page.locator('#action-modal .sf .primary').click();
        await seen;
        await navigate('/');
        await navigate('/automation');
        await page.evaluate(()=>{showAddActionModal();window.newActionEditor=document.getElementById('action-modal');});
        await page.locator('#action-name').fill('New editor input');
        assert.equal(await page.locator('#login-modal').isHidden(),true);
        assert.equal(await page.locator('#action-name').inputValue(),'New editor input');
        await pending.fulfill({json:reply});
        // Wait for the old operation itself, not a button in the already enabled new editor.
        await page.evaluate(()=>oldActionSave);
        assert.equal(await page.evaluate(()=>newActionEditor===document.getElementById('action-modal')),true);
        assert.equal(await page.evaluate(()=>newActionEditor._configuration.current()),true);
        assert.equal(await page.locator('#action-name').inputValue(),'New editor input');
        assert.equal(await page.locator('#action-modal').isVisible(),true);
        assert.equal(await page.locator('#action-modal .sf .primary').isEnabled(),true);
    });
});
test('deletion shows long reference lists, escapes names and requires an explicit click', async () => {
    const d=fixture(),base=d.respond;
    await kit.withPage('en-US',call=>{
        if (call.endpoint==='automation/actions/delete'&&call.params.preview) return {code:0,data:{...d.status(),impact:{rules:Array.from({length:32},(_,i)=>({id:'r'+i,name:'Long rule <'+i+'> '+named})),actions:[],commands:[],sources:[]}}};
        return base(call);
    },async({page})=>{
        await page.setViewportSize({width:390,height:900});await automation(page);
        await page.evaluate(()=>{deleteAction('act');});
        await page.locator('#configuration-delete-impact li').first().waitFor();
        assert.equal(await page.locator('#configuration-delete-impact li').count(),32);
        assert.equal(await page.locator('#configuration-delete-modal .sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await page.locator('[data-delete-submit]').focus();await page.keyboard.press('Enter');
        assert.equal(d.state.deleted,false);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#configuration-delete-modal').count(),0);
        assert.equal(d.state.deleted,false);
    });
});
test('revoking a remote key uses the same local host deletion decision', async () => {
    const d=fixture();
    await kit.withPage('en-US',call=>{
        if (call.endpoint==='ssh/hosts/list') return {code:0,data:{...d.status(),hosts:[{id:'host-one',host:'192.0.2.1',port:22,username:'root',keyid:'test-key'}]}};
        if (call.endpoint==='ssh/revoke') return {code:0,data:{revoked:true,removed_count:1}};
        return d.respond(call);
    },async({page,calls})=>{
        await page.evaluate(async()=>{await loadSecurityPage();await refreshSshHostsList();});
        await page.waitForFunction(()=>configurationList('hosts')?.version);
        await page.evaluate(()=>revokeKeyFromHost(0));
        await page.locator('#revoke-host-password').fill('fixture-password');
        await page.locator('#revoke-host-btn').click();
        await page.locator('#configuration-delete-modal').waitFor();
        assert.equal(calls.filter(c=>c.endpoint==='ssh/revoke').length,1);
        assert.equal(calls.filter(c=>c.endpoint==='ssh/hosts/remove'&&!c.params.preview).length,0);
        await page.locator('[data-delete-cancel]').click();
        assert.equal(calls.filter(c=>c.endpoint==='ssh/hosts/remove'&&!c.params.preview).length,0);
    });
});
test('empty, loading and unavailable states retain the dashboard widget and appropriate management entry',async()=>{
 for(const lang of ['zh-CN','en-US'])for(const role of ['root','admin'])for(const mode of ['empty','loading','unavailable']){
  const d=fixture();
  await kit.withPage(lang,call=>call.endpoint==='automation/rules/list'?{code:0,data:{...d.status(),rules:[],loaded:mode==='empty',load_error:mode==='unavailable'?'configuration_unavailable':''}}:d.respond(call),async({page})=>{
   await page.evaluate(async role=>{api.level=role;await loadSystemPage();await refreshQuickActions();},role);
   const grid=page.locator('#quick-actions-grid');assert.equal(await grid.isVisible(),true);
   for(const width of [390,1049,1050,1389,1440,2560]){
    await page.setViewportSize({width,height:900});
    assert(await grid.evaluate(e=>Math.abs(e.firstElementChild.getBoundingClientRect().width-e.getBoundingClientRect().width)<1),`notice spans the widget width at ${width}px`);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`notice does not overflow at ${width}px`);
   }
   assert.equal(await grid.locator('button').count(),role==='root'?1:0);
   if(mode==='unavailable'){
    assert.match(await grid.innerText(),lang==='zh-CN'?/配置无法读取/:/could not be read/);
    if(role==='root'){const out=path.resolve(__dirname,'../../output/playwright/reviewer');fs.mkdirSync(out,{recursive:true});await page.setViewportSize({width:390,height:900});await grid.scrollIntoViewIfNeeded();await savePreview(page, {path:path.join(out,'unavailable-'+lang+'.png')});}
   }
   if(role!=='root')assert.match(await grid.innerText(),lang==='zh-CN'?/有 root 权限/:/root access/);
  });
 }
});
for (const kind of ['rules','sources']) test(kind+' losing a write response advances the next engine version without replay',async()=>{
 const d=fixture();
 await kit.withPage('en-US',call=>{
  if(call.endpoint==='automation/sources/list')return {code:0,data:d.status({sources:[{id:'input',type:'http',enabled:d.state.revision===1}]})};
  if(call.endpoint==='automation/'+kind+'/list' && kind==='rules')return {code:0,data:d.status({rules:[{id:'r1',name:'Night',revision:7,enabled:d.state.revision===1}]})};
  return d.respond(call);
 },async({page,calls})=>{
  await page.evaluate(()=>loadAutomationPage());
  if(kind==='sources')await page.locator('#auto-sources').click();
  const writes=[];
  await page.route('**/api/v1/automation/'+kind+'/disable',route=>{
   writes.push(route.request().postDataJSON());d.state.revision++;return route.abort();
  });
  const start=calls.length;
  const toggle=page.locator('#'+kind+'-list [role=switch]');
  await toggle.click();
  await page.locator('#'+kind+'-list [role=switch][aria-checked=false]:enabled').waitFor();
  assert.deepEqual(writes,[kind==='rules'?{id:'r1',active_version:version(1),expected_revision:7}:{id:'input',active_version:version(1)}]);
  if(kind==='sources')await page.evaluate(()=>closeExternalSources());
  const engine=page.locator('#automation-status [role=switch]');
  await engine.click();
  await page.locator('#automation-status [role=switch][aria-checked=false]:enabled').waitFor();
  const ops=calls.slice(start);
  assert.deepEqual(ops.filter(c=>c.endpoint==='automation/config/enable').map(c=>c.params),[{enabled:false,active_version:version(2)}]);
  assert.equal(ops.filter(c=>c.endpoint==='automation/config/status').length,1);
  assert.equal(ops.filter(c=>c.endpoint==='automation/status').length,2);
 });
});

test('a delayed rule conflict cannot replace the newer engine version',async()=>{
 const d=fixture();
 await kit.withPage('en-US',d.respond,async({page,calls})=>{
  await automation(page);
  const pending=Promise.withResolvers();
  await page.route('**/api/v1/automation/rules/enable',pending.resolve);
  const late=page.evaluate(()=>toggleRule('r1',true));
  const request=await pending.promise;
  const engine=page.locator('#automation-status [role=switch]');
  await engine.click();
  await page.locator('#automation-status [role=switch][aria-checked=false]:enabled').waitFor();
  const old=d.status({saved:false});
  await engine.click();
  await page.locator('#automation-status [role=switch][aria-checked=true]:enabled').waitFor();
  const before=calls.length;
  await request.fulfill({json:{code:4,message:'configuration_changed',data:old}});
  await late;
  assert.equal(calls.length,before);
  assert.equal(await page.locator('#automation-status').getAttribute('data-version'),version(3));
  assert.equal(await page.evaluate(()=>configurationList('rules').version),version(3));
 });
});

test('a closed deployment cannot fill or unlock a newly opened key deployment',async()=>{
 const d=fixture();
 await kit.withPage('en-US',d.respond,async({page})=>{
  await page.evaluate(async()=>{await loadSecurityPage();await refreshSshHostsList();showDeployKeyModal('first-key');});
  await page.locator('#deploy-host').fill('192.0.2.8');await page.locator('#deploy-password').fill('synthetic');
  let pending,signal;const seen=new Promise(resolve=>signal=resolve);
  await page.route('**/api/v1/ssh/copyid',route=>{pending=route;signal();});
  await page.locator('#deploy-btn').click();await seen;
  assert.equal(pending.request().postDataJSON().active_version,version(1));
  const first=await page.evaluateHandle(()=>document.getElementById('deploy-key-modal')._configuration);
  await page.evaluate(()=>{hideDeployKeyModal();showDeployKeyModal('second-key');});
  await page.locator('#deploy-host').fill('192.0.2.99');
  assert(await page.locator('#deploy-btn').isEnabled(),'a new sheet does not inherit the first submission');
  const slow=Promise.withResolvers();
  await page.route('**/api/v1/ssh/hosts/list',slow.resolve,{times:1});
  const stale=page.evaluate(()=>refreshSshHostsList());
  const firstRead=await slow.promise;
  d.state.revision++;
  await page.route('**/api/v1/ssh/hosts/list',r=>r.fulfill({json:{code:0,data:d.status({hosts:[{id:'current-host',host:'192.0.2.8'}]})}}));
  await pending.fulfill({json:{code:0,data:{deployed:true,registered:true,verified:true}}});
  await page.waitForFunction(context=>!context.busy,first);
  await firstRead.fulfill({json:{code:0,data:{hosts:[],active_version:version(1)}}});
  await stale;
  assert.match(await page.locator('#ssh-hosts-table-body').textContent(),/current-host/);
  assert.deepEqual(await page.evaluate(()=>[configurationVersion('hosts'),document.getElementById('deploy-key-modal')._configuration.version]),[version(2),version(1)]);
  assert.equal(await page.locator('#deploy-host').inputValue(),'192.0.2.99');
  assert.equal(await page.locator('#deploy-key-id').innerText(),'second-key');
  assert.equal(await page.locator('#deploy-result').isVisible(),false);
  assert.equal(await page.locator('#deploy-btn').isDisabled(),false);
 });
});
for(const language of ['zh-CN','en-US'])for(const verified of [true,false])
test(`${language}: deployment distinguishes a remote success from a local version conflict without replay (verified=${verified})`,async()=>{
 const d=fixture();
 await kit.withPage(language,call=>call.endpoint==='ssh/copyid'?{code:4,message:'host_registration_failed',data:{deployed:true,registered:false,verified,registration_error:'configuration_changed'}}:d.respond(call),async({page,calls})=>{
  await page.evaluate(async()=>{await loadSecurityPage();await refreshSshHostsList();showDeployKeyModal('test-key');});
  await page.locator('#deploy-host').fill('192.0.2.8');await page.locator('#deploy-password').fill('synthetic');await page.locator('#deploy-btn').click();
  await page.locator('#deploy-result.warning').waitFor();
  for(const text of [await page.locator('#deploy-result').innerText(),await kit.toastText(page)]){
   assert.match(text,language==='zh-CN'?/公钥已部署，但未保存此连接/:/The public key was installed, but the connection wasn’t saved/);
   assert.match(text,language==='zh-CN'?/当前配置或保存位置已经改变/:/configuration|Refresh/);
   assert.doesNotMatch(text,/连接已保存|The connection was saved|ESP_ERR|NVS|服务保护/);
  }
  assert.equal(await page.locator('#deploy-btn').isDisabled(),true);assert.equal(await page.locator('#deploy-password').inputValue(),'');
  assert.equal(calls.filter(c=>c.endpoint==='ssh/copyid').length,1);
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: testing a template uses its displayed configuration version`,async()=>{
 const d=fixture();
 const respond=call=>call.endpoint==='automation/actions/execute'
  ? (d.state.calls.push(call),{code:4,message:'configuration_changed'}) : d.respond(call);
 await kit.withPage(language,respond,async({page})=>{
  await automation(page);
  ++d.state.revision;
  await page.evaluate(()=>testAction('act'));
  const starts=d.state.calls.filter(call=>call.endpoint==='automation/actions/execute');
  assert.equal(starts.length,1);assert.equal(starts[0].params.id,'act');
  assert.equal(starts[0].params.active_version,version(1));
  const text=await kit.toastText(page);
  assert.match(text,language==='zh-CN'?/配置|刷新/:/configuration|Refresh/);
  assert(!/configuration_changed|ESP_/.test(text));
 });
});

for(const language of ['zh-CN','en-US'])for(const [kind,endpoint] of [
 ['rules','automation/rules/delete'],['actions','automation/actions/delete'],['sources','automation/sources/delete'],
 ['commands','ssh/commands/remove'],['hosts','ssh/hosts/remove']
])test(`${language}: ${kind} normal/force deletion reports a real save failure and retains the item`,async()=>{
 const d=fixture(),writes=[];
 await kit.withPage(language,call=>{
  if(call.endpoint===endpoint){
   if(call.params.preview)return {code:0,data:{...d.status(),impact:{rules:[],actions:[],commands:[],sources:[],references_confirmed:true}}};
   writes.push(call);return {code:1,message:'storage_write_failed',data:d.status({saved:false})};
  }return d.respond(call);
 },async({page,calls})=>{
  await page.evaluate(({kind,status})=>{
   recordConfigurationList(kind,status,[{id:'kept',name:'Kept item',enabled:true}]);
   deleteConfiguration(kind,'kept','Kept item');
  },{kind,status:d.status()});
  await page.waitForFunction(()=>!document.querySelector('[data-delete-submit]').disabled);
  await page.locator('[data-delete-submit]').click();
  await page.waitForFunction(()=>document.getElementById('configuration-delete-result')?.textContent.trim());
  assert.equal(writes.length,1);assert.equal(await page.locator('#configuration-delete-modal').count(),1);
  const failure=await page.locator('#configuration-delete-result').innerText();
  assert.match(failure,language==='zh-CN'?/保存|写入/:/sav|writ/i);assert(!/storage_write_failed|ESP_/.test(failure));
  assert.equal(await page.evaluate(kind=>configurationList(kind)?.items.length,kind),1);
  await page.locator('[data-delete-mode="force"]').click();await page.locator('[data-delete-submit]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-delete-submit]').disabled);
  assert.equal(writes.length,2);assert.equal(writes[1].params.force,true);
  assert.equal(writes[1].params.active_version,version(1));
  assert.equal(await page.locator('#configuration-delete-modal').count(),1);
  assert(!calls.some(call=>/services|ssh\/exec/.test(call.endpoint)));
  await page.locator('[data-delete-cancel]').click();
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: editing a rule preserves inline actions, repeat fields and explicit false`,async()=>{
 const d=fixture(),inline={type:'cli',command:'synthetic --arg',async:true,delay_ms:200,repeat_mode:'count',repeat_count:3,repeat_interval_ms:0,
  condition:{variable:'system.ready',operator:'eq',value:false}};
 const rule={id:'inline',name:'Inline rule',enabled:false,manual_trigger:true,allow_manual_trigger:true,show_on_dashboard:false,revision:7,
  conditions:[],actions:[inline]};let write;
 await kit.withPage(language,call=>{
  if(call.endpoint==='automation/rules/get')return {code:0,data:{...rule,active_version:version(1)}};
  if(call.endpoint==='automation/rules/update'){write=call;return {code:0,data:d.status({saved:true})};}
  return d.respond(call);
 },async({page})=>{
  await automation(page);await page.evaluate(()=>editRule('inline'));
  await page.locator('#rule-name').fill('Renamed rule');
  await page.evaluate(()=>submitAddRule('inline'));
  assert(write);assert.equal(write.params.active_version,version(1));
  assert.deepEqual(write.params.actions,[inline]);assert.equal(write.params.show_on_dashboard,false);
  assert.equal(write.params.manual_trigger,true);assert.equal(write.params.name,'Renamed rule');
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: emergency mode explains unavailable SD images and fonts`,async()=>{
 const d=fixture();d.state.source='internal';d.state.sd_available=false;d.state.backup=true;
 await kit.withPage(language,d.respond,async({page})=>{
  await page.setViewportSize({width:390,height:900});await automation(page);
  await page.waitForFunction(()=>automationConfigStatus?.source==='internal');
  const expected=language==='zh-CN'?/图片和字体/:/Images and fonts/;
  assert.match(await page.locator('#automation-config-summary').innerText(),expected);
  await page.evaluate(()=>showAutomationConfig());
  assert.match(await page.locator('#automation-config-modal [role="status"]').first().innerText(),expected);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 });
});

for(const language of ['zh-CN','en-US'])test(`${language}: an asynchronous template acknowledges its queue without claiming completion`,async()=>{
 const d=fixture();
 await kit.withPage(language,call=>call.endpoint==='automation/actions/execute'?{code:0,data:{async:true,status:'queued'}}:d.respond(call),async({page,calls})=>{
  await automation(page);await page.evaluate(()=>testAction('act'));
  assert.equal(calls.filter(call=>call.endpoint==='automation/actions/execute').length,1);
  assert.match(await kit.toastText(page),language==='zh-CN'?/排队/:/queued/);
  await kit.toastIs(page,'info');
 });
});

for(const lang of ['zh-CN','en-US'])test(`${lang}: unloaded configuration shows the actual storage error without claiming SD is in use`,async()=>{
 const f=fixture();
 await kit.withPage(lang,call=>{
  if(call.endpoint==='automation/config/status')return {code:0,data:f.status({loaded:false,configured:false,paused:true,enabled:false,load_error:'storage_unavailable'})};
  if(['automation/rules/list','automation/actions/list','automation/sources/list'].includes(call.endpoint))return {code:1,message:'storage_unavailable'};
  return f.respond(call);
 },async({page,errors})=>{
  await page.evaluate(()=>loadAutomationPage());
  const wording=await page.evaluate(()=>({notLoaded:configText('notLoaded'),usingSd:configText('usingSd'),reason:t('failure.reasons.storage_unavailable.why')}));
  assert.equal(await page.locator('#automation-status .state.ok').count(),0);
  assert((await page.locator('#automation-config-summary').innerText()).includes(wording.notLoaded));
  assert(!(await page.locator('#automation-config-summary').innerText()).includes(wording.usingSd));
  assert((await page.locator('#rules-list').innerText()).includes(wording.reason));
  await page.getByRole('button',{name:lang==='zh-CN'?'配置与恢复':'Settings and recovery',exact:true}).click();
  await page.waitForFunction(reason=>document.getElementById('automation-config-body')?.textContent.includes(reason),wording.reason);
  assert((await page.locator('#automation-config-body').innerText()).includes(wording.reason));
  assert.equal(await page.locator('[data-config-operation="backup"]').isEnabled(),false);
  assert.deepEqual(errors,[]);
 });
});

test('configuration identifiers remain literal in command and host controls',async()=>{
 const d=fixture(),id="lab'host",cmd="cmd'one",key="key'one";
 await kit.withPage('en-US',call=>call.endpoint==='ssh/hosts/list'?{code:0,data:{...d.status(),hosts:[{id,host:'192.0.2.4',username:'fixture',keyid:'key',auth_type:'key',port:22}]}}:
  call.endpoint==='ssh/commands/list'?{code:0,data:{...d.status(),commands:[{id:cmd,host_id:id,name:'Quoted command',command:'echo fixture',icon:'ri-play-line'}]}}:
  call.endpoint==='key/list'?{code:0,data:{keys:[{id:key,type:'ed25519',has_pubkey:true,exportable:true}]}}:d.respond(call),async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.locator('[data-host-id]').click();
  assert.equal(await page.evaluate(()=>selectedHostId),id);
  await page.evaluate(()=>{window.exported=[];window.editCommand=i=>window.exported.push(sshCommands[selectedHostId][i].id);});
  await page.locator('.command-card .act button[data-command-action="edit"]').click();
  assert.deepEqual(await page.evaluate(()=>window.exported),[cmd]);
  await page.evaluate(()=>loadSecurityPage());
  await page.click('#sec-ssh-lock summary');await page.click('#btn-keys-modal:enabled');
  await page.locator('#ssh-hosts-table-body .tr').waitFor();
  await page.evaluate(()=>{window.exportedHosts=[];window.editSshHost=id=>window.exportedHosts.push(id);});
  await page.locator('#ssh-hosts-table-body button[data-action="edit-host"]').click();
  assert.deepEqual(await page.evaluate(()=>window.exportedHosts),[id]);
  await page.evaluate(()=>{window.exportedKeys=[];window.exportKey=id=>window.exportedKeys.push(id);});
  await page.locator('#keys-table-body button[data-action="export-public"]').click();
  assert.deepEqual(await page.evaluate(()=>window.exportedKeys),[key]);
 });
});
test('command icons render configuration text without creating markup',async()=>{
 const d=fixture(),icon='<img src="invalid-local-icon" onerror="window.iconMarkupRan=true">',svg='ri-play-line" data-injected="yes';
 await kit.withPage('en-US',call=>call.endpoint==='ssh/hosts/list'?{code:0,data:{...d.status(),hosts:[{id:'h',host:'192.0.2.4',username:'fixture',keyid:'key',port:22}]}}:
  call.endpoint==='ssh/commands/list'?{code:0,data:{...d.status(),commands:[icon,svg].map((icon,i)=>({id:'c'+i,host_id:'h',name:'Literal icon',command:'echo fixture',icon}))}}:d.respond(call),async({page})=>{
  await page.evaluate(()=>loadCommandsPage());await page.locator('[data-host-id]').click();
  assert.equal(await page.locator('.command-icon img').count(),0);
  assert.equal(await page.locator('.command-icon').first().textContent(),icon);
  assert.notEqual(await page.evaluate(()=>window.iconMarkupRan),true);
  assert.equal(await page.locator('.command-icon use').getAttribute('href'),'#'+svg);
  assert.equal(await page.locator('.command-icon use').getAttribute('data-injected'),null);
 });
});
test('deletion rechecks a changed configuration before another confirmation',async()=>{
 for(const lang of ['zh-CN','en-US'])for(const timing of ['before-preview','after-preview']){
  const d=fixture();
  await kit.withPage(lang,d.respond,async({page})=>{
   await automation(page);
   if(timing==='before-preview')++d.state.revision;
   await page.evaluate(()=>deleteAction('act'));
   if(timing==='after-preview'){
    ++d.state.revision;await page.locator('[data-delete-mode="force"]').click();await page.locator('[data-delete-submit]').click();
    await page.waitForFunction(()=>document.getElementById('configuration-delete-result').textContent.length>0);
   }
   const review=page.locator('[data-delete-recheck]');assert.equal(await review.count(),1,'changed version has an explicit recheck');
   assert(await page.locator('[data-delete-submit]').isDisabled());assert.equal(d.state.deleted,false);
   if(lang==='en-US'&&timing==='after-preview'){const out=path.resolve(__dirname,'../../output/playwright/reviewer');fs.mkdirSync(out,{recursive:true});await page.setViewportSize({width:390,height:900});await review.scrollIntoViewIfNeeded();await savePreview(page, {path:path.join(out,'delete-recheck-en-US.png')});}
   const writes=()=>d.state.calls.filter(c=>c.endpoint==='automation/actions/delete'&&!c.params.preview);
   const count=writes().length;await review.click();
   await page.waitForFunction(()=>document.querySelector('[data-delete-submit]')?.disabled===false);
   assert.equal(writes().length,count,'reviewing never submits deletion');
   await page.locator('[data-delete-mode="force"]').click();await page.locator('[data-delete-submit]').click();
   await page.waitForFunction(()=>!document.getElementById('configuration-delete-modal'));
   assert.equal(writes().at(-1).params.active_version,version(2));assert.equal(d.state.deleted,true);
  });
 }
});

for (const lang of ['zh-CN','en-US']) test(`${lang}: approved command disclosure and management sheet geometry`, async () => {
 const d=fixture();let noReferences=false;
 const respond=call=>noReferences&&call.endpoint==='automation/actions/delete'&&call.params.preview?{code:0,data:{...d.status(),impact:{rules:[],actions:[],commands:[],sources:[]}}}:call.endpoint==='ssh/hosts/list'?{code:0,data:{...d.status(),hosts:[{id:'layout-host',host:'192.0.2.4',username:'fixture',port:22}]}}:
  call.endpoint==='ssh/commands/list'?{code:0,data:{...d.status(),commands:[
   {id:'long-command',host_id:'layout-host',name:'Qwen3.8-27B-NVFP4',command:'printf "<literal>" '+('long-command-argument '.repeat(45))+'\nprintf second-line',nohup:true,varName:'model',icon:'ri-rocket-line'},
   {id:'simple',host_id:'layout-host',name:'Clear',command:'clear'},
   {id:'described',host_id:'layout-host',name:'Load',command:'uptime',desc:'Read the number of running and queued requests and report whether the service is idle.'}
  ]}}:d.respond(call);
 await kit.withPage(lang,respond,async({page,calls})=>{
  const out=path.resolve(__dirname,'../../output/playwright/approved-layouts');fs.mkdirSync(out,{recursive:true});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.evaluate(()=>loadCommandsPage());await page.locator('[data-host-id="layout-host"]').click();
   const cards=page.locator('.command-card'),card=cards.first();
   await card.locator('.command-toggle').waitFor();
   const heights=()=>cards.evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().height));
   const collapsed=await heights();
   assert(await cards.last().locator('.command-sub').isVisible());
   assert.equal(new Set(collapsed).size,1,'optional tags and descriptions share the same card height');
   const geometry=await card.evaluate(e=>{
    const r=s=>e.querySelector(s).getBoundingClientRect(),h=r('.command-header'),a=r('.act'),c=e.getBoundingClientRect();
    // The standalone run button and the bordered groups should line up at their outer edges.
    const buttons=[...e.querySelectorAll('.act button')].map(x=>{
     const z=x.getBoundingClientRect(), control=(x.closest('.btn-group') || x).getBoundingClientRect();
     return {center:Math.round(z.y+z.height/2),y:Math.round(control.y),h:Math.round(control.height)};
    });
    return {center:Math.abs((h.y+h.height/2)-(a.y+a.height/2)),within:a.right<=c.right+1,buttons};
   });
   if(width>=1000)assert(geometry.center<=1.5,'buttons centered in unified command header');
   assert(geometry.within,'command action buttons stay within card bounds');
   assert.equal(geometry.buttons.length,6);
   assert.equal(new Set(geometry.buttons.map(x=>x.center)).size,1,'icons share the same vertical center');
   const headingLayout=await page.locator('.page-commands .auto-bar button:has(> [data-glass-highlight])').evaluate(e=>{const text=[...e.children].find(n=>n.textContent.trim()).firstChild,r=document.createRange();r.selectNodeContents(text);const rects=r.getClientRects(),icon=e.querySelector('svg').getBoundingClientRect();return {lines:rects.length,sameRow:icon.bottom>rects[0].top&&icon.top<rects[0].bottom};});assert.equal(headingLayout.lines,1,'host heading remains on one line');assert(headingLayout.sameRow,'host heading icon shares line with text');
   assert.equal(new Set(geometry.buttons.map(x=>x.y)).size,1,'action buttons share one horizontal row');
   assert.equal(new Set(geometry.buttons.map(x=>x.h)).size,1,'action buttons share uniform height');
   assert.equal(await card.locator('.cmd-code-wrap').getAttribute('aria-hidden'),'true');await savePreview(page, {path:path.join(out,`commands-${lang}-${width}.png`)});
   await card.locator('.command-toggle').click();assert.equal(await card.locator('.command-toggle').getAttribute('aria-expanded'),'true');
   await page.waitForTimeout(300);
   assert.deepEqual((await heights()).slice(1),collapsed.slice(1),'revealing one command leaves the other cards unchanged');
   const expanded=await card.evaluate(e=>{const a=e.getBoundingClientRect(),b=e.querySelector('.cmd-code-wrap').getBoundingClientRect(),s=getComputedStyle(e);return {expected:a.width-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth)-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),actual:b.width,left:b.left-a.left,right:a.right-b.right};});
   assert(Math.abs(expanded.expected-expanded.actual)<1&&Math.abs(expanded.left-expanded.right)<1,'expanded command fills card width');
   assert.match(await card.locator('.cmd-code').innerText(),/\n.*second-line/);assert.equal(await card.locator('.cmd-code script').count(),0);
   await savePreview(page, {path:path.join(out,`commands-expanded-${lang}-${width}.png`)});
   await card.locator('.command-toggle').click();assert.equal(await card.locator('.cmd-code-wrap').getAttribute('aria-hidden'),'true');
   const height=width===390?844:720;
   await page.setViewportSize({width,height});
   await automation(page);await page.evaluate(()=>showAutomationConfig());await page.locator('.config-operation').first().waitFor();
   assert.equal(await page.locator('.config-operation').count(),5);
   await page.locator('#automation-config-modal .sheet').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   const operations=await page.locator('.config-operation').evaluateAll(rows=>rows.map(row=>{
    const b=row.querySelector('button').getBoundingClientRect(),title=row.querySelector('h3').getBoundingClientRect();
    const note=row.querySelector('.t-note').getBoundingClientRect();
    return {gap:b.left-title.right,noteClear:innerWidth<=600?note.top>=b.bottom:b.left-note.right>=12,height:b.height};
   }));
   assert(operations.every(x=>x.gap>=12 && x.noteClear && x.height>=32),'clear labels and full-size actions');
   const sheet=await page.locator('#automation-config-modal .sheet').boundingBox();
   assert(sheet.x>=0 && sheet.x+sheet.width<=width);
   assert(sheet.y>=0 && sheet.y+sheet.height<=height,'sheet stays within the viewport');
   assert(await page.locator('#automation-config-modal .sb').evaluate(e=>e.scrollHeight<=e.clientHeight && e.scrollWidth<=e.clientWidth),
    'all five operations fit a 390×844 phone or a 720p desktop without scrolling');
   await savePreview(page, {path:path.join(out,`backup-${lang}-${width}.png`)});await page.keyboard.press('Escape');await page.locator('#automation-config-modal').waitFor({state:'detached'});
   await page.setViewportSize({width,height:1000});
   await page.evaluate(()=>deleteAction('act'));await page.locator('.choice-field:has(#configuration-delete-replacement) button[aria-expanded]').waitFor();
   // Measure the final CSS gaps after the opening transform finishes.
   await page.locator('#configuration-delete-modal > .sheet').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   const gaps=await page.locator('#configuration-delete-modal').evaluate(e=>{let r=s=>e.querySelector(s).getBoundingClientRect();return {impact:r('.delete-impact').top-r('.delete-method').bottom,note:r('.delete-service-note').top-r('.delete-impact').bottom,foot:r('.sf').top-r('.delete-service-note').bottom};});
   assert(gaps.impact>=23.9&&gaps.note>=19.9&&gaps.foot>=23.9,'delete mode, references, note and footer have independent spacing '+JSON.stringify({width,gaps}));
   await savePreview(page, {path:path.join(out,`delete-${lang}-${width}.png`)});
   await page.locator('[data-delete-mode="force"]').click();assert.equal(await page.locator('[data-delete-mode="force"]').getAttribute('aria-pressed'),'true');
   await savePreview(page, {path:path.join(out,`delete-force-${lang}-${width}.png`)});await page.keyboard.press('Escape');await page.locator('#configuration-delete-modal').waitFor({state:'detached'});
   noReferences=true;await page.evaluate(()=>deleteAction('act'));await page.waitForFunction(()=>!document.querySelector('[data-delete-submit]').disabled);
   assert.equal(await page.locator('#configuration-delete-impact').innerText(),await page.evaluate(()=>configText('noReferences')));
   assert.equal(await page.locator('#configuration-delete-replacement').count(),0);
   await savePreview(page, {path:path.join(out,`delete-empty-${lang}-${width}.png`)});
   await page.keyboard.press('Escape');await page.locator('#configuration-delete-modal').waitFor({state:'detached'});noReferences=false;
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  assert(!calls.some(c=>/\/delete$|\/backup$|\/apply$/.test(c.endpoint)&&!c.params.preview),'layout review performs no configuration write');
 });
});

for(const lang of ['zh-CN','en-US'])test(lang+': long names and emergency controls fit compact viewports',async()=>{
 const d=fixture();const name='W'.repeat(63);
 await kit.withPage(lang,call=>call.endpoint==='automation/actions/delete'&&call.params.preview?{code:0,data:{...d.status(),impact:{rules:[{id:name,name}],actions:[],commands:[],sources:[]}}}:d.respond(call),async({page})=>{
  await page.evaluate(()=>loadAutomationPage());await page.waitForFunction(()=>configurationList('actions')?.version);
  for(const viewport of [{width:320,height:568},{width:844,height:390}]){
   await page.setViewportSize(viewport);await page.evaluate(n=>deleteConfiguration('actions','act',n),name);await page.locator('.choice-field:has(#configuration-delete-replacement) button[aria-expanded]').waitFor();
   const b=await page.locator('#configuration-delete-modal').evaluate(m=>{const s=m.querySelector('.sheet').getBoundingClientRect(),t=m.querySelector('.st').getBoundingClientRect(),body=m.querySelector('.sb');return {title:t.right<=s.right,body:body.scrollWidth<=body.clientWidth,sheet:s.top>=0&&s.bottom<=innerHeight}});assert.deepEqual(b,{title:true,body:true,sheet:true});
   await page.locator('[data-delete-cancel]').click();
   d.state.source='internal';d.state.sd_available=false;await page.evaluate(()=>showAutomationConfig());await page.locator('[data-config-operation="check"]').waitFor();
   assert(await page.locator('[data-config-operation="use_sd"]').isDisabled());assert(await page.locator('[data-config-operation="save_to_sd"]').isDisabled());
   const overflow=await page.locator('#automation-config-modal .sb').evaluate(e=>e.scrollWidth>e.clientWidth);assert.equal(overflow,false);
   await page.locator('[data-config-operation="check"]').click();await page.waitForFunction(()=>document.getElementById('automation-config-modal').dataset.busy==='false');
   await page.locator('#automation-config-modal .sf button').click();await page.locator('#automation-config-modal').waitFor({state:'detached'});
   d.state.sd_available=true;await page.evaluate(()=>showAutomationConfig());await page.locator('[data-config-operation="use_sd"]').waitFor();
   assert.equal(await page.locator('[data-config-operation="use_sd"]').isDisabled(),false);
   assert.equal(await page.locator('#automation-config-modal .sb').evaluate(e=>e.scrollWidth>e.clientWidth),false);
   await page.locator('#automation-config-modal .sf button').click();await page.locator('#automation-config-modal').waitFor({state:'detached'});
  }
 });
});

// Controlled promises exercise the real modal entry points without device access.
async function prepareSettingsModalFixture(page, options={}) {
    await page.evaluate(options=>{
        window.b06={options,power:[],fan:[],binding:[],writes:[],pendingWrites:[],
            db:{low_voltage_threshold:12.3,recovery_voltage_threshold:18.4,shutdown_delay_sec:123,recovery_hold_sec:7,fan_stop_delay_sec:99}};
        b06.config=id=>({curve:[{temp:30,duty:30},{temp:50,duty:60},{temp:70,duty:100}],min_duty:id?35:20,max_duty:95,hysteresis:4,min_interval:2500});
        b06.defer=list=>{const request={};request.promise=new Promise((resolve,reject)=>Object.assign(request,{resolve,reject}));list.push(request);return request.promise;};
        b06.apply=values=>{b06.db={low_voltage_threshold:values.low_threshold,recovery_voltage_threshold:values.recovery_threshold,shutdown_delay_sec:values.shutdown_delay,recovery_hold_sec:values.recovery_hold,fan_stop_delay_sec:values.fan_stop_delay};};
        api.call=(endpoint,params)=>{
            if(endpoint==='power.protection.config')return options.delayPower?b06.defer(b06.power):Promise.resolve({code:0,data:structuredClone(b06.db)});
            if(endpoint==='power.protection.set'){
                b06.writes.push(structuredClone(params));
                if(options.delayWrite){const promise=b06.defer(b06.pendingWrites),request=b06.pendingWrites.at(-1),done=request.resolve;request.resolve=()=>{b06.apply(params);done({code:0,data:{persisted:true}});};return promise;}
                b06.apply(params);return Promise.resolve({code:0,data:{persisted:true}});
            }
            if(endpoint==='fan.config')return options.delayFan?b06.defer(b06.fan):Promise.resolve({code:0,data:b06.config(params.id)});
            if(endpoint==='temp.status')return options.delayBinding?b06.defer(b06.binding):Promise.resolve({code:0,data:{temperature_c:42,valid:true}});
            if(endpoint==='automation.variables.list')return Promise.resolve({code:0,data:{variables:[]}});
            if(endpoint==='temp.bind')return Promise.resolve({code:0,data:{bound_variables:[]}});
            if(['fan.limits','fan.curve','fan.mode','fan.import_config'].includes(endpoint)){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{applied:true,persisted:true}});}
            if(endpoint==='fan.status')return Promise.resolve({code:0,data:{fans:[]}});
            return Promise.resolve({code:0,data:{}});
        };
    },options);
}
for(const language of ['zh-CN','en-US']) {
    test(`${language}: settings modal baseline normal power read/cancel/save/reopen/default confirmation`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(()=>showShutdownSettingsModal());
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'123');
            await page.locator('#ss-shutdown-delay').fill('124');await page.evaluate(()=>closeShutdownSettingsModal());
            await page.evaluate(()=>showShutdownSettingsModal());assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'123');
            await page.locator('#ss-shutdown-delay').fill('124');await page.evaluate(()=>saveShutdownSettings());
            await page.evaluate(()=>showShutdownSettingsModal());assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'124');
            assert.deepEqual(await page.evaluate(()=>[b06.db.low_voltage_threshold,b06.db.recovery_voltage_threshold,b06.db.recovery_hold_sec,b06.db.fan_stop_delay_sec]),[12.3,18.4,7,99]);
            await page.evaluate(()=>{b06.resetting=resetShutdownSettings();});await kit.confirmSheet(page,false);await page.evaluate(()=>b06.resetting);
            assert.equal(await page.evaluate(()=>b06.writes.length),1);
            await page.evaluate(()=>{b06.resetting=resetShutdownSettings();});await kit.confirmSheet(page,true);await page.evaluate(()=>b06.resetting);
            assert.equal(await page.evaluate(()=>b06.writes.length),2);assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'60');
        });
    });
    for(const failOld of [false,true])test(`${language}: settings modal old power ${failOld?'failure':'success'} cannot overwrite reopened same DOM`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayPower:true});
            await page.evaluate(()=>{b06.first=showShutdownSettingsModal();closeShutdownSettingsModal();b06.second=showShutdownSettingsModal();});
            await page.evaluate(async()=>{b06.power[1].resolve({code:0,data:{...b06.db,shutdown_delay_sec:222}});await b06.second;});
            await page.locator('#ss-shutdown-delay').fill('223');
            await page.evaluate(async fail=>{if(fail)b06.power[0].reject(new Error('old read failed'));else b06.power[0].resolve({code:0,data:{...b06.db,shutdown_delay_sec:333}});await b06.first;},failOld);
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'223');
        });
    });
    test(`${language}: settings modal old fan read cannot replace new fan window draft`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayFan:true});
            await page.evaluate(async()=>{await showFanSettingsModal(0);closeFanCurveModal();await showFanSettingsModal(0);});
            await page.evaluate(async()=>{b06.fan[1].resolve({code:0,data:b06.config(0)});await b06.fan[1].promise;});
            await page.locator('#fan-settings-min-duty').fill('36');
            await page.evaluate(async()=>{b06.fan[0].resolve({code:0,data:{...b06.config(0),min_duty:11}});await b06.fan[0].promise;});
            assert.equal(await page.locator('#fan-settings-min-duty').inputValue(),'36');
        });
    });
    test(`${language}: settings modal initial curve group waits independently of binding group`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayFan:true,delayBinding:true});await page.evaluate(()=>showFanSettingsModal(0));
            const before=await page.locator('#fan-settings-min-duty').isDisabled();
            const cancel=await page.locator('#fan-settings-modal [data-fan-cancel]').isEnabled();
            await page.evaluate(async()=>{b06.fan[0].resolve({code:0,data:b06.config(0)});await b06.fan[0].promise;});
            const apply=await page.locator('#fan-settings-modal #fan-settings-save-btn').isEnabled();
            const binding=await page.locator('#fan-settings-modal .fan-add-var-btn').isDisabled();
            assert.deepEqual({before,cancel,apply,binding},{before:true,cancel:true,apply:true,binding:true});
            await page.locator('#fan-settings-min-duty').fill('25');
            await page.locator('#fan-settings-save-btn').click();
            await page.waitForFunction(()=>document.querySelectorAll('#fan-settings-modal').length===0);
            assert.deepEqual(await page.evaluate(()=>b06.writes.map(w=>w.endpoint)),['fan.limits']);
            await page.evaluate(async()=>{b06.binding[0].resolve({code:0,data:{temperature_c:88,valid:true}});await b06.binding[0].promise;});
        });
    });
    test(`${language}: settings modal old accepted save cannot close newly opened power window and reloads fresh state`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayWrite:true});await page.evaluate(()=>showShutdownSettingsModal());
            await page.locator('#ss-shutdown-delay').fill('124');await page.evaluate(()=>{b06.saving=saveShutdownSettings();});
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),true);
            assert.equal(await page.locator('#shutdown-settings-modal [data-shutdown=cancel]').isEnabled(),true);
            await page.evaluate(()=>saveShutdownSettings());assert.equal(await page.evaluate(()=>b06.pendingWrites.length),1);
            await page.evaluate(()=>closeShutdownSettingsModal());
            await page.evaluate(()=>{b06.reopening=showShutdownSettingsModal();});
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),true);
            assert.equal(await page.locator('#protection-toggle [role=switch]').isDisabled(),true);
            await page.evaluate(async()=>{b06.pendingWrites[0].resolve();await b06.saving;await b06.reopening;});
            assert.equal(await page.locator('#shutdown-settings-modal').evaluate(el=>el.classList.contains('hidden')),false);
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),false);
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'124');
            assert.equal(await page.evaluate(()=>b06.db.shutdown_delay_sec),124);
            await page.locator('#ss-shutdown-delay').fill('222');
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'222');
        });
    });
    test(`${language}: settings modal old file.text result cannot import into new fan window`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(()=>showFanSettingsModal(0));
            await page.evaluate(()=>{
                const click=HTMLInputElement.prototype.click;let chooser;
                HTMLInputElement.prototype.click=function(){if(this.type==='file')chooser=this;else return click.call(this);};
                importFanCurveConfig();HTMLInputElement.prototype.click=click;
                const file=new File(['{}'],'late.json',{type:'application/json'});file.text=()=>new Promise(resolve=>b06.fileDone=resolve);
                const transfer=new DataTransfer();transfer.items.add(file);chooser.files=transfer.files;
                const handler=chooser.onchange;chooser.onchange=e=>b06.importing=handler(e);chooser.dispatchEvent(new Event('change'));
                closeFanCurveModal();
            });
            await page.evaluate(()=>showFanSettingsModal(0));
            await page.evaluate(async()=>{b06.fileDone(JSON.stringify({...b06.config(0),version:1,type:'fan_curve_config',min_duty:11}));await b06.importing;});
            assert.equal(await page.evaluate(()=>fanCurveConfig.minDuty),20);
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
        });
    });
}

for(const language of ['zh-CN','en-US']) {
    for(const rejectOld of [false,true])test(`${language}: settings modal same-window latest file wins over old ${rejectOld?'failure':'success'}`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(()=>showFanSettingsModal(0));
            await page.evaluate(()=>{
                b06.files=[];b06.failures=0;const report=reportFailure;reportFailure=(...args)=>{++b06.failures;return report(...args);};
                b06.choose=()=>{
                    const click=HTMLInputElement.prototype.click;let chooser;
                    HTMLInputElement.prototype.click=function(){if(this.type==='file')chooser=this;else return click.call(this);};
                    importFanCurveConfig();HTMLInputElement.prototype.click=click;
                    const request={};b06.files.push(request);
                    const file=new File(['{}'],`draft${b06.files.length}.json`,{type:'application/json'});
                    file.text=()=>new Promise((resolve,reject)=>Object.assign(request,{resolve,reject}));
                    const transfer=new DataTransfer();transfer.items.add(file);chooser.files=transfer.files;
                    request.finished=chooser.onchange({target:chooser});
                };
                b06.choose();b06.choose();
                b06.imported=min=>JSON.stringify({...b06.config(0),version:1,type:'fan_curve_config',min_duty:min});
            });
            await page.evaluate(async()=>{b06.files[1].resolve(b06.imported(36));await b06.files[1].finished;});
            assert.deepEqual(await page.evaluate(()=>[fanCurveConfig.minDuty,fanCurveModalOwner.importPreview.min_duty]),[20,36]);
            await page.evaluate(async rejectOld=>{if(rejectOld)b06.files[0].reject(new Error('old file failure'));else b06.files[0].resolve(b06.imported(11));await b06.files[0].finished;},rejectOld);
            assert.deepEqual(await page.evaluate(()=>[fanCurveConfig.minDuty,fanCurveModalOwner.importPreview.min_duty]),[20,36]);
            assert.equal(await page.evaluate(()=>b06.failures),0,'stale file error does not report failure for current draft');
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
        });
    });
}
for(const language of ['zh-CN','en-US']) {
    test(`${language}: cancelling a preview leaves settings edits and device values untouched`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);
            await page.evaluate(()=>showFanSettingsModal(0));
            const min = page.locator('#fan-settings-min-duty');
            await min.fill('26');
            const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.locator('#fan-import-btn').click()]);
            const file = await page.evaluate(()=>({...b06.config(1),version:1,type:'fan_curve_config',fan_id:1,min_duty:55}));
            await chooser.setFiles({name:'v1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
            await page.locator('#fan-import-apply').waitFor();
            assert.equal(await page.locator('#fan-settings-save-btn').isVisible(),false);
            assert.equal(await page.evaluate(()=>fanCurveConfig.minDuty),20);
            await page.keyboard.press('Escape');
            assert.equal(await min.inputValue(),'26');
            await page.waitForFunction(()=>document.activeElement.id==='fan-import-btn',null,{timeout:2500});
            await page.evaluate(()=>{closeFanCurveModal();b06.options.delayFan=true;return showFanSettingsModal(0);});
            await page.evaluate(()=>b06.fan[0].resolve({code:9}));
            assert.equal(await min.inputValue(),'20');
            assert.equal(await page.locator('#fan-export-btn').isDisabled(),true);
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
        });
    });
    test(`${language}: settings modal normal binding writes via unified save and cancel preserves accepted binding`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(async()=>{
                b06.bound=[];b06.selected=null;const call=api.call;
                api.call=(endpoint,params)=>{
                    if(endpoint==='automation.variables.list')return Promise.resolve({code:0,data:{variables:[{name:'cpu_temp',type:'float',value:45}]}});
                    if(endpoint==='temp.bind'){
                        if(params?.variables){b06.bound=structuredClone(params.variables);b06.writes.push({endpoint,params:structuredClone(params)});}
                        return Promise.resolve({code:0,data:{bound_variables:b06.bound.map(b=>({...b,valid:true,value:45})),weighted_temp_c:45}});
                    }
                    if(endpoint==='temp.select'){b06.selected=params.source;b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{}});}
                    return call(endpoint,params);
                };
                await showFanSettingsModal(0);
            });
            await page.locator('#fan-settings-modal .fan-add-var-btn').waitFor();
            await page.locator('#fan-settings-modal .fan-add-var-btn').click();
            await choose(page.locator('#temp-var-bindings-container select'),'cpu_temp');
            await page.locator('#temp-var-bindings-container input[type="number"]').fill('0.75');
            await page.locator('#fan-settings-save-btn').click();
            await page.waitForFunction(()=>document.querySelectorAll('#fan-settings-modal').length===0);
            assert.deepEqual(await page.evaluate(()=>b06.writes.map(w=>w.endpoint)),['temp.bind','temp.select']);
            await page.evaluate(()=>showFanSettingsModal(0));
            await page.locator('#temp-var-bindings-container .choice-field button[aria-expanded]').waitFor();
            assert.deepEqual(await page.evaluate(()=>[b06.bound,b06.selected,fanConfirmedBindings]),[[{name:'cpu_temp',weight:0.75}],'variable',[{name:'cpu_temp',weight:0.75}]]);
            assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(),'cpu_temp');
        });
    });
}
for(const language of ['zh-CN','en-US']) {
    test(`${language}: settings modal stale reset confirmation does not write into a new power window`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(()=>showShutdownSettingsModal());
            await page.evaluate(()=>{b06.resetting=resetShutdownSettings();});
            const oldConfirm = page.locator('.confirm-sheet [data-r="1"]');
            await oldConfirm.waitFor();
            // A release already in flight must not escape the original settings panel.
            await oldConfirm.evaluate(button=>{ window.lateReset = () => button.click(); });
            await page.evaluate(()=>{closeShutdownSettingsModal();return showShutdownSettingsModal();});
            await oldConfirm.waitFor({state:'hidden'});
            await page.locator('#ss-shutdown-delay').fill('222');
            await page.evaluate(()=>{lateReset();return b06.resetting});
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),'222');
        });
    });
    test(`${language}: settings modal accepted fan apply keeps submitted snapshot and gates reopened window`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(async()=>{
                const call=api.call;api.call=(endpoint,params)=>{
                    if(endpoint==='fan.curve'){b06.writes.push({endpoint,params:structuredClone(params)});return new Promise(resolve=>b06.curveDone=resolve);}
                    return call(endpoint,params);
                };
                await showFanCurveModal(0);b06.applying=applyFanCurve();
            });
            assert.equal(await page.locator('#fan-curve-modal #fan-curve-save-btn').isDisabled(),true);
            await page.evaluate(()=>applyFanCurve());assert.equal(await page.evaluate(()=>b06.writes.length),1);
            assert.equal(await page.locator('#fan-curve-points input').first().isDisabled(),true);
            assert.equal(await page.locator('#fan-curve-modal [data-fan-cancel]').isEnabled(),true);
            await page.evaluate(()=>{closeFanCurveModal();return showFanCurveModal(0);});
            assert.equal(await page.locator('#fan-curve-points input').first().isDisabled(),true);
            assert.equal(await page.locator('#fan-curve-modal [data-fan-cancel]').isEnabled(),true);
            await page.evaluate(async()=>{b06.curveDone({code:0,data:{applied:true,persisted:true}});await b06.applying;});
            await page.locator('#fan-curve-save-btn:enabled').waitFor();
            assert.equal(await page.locator('#fan-curve-modal').count(),1);
            await page.locator('#fan-curve-points .row').nth(0).locator('input').nth(1).fill('36');
            assert.equal(await page.locator('#fan-curve-points .row').nth(0).locator('input').nth(1).inputValue(),'36');
            assert.deepEqual(await page.evaluate(()=>b06.writes.map(w=>[w.endpoint,w.params.id])),[['fan.curve',0],['fan.mode',0]]);
            assert.deepEqual(await page.evaluate(()=>b06.writes[0].params),{id:0,curve:[{temp:30,duty:30},{temp:50,duty:60},{temp:70,duty:100}]});
            assert.deepEqual(await page.evaluate(()=>b06.writes[1].params),{id:0,mode:'curve'});
        });
    });
}
for (const language of ['zh-CN','en-US']) {
    for (const rejected of [false,true]) test(`${language}: settings modal failed initial reads allow manual settings (${rejected?'exception':'response'})`, async () => {
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayPower:true,delayFan:true});
            await page.evaluate(()=>{b06.opening=showShutdownSettingsModal();});
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),true);
            assert.equal(await page.locator('#shutdown-settings-modal [data-shutdown=cancel]').isEnabled(),true);
            await page.evaluate(()=>saveShutdownSettings());
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
            await page.evaluate(async rejected=>{if(rejected)b06.power[0].reject(new Error('read failed'));else b06.power[0].resolve({code:9});await b06.opening;},rejected);
            assert.equal(await page.locator('#shutdown-settings-load-status').innerText(),await page.evaluate(()=>t('modalSettings.defaults')));
            await page.locator('#ss-shutdown-delay').fill('64');await page.evaluate(()=>saveShutdownSettings());
            assert.deepEqual(await page.evaluate(()=>[b06.db.shutdown_delay_sec,b06.writes[0].persist]),[64,true]);
            await page.evaluate(()=>showFanSettingsModal(0));
            await page.evaluate(async rejected=>{if(rejected)b06.fan[0].reject(new Error('read failed'));else b06.fan[0].resolve({code:9});await b06.fan[0].promise.catch(()=>{});},rejected);
            assert.equal(await page.locator('#fan-curve-load-status').innerText(),await page.evaluate(()=>t('modalSettings.defaults')));
            assert.equal(await page.locator('#fan-export-btn').isDisabled(),true);
            await page.locator('#fan-settings-min-duty').fill('21');await page.evaluate(()=>applyFanSettings());
            assert.deepEqual(await page.evaluate(()=>b06.writes.slice(1).map(w=>[w.endpoint,w.params.id])),[['fan.limits',0]]);
        });
    });
    test(`${language}: settings modal rejects non-zero fan IDs, opens accessible weighting help, and unifies save`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayFan:true});
            await page.evaluate(()=>{
                const call=api.call;
                api.call=(endpoint,params)=>{
                    if(endpoint==='automation.variables.list')return Promise.resolve({code:0,data:{variables:[{name:'cpu_temp',type:'float',value:45}]}});
                    if(endpoint==='temp.bind'){
                        if(params?.variables){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{bound_variables:params.variables}});}
                        return Promise.resolve({code:0,data:{bound_variables:[]}});
                    }
                    if(endpoint==='temp.select'){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{}});}
                    return call(endpoint,params);
                };
                showFanSettingsModal(2);
                showFanCurveModal(2);
            });
            assert.equal(await page.locator('#fan-settings-modal').count(),0);
            assert.equal(await page.locator('#fan-curve-modal').count(),0);
            assert.equal(await page.evaluate(()=>b06.fan.length),0);
            await page.evaluate(()=>showFanSettingsModal(0));
            assert.equal(await page.locator('#fan-settings-fan-select').count(),0);
            await page.evaluate(async()=>{b06.fan[0].resolve({code:0,data:b06.config(0)});await b06.fan[0].promise;});
            assert.equal(await page.evaluate(()=>fanCurveConfig.fanId),0);
            assert.equal(await page.locator('#fan-curve-load-status').innerText(),'');
            await page.locator('#temp-source-help-btn').focus();
            await page.keyboard.press('Enter');
            const helpModal=page.locator('#fan-temp-help-modal');
            assert.equal(await helpModal.count(),1);
            assert.equal(await helpModal.getAttribute('role'),'dialog');
            assert.match(await helpModal.locator('.fan-help-example').innerText(),/60\u00a0°C.*40\u00a0°C.*54(?:\.0)?\u00a0°C/);
            assert.equal(await helpModal.getAttribute('aria-modal'),'true');
            assert.equal(await helpModal.getAttribute('aria-labelledby'),'fan-temp-help-title');
            assert.equal(await page.locator('#fan-temp-help-title').count(),1);
            assert.equal(await page.evaluate(()=>document.getElementById('fan-temp-help-modal')?.contains(document.activeElement)),true);
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(()=>document.getElementById('fan-temp-help-modal')?.contains(document.activeElement)),true);
            await page.keyboard.press('Escape');
            await helpModal.waitFor({state:'detached'});
            assert.equal(await page.locator('#fan-settings-modal').count(),1);
            assert.equal(await page.evaluate(()=>document.activeElement?.id),'temp-source-help-btn');
            await page.locator('#fan-settings-min-duty').fill('31');
            await page.locator('#fan-settings-modal .fan-add-var-btn').click();
            await choose(page.locator('#temp-var-bindings-container select'),'cpu_temp');
            await page.locator('#fan-settings-save-btn').click();
            await page.waitForFunction(()=>document.querySelectorAll('#fan-settings-modal').length===0);
            assert.deepEqual(await page.evaluate(()=>b06.writes),[
                {endpoint:'fan.limits',params:{id:0,min_duty:31}},
                {endpoint:'temp.bind',params:{variables:[{name:'cpu_temp',weight:1}]}},
                {endpoint:'temp.select',params:{source:'variable'}}
            ]);
        });
    });
    for(const endpoint of ['temp.status','automation.variables.list','temp.bind']) for(const rejected of [false,true]) {
        test(`${language}: settings modal latest binding group rejects old ${endpoint} ${rejected?'failure':'success'}`,async()=>{
            await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
                await prepareSettingsModalFixture(page);await page.evaluate(()=>showFanSettingsModal(0));await page.evaluate(()=>loadTempSourceStatus());
                await page.evaluate(endpoint=>{
                    b06.bindingReads=[];const call=api.call;
                    b06.bindingResponse=(name)=>endpoint==='temp.status'?{code:0,data:{temperature_c:name==='current'?77:44,valid:true}}:
                        endpoint==='automation.variables.list'?{code:0,data:{variables:[{name,type:'float',value:77}]}}:
                        {code:0,data:{bound_variables:[{name,weight:1,value:77,valid:true}],weighted_temp_c:77}};
                    api.call=(name,params)=>{
                        if(name===endpoint)return b06.defer(b06.bindingReads);
                        if(name==='automation.variables.list')return Promise.resolve({code:0,data:{variables:[{name:'current',type:'float',value:77}]}});
                        if(name==='temp.bind')return Promise.resolve({code:0,data:{bound_variables:[{name:'current',weight:1,value:77,valid:true}],weighted_temp_c:77}});
                        return call(name,params);
                    };
                    b06.oldBinding=loadTempSourceStatus();
                },endpoint);
                await page.waitForFunction(()=>b06.bindingReads.length===1);
                await page.evaluate(()=>{b06.newBinding=loadTempSourceStatus();});
                await page.waitForFunction(()=>b06.bindingReads.length===2);
                await page.evaluate(async()=>{b06.bindingReads[1].resolve(b06.bindingResponse('current'));await b06.newBinding;});
                await page.evaluate(async rejected=>{if(rejected)b06.bindingReads[0].reject(new Error('old binding query'));else b06.bindingReads[0].resolve(b06.bindingResponse('old'));await b06.oldBinding;},rejected);
                assert.deepEqual(await page.evaluate(()=>fanConfirmedBindings),[{name:'current',weight:1}]);
                assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(),'current');
                assert.deepEqual(await page.evaluate(()=>availableTempVars.map(v=>v.name)),['current']);
                assert.equal(await page.locator('#fan-curve-temp-current').innerText(),'77.0 °C');
                assert.equal(await page.locator('#temp-source-hint').innerText(),'');
                assert.equal(await page.locator('#fan-settings-modal .fan-add-var-btn').isEnabled(),true);
                assert.equal(await page.locator('#fan-settings-save-btn').isEnabled(),true);
            });
        });
    }
    test(`${language}: settings modal navigation disposal closes both owners before late reads and draw`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayPower:true,delayFan:true,delayBinding:true});
            await page.evaluate(()=>{
                const timeout=window.setTimeout;b06.draws=[];
                window.setTimeout=(fn,delay,...args)=>delay===50?(b06.draws.push(fn),0):timeout(fn,delay,...args);
                b06.opening=showShutdownSettingsModal();showFanSettingsModal(0);window.setTimeout=timeout;
                b06.oldCurve=structuredClone(fanCurveConfig);b06.oldBinding=structuredClone(fanConfirmedBindings);
                router.navigation.dispose();b06.draws.forEach(fn=>fn());
            });
            assert.equal(await page.locator('#fan-settings-modal').count(),0);
            assert.equal(await page.locator('#shutdown-settings-modal').count(),0);
            await page.evaluate(async()=>{b06.fan[0].resolve({code:0,data:{...b06.config(0),min_duty:11}});b06.binding[0].reject(new Error('late status'));b06.power[0].reject(new Error('late power'));await b06.opening;await b06.fan[0].promise;});
            assert.deepEqual(await page.evaluate(()=>[fanCurveConfig,fanConfirmedBindings]),await page.evaluate(()=>[b06.oldCurve,b06.oldBinding]));
        });
    });
}
for (const language of ['zh-CN','en-US']) {
    for (const rejected of [false,true]) test(`${language}: settings modal accepted default write ${rejected?'unconfirmed result':'success'} gates and reloads reopened window`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page,{delayWrite:true});await page.evaluate(()=>showShutdownSettingsModal());
            await page.evaluate(()=>{b06.resetting=resetShutdownSettings();});await kit.confirmSheet(page,true);
            await page.waitForFunction(()=>b06.pendingWrites.length===1);
            await page.evaluate(()=>{closeShutdownSettingsModal();b06.reopening=showShutdownSettingsModal();});
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),true);
            await page.evaluate(async rejected=>{if(rejected)b06.pendingWrites[0].reject(new Error('default write failed'));else b06.pendingWrites[0].resolve();await b06.resetting;await b06.reopening;},rejected);
            assert.equal(await page.locator('#ss-shutdown-delay').isDisabled(),false);
            assert.equal(await page.locator('#ss-shutdown-delay').inputValue(),rejected?'123':'60');
            assert.equal(await page.locator('#shutdown-settings-modal').evaluate(el=>el.classList.contains('hidden')),false);
            assert.equal(await page.evaluate(()=>b06.db.shutdown_delay_sec),rejected?123:60);
            await kit.toastIs(page,rejected?'warning':'success');
        });
    });
    test(`${language}: settings modal accepted binding gates reopened window and preserves serial CPU then GPU order`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(async()=>{
                b06.bound=[];b06.bindGets=0;const call=api.call;
                api.call=(endpoint,params)=>{
                    if(endpoint==='automation.variables.list')return Promise.resolve({code:0,data:{variables:['cpu_temp','gpu_temp'].map(name=>({name,type:'float',value:45}))}});
                    if(endpoint==='temp.bind'){
                        if(params?.variables){
                            b06.writes.push({endpoint,params:structuredClone(params)});
                            if(b06.writes.filter(w=>w.endpoint==='temp.bind').length===1){
                                return new Promise(resolve=>{b06.bindDone=()=>{b06.bound=structuredClone(params.variables);resolve({code:0,data:{}});};});
                            }
                            b06.bound=structuredClone(params.variables);
                            return Promise.resolve({code:0,data:{}});
                        }
                        ++b06.bindGets;return Promise.resolve({code:0,data:{bound_variables:b06.bound.map(b=>({...b,valid:true,value:45})),weighted_temp_c:45}});
                    }
                    if(endpoint==='temp.select'){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{}});}
                    return call(endpoint,params);
                };
                await showFanSettingsModal(0);
            });
            await page.locator('#fan-settings-modal .fan-add-var-btn').waitFor();
            await page.locator('#fan-settings-modal .fan-add-var-btn').click();
            await choose(page.locator('#temp-var-bindings-container select'),'cpu_temp');
            await page.evaluate(()=>{b06.bindingSaving=applyFanSettings();});
            assert.equal(await page.locator('#fan-settings-modal .fan-add-var-btn').isDisabled(),true);
            await page.evaluate(()=>{closeFanCurveModal();showFanSettingsModal(0);});
            assert.equal(await page.locator('#fan-settings-modal .fan-add-var-btn').isDisabled(),true);
            assert.equal(await page.locator('#fan-settings-save-btn').isDisabled(),true);
            await page.evaluate(async()=>{b06.bindDone();await b06.bindingSaving;});
            await page.locator('#fan-settings-save-btn:enabled').waitFor();
            assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(),'cpu_temp');
            await choose(page.locator('#temp-var-bindings-container select'),'gpu_temp');
            await page.locator('#fan-settings-save-btn').click();
            await page.waitForFunction(()=>document.querySelectorAll('#fan-settings-modal').length===0);
            assert.deepEqual(await page.evaluate(()=>b06.writes),[
                {endpoint:'temp.bind',params:{variables:[{name:'cpu_temp',weight:1}]}},
                {endpoint:'temp.select',params:{source:'variable'}},
                {endpoint:'temp.bind',params:{variables:[{name:'gpu_temp',weight:1}]}},
                {endpoint:'temp.select',params:{source:'variable'}}
            ]);
        });
    });
    for (const failure of ['PWM', 'storage']) test(`${language}: fan export reads runtime settings after ${failure} failure`, async () => {
        const initial = {curve:[{temp:30,duty:20},{temp:70,duty:80}], min_duty:10, max_duty:100, hysteresis:2, min_interval:1000};
        const limits = {min_duty:10, max_duty:20, hysteresis:6.5, min_interval:4200};
        let runtime = initial;
        await kit.withPage(language, ({endpoint}) => {
            if (endpoint === 'fan/config') return {code:0, data:{id:0, ...runtime}};
            if (endpoint === 'fan/limits') {
                // The driver installs the limits before writing PWM or saving to flash.
                runtime = {...initial, ...limits};
                return failure === 'PWM'
                    ? {code:9, error:'Failed to update fan parameters', data:{id:0, applied:false, persisted:false}}
                    : {code:9, error:'fan_config_save_failed', data:{id:0, applied:true, persisted:false, ...limits}};
            }
        }, async ({page, calls}) => {
            await page.evaluate(() => {
                api.fileUpload = async (path, blob) => { window.sdExport = {path, file:JSON.parse(await blob.text())}; };
                return showFanSettingsModal(0);
            });
            await page.locator('#fan-settings-max-duty').fill('20');
            // fan.limits rounds the submitted hysteresis to tenths of a degree.
            await page.locator('#fan-settings-hysteresis').fill('6.46');
            await page.locator('#fan-settings-interval').fill('4200');
            await page.locator('#fan-settings-save-btn').click();
            await page.locator('#toast.toast-error.show').waitFor();
            assert.deepEqual(calls.filter(c => c.endpoint.startsWith('fan/')).map(c => c.endpoint), ['fan/config','fan/limits']);
            await page.locator('#fan-settings-max-duty').fill('35');
            const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#fan-export-btn').click()]);
            const file = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
            await page.waitForFunction(() => !!window.sdExport);
            assert.deepEqual(await page.evaluate(() => sdExport), {path:'/sdcard/config/fan_curve_config_0.json', file});
            const {exported_at, ...content} = file;
            assert.deepEqual(content, {version:1, type:'fan_curve_config', fan_id:0, ...runtime});
            assert.equal(await page.locator('#fan-settings-max-duty').inputValue(), '35');
            const fanCalls = calls.filter(c => c.endpoint.startsWith('fan/'));
            assert.deepEqual(fanCalls.map(c => c.endpoint), ['fan/config','fan/limits','fan/config']);
            assert.equal(fanCalls[1].params.hysteresis, 6.46);
        });
    });
    test(`${language}: fan export without a complete device read creates no file`, async () => {
        await kit.withPage(language, () => ({}), async ({page}) => {
            await prepareSettingsModalFixture(page);
            await page.evaluate(() => showFanSettingsModal(0));
            await page.locator('#fan-export-btn:enabled').waitFor();
            const downloads = [];
            page.on('download', file => downloads.push(file));
            await page.evaluate(async () => {
                api.fileUpload = async path => b06.writes.push(path);
                api.call = async () => ({code:9});
                await exportFanCurveConfig();
            });
            assert.deepEqual(await page.evaluate(() => b06.writes), []);
            assert.equal(downloads.length, 0);
            await kit.toastIs(page, 'error');
            assert.equal(await page.locator('#fan-export-btn').isEnabled(), true);
        });
    });
    test(`${language}: one export per fan from configuration read through SD upload`, async () => {
        await kit.withPage(language, () => ({}), async ({page}) => {
            await prepareSettingsModalFixture(page);
            const button = page.locator('#fan-export-btn');
            const open = async id => {
                await page.evaluate(id => showFanSettingsModal(id), id);
                await page.locator('#fan-settings-save-btn:enabled').waitFor();
            };
            await open(0);
            await page.evaluate(() => {
                api.fileUpload = () => b06.defer(b06.pendingWrites);
                b06.options.delayFan = true;
                b06.exporting = exportFanCurveConfig();
                b06.options.delayFan = false;
            });
            assert.equal(await button.isDisabled(), true);
            await open(0);
            assert.equal(await button.isDisabled(), true);
            await page.evaluate(() => showFanSettingsModal(1));
            assert.equal(await button.isDisabled(), true);
            await page.evaluate(() => b06.fan[0].resolve({code:0, data:b06.config(0)}));
            await page.waitForFunction(() => b06.pendingWrites.length === 1);
            await open(0);
            assert.equal(await button.isDisabled(), true);
            await page.evaluate(async () => {
                b06.pendingWrites[0].reject(new Error('SD write failed'));
                await b06.exporting;
            });
            assert.equal(await button.isEnabled(), true);
        });
    });
    test(`${language}: settings modal export keeps submitted local and SD snapshot after close`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(()=>showFanSettingsModal(0));
            await page.locator('#fan-settings-min-duty').fill('21');
            await page.evaluate(()=>{api.fileUpload=(path,blob)=>{b06.exported={path,blob};return new Promise(resolve=>b06.exportDone=resolve);};});
            const downloaded=page.waitForEvent('download');
            await page.locator('#fan-export-btn').click();
            const file=await downloaded;
            assert.equal(file.suggestedFilename(),'fan_curve_config_0.json');
            await page.evaluate(()=>{closeFanCurveModal();return showFanSettingsModal(0);});
            await page.locator('#fan-settings-min-duty').fill('36');
            await page.evaluate(()=>b06.exportDone({code:0}));
            const exported=await page.evaluate(async()=>({path:b06.exported.path,config:JSON.parse(await b06.exported.blob.text())}));
            assert.equal(exported.path,'/sdcard/config/fan_curve_config_0.json');
            assert.deepEqual(exported.config,JSON.parse(fs.readFileSync(await file.path(),'utf8')));
            const {exported_at,...content}=exported.config;
            assert.ok(Date.parse(exported_at));
            assert.deepEqual(content,{version:1,type:'fan_curve_config',fan_id:0,...await page.evaluate(()=>b06.config(0))});
            assert.equal(await page.locator('#fan-settings-min-duty').inputValue(),'36');
            assert.equal(await page.evaluate(()=>b06.writes.length),0);
        });
    });
}
for(const language of ['zh-CN','en-US']) for(const rejected of [false,true]) {
    test(`${language}: settings modal failed current binding reads allow manual binding via unified save (${rejected?'exception':'response'})`,async()=>{
        await kit.withPage(language,()=>({code:0,data:{}}),async({page})=>{
            await prepareSettingsModalFixture(page);await page.evaluate(async rejected=>{
                availableTempVars=[{name:'cpu_temp',type:'float',value:45},{name:'gpu_temp',type:'float',value:55}];
                fanConfirmedBindings=[{name:'cpu_temp',weight:0.75}];
                const call=api.call;api.call=(endpoint,params)=>{
                    if(endpoint==='temp.bind'&&params?.variables){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{}});}
                    if(endpoint==='temp.select'){b06.writes.push({endpoint,params:structuredClone(params)});return Promise.resolve({code:0,data:{}});}
                    if(['temp.status','automation.variables.list','temp.bind'].includes(endpoint))return rejected?Promise.reject(new Error('current binding read failed')):Promise.resolve({code:9});
                    return call(endpoint,params);
                };
                await showFanSettingsModal(0);
            },rejected);
            await page.waitForFunction(()=>document.getElementById('temp-source-hint')?.innerText.length>0);
            assert.equal(await page.locator('#temp-source-hint').innerText(),await page.evaluate(()=>t('modalSettings.bindingDraft')));
            assert.equal(await page.locator('#fan-settings-modal .fan-add-var-btn').isEnabled(),true);
            assert.equal(await page.locator('#fan-settings-save-btn').isEnabled(),true);
            assert.equal(await page.locator('#temp-var-bindings-container select').inputValue(),'cpu_temp');
            await choose(page.locator('#temp-var-bindings-container select'),'gpu_temp');
            await page.locator('#fan-settings-save-btn').click();
            await page.waitForFunction(()=>document.querySelectorAll('#fan-settings-modal').length===0);
            assert.deepEqual(await page.evaluate(()=>b06.writes),[
                {endpoint:'temp.bind',params:{variables:[{name:'gpu_temp',weight:0.75}]}},
                {endpoint:'temp.select',params:{source:'variable'}}
            ]);
        });
    });
}

function ruleBatchFixture() {
 const d=fixture(),templates=['late_A1','late_A2','late_A3','current_B'].map(id=>({id,name:id,type:'log',enabled:true}));
 const inline={type:'cli',command:'synthetic --inline',delay_ms:17,repeat_mode:'count',repeat_count:2,repeat_interval_ms:500,condition:{variable:'ready',operator:'eq',value:false}};
 const actions=[{template_id:'late_A1',delay_ms:123,repeat_mode:'count',repeat_count:3,repeat_interval_ms:0,condition:{variable:'ready',operator:'eq',value:false}},inline,
  {template_id:'late_A2',delay_ms:456,condition:{variable:'ready',operator:'eq',value:true},repeat_mode:'while_true',repeat_count:1,repeat_interval_ms:2345},{template_id:'late_A3',delay_ms:0}];
 const rules={A:{id:'A',name:'Old multi-action rule',enabled:false,manual_trigger:true,conditions:[],actions,revision:1},
  B:{id:'B',name:'Current rule',enabled:false,manual_trigger:true,conditions:[],actions:[{template_id:'current_B'}],revision:1}};
 const writes=[];
 const respond=call=>{
  const {endpoint,params}=call;
  if(endpoint==='automation/rules/list')return {code:0,data:{...d.status(),rules:Object.values(rules)}};
  if(endpoint==='automation/rules/get')return {code:0,data:{...rules[params.id],active_version:version(1)}};
  if(endpoint==='automation/actions/list')return {code:0,data:{...d.status(),templates}};
  if(endpoint==='automation/rules/update'||endpoint==='automation/rules/add'){writes.push(call);rules[params.id]={...params,revision:1};return {code:0,data:d.status({saved:true})};}
  return d.respond(call);
 };
 return {d,templates,rules,writes,respond,inline};
}
async function ruleBatchPage(page) {
 if(process.env.RULE_MODAL_BASELINE_APP){
  let served=0;await page.route(url=>new URL(url).pathname==='/js/controllers.js',route=>{served++;return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(process.env.RULE_MODAL_BASELINE_APP,'utf8')});});
  await page.reload();await page.waitForFunction(()=>i18n.isReady());await page.evaluate(()=>closeLoginModal());assert.equal(served,1,'archived app source was actually served for this trigger');
 }
 await automation(page);
}
for(const language of ['zh-CN','en-US']) {
 for(const outcome of ['success','failure'])for(const target of ['edit','new'])test(`${language}: F51 old multi-action ${outcome} batch cannot enter ${target} rule`,async()=>{
  const f=ruleBatchFixture();
  await kit.withPage(language,f.respond,async({page})=>{
   await ruleBatchPage(page);
   let release,reached;const gate=new Promise(resolve=>release=resolve),paused=new Promise(resolve=>reached=resolve);let first=true;
   await page.route('**/api/v1/automation/actions/list',async route=>{
    if(first){first=false;reached();await gate;await route.fulfill({json:outcome==='success'?{code:0,data:{...f.d.status(),templates:f.templates}}:{code:7,message:'synthetic old list failure',data:f.d.status()}});}
    else await route.fulfill({json:{code:0,data:{...f.d.status(),templates:f.templates}}});
   });
   await page.locator('#rules-list .sc-edit').first().click();await paused;
   await page.evaluate(()=>{window.__oldRuleBatch=document.getElementById('add-rule-modal');});
   await page.locator('#add-rule-modal .sf button:not(.primary)').click();
   if(target==='edit')await page.locator('#rules-list .sc-edit').nth(1).click();
   else {
    await page.locator('#rule-create').click();
    assert(await page.locator('#rule-id').isHidden());await page.locator('#rule-name').fill('New current rule');
    await page.click('[data-remove]');
    await page.click('[data-add-step=log]');
    await page.fill('[data-step=message]','New log');
   }
   await page.waitForFunction(()=>document.querySelectorAll('#add-rule-modal .action-row').length===1);
   const currentId=await page.locator('#rule-id').inputValue();
   if(target==='new')assert.match(currentId,/^rule_[a-f0-9]+$/);else assert.equal(currentId,'B');
   release();await page.waitForFunction(()=>__oldRuleBatch.dataset.loading==='false');
   assert.equal(await page.locator('#add-rule-modal .action-row').count(),1,'the remaining old batch never appends its inline or template tail');
   assert.deepEqual(await page.locator('#add-rule-modal .action-template-id').evaluateAll(nodes=>nodes.map(node=>node.value)),target==='edit'?['current_B']:[]);
   await page.locator('#add-rule-modal .sf .primary').click();
   await page.waitForFunction(()=>!document.getElementById('add-rule-modal'));
   assert.equal(f.writes.length,1);assert.equal(f.writes[0].params.id,currentId);
   assert.deepEqual(f.writes[0].params.actions.map(action=>action.template_id||action.type),target==='edit'?['current_B']:['log']);
  });
 });
 test(`${language}: F51 current multi-action batch saves and reopens in order with inline and repeat fields`,async()=>{
  const f=ruleBatchFixture();
  await kit.withPage(language,f.respond,async({page})=>{
   await ruleBatchPage(page);await page.locator('#rules-list .sc-edit').first().click();
   await page.waitForFunction(()=>document.getElementById('add-rule-modal')?.dataset.loading==='false');
   assert.equal(await page.locator('#add-rule-modal .action-row').count(),4);
   await page.locator('#rule-name').fill('Kept multi-action order');await page.locator('#add-rule-modal .sf .primary').click();
   await page.waitForFunction(()=>!document.getElementById('add-rule-modal'));
   const actions=f.writes[0].params.actions;
   assert.deepEqual(actions.map(action=>action.template_id||action.type),['late_A1','cli','late_A2','late_A3']);assert.deepEqual(actions[1],f.inline);
   assert.equal(actions[0].delay_ms,123);assert.equal(actions[0].repeat_mode,'count');assert.equal(actions[0].repeat_count,3);assert.equal(actions[0].repeat_interval_ms,0);assert.equal(actions[0].condition.value,false);
   assert.equal(actions[2].delay_ms,456);assert.equal(actions[2].repeat_mode,'while_true');assert.equal(actions[2].repeat_interval_ms,2345);
   await page.locator('#rules-list .sc-edit').first().click();await page.waitForFunction(()=>document.getElementById('add-rule-modal')?.dataset.loading==='false');
   assert.deepEqual(await page.locator('#add-rule-modal .action-template-id').evaluateAll(nodes=>nodes.map(node=>node.value)),['late_A1','late_A2','late_A3']);
   assert.match(await page.locator('#add-rule-modal [data-inline="true"] [data-step=command]').inputValue(),/synthetic --inline/);
  });
 });
}


const quickRulesRoute = '**/api/v1/automation/rules/list';
function quickRules(id, revision) {
    return {code:0, data:{loaded:true, active_version:version(revision), load_error:'',
        rules:[{id, name:id, enabled:true, allow_manual_trigger:true, show_on_dashboard:true}]}};
}
async function openQuickActions(page) {
    await page.evaluate(async () => { await loadSystemPage(); stopSystemPageTimers(); });
}

test('quick actions keep the card and version from the newest same-page response', async () => {
    await kit.withPage('en-US', fixture().respond, async ({page}) => {
        await openQuickActions(page);
        let hold;
        const first = new Promise(resolve => { hold = resolve; });
        await page.route(quickRulesRoute, route => route.fulfill({json:quickRules('current-card', 2)}));
        await page.route(quickRulesRoute, route => { hold(route); }, {times:1});

        const oldRead = page.evaluate(() => refreshQuickActions());
        const oldRoute = await first;
        await page.evaluate(() => refreshQuickActions());
        await oldRoute.fulfill({json:quickRules('old-card', 1)});
        await oldRead;

        assert.equal(await page.locator('#quick-action-current-card').isVisible(), true);
        assert.equal(await page.locator('#quick-action-old-card').count(), 0);
        assert.equal(await page.evaluate(() => configurationList('quick-rules').version), version(2));
    });
});

test('quick actions keep the last loaded version when the rules API fails', async () => {
    await kit.withPage('en-US', fixture().respond, async ({page}) => {
        await openQuickActions(page);
        await page.route(quickRulesRoute, route => route.fulfill({json:quickRules('current-card', 1)}), {times:1});
        await page.evaluate(() => refreshQuickActions());
        assert.equal(await page.evaluate(() => configurationList('quick-rules').version), version(1));

        await page.route(quickRulesRoute, route => route.fulfill({json:{code:7, message:'configuration_unavailable'}}));
        await page.evaluate(() => refreshQuickActions());
        assert.equal(await page.locator('#quick-actions-grid .t-note').isVisible(), true);
        assert.equal(await page.evaluate(() => configurationList('quick-rules').version), version(1));
    });
});

test('inline rules use typed flat steps, reload in order and trigger the displayed version', async () => {
    const d = fixture(), writes = [], triggers = [];
    let saved;
    const ok = data => ({code:0,data:{...d.status(),...data}});
    const respond = call => {
        const {endpoint,params} = call;
        if (endpoint === 'ssh/commands/list') return ok({commands:[{id:'cmd',host_id:'host',name:'Check',command:'true'}]});
        if (endpoint === 'automation/variables/list') return ok({variables:[
            {name:'target',type:'int',value:0,readonly:false},{name:'system',type:'int',readonly:true}]});
        if (endpoint === 'automation/rules/list') return ok({rules:saved?[saved]:[]});
        if (endpoint === 'automation/rules/get') return ok(saved);
        if (endpoint === 'automation/rules/trigger') {triggers.push(params);return ok({});}
        if (endpoint === 'automation/rules/add' || endpoint === 'automation/rules/update') {
            writes.push(params);
            const {active_version,expected_revision,...rule} = params;
            saved = {...rule,revision:++d.state.revision};
            return ok({saved:true});
        }
        return d.respond(call);
    };
    await kit.withPage('zh-CN',respond,async ({page,errors})=>{
        page.setDefaultTimeout(4000);
        await automation(page);
        await page.click('#rule-create');
        assert(await page.evaluate(()=>document.activeElement.closest('.sheet') !== null));
        await page.fill('#rule-name','Six steps');
        const conditions = [['eq',1],['ne',2],['lt',2],['le',1],['gt',0],['ge',1],['contains','ok']];
        await page.evaluate(list=>{
            for(const [operator,value] of list) addConditionRow({variable:operator==='contains'?'status_text':'mode_value',operator,value});
        },conditions);
        for(const kind of ['ssh_cmd_ref','cli','set_var','log','webhook']) await page.click('[data-add-step='+kind+']');
        const control = key => page.locator('[data-step="'+key+'"]');
        await choose(control('ctrl_type'),'7');
        await choose(control('filter'),'wave');
        await control('param-angle').fill('0');
        await control('param-speed').fill('80');
        await choose(control('cmd_id'),'cmd');
        await control('command').fill('help');
        await choose(control('variable'),'target');
        assert.equal(await control('variable').locator('option[value=system]').count(),0);
        await control('value').fill('82');
        await control('message').fill('ready');
        await control('url').fill('https://example.invalid/notify');
        await control('body_template').fill('{"ok":true}');
        await page.click('#add-rule-modal .sf .primary');
        await page.waitForSelector('#add-rule-modal',{state:'detached'});
        const first=writes[0];
        assert.equal(first.active_version,version(1));
        assert.match(first.id,/^rule_[0-9a-f]+$/);
        assert.deepEqual(first.conditions.map(c=>[c.operator,c.value]),conditions);
        assert.deepEqual(first.actions.map(a=>a.type),['led','ssh_cmd_ref','cli','set_var','log','webhook']);
        for(const a of first.actions) for(const key of ['template_id','led','ssh_ref','cli','set_var','log','webhook']) assert(!Object.hasOwn(a,key));
        const [led,ssh,cli,set,log,hook]=first.actions;
        assert.equal(led.ctrl_type,7);assert.deepEqual(led.filter_params,{speed:80,angle:0});
        assert.equal(ssh.cmd_id,'cmd');assert.equal(cli.command,'help');
        assert.equal(set.value,82);assert.equal(set.value_type,2);assert.equal(log.level,3);
        assert.equal(hook.body_template,'{"ok":true}');
        await page.click('.sc-edit');
        await page.waitForFunction(()=>document.querySelector('[data-step=cmd_id]')?.value==='cmd');
        await page.fill('#rule-name','Renamed');
        await page.click('#add-rule-modal .sf .primary');
        await page.waitForSelector('#add-rule-modal',{state:'detached'});
        assert.deepEqual(writes[1].actions,first.actions);
        assert.equal(writes[1].expected_revision,2);
        await page.click('.sc-play');
        await kit.toastIs(page,'success');
        assert.deepEqual(triggers,[{id:first.id,active_version:version(3)}]);
        await page.click('[data-action="duplicate-rule"]');
        await page.waitForSelector('#add-rule-modal');
        assert.equal(await page.isChecked('#rule-enabled'),false);
        assert.equal(await page.isChecked('#rule-show-dashboard'),false);
        assert.notEqual(await page.inputValue('#rule-id'),first.id);
        assert.deepEqual(errors,[]);
    });
});

test('en-US: a 42-byte rule name can be copied and saved without renaming', async () => {
    const {rules, respond, writes} = ruleBatchFixture();
    const name = 'R'.repeat(42);
    rules.B.name = name;
    await kit.withPage('en-US', respond, async ({page}) => {
        await automation(page);
        await page.evaluate(() => duplicateRule('B'));
        await page.locator('#add-rule-modal[data-loading="false"]').waitFor();
        await page.evaluate(() => submitAddRule());
        assert.equal(writes.length, 1);
        assert.equal(writes[0].endpoint, 'automation/rules/add');
        assert.equal(writes[0].params.name, name + ' copy');
    });
});

test('en-US: the rule name field has an accessible name', async () => {
    await kit.withPage('en-US', fixture().respond, async ({page}) => {
        await automation(page);
        await page.getByRole('button', {name:'New rule', exact:true}).click();
        const field = page.getByRole('textbox', {name:'Rule name', exact:true});
        assert.equal(await page.locator('#rule-name').and(field).count(), 1);
    });
});

async function editInlineRule(actions, check, variables) {
    const d = fixture();
    let rule = {id:'lights',name:'Lights',enabled:true,manual_trigger:true,revision:1,actions};
    const ok = data => ({code:0,data:d.status(data)});
    await kit.withPage('zh-CN', call => {
        if (variables && call.endpoint === 'automation/variables/list') return ok({variables});
        if (call.endpoint === 'automation/rules/list') return ok({rules:[rule]});
        if (call.endpoint === 'automation/rules/get') return ok(rule);
        if (call.endpoint === 'automation/rules/update') {
            rule = {...rule,actions:call.params.actions,revision:++d.state.revision};
            return ok({saved:true});
        }
        return d.respond(call);
    }, async ({page,calls}) => {
        page.setDefaultTimeout(5000);
        await automation(page);
        const field = (n,key) => page.locator('#actions-container .action-row').nth(n).locator(`[data-step="${key}"]`);
        const open = async () => {
            await page.click('.sc-edit');
            await page.locator('#actions-container .action-row').last().waitFor({state:'attached'});
        };
        await open();
        await check(field, async () => {
            await page.click('#add-rule-modal .sf .primary');
            await page.locator('#add-rule-modal').waitFor({state:'detached'});
            await open();
            return rule.actions;
        }, page, calls);
    });
}

// The host execution test registers these same variables and executes the expected actions.
const assignments = require('./set-var.json');
const assignmentVariables = assignments.variables.map(({name,value_type,readonly}) =>
    ({name,type:['null','bool','int','float','string'][value_type],readonly:!!readonly}));

test('set_var retargeting uses the final target type and preserves same-type strings', async () => {
    const steps = [
        ['flag',true,1], ['label','82',4], ['label','true',4],
        ['counter',1,3], ['counter',1,2], ['status_text','line1\nline2',4]
    ].map(([variable,value,value_type])=>({type:'set_var',variable,value,value_type}));
    await editInlineRule(steps, async (field,save,page) => {
        for (const [i,a] of assignments.actions.entries()) await choose(field(i,'variable'),a.variable);
        assert.deepEqual(await save(),assignments.actions);
        await choose(field(5,'variable'),'flag');
        await choose(field(5,'variable'),'label');
        const last=page.locator('#actions-container .action-row').last();
        await last.locator('.step-options summary').click();
        await last.locator('.action-delay').fill('5');
        const expected=structuredClone(assignments.actions);
        expected[5].delay_ms=5;
        assert.deepEqual(await save(),expected);
    },assignmentVariables);
});

test('renaming a rule preserves missing and read-only set_var targets even while choices load', async () => {
    const actions = ['missing','system'].map(variable=>({type:'set_var',variable,value:1,value_type:2}));
    await editInlineRule(actions, async (field,save,page,calls) => {
        await field(0,'variable').locator('option[value=missing]').waitFor({state:'attached'});
        await page.fill('#rule-name','Renamed');
        const pending = Promise.withResolvers();
        await page.route('**/api/v1/automation/variables/list*', route=>pending.resolve(route), {times:1});
        assert.deepEqual(await save(),actions);

        const request = await pending.promise;
        assert.equal(await field(0,'variable').inputValue(),'');
        await page.fill('#rule-name','Still loading');
        assert.deepEqual(await save(),actions);
        await request.continue();
        assert.deepEqual(calls.filter(c=>c.endpoint==='automation/rules/update').map(c=>c.params.name),
            ['Renamed','Still loading']);
    },assignmentVariables);
});

test('set_var validates the final pair in both edit orders and rejects unavailable targets', async () => {
    const action={type:'set_var',variable:'label',value:'abc',value_type:4};
    await editInlineRule([action,action], async (field,save,page,calls) => {
        const submit = () => page.click('#add-rule-modal .sf .primary');
        await choose(field(0,'variable'),'counter');
        await submit();
        assert.equal(await field(0,'value').getAttribute('aria-invalid'),'true');
        await field(0,'value').fill('82');
        await field(1,'value').fill('bad');
        await choose(field(1,'variable'),'counter');
        await submit();
        assert.equal(await field(1,'value').getAttribute('aria-invalid'),'true');
        await choose(field(1,'variable'),'label');
        await field(1,'value').fill('82');
        await choose(field(1,'variable'),'counter');
        assert(!calls.some(c=>c.endpoint==='automation/rules/update'));
        assert.deepEqual(await save(),[assignments.actions[1],assignments.actions[1]]);
    },assignmentVariables);
    for (const variable of ['system','missing']) {
        await editInlineRule([{...action,variable}],async(field,save,page,calls)=>{
            await choose(field(0,'variable'),'label');
            await choose(field(0,'variable'),variable);
            assert.deepEqual(await save(),[{...action,variable}]);
            await field(0,'value').fill('changed');
            await page.click('#add-rule-modal .sf .primary');
            assert.equal(calls.filter(c=>c.endpoint==='automation/rules/update').length,1);
            assert.equal(await field(0,'variable').getAttribute('aria-invalid'),'true');
        },assignmentVariables);
    }
});

test('only active repeat controls validate and replace saved timing', async () => {
    const action={type:'log',level:3,message:'ready',repeat_mode:'count',repeat_count:2,repeat_interval_ms:250,
        condition:{variable:'flag',operator:'eq',value:true,value_type:1}};
    await editInlineRule([action], async (field,save,page) => {
        const mode=page.locator('.action-repeat-mode'), count=page.locator('.action-repeat-count');
        const interval=page.locator('.action-repeat-interval');
        await count.fill('256');
        await page.click('#add-rule-modal .sf .primary');
        assert.equal(await count.getAttribute('aria-invalid'),'true');
        await choose(mode,'while_true');
        assert(await count.isDisabled());
        assert(await interval.isEnabled());
        await interval.fill('65536');
        await page.click('#add-rule-modal .sf .primary');
        assert.equal(await interval.getAttribute('aria-invalid'),'true');
        await choose(mode,'once');
        assert(await interval.isDisabled());
        assert.deepEqual(await save(),[{...action,repeat_mode:'once'}]);
        assert(await count.isDisabled() && await interval.isDisabled());
        await choose(mode,'count');
        await count.fill('256');
        await choose(mode,'while_true');
        await interval.fill('65535');
        assert.deepEqual(await save(),[{...action,repeat_mode:'while_true',repeat_interval_ms:65535}]);
        await page.uncheck('.boolean-field:has(.action-has-condition) [role=switch]');
        assert.equal(await mode.inputValue(),'once');
        assert(await count.isDisabled() && await interval.isDisabled());
        assert(!Object.hasOwn((await save())[0],'condition'));
    });
});

test('editing a saved webhook keeps its HTTP method and leaves unsupported methods read-only', async () => {
    const actions = ['get','PuT','PATCH',''].map(method =>
        ({type:'webhook',method,url:'https://example.invalid/old',body_template:'a\r\nb'}));
    await editInlineRule(actions, async (field, save, page) => {
        assert.equal(await field(0,'method').inputValue(),'GET');
        assert.equal(await field(1,'method').inputValue(),'PUT');
        assert.equal(await page.locator('.action-row .sc-legacy').count(),2);
        const url = 'https://example.invalid/new';
        await field(0,'url').fill(url);
        await field(1,'body_template').fill('new');
        assert.deepEqual(await save(), [{...actions[0],url},{...actions[1],body_template:'new'},...actions.slice(2)]);
    });
});

test('saved log levels display INFO and only explicit level edits change them', async () => {
    const actions = [{level:0},{level:5},{}].map(a=>({type:'log',message:'\nhello',...a}));
    await editInlineRule(actions, async (field, save) => {
        for (const i of [0,1,2]) assert.equal(await field(i,'level').inputValue(),'3');
        assert.equal(await field(1,'message').inputValue(),'\nhello');
        await field(0,'message').fill('changed');
        await choose(field(1,'level'),'2');
        await field(2,'message').fill('new');
        assert.deepEqual(await save(), [{...actions[0],message:'changed'},{...actions[1],level:2},{...actions[2],message:'new'}]);
    });
});

test('inline LED fills keep the decoded pixel on color edits and use all pixels for a new fill', async () => {
    const fill = {type:'led',device:'matrix',ctrl_type:0,r:255,g:0,b:0};
    const actions = [fill, ...[0,17,255].map(index => ({...fill,index})), {...fill,ctrl_type:2,brightness:80}];
    await editInlineRule(actions, async (field, save) => {
        for (const [n,index] of [0,0,17,255].entries()) {
            assert.equal(await field(n,'index').inputValue(), String(index));
            await field(n,'color').fill('#00ff00');
        }
        await choose(field(4,'ctrl_type'),'0');
        const saved = await save();
        assert.deepEqual(saved.map(a => a.index), [undefined,0,17,255,255]);
        assert.deepEqual(saved.slice(0,4).map(a => a.g), [255,255,255,255]);
        assert.equal(await field(0,'index').inputValue(), '0');
    });
});

test('inline LED QR edits consume legacy colors and backgrounds without rewriting untouched steps', async () => {
    const qr = {type:'led',device:'matrix',ctrl_type:6,qr_text:'Example',qr_bg_image:'/sdcard/old.png'};
    const actions = [
        {...qr,qr_fg:'#ff0000',qr_color_set:false,color:'#ffffff',image_path:'/sdcard/conflict.png',delay_ms:12},
        {...qr,qr_fg:'000000',r:255,g:255,b:255},
        {...qr,qr_fg:'rgb(12,34,56)',qr_bg_image:'',image_path:'/sdcard/conflict.png'},
        {...qr,qr_fg:'Green'},
        {...qr,qr_fg:'#112233'},
        {...qr,qr_fg:'black',qr_color_set:false,color:'#ffffff'},
        {...qr,qr_color_set:false,r:255,g:0,b:0},
        {...qr,r:0,g:0,b:0}
    ];
    await editInlineRule(actions, async (field, save) => {
        for (const [n,color] of ['#ff0000','#000000','#0c2238','#00ff00'].entries()) {
            assert(await field(n,'qr_color_set').isChecked());
            assert.equal(await field(n,'color').inputValue(), color);
        }
        assert.equal(await field(0,'image_path').inputValue(), qr.qr_bg_image);
        assert.equal(await field(2,'image_path').inputValue(), '');
        await field(0,'color').fill('#0000ff');
        await field(0,'image_path').fill('/sdcard/new.png');
        await field(1,'qr_color_set').locator('..').locator('[role=switch]').uncheck();
        await field(1,'image_path').fill('');
        await field(2,'color').fill('#000000');
        await field(3,'qr_text').fill('Updated');
        for (const i of [5,6,7]) await field(i,'qr_text').fill('New value');
        const saved = await save();
        const [changed,cleared,black] = saved;
        for (const a of [changed,cleared,black]) assert(!Object.hasOwn(a,'qr_fg'));
        for (const a of [changed,cleared]) assert(!Object.hasOwn(a,'qr_bg_image'));
        assert(!Object.hasOwn(changed,'color'));
        assert.deepEqual([changed.r,changed.g,changed.b,changed.image_path,changed.delay_ms], [0,0,255,'/sdcard/new.png',12]);
        assert.equal(cleared.qr_color_set, false);
        assert.equal(cleared.image_path, '');
        for (const key of ['r','g','b']) assert(!Object.hasOwn(cleared,key));
        assert.deepEqual([black.qr_color_set,black.r,black.g,black.b,black.qr_bg_image], [true,0,0,0,'']);
        assert.equal(await field(2,'image_path').inputValue(),'');
        assert.deepEqual(saved.slice(3), actions.slice(3).map((a,i) =>
            i === 1 ? a : {...a,qr_text:i === 0 ? 'Updated' : 'New value'}));
        assert.equal(await field(3,'color').inputValue(),'#00ff00');
        for (const i of [5,6,7]) assert.equal(await field(i,'qr_color_set').isChecked(),i !== 7);
        assert.equal(await field(0,'color').inputValue(), '#0000ff');
        assert.equal(await field(0,'image_path').inputValue(), '/sdcard/new.png');
        assert(!await field(1,'qr_color_set').isChecked());
        assert(await field(2,'qr_color_set').isChecked());
    });
});

async function deviceChoice(field,id,inspect=false){
    const page=field.page();
    const trigger=field.locator('..').locator('button').first();
    await trigger.click();
    const option=page.getByRole('option',{name:await page.evaluate(id=>stepLabel(id),id),exact:true});
    await option.waitFor({timeout:3500});
    const disabled=await option.isDisabled();
    if(inspect){
        await page.keyboard.press('Escape');
    } else {
        assert.equal(disabled,false);
        await option.click();
    }
    await option.waitFor({state:'hidden',timeout:3000});
    return disabled;
}

test('LED: six legacy and current actions keep their effects and colors across two saves', async () => {
    const actions = [
        {type:'led',device:'board',effect:'rainbow'},
        {type:'led',device:'board',ctrl_type:0,effect:'breathing'},
        {type:'led',device:'board',ctrl_type:1,effect:'sparkle'},
        {type:'led',device:'board',ctrl_type:0,index:17,color:'ff0000'},
        {type:'led',device:'matrix',ctrl_type:4,text:'A',speed:30,color:'ff0000'},
        {type:'led',device:'board',ctrl_type:0,index:2,color:'Green'}
    ];
    await editInlineRule(actions, async (field, save) => {
        for (let n=0; n<3; n++) {
            assert.equal(await field(n,'ctrl_type').inputValue(), '1');
            assert.equal(await field(n,'effect').inputValue(), actions[n].effect);
            await deviceChoice(field(n,'device'),'matrix');
        }
        await field(3,'index').fill('9');
        await field(4,'text').fill('B');
        await field(5,'index').fill('9');
        const saved = await save();
        assert.deepEqual(saved, actions.map((a,n) =>
            n < 3 ? {...a,device:'matrix'} : n === 4 ? {...a,text:'B'} : {...a,index:9}));
        for (let n=0; n<3; n++) assert.equal(await field(n,'effect').inputValue(), actions[n].effect);
        for (let n=3; n<6; n++) assert.equal(await field(n,'color').inputValue(), n===5?'#00ff00':'#ff0000');
        assert.deepEqual(await save(), saved);
    });
});

test('LED: editing all ten modes preserves unrelated fields, zero values and timing', async () => {
    const common = {type:'led',device:'matrix',delay_ms:20,async:true,repeat_mode:'count',repeat_count:2,
        repeat_interval_ms:150,condition:{variable:'temperature',operator:'ge',value:10,value_type:2}};
    const steps = [
        {index:17,color:'rgb(12,34,56)'}, {effect:'fire'}, {device:'board'}, {},
        {text:'A',font:'small',scroll:'left',loop:true,auto_pos:false,x:-2,y:3,color:'00DDAA'},
        {image_path:'/sdcard/old.png',center:false}, {qr_text:'old',qr_color_set:false,r:255,g:0,b:0},
        {filter:'wave',filter_params:{angle:0,speed:70,amplitude:125}}, {}, {}
    ].map((fields,ctrl_type)=>({...common,ctrl_type,...fields}));
    await editInlineRule(steps, async (field,save,page) => {
        const rows=page.locator('#actions-container .action-row');
        assert.equal(await rows.locator('.sc-legacy').count(),0);
        assert.equal(await field(2,'brightness').inputValue(),'0');
        assert.equal(await field(4,'speed').inputValue(),'0');
        assert.equal(await field(0,'color').inputValue(),'#0c2238');
        assert(await field(6,'qr_color_set').isChecked());
        await deviceChoice(field(0,'device'),'board');
        await choose(field(1,'effect'),'rain');
        await deviceChoice(field(2,'device'),'touch');
        await deviceChoice(field(3,'device'),'board');
        await field(4,'text').fill('${label}');
        await field(5,'image_path').fill('/sdcard/${image}.png');
        await field(6,'qr_text').fill('${url}');
        await field(7,'param-speed').fill('90');
        for (const i of [8,9]) await rows.nth(i).locator('.action-delay').fill('35');
        const saved=await save();
        for (const [i,s] of saved.entries()) {
            assert.deepEqual([s.ctrl_type,s.async,s.delay_ms,s.repeat_mode,s.repeat_count,s.repeat_interval_ms,s.condition],
                [i,true,i<8?20:35,'count',2,150,common.condition]);
        }
        assert.deepEqual(saved[0],{...steps[0],device:'board'});
        assert.equal(saved[1].effect,'rain');
        assert.deepEqual(saved[2],{...steps[2],device:'touch'});
        assert.equal(await field(2,'brightness').inputValue(),'0');
        assert.equal(saved[3].device,'board');
        assert.deepEqual(saved[4],{...steps[4],text:'${label}'});
        assert.equal(await field(4,'speed').inputValue(),'0');
        assert.deepEqual([saved[5].image_path,saved[5].center],['/sdcard/${image}.png',false]);
        assert.deepEqual(saved[6],{...steps[6],qr_text:'${url}'});
        assert(await field(6,'qr_color_set').isChecked());
        assert.deepEqual(saved[7].filter_params,{angle:0,speed:90,amplitude:125});
        assert.deepEqual(saved.slice(8),steps.slice(8).map(s=>({...s,delay_ms:35})));
        assert.equal(await rows.locator('.sc-legacy').count(),0);
        assert.deepEqual(await save(),saved);
    });
});

test('LED: unrepresentable values stay read-only, preserve async and allow explicit replacement', async () => {
    const actions=[
        {ctrl_type:0,effect:'${led.mode}',r:255,g:0,b:0},
        {ctrl_type:7,filter:'${led.filter}'}, {ctrl_type:7,filter:'unknown'},
        {ctrl_type:1,effect:'${name}'}, {ctrl_type:1,effect:'chase'},
        {ctrl_type:0,effect:'unknown'}, {ctrl_type:0,color:'green '}, {ctrl_type:0,color:''},
        {ctrl_type:4,text:'A',color:'invalid'}, {ctrl_type:6,qr_text:'B',qr_fg:'ff0000 '},
        {ctrl_type:7,filter:'stop'}, {ctrl_type:0,color:'#xyz'},
        {ctrl_type:4,text:'Keep',speed:101}, {ctrl_type:0,color:'rgb(0,0,999)'}
    ].map(s=>({type:'led',device:'matrix',async:true,delay_ms:5,repeat_mode:'count',repeat_count:2,
        repeat_interval_ms:100,condition:{variable:'ready',operator:'eq',value:true,value_type:1},...s}));
    await editInlineRule(actions, async (field, save, page) => {
        const rows=page.locator('#actions-container .action-row');
        assert.equal(await rows.locator('.sc-legacy').count(),actions.length);
        assert.equal(await rows.locator('.sc-fields,.step-async').count(),0);
        await page.fill('#rule-name','Renamed');
        assert.deepEqual(await save(),actions);
        await rows.nth(0).locator('.action-delay').fill('600');
        await rows.nth(1).locator('.action-repeat-count').fill('3');
        await rows.nth(2).locator('.boolean-field:has(.action-has-condition) [role=switch]').uncheck();
        const expected=structuredClone(actions);
        expected[0].delay_ms=600;
        expected[1].repeat_count=3;
        delete expected[2].condition;
        assert.deepEqual(await save(),expected);
        await rows.first().locator('[data-repair]').click();
        await rows.first().locator('[data-replace-step=led]').click();
        await deviceChoice(field(0,'device'),'touch');
        const [replacement]=await save();
        assert.deepEqual([replacement.device,replacement.ctrl_type,replacement.index,replacement.delay_ms],['touch',0,255,600]);
        assert(!Object.hasOwn(replacement,'effect'));
        assert.deepEqual(replacement.condition,actions[0].condition);
    });
});

test('LED: switching devices keeps live input, blocks incompatible effects and preserves Matrix content', async () => {
    const steps = [{type:'led',device:'board',ctrl_type:1,effect:'chase'},
        {type:'led',device:'board',ctrl_type:1,effect:'breathing'},
        {type:'led',device:'matrix',ctrl_type:4,text:'Keep me'}];
    await editInlineRule(steps,async(field,save,page,calls)=>{
        await deviceChoice(field(0,'device'),'matrix');
        assert.equal(await field(0,'effect').inputValue(),'');
        assert.match(await field(0,'effect').locator('option:checked').innerText(), /追逐.*当前设备不支持/);
        await page.click('#add-rule-modal .sf .primary');
        assert.equal(await field(0,'effect').getAttribute('aria-invalid'),'true');
        assert(!calls.some(c=>c.endpoint==='automation/rules/update'));
        await deviceChoice(field(0,'device'),'board');
        assert.equal(await field(0,'effect').inputValue(),'chase');
        assert.equal(await field(0,'effect').getAttribute('aria-invalid'),null);
        await deviceChoice(field(0,'device'),'matrix');
        await choose(field(0,'effect'),'fire');
        await choose(field(1,'effect'),'sparkle');
        await deviceChoice(field(1,'device'),'touch');
        assert.equal(await field(1,'effect').inputValue(),'sparkle');
        for (const id of ['board','touch'])
            assert(await deviceChoice(field(2,'device'),id,true));
        const saved=await save();
        assert.deepEqual(saved.map(a=>a.effect),['fire','sparkle',undefined]);
        assert.deepEqual(saved[2],steps[2]);
        await choose(field(0,'ctrl_type'),'0');
        const [solid]=await save();
        assert.equal(solid.index,255);
        assert(!Object.hasOwn(solid,'effect'));
    });
});

test('LED: new blank Matrix steps can switch device until content is entered', async () => {
    const d=fixture();
    await kit.withPage('en-US',d.respond,async({page})=>{
        await automation(page);
        await page.click('#rule-create');
        const control=k=>page.locator('#actions-container [data-step="'+k+'"]');
        for(const [mode,key] of [[5,'image_path'],[4,'text'],[6,'qr_text']]){
            if(mode!==5)await choose(control('ctrl_type'),String(mode));
            const boardDisabled=()=>deviceChoice(control('device'),'board',true);
            assert(!await boardDisabled());
            await control(key).fill('content');
            assert(await boardDisabled());
            if (mode===5) {
                await page.locator('[data-device-field] button').click();
                assert.equal(await page.locator('[role=option][aria-disabled=true]').count(),2);
                await page.keyboard.press('Escape');
            }
            await control(key).fill('');
            assert(!await boardDisabled());
            await deviceChoice(control('device'),mode===4?'touch':'board');
            assert.equal(await control('ctrl_type').inputValue(),'0');
            assert.equal(await control('index').inputValue(),'255');
            await deviceChoice(control('device'),'matrix');
        }
        await choose(control('ctrl_type'),'2');
        assert.equal(await control('brightness').inputValue(),'160');
        await choose(control('ctrl_type'),'4');
        assert.equal(await control('speed').inputValue(),'50');
        await control('font').fill('pixel9x9');
        assert(await deviceChoice(control('device'),'touch',true));
    });
});

test('step limits, optional filters and unambiguous manual triggering',async()=>{
    const d=fixture();
    await kit.withPage('en-US',d.respond,async({page,errors})=>{
        await automation(page);
        await page.evaluate(()=>{showAddRuleModal();});
        const field = key => page.locator('[data-step="'+key+'"]');
        await page.fill('#rule-name','LED');
        await choose(field('ctrl_type'),'1');
        assert.equal(await field('color').count()+await field('speed').count(),0);
        await choose(field('ctrl_type'),'0');
        assert.equal(await field('brightness').count(),0);
        const read = () => page.evaluate(()=>readRuleStep(document.querySelector('.action-row')));
        assert.equal((await read()).index,255); assert(!('effect' in await read()));
        await choose(field('ctrl_type'),'4');
        await field('text').fill('Hello');
        assert.equal((await read()).text,'Hello');
        await choose(field('ctrl_type'),'6');
        await field('qr_text').fill('test');await choose(field('qr_ecc'),'72');
        assert.equal((await read()).qr_ecc,72);
        await choose(field('ctrl_type'),'7');
        const filters=await field('filter').locator('option').evaluateAll(nodes=>nodes.map(n=>n.value));
        assert.equal(filters.length,14);
        const params=new Set();
        for(const filter of filters){
            await choose(field('filter'),filter);
            for(const k of await page.locator('[data-step^="param-"]').evaluateAll(nodes=>nodes.map(n=>n.dataset.step)))params.add(k);
            assert(!('filter_params' in await read()));
        }
        assert.equal(params.size,13);
        await page.click('.step-options summary');
        assert(await page.locator('.action-repeat-mode option[value=while_true]').evaluate(e=>e.disabled));
        await page.fill('.action-delay','65536');assert.equal(await read(),null);
        await page.fill('.action-delay','65535');
        await choose(page.locator('.action-repeat-mode'),'count');
        await page.fill('.action-repeat-count','256');assert.equal(await read(),null);
        await page.fill('.action-repeat-count','255');
        await page.fill('.action-repeat-interval','65536');assert.equal(await read(),null);
        await page.fill('.action-repeat-interval','65535');assert.equal((await read()).repeat_count,255);
        await page.click('.sc-extra summary');await page.uncheck('.boolean-field:has(#rule-allow-manual) [role=switch]');
        await page.evaluate(()=>submitAddRule());
        assert.equal(await page.getAttribute('#rule-allow-manual','aria-invalid'),'true');
        assert(!d.state.calls.some(c=>c.endpoint==='automation/rules/add'));
        assert.deepEqual(errors,[]);
    });
});

test('locked rule cards permit saved SSH, CLI and template steps while keeping manual eligibility',async()=>{
    const d=fixture();
    const actions=[{type:'led',device:'board',ctrl_type:0,index:255},{type:'ssh_cmd_ref',cmd_id:'cmd'},
        {type:'ssh',host_ref:'host'},{type:'cli',command:' ssh --test'},{template_id:'shared'},{template_id:'shared'}];
    const rules=actions.map((step,i)=>({id:'r'+i,name:'Saved '+i,enabled:true,allow_manual_trigger:true,actions:[step]}));
    rules[5].allow_manual_trigger=false;
    rules.push({...rules[1],id:'off',enabled:false},{...rules[1],id:'unresolved',reference_unresolved:true},
        {...rules[1],id:'inactive',runtime_active:false});
    const locked = data=>({code:0,data:{...d.status(),maintenance_locked:true,...data}});
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='automation/config/status')return locked({});
        if(call.endpoint==='automation/rules/list')return locked({rules});
        if(call.endpoint==='automation/actions/list')return locked({templates:[{id:'shared',type:'ssh_cmd_ref',async:false,ssh_ref:{cmd_id:'cmd'}}]});
        return d.respond(call);
    },async({page,calls})=>{
        await automation(page);
        assert.deepEqual(await page.locator('.sc-play').evaluateAll(bs=>bs.map(b=>b.disabled)),
            [false,false,false,false,false,true,true,true,true]);
        assert.equal(await page.locator('.sc-foot button:enabled,.sc-top [role=switch]:enabled,#automation-status [role=switch]:enabled').count(),0);
        for (const button of await page.locator('.sc-play:enabled').all()) await button.click();
        await kit.toastIs(page,'success');
        assert.deepEqual(calls.filter(c=>c.endpoint==='automation/rules/trigger').map(c=>c.params),
            rules.slice(0,5).map(({id})=>({id,active_version:version(1)})));
        assert(!calls.some(c=>c.endpoint.startsWith('ssh/')));
        await page.click('#auto-sources');
        assert(await page.locator('#sources-modal #sources-add').isDisabled());
    });
});

test('legacy template references survive a rename, retry and rejected stale save without rewriting omitted switches',async()=>{
    const d=fixture(),writes=[];
    const original={id:'legacy',revision:2,name:'Original',manual_trigger:true,enabled:true,
        actions:[{template_id:'shared',delay_ms:0,async:false},{type:'gpio',pin:10,level:true}]};
    await kit.withPage('zh-CN',call=>{
        if(call.endpoint==='automation/rules/get')return {code:0,data:{...original,active_version:version(1)}};
        if(call.endpoint==='automation/actions/list')return {code:0,data:{...d.status(),templates:[{id:'shared',name:'Shared',type:'ssh_cmd_ref',async:false,ssh_ref:{cmd_id:'cmd'}}]}};
        if(call.endpoint==='automation/rules/update'){
            writes.push(call.params);
            return {code:4,message:writes.length===1?'storage_write_failed':'configuration_changed',data:d.status()};
        }
        return d.respond(call);
    },async({page})=>{
        await automation(page);
        await page.evaluate(()=>editRule('legacy'));
        await page.waitForSelector('.action-template-id',{state:'attached'});
        await page.fill('#rule-name','Renamed');
        for(let n=0;n<2;n++)await page.evaluate(()=>submitAddRule('legacy'));
        assert.equal(writes.length,2);
        for (const p of writes) {
            assert.equal(p.expected_revision,2);
            assert.equal(p.active_version,version(1));
            assert(!Object.hasOwn(p,'allow_manual_trigger') && !Object.hasOwn(p,'show_on_dashboard'));
            assert.deepEqual(p.actions,original.actions);
        }
        assert.equal(await page.inputValue('#rule-name'),'Renamed');
        assert(await page.isVisible('.configuration-edit-note'));
        assert(await page.isDisabled('#add-rule-modal .sf .primary'));
    });
});

test('saved rules use the stored revision and effective enabled state on both pages', async()=>{
    const d=fixture(), rules=[{}, {revision:1,enabled:true}, {revision:0,enabled:false}].map((row,i)=>({
        id:'r'+i,name:'Rule '+i,manual_trigger:true,allow_manual_trigger:true,show_on_dashboard:true,
        actions:[{type:'log',message:'test'}],...row
    }));
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='automation/rules/list')return {code:0,data:d.status({rules})};
        if(call.endpoint==='automation/rules/get')return {code:0,data:d.status(rules.find(r=>r.id===call.params.id))};
        return d.respond(call);
    },async({page,calls})=>{
        await automation(page);
        for(const rule of rules){
            await page.evaluate(r=>toggleRule(r.id,r.enabled===false),rule);
            const toggle=calls.filter(c=>/rules\/(enable|disable)$/.test(c.endpoint)).at(-1);
            assert.deepEqual(toggle.params,{id:rule.id,active_version:version(1),
                ...('revision' in rule && {expected_revision:rule.revision})});
            await page.evaluate(id=>editRule(id),rule.id);
            await page.waitForFunction(()=>document.getElementById('add-rule-modal')?.dataset.loading==='false');
            assert.equal(await page.isChecked('#rule-enabled'),rule.enabled!==false);
            await page.locator('details:has(#rule-cooldown) > summary').click();
            await page.fill('#rule-cooldown','1e3');
            await page.evaluate(id=>submitAddRule(id),rule.id);
            const {params}=calls.filter(c=>c.endpoint==='automation/rules/update').at(-1);
            assert.equal(params.expected_revision,rule.revision??0);
            assert.equal(params.active_version,version(1));
            assert.equal(params.cooldown_ms,1000);
        }
        assert.deepEqual(await page.locator('.sc-play').evaluateAll(bs=>bs.map(b=>b.disabled)),[false,false,true]);
        assert.deepEqual(await page.locator('.sc-top [role=switch]').evaluateAll(bs=>bs.map(b=>b.ariaChecked)),['true','true','false']);
        await openQuickActions(page);
        await page.evaluate(()=>refreshQuickActions());
        assert.deepEqual(await page.locator('.quick-action-card').evaluateAll(cs=>cs.map(c=>c.dataset.allowed)),['true','true','false']);
    });
});

test('command rename preserves stored timing, literal text and inactive fields, including an orphan',async()=>{
    const d=fixture(), writes=[];
    const service={host_id:'host',name:'Service',command:'nohup start\r\n',nohup:true,service_mode:true,
        ready_pattern:' READY ',service_fail_pattern:' Fail ',var_name:'out',timeout_sec:80,expect_pattern:' gone '};
    const commands=[
        {...service,id:'custom',ready_timeout_sec:65,ready_check_interval_ms:1500},
        {...service,id:'missing'},
        {...service,id:'zero',ready_timeout_sec:0,ready_check_interval_ms:0},
        {id:'plain',host_id:'host',name:'Plain',command:'true',expect_pattern:' OK ',timeout_sec:31},
        {id:'draft',host_id:'host',name:'Draft',command:'',enabled:false,service_mode:true,nohup:false},
        {id:'lost',host_id:'removed',name:'Lost',command:'true',enabled:false}
    ];
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='ssh/hosts/list')return {code:0,data:d.status({hosts:[{id:'host',host:'192.0.2.1',username:'test'}]})};
        if(call.endpoint==='ssh/commands/list')return {code:0,data:d.status({commands:commands.map(c=>({...c,orphan:c.id==='lost',runtime_instance:'abcd'}))})};
        if(call.endpoint==='ssh/commands/update'){writes.push(call.params);return {code:0,data:{id:call.params.id}};}
        return d.respond(call);
    },async({page})=>{
        await page.evaluate(()=>loadCommandsPage());
        for(const [i,c] of commands.entries()){
            if(c.id==='lost')await page.evaluate(()=>selectHost('__orphan__'));
            await page.evaluate(index=>editCommand(index),c.id==='lost'?0:i);
            await page.fill('#cmd-name','Renamed');
            await page.evaluate(()=>saveCommand());
            const p=writes[i];
            assert(p,c.id);
            for(const key of Object.keys(c))assert.equal(p[key],key==='name'?'Renamed':c[key],c.id+' '+key);
            assert.equal(p.ready_timeout_sec,c.ready_timeout_sec);
            assert.equal(p.ready_check_interval_ms,c.ready_check_interval_ms);
            assert.equal(p.icon,'');
            assert(!('orphan' in p || 'runtime_instance' in p));
        }
        await page.evaluate(()=>{selectHost('host');editCommand(3);});
        await page.check('#cmd-nohup [role=switch]');
        await page.check('#cmd-service-mode [role=switch]');
        await page.evaluate(()=>saveCommand());
        assert.equal(writes.length,commands.length);
        await page.fill('#cmd-ready-pattern',' Running ');
        await page.fill('#cmd-var-name','status');
        await page.evaluate(()=>saveCommand());
        const started=writes.at(-1);
        assert.equal(started.ready_pattern,' Running ');
        assert.equal(started.ready_timeout_sec,120);
        assert.equal(started.ready_check_interval_ms,5000);
        assert.equal(started.timeout_sec,31);
        await page.evaluate(()=>editCommand(0));
        await page.uncheck('#cmd-nohup [role=switch]');
        assert(await page.isHidden('#cmd-ready-timeout'));
        await page.check('#cmd-nohup [role=switch]');
        assert.equal(await page.inputValue('#cmd-ready-timeout'),'65');
    });
});

test('source rename preserves old decode defaults, literal fields and disabled drafts',async()=>{
    const d=fixture(),writes=[];
    const sources=[
        {id:'rest',type:'rest',rest_url:'',rest_method:'post',rest_auth:' token '},
        {id:'ws',type:'websocket',ws_uri:'ws://example.invalid',enabled:true},
        {id:'sio',type:'socketio',sio_url:'https://example.invalid',sio_event:' status ',enabled:false,reconnect_ms:1500,auto_discover:false},
        {id:'var',type:'variable',var_prefix:'out.',enabled:true}
    ];
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='automation/sources/list')return {code:0,data:d.status({sources})};
        if(call.endpoint==='automation/sources/update'){writes.push(call.params);return {code:0,data:{id:call.params.id}};}
        return d.respond(call);
    },async({page})=>{
        await automation(page);
        for(const s of sources){
            await page.evaluate(id=>editSource(id),s.id);
            assert.equal(await page.isChecked('#source-edit-enabled [role=switch]'),!!s.enabled);
            if(s.type!=='variable')assert.equal(await page.isChecked('#source-edit-auto [role=switch]'),s.auto_discover!==false);
            await page.fill('#source-edit-label','New');
            await page.evaluate(()=>saveSourceEdit());
        }
        assert.deepEqual(writes,[{id:'rest',enabled:false,poll_interval_ms:0},{id:'ws',reconnect_ms:0},
            {id:'sio'},{id:'var',poll_interval_ms:0}].map(p=>({...p,label:'New',active_version:version(1)})));
    });
});

test('command editor validates bytes, skips foreground matching and keeps a stable ID on retry',async()=>{
    const d=fixture(),writes=[];
    await kit.withPage('zh-CN',call=>{
        if(call.endpoint==='ssh/hosts/list')return {code:0,data:{...d.status(),hosts:Array.from({length:16},(_,i)=>({
            id:'host'+i,username:'test',host:'192.0.2.'+(i+1),port:22,online:true}))}};
        if(call.endpoint==='ssh/commands/add'){writes.push(call.params);return {code:4,message:'storage_write_failed',data:d.status()};}
        return d.respond(call);
    },async({page})=>{
        await page.evaluate(()=>loadCommandsPage());
        assert.equal(await page.locator('.host-card').count(),16);
        await page.click('.auto-bar #command-create');
        await page.fill('#cmd-name','模'.repeat(22));
        await page.fill('#cmd-command','echo ready');
        await page.evaluate(()=>saveCommand());
        assert.equal(writes.length,0);
        await page.fill('#cmd-name','模'.repeat(21));
        await page.evaluate(()=>document.getElementById('cmd-expect-pattern').value='ignored');
        await page.check('#cmd-nohup [role=switch]');
        await page.check('#cmd-service-mode [role=switch]');
        await page.fill('#cmd-ready-pattern','ready');
        await page.fill('#cmd-var-name','qwen');
        for(let n=0;n<2;n++)await page.evaluate(()=>saveCommand());
        assert.equal(writes.length,2);
        const [a,b]=writes;
        assert.deepEqual(a,b);assert.match(a.id,/^cmd_[0-9a-f]{16}$/);
        assert.equal(a.command,'echo ready');assert.equal(a.active_version,version(1));
        assert.equal(a.ready_timeout_sec,120);assert.equal(a.ready_check_interval_ms,5000);
        assert(!('expectPattern' in a || 'expect_pattern' in a));
        for(const invalid of ['-1','1.5','65536']){
            await page.fill('#cmd-ready-timeout',invalid);
            await page.evaluate(()=>saveCommand());
        }
        assert.equal(writes.length,2);
        await page.fill('#cmd-ready-timeout','0');
        await page.fill('#cmd-ready-interval','1e3');
        await page.evaluate(()=>saveCommand());
        assert.equal(writes.length,3);
        assert.equal(writes[2].ready_timeout_sec,0);
        assert.equal(writes[2].ready_check_interval_ms,1000);
    });
});

test('source intervals use the validated numeric value for polling and reconnection',async()=>{
    const d=fixture();
    await kit.withPage('en-US',d.respond,async({page,calls})=>{
        await automation(page);
        for(const [type,address,url,interval] of [['rest','rest-url','http://example.invalid','interval'],
            ['websocket','ws-uri','ws://example.invalid','ws-reconnect']]){
            await page.evaluate(type=>{showAddSourceModal();switchSourceType(type);},type);
            await page.fill('#source-label',type);
            await page.fill('#source-'+address,url);
            await page.fill('#source-'+interval,'1e3');
            await page.evaluate(()=>submitAddSource());
        }
        const [rest,ws]=calls.filter(c=>c.endpoint==='automation/sources/add');
        assert.equal(rest.params.poll_interval_ms,1000);
        assert.equal(ws.params.reconnect_ms,1000);
    });
});

test('SSH data sources watch an existing prefix without running a command or copying its text',async()=>{
    const d=fixture(),writes=[];
    await kit.withPage('en-US',call=>{
        const ok = data=>({code:0,data:{...d.status(),...data}});
        if(call.endpoint==='ssh/hosts/list')return ok({hosts:[{id:'host',username:'test',host:'192.0.2.1'}]});
        if(call.endpoint==='ssh/commands/list')return ok({commands:[{id:'empty',name:'No output'},{id:'read',name:'Query',command:'true',var_name:'result'}]});
        if(call.endpoint==='automation/sources/add'){writes.push(call.params);return ok({saved:true});}
        return d.respond(call);
    },async({page,calls})=>{
        await automation(page);
        await page.evaluate(()=>{showAddSourceModal();switchSourceType('variable');});
        await choose(page.locator('#source-ssh-host'),'host');
        await choose(page.locator('#source-ssh-cmd'),{label:'Query'});
        assert.equal(await page.locator('#source-ssh-cmd option').count(),2);
        await page.fill('#source-var-interval','1e2');
        await page.evaluate(()=>submitAddSource());
        assert.equal(writes.length,1);
        assert.equal(writes[0].ssh_host_id,'host');assert.equal(writes[0].var_prefix,'result.');
        assert.match(writes[0].id,/^src_[0-9a-f]{16}$/);
        assert.equal(writes[0].poll_interval_ms,100000);
        assert(!('ssh_command' in writes[0]));
        assert(!calls.some(c=>/ssh\/exec|services\/start/.test(c.endpoint)));
    });
});

test('automation status requires both enabled configuration and a running engine', async () => {
    const d = fixture();
    let engine = 'running';
    await kit.withPage('zh-CN', call => call.endpoint === 'automation/status'
        ? {code:0, data:{state:engine}} : d.respond(call), async ({page}) => {
        await automation(page);
        const status = page.locator('#automation-status .state');
        const toggle = page.locator('#automation-status [role=switch]');
        assert.equal(await status.innerText(), '自动化运行中');
        await page.evaluate(() => showAutomationConfig());
        await page.evaluate(() => automationConfigOperation('disable'));
        assert.equal(await toggle.getAttribute('aria-checked'), 'false');
        assert.equal(await status.innerText(), '自动化已停用');
        assert.equal(await page.locator('#automation-status .state.ok').count(), 0);

        engine = 'paused';
        await page.evaluate(() => automationConfigOperation('enable'));
        assert.equal(await toggle.getAttribute('aria-checked'), 'true');
        assert.equal(await status.innerText(), '已暂停');
        engine = 'running';
        await page.evaluate(() => refreshAutomationStatus());
        assert.equal(await status.innerText(), '自动化运行中');
        assert.equal(await page.locator('#automation-status .state.ok').count(), 1);
    });
});

test('legacy commands route, tabs, engine switch and root access stay coordinated',async()=>{
    const d=fixture();
    await kit.withPage('en-US',call=>call.endpoint==='auth/status'?{code:0,data:{valid:true}}:d.respond(call),async({page,calls})=>{
        page.setDefaultTimeout(5000);
        await page.addInitScript(()=>{
            localStorage.setItem('ts_token','fixture');
            localStorage.setItem('ts_username','root');
            localStorage.setItem('ts_level','root');
            localStorage.setItem('ts_expires',String(Date.now()+3600000));
        });
        await page.goto(new URL('#/commands',page.url()).href);
        await page.reload();
        await page.waitForSelector('.page-commands');
        assert.equal(new URL(page.url()).hash,'#/automation?view=commands');
        assert.equal(await page.locator('.nav a[href="#/commands"]').count(),0);
        assert.equal(await page.locator('.nav .active').getAttribute('href'),'#/automation');
        await page.click('.auto-bar [role=radio]:first-of-type');
        await page.waitForSelector('#automation-status [role=switch]');
        assert.equal(new URL(page.url()).hash,'#/automation');
        await page.click('#automation-status [role=switch]');
        // The glass switch moves on press. Check the committed status after the device readback.
        await page.waitForFunction(()=>document.querySelector('#automation-status:enabled [role=switch]:enabled')?.getAttribute('aria-checked')==='false');
        assert.deepEqual(calls.filter(c=>c.endpoint==='automation/config/enable').map(c=>c.params),[{active_version:version(1),enabled:false}]);
        assert.equal(await page.innerText('#automation-status .state'),'Automation disabled');
        assert.equal(await page.locator('#automation-status .state.ok').count(),0);
        await page.click('.auto-bar [role=radio]:last-of-type');
        await page.waitForSelector('.page-commands');
        assert.equal(await page.locator('#command-modal').count(),1);
        await page.evaluate(()=>{api.level='admin';return router.navigate()});
        await page.locator('.page-system').waitFor();
        assert.equal(new URL(page.url()).hash,'#/');
        assert(await page.isHidden('.nav a[href="#/automation"]'));
    });
});

test('a lost rule create reply rechecks the device and never retries with a new ID',async()=>{
    const d=fixture();
    let created;
    await kit.withPage('zh-CN',call=>{
        if(call.endpoint==='automation/rules/add'){
            // A dropped TLS connection can deliver the same request again.
            created=call.params;
            d.state.revision=2;
            return kit.DROP;
        }
        const reply=d.respond(call);
        if(created && call.endpoint==='automation/rules/list')reply.data.rules.push(created);
        return reply;
    },async({page,calls})=>{
        await automation(page);
        await page.evaluate(()=>showAddRuleModal());
        await page.fill('#rule-name','Draft');
        await page.fill('[data-step="image_path"]','/sdcard/images/idle.gif');
        await page.evaluate(()=>submitAddRule());
        const writes=calls.filter(c=>c.endpoint==='automation/rules/add');
        assert(writes.length>0);
        assert(writes.every(c=>c.params.id===writes[0].params.id));
        assert.equal(await page.inputValue('#rule-id'),writes[0].params.id);
        assert.equal(await page.inputValue('#rule-name'),'Draft');
        const reads=calls.slice(calls.indexOf(writes[0])+1);
        assert.equal(reads.filter(c=>c.endpoint==='automation/config/status').length,1);
        assert.equal(reads.filter(c=>c.endpoint==='automation/rules/list').length,1);
        assert.match(await page.locator('#rules-list').textContent(),/Draft/);
    });
});

test('read-only dependency checks report broken references and reject mixed versions', async () => {
    const d = fixture();
    let stale = false, broken = true;
    await kit.withPage('en-US', call => {
        const reply = d.respond(call);
        reply.data.maintenance_locked = true;
        if (call.endpoint === 'automation/rules/list' && broken) {
            reply.data.rules[0].actions = [{template_id:'act'}, {template_id:'gone'}];
        }
        if (call.endpoint === 'automation/actions/list' && broken)
            reply.data.templates = [{id:'act',name:'Shared',type:'ssh_cmd_ref',ssh_ref:{cmd_id:'disabled'}}];
        if (call.endpoint === 'ssh/commands/list' && broken)
            reply.data.commands = [{id:'disabled',name:'Worker',enabled:false,host_id:'missing'}];
        if (call.endpoint === 'automation/sources/list' && stale) reply.data.active_version = version(2);
        return reply;
    }, async ({page,calls,errors}) => {
        await automation(page);
        await page.evaluate(() => showAutomationConfig());
        const button = page.locator('[data-config-operation=dependencies]');
        const report = page.locator('#automation-config-result');
        const check = async () => {
            await button.click();
            await page.waitForFunction(() => document.querySelector('#automation-config-modal').dataset.busy === 'false');
            return report.innerText();
        };
        const start = calls.length;
        const first = await check();
        assert.match(first,/Rule <one> → Action templates · Missing reference/);
        assert.match(first,/Rule <one> → SSH commands/);
        assert.match(first,/Worker → SSH hosts/);
        stale = true;
        assert.match(await check(),/configuration changed/i);
        stale = broken = false;
        assert.match(await check(),/No missing or disabled references/);
        assert(!calls.slice(start).some(c => !c.endpoint.endsWith('/list') && !c.endpoint.endsWith('/status')));
        assert.deepEqual(errors,[]);
    });
});

test('normal SD status is quiet and the source sheet closes without losing its parent', async () => {
    const d = fixture();
    await kit.withPage('zh-CN', d.respond, async ({page}) => {
        page.setDefaultTimeout(5000);
        await automation(page);
        const summary = page.locator('#automation-config-summary');
        assert(await summary.isHidden());
        assert.equal(await summary.innerText(), '');
        assert.equal(await page.locator('.sc-engine .state.ok').count(), 1);
        const remove = page.locator('.sc-foot .dg');
        await remove.hover();
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.sc-foot .dg')).backgroundColor === 'rgba(255, 59, 48, 0.1)');
        const trigger = page.locator('#auto-sources');
        const modal = page.locator('#sources-modal');
        for (const action of ['Escape', 'backdrop', 'footer']) {
            await trigger.click();
            await modal.locator('.sh').click();
            assert(await modal.isVisible());
            if (action === 'Escape') {
                await modal.locator('#sources-add').click();
                await page.keyboard.press('Escape');
                await page.locator('#add-source-modal').waitFor({state:'detached'});
                assert(await modal.isVisible());
                await modal.locator('.xbtn').focus();
                await page.keyboard.press('Escape');
            } else if (action === 'backdrop') await modal.click({position:{x:4,y:4}});
            else await modal.locator('.sf #sources-close').click();
            assert(await modal.isHidden());
            assert(await trigger.evaluate(button => document.activeElement === button));
        }
        d.state.sd_available = false;
        await page.evaluate(() => refreshConfigurationStatus());
        assert(await summary.locator('.dot.warn').isVisible());
        d.state.sd_available = true;
        await page.evaluate(() => refreshConfigurationStatus());
        assert(await summary.isHidden());
    });
});

test('string variable edits keep literal text and black QR foreground survives reopening', async () => {
    const d = fixture();
    await kit.withPage('en-US', call => call.endpoint === 'automation/variables/list'
        ? {code:0,data:{variables:[{name:'label',type:'string',readonly:false}]}} : d.respond(call), async ({page}) => {
        await automation(page);
        await page.evaluate(() => {
            showAddRuleModal();
            addInlineStep('set_var',{type:'set_var',variable:'label',value_type:4,value:'Sample "text"'});
            for (const color of [{r:0,g:0,b:0,qr_color_set:true},{r:0,g:0,b:0},{r:255,qr_color_set:false},{}])
                addInlineStep('led',{type:'led',device:'matrix',ctrl_type:6,qr_text:'Example',...color});
        });
        await page.waitForFunction(() => document.querySelector('[data-step=variable]')?.value === 'label');
        const field = page.locator('[data-step=value]');
        assert.equal(await field.inputValue(), 'Sample "text"');
        for (const text of ['82','"quoted"','false']) {
            await field.fill(text);
            const step = await field.evaluate(e => readRuleStep(e.closest('.action-row')));
            assert.equal(step.value, text);
            assert.equal(step.value_type, 4);
        }
        const foreground = page.locator('[data-step=qr_color_set]');
        assert.deepEqual(await foreground.evaluateAll(nodes => nodes.map(n => n.checked)), [true,false,true,false]);
        const black = await foreground.first().evaluate(el => {
            const row = el.closest('.action-row');
            row.querySelector('[data-step=qr_text]').dispatchEvent(new Event('input',{bubbles:true}));
            const step = readRuleStep(row);
            addInlineStep('led',step);
            return step;
        });
        assert.deepEqual([black.qr_color_set,black.r,black.g,black.b], [true,0,0,0]);
        assert(await foreground.last().isChecked());
    });
});

for (const lang of ['zh-CN','en-US']) test(lang + ': command cards use reported status only and keep execution locked separately', async () => {
    const d = fixture(), zh = lang === 'zh-CN';
    let locked = false;
    const reply = extra => ({code:0,data:d.status({...extra,maintenance_locked:locked})});
    await kit.withPage(lang, call => {
        if (call.endpoint === 'ssh/hosts/list') return reply({hosts:[
            {id:'primary',host:'192.0.2.8',username:'user',port:22},
            {id:'second',host:'192.0.2.9',username:'user',port:22,online:false}]});
        if (call.endpoint === 'ssh/commands/list') return reply({commands:[
            {id:'one',host_id:'primary',command:'echo test',name:'Test',expect_pattern:'test',var_name:'result'},
            {id:'two',host_id:'primary',command:'echo ready',name:'Start',nohup:true,fail_pattern:'ignored'},
            {id:'three',host_id:'second',command:'true',name:'Health'}]});
        if (call.endpoint === 'automation/services/list') return reply({items:[]});
        return d.respond(call);
    }, async ({page,calls}) => {
        await page.evaluate(() => loadCommandsPage());
        assert.deepEqual(await page.locator('.sc-host-count').allTextContents(), zh ? ['2 条指令','1 条指令'] : ['2 commands','1 command']);
        assert.equal(await page.locator('.sc-host-count.state.bad').count(), 1);
        assert.equal(await page.locator('.sc-host-count.state').count(), 1);
        assert.deepEqual(await page.locator('.command-tags .tag').allTextContents(),
            zh ? ['匹配检测','变量前缀','后台 nohup'] : ['Output matching','Output variables','Background (nohup)']);
        assert.equal(await page.locator('.command-tags svg').count(),0);
        const run = page.locator('.command-card .btn-exec').first();
        const runColumn = () => page.locator('.command-card .btn-exec').evaluateAll(buttons =>
            new Set(buttons.map(b => Math.round(b.getBoundingClientRect().x))).size);
        assert.equal(await runColumn(), 1);
        assert(await run.isEnabled());
        assert.equal(await run.innerText(), zh ? '运行' : 'Run');
        assert(await run.locator('svg').isVisible());
        await page.setViewportSize({width:390,height:844});
        assert(await run.locator('.run-caption').isHidden());
        assert(await run.locator('svg').isVisible());
        assert.equal(await runColumn(), 1);
        locked = true;
        await page.evaluate(async () => { await loadCommandsPage(); await executeCommand(0); });
        assert(await run.isDisabled());
        const actions=page.locator('.command-card [data-command-action]');
        assert.equal(await actions.count(),2*await page.locator('.command-card').count());
        for(const action of await actions.all())assert(await action.isDisabled());
        assert(!calls.some(c => /^(device\/ping|ssh\/exec|ssh\/services\/start)/.test(c.endpoint)));
    });
});
