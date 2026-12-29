const {choose}=require('./choice.cjs');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {launchChrome} = require('./browser-launch.cjs');
const {root}=require('./harness.cjs');
let server,browser,base;
before(async()=>{
 server=http.createServer((req,res)=>{
  const rel=new URL(req.url,'http://local').pathname,file=path.resolve(root,'.'+(rel==='/'?'/index.html':rel));
  if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}
  fs.readFile(file,(e,data)=>{if(e){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.js':'application/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(data);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
 browser=await launchChrome();
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));});
async function fixture(language='zh-CN',options={}){
 const context=await browser.newContext({viewport:{width:1280,height:900},...options});
 await context.addInitScript(language=>{localStorage.setItem('ts_language',language);const random=Math.random;Math.random=()=>{window.formulaRandomCalls=(window.formulaRandomCalls||0)+1;return window.formulaRandomValue??random();};class Socket{static OPEN=1;static CONNECTING=0;constructor(){this.readyState=0;}send(){}close(){this.readyState=3;}}window.WebSocket=Socket;},language);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==base){await route.abort();return;}
  if(u.pathname.startsWith('/api/')){await route.fulfill({json:{code:0,data:u.pathname.endsWith('/ui/widgets/get')?{widgets:[],source:'nvs'}:{}}});return;}
  await route.continue();
 });
 await page.goto(base);await page.waitForFunction(()=>i18n.isReady()&&typeof editAction==='function');
 await page.evaluate(async()=>{
  closeLoginModal();window.writes=[];window.stored=null;window.fixtureRevision=1;
  const configuration=()=>({active_version:fixtureRevision.toString(16).padStart(32,'0'),source:'sd',loaded:true,configured:true,enabled:true,sd_available:true});
  api.call=async(endpoint,params)=>{
   if(endpoint==='ui.widgets.get')return {code:0,data:{widgets:[],source:'nvs'}};
   if(endpoint==='automation.config.status')return {code:0,data:configuration()};
   if(endpoint==='automation.actions.get')return {code:0,data:{...structuredClone(stored),active_version:configuration().active_version}};
   if(['automation.actions.add','automation.actions.update','automation.actions.delete','ui.widgets.set'].includes(endpoint)){
    writes.push({endpoint,params:structuredClone(params)});
    if(window.rejectSave)return {code:1,message:'storage_write_failed',data:{...configuration(),saved:false}};
    if(endpoint.startsWith('automation.actions.')){stored=structuredClone(params);++fixtureRevision;return {code:0,data:{...configuration(),saved:true}};}
    return {code:0,data:{nvs_saved:true}};
   }
   return {code:0,data:{}};
  };
  api.ledList=async()=>({code:0,data:{devices:[{name:'matrix',count:256},{name:'board',count:28}]}});
  await loadDataWidgets();
 });
 return {page,context,errors};
}
for(const language of ['zh-CN','en-US']){
 test(`${language}: stopped initialized protection displays disabled and can enable again`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(async()=>{
    window.protectionRunning=false;window.protectionWrites=[];
    api.powerProtectionStatus=async()=>({code:0,data:{initialized:true,running:protectionRunning}});
    api.powerProtectionSet=async params=>{protectionWrites.push(params.enable);protectionRunning=params.enable;return {code:0,data:{initialized:true,running:protectionRunning}};};
    await loadSystemPage();await refreshSystemPageOnce();await showShutdownSettingsModal();
   });
   const toggle=f.page.locator('#protection-toggle [role=switch]');
   assert.equal(new URL(f.page.url()).origin,base);assert.match(await f.page.title(),/TianShanOS/i);
   assert.equal(await f.page.locator('.page-system').count(),1);
   assert.equal(await toggle.getAttribute('aria-checked'),'false');
   assert.equal(await toggle.evaluate(el=>el.closest('#protection-toggle').classList.contains('on')),false);
   assert.equal(await f.page.locator('#protection-status').count(),0);
   if(process.env.TS_TEST_EVIDENCE_DIR){await toggle.scrollIntoViewIfNeeded();await f.page.screenshot({path:path.join(process.env.TS_TEST_EVIDENCE_DIR,`a06-${language}-disabled.png`)});}
   await toggle.click();await f.page.waitForFunction(()=>protectionWrites.length===1);
   assert.equal(await toggle.getAttribute('aria-checked'),'true');
   assert.equal(await toggle.evaluate(el=>el.closest('#protection-toggle').classList.contains('on')),true);
   await toggle.click();await f.page.waitForFunction(()=>protectionWrites.length===2);
   assert.equal(await toggle.getAttribute('aria-checked'),'false');
   await toggle.click();await f.page.waitForFunction(()=>protectionWrites.length===3);
   assert.deepEqual(await f.page.evaluate(()=>protectionWrites),[true,false,true]);
   if(process.env.TS_TEST_EVIDENCE_DIR)await f.page.screenshot({path:path.join(process.env.TS_TEST_EVIDENCE_DIR,`a06-${language}-enabled.png`)});
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: widget zero, negative bound, expressions and thresholds survive save/reopen`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(()=>{
    dataWidgets=[{id:'fixture',type:'number',label:'Number',icon:'ri-dashboard-line',decimals:0,min:0,max:0,expression:'Math.max("value", 1)',layout:'auto'}];
    showWidgetEditPanel('fixture');
   });
   assert.equal(await f.page.locator('#edit-decimals').inputValue(),'0');assert.equal(await f.page.locator('#edit-max').inputValue(),'0');
   assert.equal(await f.page.locator('#edit-expression').inputValue(),'Math.max("value", 1)');
   await f.page.evaluate(()=>saveWidgetEdit('fixture'));assert.equal(await f.page.evaluate(()=>writes.length),1);
   await f.page.evaluate(()=>{dataWidgets=loadDataWidgetsFromLocalStorage();showWidgetEditPanel('fixture');});
   assert.equal(await f.page.locator('#edit-max').inputValue(),'0');assert.equal(await f.page.locator('#edit-decimals').inputValue(),'0');
   await f.page.evaluate(()=>{Tianshan.widgetPanel({edit:undefined});dataWidgets=[{id:'status',type:'status',label:'Status',decimals:0,thresholds:[0,0,0]}];showWidgetEditPanel('status');});
   for(let i=1;i<=3;i++)assert.equal(await f.page.locator('#edit-threshold-'+i).inputValue(),'0');
   await f.page.evaluate(()=>saveWidgetEdit('status'));assert.deepEqual(await f.page.evaluate(()=>loadDataWidgetsFromLocalStorage()[0].thresholds),[0,0,0]);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: invalid widget numbers retain the whole draft without saving`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(()=>{dataWidgets=[{id:'fixture',type:'bar',label:'Original',decimals:1,min:-1,max:0}];showWidgetEditPanel('fixture');});
   await f.page.locator('#edit-label').fill('Draft');await f.page.locator('#edit-decimals').fill('');
   await f.page.evaluate(()=>saveWidgetEdit('fixture'));assert.equal(await f.page.evaluate(()=>writes.length),0);
   assert.equal(await f.page.evaluate(()=>dataWidgets[0].label),'Original');assert.equal(await f.page.locator('#edit-label').inputValue(),'Draft');
   assert.equal(await f.page.locator('#edit-decimals').getAttribute('aria-invalid'),'true');
   await f.page.locator('#edit-decimals').fill('0');await f.page.evaluate(()=>saveWidgetEdit('fixture'));
   assert.equal(await f.page.evaluate(()=>writes.length),1);assert.equal(await f.page.evaluate(()=>writes[0].params.widgets[0].max),0);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: all 14 available filter templates retain parameters across reopen and two updates`,async()=>{
  const f=await fixture(language);try{
   const names=['pulse','breathing','blink','wave','scanline','glitch','rainbow','sparkle','plasma','sepia','posterize','contrast','invert','grayscale'];
   for(const name of names){
    const expected=await f.page.evaluate(async name=>{
     Tianshan.actionFields(null);
     const params=Object.fromEntries(filterConfig[name].params.map(p=>[p,paramLabels[p].min]));
     stored={id:'fixture',name:'Filter',type:'led',enabled:false,async:true,delay_ms:0,led:{device:'matrix',ctrl_type:'filter',filter:name,filter_params:params}};
     await editAction('fixture');return params;
    },name);
    for(let save=0;save<2;save++){
     for(const [key,value]of Object.entries(expected))assert.equal(await f.page.locator('#action-filter-'+key).inputValue(),String(value));
     await f.page.evaluate(()=>updateAction('fixture'));
     const write=await f.page.evaluate(()=>writes.at(-1));assert.equal(write.endpoint,'automation.actions.update');
     assert.deepEqual(write.params.led.filter_params,expected);assert.equal(write.params.enabled,false);assert.equal(write.params.async,true);
     await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
    }
   }
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: failed or invalid LED edit keeps its template and never deletes it`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(async()=>{stored={id:'fixture',name:'Original',type:'led',enabled:true,async:false,led:{device:'board',ctrl_type:'fill',color:'#ff0000',brightness:0,index:0}};await editAction('fixture');});
   assert.equal(await f.page.locator('#action-led-brightness').inputValue(),'0');assert.equal(await f.page.locator('#action-led-index').inputValue(),'0');
   await f.page.locator('#action-name').fill('Draft');await f.page.locator('#action-led-index').fill('256');
   await f.page.evaluate(()=>updateAction('fixture'));assert.equal(await f.page.evaluate(()=>writes.length),0);
   await f.page.locator('#action-led-index').fill('0');await f.page.evaluate(()=>{rejectSave=true;});
   await f.page.evaluate(()=>updateAction('fixture'));assert.equal(await f.page.locator('#action-name').inputValue(),'Draft');
   assert.equal(await f.page.evaluate(()=>stored.name),'Original');assert.equal(await f.page.evaluate(()=>writes.at(-1).endpoint),'automation.actions.update');
   await f.page.evaluate(()=>{rejectSave=false;});await f.page.evaluate(()=>updateAction('fixture'));
   assert.equal(await f.page.evaluate(()=>stored.led.brightness),0);assert.equal(await f.page.evaluate(()=>stored.led.index),0);
   assert.equal(await f.page.evaluate(()=>writes.some(w=>w.endpoint==='automation.actions.delete')),false);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: editing only a legacy filter label preserves its default execution`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(async()=>{stored={id:'fixture',name:'Original',type:'led',enabled:true,led:{device:'matrix',ctrl_type:'filter',filter:'wave'}};await editAction('fixture');});
   await f.page.locator('#action-name').fill('Renamed');await f.page.evaluate(()=>updateAction('fixture'));
   assert.equal(await f.page.evaluate(()=>Object.hasOwn(stored.led,'filter_params')),false);
   await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
   await f.page.locator('#action-filter-angle').evaluate(e=>{e.value=0;e.dispatchEvent(new Event('input',{bubbles:true}));});
   await f.page.evaluate(()=>updateAction('fixture'));assert.equal(await f.page.evaluate(()=>stored.led.filter_params.angle),0);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: modal manual filters convert frequency and retain zero intensity, decay and density`,async()=>{
  const f=await fixture(language);try{
   const requests=await f.page.evaluate(async()=>{
    document.body.insertAdjacentHTML('beforeend','<input id="modal-filter-frequency" value="100"><input id="modal-filter-intensity" value="0"><input id="modal-filter-decay" value="0"><input id="modal-filter-density" value="0"><input id="modal-filter-speed" value="5">');
    const calls=[];api.call=async(name,params)=>{if(name==='led.filter.start')calls.push(params);return {code:0,data:{}};};
    selectedModalFilter='glitch';await applyFilterFromModal();
    selectedModalFilter='sparkle';await applyFilterFromModal();return calls;
   });
   assert.equal(requests[0].frequency,255);assert.equal(requests[0].intensity,0);
   assert.equal(requests[1].decay,0);assert.equal(requests[1].density,0);assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
}
test('files and image picker preserve special paths, plain names and both directory types',async()=>{
 const f=await fixture();try{
  const name='reviewer\'s "a" & <em> 中文.json';
  await f.page.evaluate(async name=>{
   Tianshan.renderFiles({actions:{}});
   api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});api.storageList=async()=>({code:0,data:{entries:[{name,type:'file',size:1}]}});
   await loadDirectory('/sdcard');
  },name);
  assert.equal(await f.page.locator('.file-row').getAttribute('data-path'),'/sdcard/'+name);
  assert.equal(await f.page.locator('.file-name em').count(),0);await f.page.locator('.boolean-field:has(.file-checkbox) [role=checkbox]').check();
  assert.deepEqual(await f.page.evaluate(()=>[...selectedFiles]),['/sdcard/'+name]);
  await f.page.evaluate(name=>{window.navigated=null;navigateToPath=p=>{navigated=p;};updateBreadcrumb('/sdcard/'+name);},name);
  await f.page.locator('#breadcrumb .current').click();assert.equal(await f.page.evaluate(()=>navigated),'/sdcard/'+name);
  for(const type of ['dir','directory']){
   await f.page.evaluate(async({name,type})=>{window.browsed=[];api.storageList=async path=>{browsed.push(path);return {code:0,data:{entries:path==='/sdcard'? [{name,type}]:[]}};};await Tianshan.pickImage(null,()=>{},'/sdcard');},{name,type});
   await f.page.locator('#file-picker-list [data-path]').click();
   assert.equal(await f.page.evaluate(()=>browsed.at(-1)),'/sdcard/'+name);
  }
  assert.deepEqual(f.errors,[]);
 }finally{await f.context.close();}
});
test('JSON field and command-variable buttons pass unmodified quotes and Unicode',async()=>{
 const f=await fixture();try{
  const name='reviewer\'s "value" & 中文';
  await f.page.evaluate(name=>{
   showAddSourceModal();
   Tianshan.sourceSample('rest',{tone:'ok',message:'OK',...sampleFields('rest',{[name]:1})});
   Tianshan.renderCommands({data:{icons:[],english:false},actions:{}});
   sshCommands={host:[{id:'cmd',hostId:'host',name:'Fixture',command:'true',varName:name}]};selectedHostId='host';
   window.selectedVariable=null;showCommandVariables=value=>{selectedVariable=value;};updateServiceStatusInList=()=>{};refreshCommandsList();
  },name);
  await f.page.locator('#rest-var-selector .var-item').click();assert.equal(await f.page.locator('#source-rest-path').inputValue(),name);
  await f.page.keyboard.press('Escape');await f.page.locator('#add-source-modal').waitFor({state:'detached'});
  await f.page.locator('.cmd-variables').click();assert.equal(await f.page.evaluate(()=>selectedVariable),name);assert.deepEqual(f.errors,[]);
 }finally{await f.context.close();}
});
for(const language of ['zh-CN','en-US'])for(const params of [undefined,{angle:0},{speed:40,wavelength:8,amplitude:128,angle:0}]){
 test(`${language}: ${JSON.stringify(params)} preserves field presence through metadata and one-field edits`,async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(async params=>{
    stored={id:'fixture',name:'Original',type:'led',enabled:true,led:{device:'matrix',ctrl_type:'filter',filter:'wave'}};
    if(params!==null)stored.led.filter_params=params;
    await editAction('fixture');
   },params??null);
   if(!params?.speed)assert.equal(await f.page.locator('#action-filter-speed-val').textContent(),await f.page.evaluate(()=>t('inputRepair.defaultParam')));
   await f.page.locator('#action-name').fill('Renamed');await f.page.evaluate(()=>updateAction('fixture'));
   assert.deepEqual(await f.page.evaluate(()=>stored.led.filter_params),params);
   await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
   await f.page.locator('#action-filter-speed').evaluate(el=>{el.value=25;el.dispatchEvent(new Event('input',{bubbles:true}));});
   await choose(f.page.locator('#action-led-filter'),'scanline');
   await choose(f.page.locator('#action-led-filter'),'wave');
   assert.equal(await f.page.locator('#action-filter-speed').inputValue(),'25');
   await f.page.evaluate(()=>updateAction('fixture'));
   assert.deepEqual(await f.page.evaluate(()=>stored.led.filter_params),{...params,speed:25});
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
}

for(const language of ['zh-CN','en-US'])test(`${language}: late font metadata preserves the saved font and the user's newer selection`,async()=>{
 const f=await fixture(language);try{
  await f.page.evaluate(async()=>{
   window.fontReads=0;
   api.storageList=async()=>{++fontReads;await new Promise(resolve=>window.finishFonts=resolve);return {code:0,data:{entries:[{name:'source.bdf'},{name:'legacy.pcf'}]}};};
   stored={id:'fixture',name:'Text',type:'led',enabled:true,led:{device:'matrix',ctrl_type:'text',text:'Hello',font:'missing-font'}};
   await editAction('fixture');
  });
  assert.equal(await f.page.locator('#action-led-font').inputValue(),'missing-font');
  await f.page.evaluate(()=>finishFonts());
  await f.page.waitForFunction(()=>document.querySelector('#action-led-font option:checked').textContent===configText('fontUnavailable',{name:'missing-font'}));
  await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
  await choose(f.page.locator('#action-led-font'),'');
  await f.page.evaluate(()=>finishFonts());
  await f.page.waitForFunction(()=>document.getElementById('action-led-font').options.length===1);
  assert.equal(await f.page.locator('#action-led-font').inputValue(),'');
  assert.equal(await f.page.evaluate(()=>fontReads),2);
  assert.deepEqual(f.errors,[]);
 }finally{await f.context.close();}
});

for (const lang of ['zh-CN', 'en-US']) {
    test(`${lang}: power telemetry valid UART, zero readings, invalid UART and independent ADC`, async () => {
        const f=await fixture(lang);
        try { const {page}=f;
            await page.evaluate(() => loadSystemPage());
            const readings = await page.evaluate(() => {
                const snapshot = data => {
                    updatePowerInfo(data);
                    return ['voltage', 'current', 'power-watts', 'internal-voltage'].map(id => document.getElementById(id).textContent);
                };
                return {
                    valid: snapshot({power_chip:{valid:true,crc_valid:true,voltage_v:24,current_a:2,power_w:48},voltage:{supply_v:13.6}}),
                    zero: snapshot({power_chip:{valid:true,crc_valid:true,voltage_v:24,current_a:0,power_w:0},current:{value_a:99},power:{value_w:99},voltage:{supply_v:13.6}}),
                    crcBad: snapshot({power_chip:{valid:false,crc_valid:false,voltage_v:75,current_a:19,power_w:1425},current:{value_a:99},power:{value_w:99},voltage:{supply_v:13.6}}),
                    crcOnly: snapshot({power_chip:{valid:true,crc_valid:false,voltage_v:75,current_a:19,power_w:1425},voltage:{supply_v:13.6}}),
                    invalid: snapshot({power_chip:{valid:false,crc_valid:true,voltage_v:75,current_a:19,power_w:1425},voltage:{supply_v:13.6}}),
                    noChip: snapshot({current:{value_a:2},power:{value_w:48},voltage:{supply_v:13.6}})
                };
            });
            // Assert the validity defect first; keep zero/fallback expectations alongside it.
            assert.deepEqual(readings.crcBad, ['-', '-', '-', '12.60 V']);
            assert.deepEqual(readings.crcOnly, ['-', '-', '-', '12.60 V']);
            assert.deepEqual(readings.invalid, ['-', '-', '-', '12.60 V']);
            assert.deepEqual(readings.valid, ['24.0 V', '2.00 A', '48.0 W', '12.60 V']);
            assert.deepEqual(readings.zero, ['24.0 V', '0.00 A', '0.0 W', '12.60 V']);
            assert.deepEqual(readings.noChip, ['-', '2.00 A', '48.0 W', '12.60 V']);
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });
}

async function prepareFanCurveFixture(page, failedEndpoint = null) {
    await page.evaluate(async failed => {
        window.fanWrites = []; window.fanMode = 'auto';
        window.savedFan = {curve:[{temp:30,duty:30},{temp:50,duty:60},{temp:70,duty:100}],hysteresis:3,min_interval:2000,min_duty:20,max_duty:100};
        const original = api.call;
        api.call = async (endpoint, params) => {
            if (endpoint === 'fan.config') return {code:0,data:structuredClone(savedFan)};
            if (endpoint === 'fan.status') return {code:0,data:{fans:[{id:0,mode:fanMode,enabled:true,duty:37,duty_valid:true}]}};
            if (['fan.limits','fan.curve','fan.mode'].includes(endpoint)) {
                fanWrites.push({endpoint,params:structuredClone(params)});
                if (endpoint === 'fan.mode') fanMode = params.mode;
                else Object.assign(savedFan, structuredClone(params));
                if (endpoint === failed) return {code:9,message:'fan_config_save_failed',data:{applied:true,persisted:false}};
                return {code:0,data:{...params,applied:true,persisted:true}};
            }
            return original(endpoint, params);
        };
        await loadSystemPage();
        await showFanCurveModal(0);
    }, failedEndpoint);
}
for (const language of ['zh-CN', 'en-US']) {
    test(`${language}: fan curve row identity, deletion and successful mode switch`, async () => {
        const f = await fixture(language);
        try {
            const {page} = f; await prepareFanCurveFixture(page);
            const rows = page.locator('#fan-curve-points .row');
            await rows.nth(0).locator('input').nth(0).fill('35');
            await rows.nth(0).locator('input').nth(0).press('Tab');
            await page.evaluate(() => closeFanCurveModal());
            assert.deepEqual(await page.evaluate(() => [fanWrites.length,fanMode]), [0,'auto']);
            await page.evaluate(() => showFanCurveModal(0));
            await rows.nth(0).locator('input').nth(0).fill('60');
            await rows.nth(0).locator('input').nth(0).press('Tab');
            await rows.nth(0).locator('input').nth(1).fill('80');
            await rows.nth(0).locator('input').nth(1).press('Tab');
            assert.deepEqual(await page.evaluate(() => fanCurveConfig.curve), [{temp:60,duty:80},{temp:50,duty:60},{temp:70,duty:100}]);
            await page.evaluate(() => applyFanCurve());
            await page.locator('#fan-curve-modal').waitFor({state:'detached'});
            assert.equal(await page.evaluate(() => fanMode), 'curve');
            const first = await page.evaluate(() => fanWrites);
            assert.deepEqual(first.map(write => write.endpoint), ['fan.curve','fan.mode']);
            assert.deepEqual(first[0].params.curve, [{temp:50,duty:60},{temp:60,duty:80},{temp:70,duty:100}]);
            await page.evaluate(() => showFanCurveModal(0));
            await rows.nth(1).locator('button').click();
            assert.equal(await rows.count(), 2);
            await rows.nth(0).locator('input').nth(1).fill('65');
            await rows.nth(0).locator('input').nth(1).press('Tab');
            assert.deepEqual(await page.evaluate(() => fanCurveConfig.curve), [{temp:50,duty:65},{temp:70,duty:100}]);
            await page.evaluate(() => applyFanCurve());
            assert.deepEqual(await page.evaluate(() => savedFan.curve), [{temp:50,duty:65},{temp:70,duty:100}]);
            assert.equal(await page.evaluate(() => fanMode), 'curve');
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });
    for (const failed of ['fan.limits','fan.curve','fan.mode']) {
        test(`${language}: fan curve ${failed} persistence failure remains applied and reports failure`, async () => {
            const f = await fixture(language);
            try {
                await prepareFanCurveFixture(f.page, failed);
                if (failed === 'fan.limits') {
                    await f.page.evaluate(() => showFanSettingsModal(0));
                    await f.page.locator('#fan-settings-min-duty').fill('25');
                    await f.page.evaluate(() => applyFanSettings());
                    assert.equal(await f.page.locator('#fan-settings-modal').count(), 1);
                } else {
                    await f.page.evaluate(() => applyFanCurve());
                    assert.equal(await f.page.locator('#fan-curve-modal').count(), 1);
                }
                if (failed === 'fan.mode') {
                    const warning = f.page.locator('#toast.toast-warning.show');
                    const message = language === 'zh-CN' ? '风扇模式已切换，但未保存。重启后可能恢复之前的模式。'
                        : 'The fan mode changed, but could not be saved. It may revert after a restart.';
                    assert.equal(await warning.textContent(), message);
                } else {
                    assert.equal(await f.page.locator('#toast.toast-error.show').count(), 1);
                    const why = await f.page.evaluate(() => t('failure.reasons.fan_config_save_failed.why'));
                    assert((await f.page.locator('#toast .toast-msg').innerText()).includes(why));
                }
                const writes = await f.page.evaluate(() => fanWrites.map(write => write.endpoint));
                assert.equal(writes.at(-1), failed);
                assert.equal(await f.page.evaluate(() => fanMode), failed === 'fan.mode' ? 'curve' : 'auto');
                assert.equal(await f.page.locator('.fan-card').getAttribute('data-mode'), failed === 'fan.mode' ? 'curve' : 'auto');
                assert.deepEqual(f.errors, []);
            } finally { await f.context.close(); }
        });
    }
}

const formulaContract=JSON.parse(fs.readFileSync(path.join(__dirname,'../fixtures/repair/whole-product-20261031/review-evidence/v3-formula-contract-cases.json'),'utf8'));
test('A03: actual formula evaluator retains all 24 approved math/text cases and the fixed native function contract',async()=>{
 const f=await fixture();try{
  for(const c of formulaContract.positive_cases){
   assert.deepEqual(await f.page.evaluate(c=>evaluateExpression(c.expression,c.variables),c),c.expected,c.id);
  }
  const cases=[
   ['1 + 2 * 3 ** 2',19],['(1 + 2) * 3',9],['false ? 1 : true ? 2 : 3',2],
   ['1 | 2 ^ 3 & 1',3],['128 >>> 2',32],['1 << 3 + 1',16],['~1',-2],
   ['1 == "1"',true],['1 !== "1"',true],['2 <= 2 && 3 > 2',true],
   ['0x10 + 0b10 + 0o10 + .5e1',31],['0.5 + 2.5e-1',.75],
   ['null ?? 4',4],['(null ?? false) || 3',3],['null ?? (false || 3)',3],
   ['!false && +2 + -3 === -1',true],
   ['"中文\\n\\t\\x41\\u4e2d\\u{1f600}"','中文\n\tA中😀'],
   ["'a\\'b\\\\c'", "a'b\\c"],
   [String.fromCharCode(96)+'中文\n$'+'{temp}'+String.fromCharCode(96),'中文\n42.36'],
   [String.fromCharCode(96)+'a\r\nb'+String.fromCharCode(96),'a\nb'],
   ['parseInt("ff", 16)',255],['Boolean(0)',false],['String(12) + Number("3")','123'],
   ['isNaN("no")',true],['isFinite("3")',true],
   ['(123.45).toPrecision(4)','123.5'],['(2).toFixed(100)',(2).toFixed(100)],
   ['(2).toExponential(100)',(2).toExponential(100)],['(2).toPrecision(100)',(2).toPrecision(100)],
   ['(2).toFixed()','2'],['Math.max(1, 3,)',3],
   ['Math.max()',-Infinity],['Infinity / 2',Infinity]
  ];
  for(const [expression,expected]of cases){
   assert.deepEqual(await f.page.evaluate(expression=>evaluateExpression(expression,{temp:42.36}),expression),expected,expression);
  }
  const mathArgs={abs:[-2],acos:[.5],acosh:[2],asin:[.5],asinh:[2],atan:[2],atan2:[2,3],atanh:[.5],cbrt:[-8],
   ceil:[1.2],clz32:[1],cos:[1],cosh:[1],exp:[1],expm1:[1],floor:[1.8],fround:[1.2345],hypot:[3,4],imul:[3,4],
   log:[2],log10:[100],log1p:[1],log2:[8],max:[-1,2,3],min:[-1,2,3],pow:[2,3],round:[1.8],sign:[-2],
   sin:[1],sinh:[1],sqrt:[4],tan:[1],tanh:[1],trunc:[-1.8]};
  for(const [name,args]of Object.entries(mathArgs)){
   const expression='Math.'+name+'('+args.join(',')+')';
   const pair=await f.page.evaluate(({expression,name,args})=>[evaluateExpression(expression,{}),Math[name](...args)],{expression,name,args});
   assert.equal(pair[0],pair[1],name);
  }
  for(const name of 'E LN10 LN2 LOG10E LOG2E PI SQRT1_2 SQRT2'.split(' ')){
   assert.equal(await f.page.evaluate(name=>evaluateExpression('Math.'+name,{}),name),Math[name],name);
  }
  assert.equal(await f.page.evaluate(()=>Number.isNaN(evaluateExpression('0 / 0',{}))),true);
  assert.equal(await f.page.evaluate(()=>Number.isNaN(evaluateExpression('NaN',{}))),true);
  assert.deepEqual(f.errors,[]);
 }finally{await f.context.close();}
});

test('A03: data bindings stay values, all structure is checked before native calls, and selected branches alone execute',async()=>{
 const f=await fixture();try{
  const result=await f.page.evaluate(blocked=>{
   const ref=name=>'$'+'{'+name+'}';
   const text='中文 "quote" \\ slash\n<em>plain</em> $'+'{nested} null';
   const variables={name:text,temp:12,nil:null};
   const own=Object.assign(Object.create({inherited:9}),{constructor:7,'a.b 中文':8});
   const data=[evaluateExpression(ref('name'),variables),evaluateExpression('"'+ref('name')+'"',variables),
    evaluateExpression(ref('name')+' + " end"',variables),evaluateExpression('"'+ref('name')+' '+ref('temp')+'"',variables),
    evaluateExpression(ref(' a.b 中文 '),own),evaluateExpression(ref('constructor')+' + 1',own),
    evaluateExpression(ref('inherited'),own),evaluateExpression(ref('nil'),variables),
    evaluateExpression(ref('missing')+' + 1',variables),evaluateExpression('true ? 1 : '+ref('nil'),variables),
    evaluateExpression('"null '+ref('temp')+'"',variables)];
   window.formulaRandomValue=.25;window.formulaRandomCalls=0;
   const lazy=['true ? 4 : Math.random()','false && Math.random()','true || Math.random()','1 ?? Math.random()',
    'true ? 4 : (0).toFixed(101)'].map(expression=>evaluateExpression(expression,{}));
   const before=formulaRandomCalls;
   const invalid=blocked.concat(['-2 ** 2','null ?? true || false','true && null ?? 1','++2','--2',
    'Math.random() +','true ? 1 : Math.noSuch(2)','Math.random() + true.noSuch()',
    'Math.random() + 1 2','"unfinished','1e','0x','1;','(1,2)','[1]','"a".toFixed(1)'])
    .map(expression=>evaluateExpression(expression,{}));
   const after=formulaRandomCalls;
   const called=evaluateExpression('Math.random() + (false ? Math.random() : 1)',{});
   return {text,data,lazy,before,invalid,after,called,calls:formulaRandomCalls};
  },formulaContract.blocked_expressions_not_executed_on_baseline);
  assert.deepEqual(result.data,[result.text,result.text,result.text+' end',result.text+' 12',8,8,undefined,null,null,null,'null 12']);
  assert.deepEqual(result.lazy,[4,false,true,1,4]);assert.equal(result.before,0);
  assert(result.invalid.every(value=>value===null));assert.equal(result.after,0);
  assert.equal(result.called,1.25);assert.equal(result.calls,1);assert.deepEqual(f.errors,[]);
 }finally{await f.context.close();}
});

for(const language of ['zh-CN','en-US']){
 test(language+': A03 Admin widget edit preserves the existing preview, then saves and refreshes each original formula',async()=>{
  const f=await fixture(language);try{
   await f.page.evaluate(async()=>{
    api.token='a03-local-admin-fixture';api.username='admin';api.level='admin';window.widgetSaved={widgets:[],source:'nvs'};
    const original=api.call;
    api.call=async(endpoint,params)=>{
     if(endpoint==='ui.widgets.set'){widgetSaved=structuredClone(params);writes.push({endpoint,params:structuredClone(params)});return {code:0,data:{nvs_saved:true}};}
     if(endpoint==='ui.widgets.get')return {code:0,data:{...structuredClone(widgetSaved),source:'nvs'}};
     if(endpoint==='automation.variables.list')return {code:0,data:{variables:[
      {name:'temp',value:42.36},{name:'used',value:0},{name:'name',value:'GPU'},{name:'enabled',value:true}]}};
     return original(endpoint,params);
    };
    await loadSystemPage();
   });
   assert.deepEqual(await f.page.evaluate(()=>[api.isLoggedIn(),api.isAdmin(),api.isRoot(),api.getLevel()]),[true,true,false,'admin']);
   for(const c of formulaContract.positive_cases.slice(0,11)){
    await f.page.evaluate(()=>{
     stopDataWidgetsAutoRefresh();
     dataWidgets=[{id:'formula',type:'text',label:'Formula',icon:'ri-dashboard-line',layout:'large',unit:'°C',decimals:1,expression:'$'+'{temp}'}];
     renderDataWidgets();
    });
    await f.page.locator('#data-widgets-grid [data-widget-id="formula"]').click();
    assert.equal(await f.page.locator('#dw-preview-card .dw-card').count(),1);
    assert.equal(await f.page.locator('#dw-preview-card svg.i').count()>0,true);
    await f.page.locator('#edit-expression').fill(c.expression);
    await f.page.locator('#widget-edit-modal .sf .primary').click();
    await f.page.waitForFunction(()=>!document.getElementById('widget-edit-modal'));
    await f.page.waitForFunction(expected=>document.getElementById('dw-formula-value')?.textContent===String(expected),c.expected);
    assert.equal(await f.page.evaluate(()=>widgetSaved.widgets[0].expression),c.expression,c.id);
    await f.page.evaluate(async()=>{dataWidgets=[];await loadDataWidgets();renderDataWidgets();await refreshDataWidgets();});
    assert.equal(await f.page.locator('#dw-formula-value').textContent(),String(c.expected),c.id);
    assert.equal(await f.page.locator('#data-widgets-grid [data-widget-id="formula"]').getAttribute('data-layout'),'large');
    assert.equal(await f.page.evaluate(()=>dataWidgets[0].unit),'°C');
   }
   assert.equal(await f.page.evaluate(()=>writes.filter(w=>w.endpoint==='ui.widgets.set').length),11);
   await f.page.evaluate(async()=>{
    const original=api.call;
    api.call=async(endpoint,params)=>endpoint==='automation.variables.list'?{code:0,data:{variables:[
     {name:'__proto__',value:2},{name:'constructor',value:3},{name:'a.b 中文',value:4},{name:'external',value:'中文 "quote" \\ slash\n<em>plain</em> & null'}]}}:original(endpoint,params);
    dataWidgets[0].expression='$'+'{__proto__} + $'+'{constructor} + $'+'{a.b 中文}';
    await refreshDataWidgets();
   });
   assert.equal(await f.page.locator('#dw-formula-value').textContent(),'9');
   await f.page.evaluate(async()=>{
    dataWidgets[0].expression='"$'+'{external}"';await refreshDataWidgets();
   });
   assert.equal(await f.page.locator('#dw-formula-value').textContent(),'中文 "quote" \\ slash\n<em>plain</em> & null');
   assert.equal(await f.page.locator('#dw-formula-value em').count(),0);
   await f.page.evaluate(async()=>{dataWidgets[0].expression='$'+'{missing} + 1';await refreshDataWidgets();});
   assert.equal(await f.page.locator('#dw-formula-value').textContent(),'-');

   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
}

for(const language of ['zh-CN','en-US']) {
 test(`${language}: B09 QR effective colors and one image path survive actual edit/save/reopen`,async()=>{
  const f=await fixture(language);try {
   const cases=[{color:undefined,expected:'#ffffff'},{color:'#000000',expected:'#ffffff'},
    {color:'#a01234',expected:'#a01234'},{color:'#000000',qr_color_set:true,expected:'#000000'},
    {color:'#ffffff',qr_color_set:true,expected:'#ffffff'},{color:'#ff0000',qr_color_set:true,expected:'#ff0000'}];
   for(const entry of cases) {
    await f.page.evaluate(async entry=>{
     Tianshan.actionFields(null);
     stored={id:'fixture',name:'QR fields',type:'led',enabled:true,led:{device:'matrix',ctrl_type:'qrcode',qr_text:'B09',qr_ecc:'M',image_path:'/sdcard/images/normal picture.bmp',...(entry.color?{color:entry.color}:{}),...(entry.qr_color_set?{qr_color_set:true}:{})}};
     await editAction('fixture');
    },entry);
    assert.equal(await f.page.locator('#action-led-qr-fg').inputValue(),entry.expected);
    assert.equal(await f.page.locator('#action-led-qr-bg').inputValue(),'/sdcard/images/normal picture.bmp');
    const before=await f.page.evaluate(()=>writes.length);
    await f.page.locator('#action-modal button[data-action="updateAction"]').click();
    await f.page.waitForFunction(before=>writes.length===before+1,before);
    const led=await f.page.evaluate(()=>stored.led);
    assert.equal(led.color.toLowerCase(),entry.expected);assert.equal(led.qr_color_set,true);
    assert.equal(led.image_path,'/sdcard/images/normal picture.bmp');assert(!('qr_fg' in led)&&!('qr_bg_image' in led));
    await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
    assert.equal(await f.page.locator('#action-led-qr-fg').inputValue(),entry.expected);
   }
   await f.page.evaluate(()=>{api.storageList=async()=>({code:0,data:{entries:[{name:'chosen picture.bmp',type:'file',size:70}]}});});
   await f.page.locator('#action-modal [data-action="browseActionQrBg"]').click();
   await f.page.locator('#image-select-list .image-select-item').click();
   assert.equal(await f.page.locator('#action-led-qr-bg').inputValue(),'/sdcard/images/chosen picture.bmp');
   await f.page.locator('#action-modal button[data-action="updateAction"]').click();
   await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
   assert.equal(await f.page.locator('#action-led-qr-bg').inputValue(),'/sdcard/images/chosen picture.bmp');
   await f.page.locator('#action-modal button[data-action="clearActionQrBg"]').click();
   assert.equal(await f.page.locator('#action-led-qr-bg').inputValue(),'');
   await f.page.locator('#action-modal button[data-action="updateAction"]').click();
   assert.equal(await f.page.evaluate(()=>stored.led.image_path),'');assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: B09 auto position defaults and manual zero/nonzero survive actual save/reopen`,async()=>{
  const f=await fixture(language);try {
   const cases=[{x:5,y:7},{auto_pos:true,x:5,y:7},{auto_pos:false,x:0,y:0},{auto_pos:false,x:5,y:7},
    {auto_pos:false,x:5,y:7,align:'center'},{auto_pos:false,x:5,y:7,align:'right',scroll:'left'}];
   for(const position of cases) {
    await f.page.evaluate(async position=>{
     Tianshan.actionFields(null);stored={id:'fixture',name:'Text fields',type:'led',enabled:true,led:{device:'matrix',ctrl_type:'text',text:'A',font:'pixel9x9',color:'#00ff00',align:'left',scroll:'none',speed:50,...position}};await editAction('fixture');
    },position);
    assert.equal(await f.page.locator('#action-led-auto-pos').isChecked(),position.auto_pos!==false);
    assert.equal(await f.page.locator('#action-led-x').inputValue(),String(position.x));
    assert.equal(await f.page.locator('#action-led-y').inputValue(),String(position.y));
    assert.equal(await f.page.locator('#action-led-align').inputValue(),position.align||'left');
    await f.page.locator('#action-modal button[data-action="updateAction"]').click();
    const led=await f.page.evaluate(()=>stored.led);assert.equal(led.auto_pos,position.auto_pos!==false);assert.equal(led.x,position.x);assert.equal(led.y,position.y);
    await f.page.evaluate(async()=>{Tianshan.actionFields(null);await editAction('fixture');});
    assert.equal(await f.page.locator('#action-led-auto-pos').isChecked(),position.auto_pos!==false);
    assert.equal(await f.page.locator('#action-led-x').inputValue(),String(position.x));
    assert.equal(await f.page.locator('#action-led-y').inputValue(),String(position.y));
   }
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: PT18 slider apply and tab changes cancel old animation previews`,async()=>{
  const f=await fixture(language);try {
   const requests=await f.page.evaluate(async()=>{
    const calls=[];
    api.ledList=async()=>({code:0,data:{devices:[{name:'matrix',effects:['breathing'],current:{on:true}}]}});
    await loadSystemPage();
    api.ledEffectStart=async(device,name,params)=>{calls.push(params.speed);return {code:0};};
    openLedModal('matrix','effect');
    document.querySelector('#led-modal .effect-btn').click();
    updateEffectSliderValue('matrix',82);
    await applyEffectFromModal('matrix');
    await new Promise(resolve=>setTimeout(resolve,250));
    updateEffectSliderValue('matrix',82);
    openLedModal('matrix','content');
    await new Promise(resolve=>setTimeout(resolve,250));
    return calls;
   });
   assert.deepEqual(requests,[82]);assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 test(`${language}: B09 direct QR uses color; CC apply and explicit SD export report separately`,async()=>{
  const f=await fixture(language);try {
   await f.page.evaluate(async()=>{
    window.qrRequests=[];const original=api.call;
    api.call=async function(endpoint,params){if(endpoint==='led.qrcode'){qrRequests.push(JSON.parse(JSON.stringify(params)));return {code:0,data:{}};}return original.call(this,endpoint,params);};
    await loadSystemPage();openLedModal('matrix','content');
   });
   await f.page.locator('#led-modal [data-action="modal-tab-qr"]').click();
   await f.page.locator('#modal-qr-text').fill('B09');await f.page.locator('#modal-qr-fg').fill('#ff0000');
   await f.page.locator('#led-foot-qr').click();
   assert.deepEqual(await f.page.evaluate(()=>qrRequests),[{device:'matrix',text:'B09',ecc:'M',color:'#ff0000'}]);
   await f.page.evaluate(()=>{
    closeLedModal();window.ccSaved={enabled:true,white_point:{r:1,g:1,b:1,enabled:true},gamma:{value:1,enabled:true},brightness:{factor:1,enabled:true},saturation:{factor:1,enabled:true}};window.ccSets=[];window.ccExports=0;window.ccSetFails=false;
    api.ledColorCorrectionGet=async()=>({code:0,data:structuredClone(ccSaved)});
    window.ccLive=structuredClone(ccSaved);
    api.ledColorCorrectionSet=async config=>{
     ccSets.push(structuredClone(config));
     if(ccSetFails)return {code:7,message:'fixture_nvs_failed'};
     if(config.preview&&window.holdPreview){window.holdPreview=false;await new Promise(resolve=>window.finishPreview=resolve);}
     if(!config.preview)ccSaved=structuredClone(config);
     ccLive={...ccSaved,...config};
     return {code:0,data:{success:true}};
    };
    api.ledColorCorrectionExport=async()=>{++ccExports;return {code:7,message:'fixture_sd_unavailable'};};
    openLedModal('matrix','colorcorrection');
   });
   await f.page.waitForFunction(()=>ccInitialConfig?.enabled===true);
   await f.page.locator('#cc-wp-r').fill('130');
   await f.page.evaluate(()=>clearTimeout(ccPreviewDebounce));
   await f.page.locator('#led-modal [data-action="applyColorCorrection"]').click();
   await f.page.waitForFunction(()=>ccInitialConfig?.white_point?.r===1.3);
   assert.equal(await f.page.evaluate(()=>ccExports),0);
   assert.equal(await f.page.locator('#toast').innerText(),await f.page.evaluate(()=>t('ledPage.ccApplySuccess')));
   await f.page.evaluate(()=>{closeLedModal();openLedModal('matrix','colorcorrection');});
   await f.page.waitForFunction(()=>document.getElementById('cc-wp-r')?.value==='130');
   // Close while preview is pending. The saved white point must win without another NVS write.
   await f.page.evaluate(()=>{
    window.holdPreview=true;document.getElementById('cc-wp-r').value='70';previewColorCorrection();
   });
   await f.page.waitForFunction(()=>!!window.finishPreview);
   await f.page.evaluate(()=>{closeLedModal();finishPreview();openLedModal('matrix','colorcorrection');});
   await f.page.waitForFunction(()=>document.getElementById('cc-wp-r')?.value==='130'&&ccLive.white_point.r===1.3);
   assert.equal(await f.page.evaluate(()=>ccSets.filter(v=>!v.preview).length),1);
   await f.page.locator('#led-modal [data-action="ccExport"]').click();
   await f.page.waitForFunction(()=>ccExports===1);
   assert.equal(await f.page.evaluate(()=>ccSaved.white_point.r),1.3);
   assert.notEqual(await f.page.locator('#toast').innerText(),await f.page.evaluate(()=>t('ledPage.ccApplySuccess')));
   await f.page.locator('[data-glass-toast]:has(#toast) > button[aria-label]').click();
   await f.page.evaluate(()=>{ccSetFails=true;document.getElementById('cc-wp-r').value='140';});
   await f.page.locator('#led-modal [data-action="applyColorCorrection"]').click();
   assert.equal(await f.page.evaluate(()=>ccInitialConfig.white_point.r),1.3);assert.equal(await f.page.evaluate(()=>ccExports),1);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
}

async function manualFan(page) {
    await page.evaluate(async () => {
        const original = api.call;
        window.fanWrites = [];
        window.fanFrame = (duty = 14) => ({temperature: 45, temp_valid: true, fans: [
            {id: 0, mode: 'manual', enabled: true, tti_capable: true, tti_licensed: true, duty_valid: true, duty, requested_duty: 14}
        ]});
        api.call = async (method, params) => {
            if (method === 'fan.status') return {code: 0, data: fanFrame()};
            if (method === 'fan.config') return {code: 0, data: {curve: [{temp: 30, duty: 10}, {temp: 75, duty: 70}]}};
            if (method === 'fan.set' || method === 'fan.mode') {
                fanWrites.push([method, params]);
                if (window.holdFirst && fanWrites.length === 1)
                    await new Promise(resolve => { window.finishFirst = resolve; });
                return {code: 0, data: {enabled: true, applied: true, persisted: true}};
            }
            return original(method, params);
        };
        await loadSystemPage();
        updateFanInfo(fanFrame(), false);
    });
    const input = page.locator('.fan-duty-num');
    assert.equal(await input.inputValue(), '14');
    return input;
}

for (const language of ['zh-CN', 'en-US']) {
    test(`${language}: Smart to TTI keeps target, legend and mode highlight inside the fan card`, async () => {
        const {page, context, errors} = await fixture(language);
        try {
            await manualFan(page);
            await page.setViewportSize({width:320, height:900});
            const manualHeight = await page.locator('.fan-readout').evaluate(el => el.offsetHeight);
            await page.evaluate(() => {
                api.fanStatus = async () => {
                    const data = fanFrame(27);
                    Object.assign(data.fans[0], {mode:'auto', target_duty:40, tti_enabled:fanWrites.at(-1)[1].tti_enabled,
                        tti_state:'active', tti_target_duty:15, horizon_age_s:0, tti_horizon:[[20,47,55],[60,50,70]]});
                    return {code:0, data};
                };
            });
            await page.locator('.fan-modes [data-mode="smart"]').click();
            await page.locator('.fan-card[data-ui-mode="smart"] .fan-modes [data-mode="tti"]').click();
            await page.locator('.fan-card[data-ui-mode="tti"] .fan-target-cue').waitFor();
            assert.deepEqual(await page.evaluate(() => fanWrites.map(([,p]) => p.tti_enabled)), [false, true]);

            for (const width of [1920, 1280, 900, 1024, 390, 360, 320, 340]) {
                await page.setViewportSize({width, height:900});
                if (width === 320) {
                    assert.equal(await page.locator('.fan-readout').evaluate(el => el.offsetHeight), manualHeight);
                }
                const fits = await page.evaluate(async width => {
                    if (width === 340) {
                        const {data} = await api.fanStatus();
                        data.fans[0].duty = 100;
                        data.temp_manual = true;
                        updateFanInfo(data);
                    }
                    await new Promise(requestAnimationFrame);
                    const card = document.querySelector('.fan-card');
                    const rect = sel => card.querySelector(sel).getBoundingClientRect();
                    const row = rect('.fan-readout'), cue = rect('.fan-target-cue'), unit = rect('.fan-big .t-unit');
                    const items = [...card.querySelectorAll('.fan-legend > *')].map(el => el.getBoundingClientRect());
                    return cue.left >= unit.right && cue.top >= row.top + row.height / 2 &&
                        cue.bottom <= row.bottom + 1 && items.length === (width === 340 ? 4 : 3) &&
                        items.every((r, i) => r.width > 0 && r.right <= row.right + 1 && r.left >= cue.right &&
                            r.top >= row.top - 1 && r.bottom <= row.bottom + 1 && Math.abs(r.left - items[0].left) < 1 &&
                            (i === 0 || r.top >= items[i - 1].bottom)) &&
                        rect('.fan-modes [data-glass-highlight]').right <= rect('.fan-modes').right + 1;
                }, width);
                assert.ok(fits, `fan readout or highlight escaped at ${width}px`);
            }
            assert.deepEqual(errors, []);
        } finally { await context.close(); }
    });

    test(`${language}: manual fan edits survive live updates, Enter and blur each commit once`, async () => {
        const f = await fixture(language);
        try {
            const {page} = f;
            const input = await manualFan(page);
            await input.focus();
            await input.press('ControlOrMeta+a');
            await input.press('ArrowRight');
            await input.press('Backspace');
            assert.equal(await input.inputValue(), '1');
            await page.evaluate(() => {
                updateFanInfo(fanFrame(15), true);
                updateFanInfo(fanFrame(16), false);
            });
            assert.equal(await input.inputValue(), '1');
            assert.equal(await page.locator('.fan-speed-num').textContent(), '16');
            await page.keyboard.type('0');
            assert.equal(await input.inputValue(), '10');
            assert.deepEqual(await page.evaluate(() => fanWrites), []);
            await input.press('Enter');
            assert.deepEqual(await page.evaluate(() => fanWrites), [['fan.set', {id: 0, duty: 10}]]);
            await page.mouse.click(1, 1);
            await input.fill('26');
            await page.mouse.click(1, 1);
            assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[1].duty)), [10, 26]);
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });

    test(`${language}: manual fan blank and invalid edits never become stop or full speed`, async () => {
        const f = await fixture(language);
        try {
            const {page} = f;
            const input = await manualFan(page);
            await input.fill('');
            await page.evaluate(() => updateFanInfo(fanFrame(), true));
            assert.equal(await input.inputValue(), '');
            await input.press('Tab');
            assert.equal(await input.inputValue(), '14');
            assert.equal(await page.locator('.confirm-sheet').count(), 0);
            assert.equal(await page.locator('.device-notice.show.toast-warning').count(), 0);
            for (const value of ['140', '-1', '1.5']) {
                await input.fill(value);
                await input.press('Enter');
                assert.equal(await input.inputValue(), '14');
                assert.match(await page.locator('.device-notice.show.toast-warning').last().textContent(), /0.*100/);
                assert.equal(await page.locator('.confirm-sheet').count(), 0);
            }
            assert.deepEqual(await page.evaluate(() => fanWrites), []);
            await input.fill('100');
            await input.press('Enter');
            assert.deepEqual(await page.evaluate(() => fanWrites), [['fan.set', {id: 0, duty: 100}]]);
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });

    test(`${language}: manual fan zero uses slide confirmation and cancel restores the request`, async () => {
        const f = await fixture(language);
        try {
            const {page} = f;
            const input = await manualFan(page);
            await input.fill('0');
            await input.press('Enter');
            const track = page.locator('.confirm-sheet [data-lg-slide]');
            await track.waitFor();
            await page.evaluate(() => updateFanInfo(fanFrame(), true));
            await page.locator('.confirm-sheet button[data-r="0"]').click();
            assert.equal(await input.inputValue(), '14');
            // The upstream slider mirrors the controlled value in useEffect. Check both rendered frames after cancellation.
            const restored=await page.evaluate(async()=>{
                const frames=[];
                for(let i=0;i<2;i++){
                    await new Promise(resolve=>requestAnimationFrame(resolve));
                    frames.push(document.querySelector('.fan-slider input[type=range]').value);
                }
                return frames;
            });
            assert.deepEqual(restored,['14','14']);
            assert.equal(await page.locator('.fan-slider input[type=range]').inputValue(), '14');
            assert.deepEqual(await page.evaluate(() => fanWrites), []);
            await input.fill('0');
            await input.press('Tab');
            await track.waitFor();
            const thumb = await track.locator('[data-glass-slide=thumb]').boundingBox();
            const bar = await track.boundingBox();
            await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
            await page.mouse.down();
            await page.mouse.move(bar.x + bar.width - 3, bar.y + bar.height / 2, {steps: 15});
            await page.mouse.up();
            await page.waitForFunction(() => fanWrites.length > 0);
            assert.deepEqual(await page.evaluate(() => fanWrites), [['fan.set', {id: 0, duty: 0}]]);
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });
}

for (const [button, tti] of [['[data-mode="tti"]', true], ['[data-mode="smart"]', false],
    ['.fan-curve-btn'], ['.fan-settings-btn'], ['.fan-refresh-btn']]) {
    test(`manual fan button ${button} discards an unfinished digit before focus moves`, async () => {
        const f = await fixture();
        try {
            const {page} = f;
            const input = await manualFan(page);
            await input.fill('1');
            await page.locator('.fan-panel button' + button).click();
            const expected = tti == null ? [] : [['fan.mode', {id: 0, mode: 'auto', tti_enabled: tti}]];
            assert.deepEqual(await page.evaluate(() => fanWrites), expected);
            assert.equal(await input.inputValue(), '14');
            assert.deepEqual(f.errors, []);
        } finally { await f.context.close(); }
    });
}

test('manual fan sends an explicit second request matching old telemetry while the first is in flight', async () => {
    const f = await fixture();
    try {
        const {page} = f;
        const input = await manualFan(page);
        await page.evaluate(() => { window.holdFirst = true; });
        await input.fill('10');
        await input.press('Enter');
        await page.waitForFunction(() => !!window.finishFirst);
        await page.evaluate(() => updateFanInfo(fanFrame(), true));
        await input.fill('14');
        await input.press('Enter');
        assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[1].duty)), [10, 14]);
        await page.evaluate(() => finishFirst());
        assert.deepEqual(f.errors, []);
    } finally { await f.context.close(); }
});

test('manual fan touch blur commits once and tapping TTI discards the next draft', async () => {
    const f = await fixture('zh-CN', {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
    try {
        const {page} = f;
        const input = await manualFan(page);
        await input.tap();
        await input.fill('10');
        await page.locator('.fan-speed-num').tap();
        await input.tap();
        await input.fill('1');
        await page.locator('.fan-modes button[data-mode="tti"]').tap();
        assert.deepEqual(await page.evaluate(() => fanWrites), [
            ['fan.set', {id: 0, duty: 10}], ['fan.mode', {id: 0, mode: 'auto', tti_enabled: true}]
        ]);
        assert.deepEqual(f.errors, []);
    } finally { await f.context.close(); }
});

async function chooseFanConfig(page, file) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#fan-import-btn').click()]);
    await chooser.setFiles({name:'fan_curve_config_3.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
}

const legacyFanConfig = {
    type:'fan_curve_config', version:1, fan_id:3,
    curve:[{temp:65,duty:61},{temp:30.59,duty:35}], min_duty:31, max_duty:67, hysteresis:6.5, min_interval:4200
};

async function openFanSettings(page, mode) {
    await manualFan(page);
    await page.evaluate(mode => {
        window.deviceMode = mode;
        window.config = {id:0, curve:[{temp:30,duty:20},{temp:65,duty:80}], min_duty:10, max_duty:90, hysteresis:2, min_interval:1000};
        const frame = fanFrame;
        window.fanFrame = () => {
            const data = frame(43);
            Object.assign(data.fans[0], {mode:deviceMode === 'curve' ? 'curve' : 'auto',
                tti_enabled:deviceMode==='tti',tti_state:deviceMode==='tti'?'active':'disabled'});
            return data;
        };
        const call = api.call;
        api.call = async (op, params, method) => {
            if (op === 'fan.config') return {code:0,data:structuredClone(config)};
            if (op === 'fan.import_config') {
                fanWrites.push([op, params, method]);
                if (window.importError) return window.importError;
                deviceMode = 'curve';
                window.config = structuredClone(params);
                return {code:0,data:{applied:true,persisted:true}};
            }
            return call(op, params, method);
        };
        updateFanInfo(fanFrame());
    }, mode);
    assert.equal(await page.locator('.fan-card').getAttribute('data-ui-mode'),mode);
    await page.locator('.fan-settings-btn').click();
    await page.locator('#fan-export-btn:enabled').waitFor();
}

for (const [language, mode] of [['zh-CN','tti'], ['en-US','smart']]) {
    test(`${language}: complete fan import from ${mode} only changes mode on confirmation`,async()=>{
        const {page, context, errors} = await fixture(language);
        try {
            await openFanSettings(page, mode);
            for (const width of [1280, 390, 320]) {
                await page.setViewportSize({width,height:900});
                const layout = await page.locator('.fan-config-actions').evaluate(actions => {
                    const foot = actions.closest('.sf');
                    const fr = foot.getBoundingClientRect();
                    const ar = actions.getBoundingClientRect();
                    const [a,b] = actions.querySelectorAll('button');
                    return {
                        inside: ar.left >= fr.left - 1 && ar.right <= fr.right + 1,
                        gap: b.offsetLeft - a.offsetLeft - a.offsetWidth,
                        fits: [a,b].every(btn => {
                            const text=document.createRange(), box=btn.getBoundingClientRect();
                            text.selectNodeContents(btn);
                            text.setStartBefore(btn.querySelector('svg'));
                            const content=text.getBoundingClientRect();
                            return content.left>=box.left-1 && content.right<=box.right+1;
                        })
                    };
                });
                assert.ok(layout.inside && layout.gap === 10 && layout.fits, JSON.stringify(layout));
            }
            assert.equal(await page.locator('#fan-import-btn').innerText(),language==='zh-CN'?'导入配置':'Import settings');
            assert.equal(await page.locator('#fan-export-btn').innerText(),language==='zh-CN'?'导出配置':'Export settings');
            await chooseFanConfig(page, legacyFanConfig);
            const panel = page.locator('.fan-import-preview');
            await panel.waitFor();
            assert.match(await panel.innerText(),/30\.5 °C/);
            assert.match(await panel.innerText(),/4200 ms/);
            assert.match(await panel.innerText(),/TTI/);
            await panel.locator('.sf button').first().click();
            assert.equal(await page.locator('.fan-card').getAttribute('data-ui-mode'),mode);
            assert.deepEqual(await page.evaluate(()=>fanWrites),[]);
            await chooseFanConfig(page,legacyFanConfig);
            await page.locator('#fan-import-apply').click();
            await page.locator('#fan-settings-modal').waitFor({state:'detached'});
            assert.deepEqual(await page.evaluate(()=>fanWrites),[['fan.import_config',
                {id:0,curve:[{temp:30.5,duty:35},{temp:65,duty:61}],min_duty:31,max_duty:67,hysteresis:6.5,min_interval:4200},'POST']]);
            assert.equal(await page.locator('.fan-card').getAttribute('data-mode'),'curve');
            assert.match(await page.locator('.fan-curve-nodes-text').innerText(),/30.5°→35%/);
            await page.locator('.fan-card .fan-curve-btn').click();
            assert.equal(await page.locator('#fan-curve-modal :is(#fan-import-btn,#fan-export-btn)').count(),0);
            assert.deepEqual(errors,[]);
        } finally { await context.close(); }
    });
}

test('complete fan import rejects invalid files without changing the target',async()=>{
    const {page,context,errors} = await fixture('zh-CN');
    try {
        await openFanSettings(page,'tti');
        await page.evaluate(()=>{window.problems=[]; showToast=text=>problems.push(text);});
        for (const patch of [{version:2},{min_interval:undefined},{min_duty:90},{max_duty:45.5},
            {hysteresis:-1},{curve:Array(11).fill({temp:25,duty:14})},{curve:[{temp:0,duty:0},{temp:50,duty:100.5}]}]) {
            await page.evaluate(()=>problems.length=0);
            await chooseFanConfig(page,{...legacyFanConfig,...patch});
            await page.waitForFunction(()=>problems.length===1);
            assert.equal(await page.locator('.fan-import-preview').count(),0);
        }
        assert.deepEqual(await page.evaluate(()=>fanWrites),[]);
        assert.deepEqual(errors,[]);
    } finally { await context.close(); }
});

for (const [error,key] of [[{code:2},'importUnsupported'],
    [{code:7,error:'result_unknown'},'importUnconfirmed'],
    [{code:9,data:{applied:false,persisted:false}},'importOutputFailed'],
    [{code:9,data:{applied:true,persisted:false}},'importNotSaved']]) {
    test('complete fan import reports '+key+' without split writes',async()=>{
        const {page,context,errors} = await fixture('en-US');
        try {
            await openFanSettings(page,'smart');
            await page.evaluate(error=>{window.importError=error; showToast=text=>window.lastImport=text;},error);
            await chooseFanConfig(page,legacyFanConfig);
            await page.locator('#fan-import-apply').click();
            await page.waitForFunction(key=>window.lastImport===t('fanPage.'+key),key);
            assert.deepEqual(await page.evaluate(()=>fanWrites.map(w=>w[0])),['fan.import_config']);
            if (error.data?.applied) {
                assert.equal(await page.evaluate(()=>fanCurveConfig.minDuty),31);
                assert.equal(await page.evaluate(()=>fanLoadedCurves.get(0).curve[0].duty),35);
            }
            assert.deepEqual(errors,[]);
        } finally { await context.close(); }
    });
}

async function fanFlow(run) {
    const f = await fixture();
    try {
        const input = await manualFan(f.page);
        await run(f.page, input);
        assert.deepEqual(f.errors, []);
    } finally { await f.context.close(); }
}

for (const reason of ['write', 'status', 'refresh']) {
    test('fan flow: TTI remains selectable with unknown duty after ' + reason, () => fanFlow(async (page, input) => {
        if (reason === 'write') {
            await page.evaluate(() => { api.fanSet = async () => { throw new Error('lost response'); }; });
            await input.fill('20');
            await input.press('Enter');
        } else if (reason === 'refresh') {
            await page.evaluate(async () => {
                api.fanStatus = async () => ({code:9});
                await refreshFans();
            });
        } else {
            await page.evaluate(() => {
                const frame = fanFrame();
                Object.assign(frame.fans[0], {duty_valid:false, duty:null});
                updateFanInfo(frame);
            });
        }
        await page.waitForFunction(() => document.querySelector('.fan-speed-num').textContent === '--');
        await page.evaluate(() => { api.fanStatus = () => new Promise(() => {}); });
        await page.locator('.fan-modes [data-mode="tti"]').click();
        assert.deepEqual(await page.evaluate(() => fanWrites), [['fan.mode',{id:0, mode:'auto', tti_enabled:true}]]);
        assert.equal(await page.locator('.fan-speed-num').textContent(), '--');
        assert.equal(await page.locator('.tti-dot.active').count(), 0);
    }));
}

test('fan flow: a legacy snapshot replaces earlier TTI capability', () => fanFlow(async page => {
    await page.evaluate(() => {
        const frame = fanFrame();
        delete frame.fans[0].tti_capable;
        updateFanInfo(frame);
    });
    await page.locator('.fan-modes [data-mode="tti"]').click();
    assert.deepEqual(await page.evaluate(() => fanWrites), []);
    await page.locator('.fan-modes [data-mode="smart"]').click();
    assert.deepEqual(await page.evaluate(() => fanWrites), [['fan.mode',{id:0, mode:'auto'}]]);
}));

for (const control of ['number', 'slider']) {
    test('fan flow: 0 to 60 to 0 needs confirmation before the first reply, ' + control, () => fanFlow(async (page, input) => {
        await page.evaluate(() => {
            window.holdFirst = true;
            window.fanFrame = () => ({fans: [{id:0, mode:'manual', enabled:true, duty:0, requested_duty:0}]});
            updateFanInfo(fanFrame());
        });
        await input.fill('60');
        await input.press('Enter');
        await page.waitForFunction(() => !!window.finishFirst);
        if (control === 'slider') await page.locator('.fan-slider input[type=range]').press('Home');
        else { await input.fill('0'); await input.press('Enter'); }
        assert.equal(await page.locator('.confirm-sheet').count(), 1);
        assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[1].duty)), [60]);
        await page.locator('.confirm-sheet [data-r="0"]').click();
        assert.equal(await input.inputValue(), '60');
        await page.evaluate(() => finishFirst());
    }));
}

test('fan flow: accepting TTI closes the old manual stop without writing', () => fanFlow(async (page, input) => {
    await input.fill('0');
    await input.press('Enter');
    assert.equal(await page.locator('.confirm-sheet').count(), 1);
    await page.evaluate(async () => {
        const data = fanFrame(45);
        Object.assign(data.fans[0], {mode:'auto', tti_enabled:true, tti_state:'active', tti_target_duty:70});
        api.fanStatus = async () => ({code:0, data});
        updateFanInfo(data, true);
    });
    await page.locator('.fan-card[data-ui-mode="tti"]').waitFor();
    assert.equal(await page.locator('.confirm-sheet').count(), 0);
    assert.deepEqual(await page.evaluate(() => fanWrites), []);
}));

test('fan flow: cancel uses the current request and navigation discards an unfinished edit', () => fanFlow(async (page, input) => {
    await input.fill('0');
    await input.press('Enter');
    await page.evaluate(() => {
        const data = fanFrame(80);
        data.fans[0].requested_duty = 80;
        updateFanInfo(data, true);
        const a = document.createElement('a');
        a.href = '#next'; a.id = 'navigation-test'; a.textContent = 'Next';
        a.onclick = e => e.preventDefault();
        document.querySelector('.fan-panel').prepend(a);
    });
    await page.locator('.confirm-sheet [data-r="0"]').click();
    assert.equal(await input.inputValue(), '80');
    await input.fill('8');
    await page.locator('#navigation-test').click();
    assert.deepEqual(await page.evaluate(() => fanWrites), []);
}));

test('fan flow: delayed speed success cannot replace the latest success', () => fanFlow(async (page, input) => {
    await page.evaluate(() => { window.holdFirst = true; });
    for (const value of ['10','14']) { await input.fill(value); await input.press('Enter'); }
    await page.evaluate(() => finishFirst());
    assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[1].duty)), [10,14]);
    assert.match(await page.locator('#toast').innerText(), /14%/);
}));

test('fan flow: limits use the complete numeric value', () => fanFlow(async page => {
    await page.evaluate(async () => {
        const original = api.call;
        api.call = async (op, params) => {
            if (op === 'fan.limits') fanWrites.push(params);
            return original(op, params);
        };
        await showFanSettingsModal(0);
    });
    await page.locator('#fan-settings-min-duty').fill('0');
    const max = page.locator('#fan-settings-max-duty');
    await max.fill('20.9');
    await page.evaluate(() => applyFanSettings());
    assert.equal(await page.evaluate(() => fanWrites.length), 0);
    await max.fill('9e1');
    await page.evaluate(() => applyFanSettings());
    assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w.max_duty)), [90]);
}));

test('fan flow: old HTTP confirms Fan 0 without rolling back temperature and ignores non-primary fans', () => fanFlow(async page => {
    const values = await page.evaluate(async () => {
        const second = duty => ({id:1, mode:'manual', enabled:true, duty, requested_duty:duty});
        const old = fanFrame();
        old.fans.push(second(33));
        updateFanInfo(old);
        const reply = structuredClone(old);
        reply.fans[0].mode = 'auto';
        const read = Promise.withResolvers();
        const started = Promise.withResolvers();
        api.fanStatus = () => { started.resolve(); return read.promise; };
        const change = writeFanMode(0,'auto',false);
        await started.promise;
        updateFanInfo({...reply,temp_manual:true,temperature:75,fans:[reply.fans[0],second(62)]},true);
        read.resolve({code:0,data:reply});
        await change;
        return [document.querySelector('.fan-card').dataset.uiMode,
            document.querySelectorAll('.fan-card').length,
            document.querySelector('[data-fan-id="1"]') === null,
            document.querySelector('.fan-test-pill')?.textContent.includes('75.0')];
    });
    assert.deepEqual(values, ['smart',1,true,true]);
}));

test('fan flow: a failed late HTTP refresh cannot clear an accepted dashboard frame', () => fanFlow(async page => {
    await page.evaluate(async () => {
        let release;
        api.fanStatus = () => new Promise(resolve => { release = () => resolve({code:9}); });
        const read = refreshFans();
        updateFanInfo(fanFrame(62),true);
        release();
        await read;
    });
    assert.equal(await page.locator('.fan-speed-num').textContent(), '62');
}));

for (const pending of [false,true]) {
    test('fan flow: TTI expires without a frame even during mode confirmation, pending=' + pending, () => fanFlow(async page => {
        if (pending) await page.setViewportSize({width:320, height:900});
        await page.clock.install();
        await page.evaluate(async pending => {
            const d = fanFrame(45);
            Object.assign(d.fans[0], {mode:'auto',tti_enabled:true,tti_state:'active',tti_target_duty:70,
                horizon_age_s:14,tti_horizon:[[20,47,55],[60,50,70]]});
            updateFanInfo(d);
            if (pending) {
                api.fanStatus = () => new Promise(resolve => { window.reply = resolve; });
                void writeFanMode(0,'auto',false);
            }
        },pending);
        const plot = page.locator('.fan-plot');
        assert.equal(await plot.getAttribute('data-chart-kind'), 'tti');
        await page.clock.fastForward(1200);
        assert.equal(await plot.getAttribute('data-chart-kind'), 'measured');
        assert.equal(await page.locator('.fan-legend-item').count(), 1);
        assert.ok(await page.evaluate(() => document.querySelector('.fan-legend-item').getBoundingClientRect().left >=
            document.querySelector('.fan-target-cue').getBoundingClientRect().right));
        assert.equal(await page.locator('.tti-dot.active').count(), 1);
        assert.match(await page.locator('.fan-target-cue').textContent(), /70%/);
        assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[0])), pending ? ['fan.mode'] : []);
    }));
}

test('fan flow: cancelled curve changes stay out of the confirmed summary', () => fanFlow(async page => {
    await page.evaluate(async () => {
        const data = fanFrame();
        data.fans[0].mode = 'curve';
        updateFanInfo(data);
        await showFanCurveModal(0);
    });
    const duty = page.locator('#fan-curve-points input').nth(1);
    await duty.fill('80');
    await duty.press('Tab');
    await page.evaluate(() => { closeFanCurveModal(); updateFanInfo(fanLatestTempData,false,null,true); });
    assert.match(await page.locator('.fan-curve-nodes-text').innerText(), /30°→10%/);
    assert.deepEqual(await page.evaluate(() => fanWrites), []);
}));

test('fan flow: older summary cannot undo a curve save, no extra config read', () => fanFlow(async page => {
    await page.evaluate(() => {
        const data = fanFrame();
        data.fans[0].mode = 'curve';
        api.fanStatus = async () => ({code:0,data:structuredClone(data)});
        const original = api.call;
        window.configReads = 0;
        api.call = async (op, params) => {
            if (op === 'fan.curve') {
                fanWrites.push([op, structuredClone(params)]);
                return {code:0,data:{applied:true,persisted:true}};
            }
            if (op === 'fan.config' && ++window.configReads === 1)
                return new Promise(resolve => { window.oldSummary = () => resolve({code:0,data:{curve:[{temp:30,duty:20},{temp:60,duty:40}]}}); });
            return original(op,params);
        };
        updateFanInfo(data);
    });
    assert.equal(await page.locator('.fan-curve-nodes-text').textContent(), '');
    await page.evaluate(() => showFanCurveModal(0));
    await page.waitForFunction(() => fanCurveModalOwner.phase === 'ready');
    await page.evaluate(async () => {
        fanCurveConfig.curve = [{temp:50.09,duty:90},{temp:40.09,duty:20}];
        await applyFanCurve();
        oldSummary();
    });
    assert.equal(await page.locator('.fan-curve-nodes-text').textContent(), '40°→20% 50°→90%');
    assert.equal(await page.evaluate(() => configReads), 2);
    assert.deepEqual(await page.evaluate(() => fanWrites.map(w => w[0])), ['fan.curve','fan.mode']);
}));

test('fan flow: failed curve PWM reads the runtime nodes without retrying or switching mode', () => fanFlow(async page => {
    await page.evaluate(async () => {
        const data = fanFrame(30);
        Object.assign(data.fans[0], {mode:'curve', temperature:40});
        const old = [{temp:30,duty:20},{temp:50,duty:40}];
        window.runtimeRead = Promise.withResolvers();
        window.callsAfterSubmit = [];
        let submitted = false;
        api.call = async (op, params) => {
            if (op === 'fan.curve') submitted = true;
            if (submitted) callsAfterSubmit.push([op, params.id]);
            if (op === 'fan.config') return submitted ? runtimeRead.promise : {code:0,data:{curve:structuredClone(old)}};
            return {code:9,error:'Failed to set fan curve',data:{id:0,applied:false,persisted:false}};
        };
        updateFanInfo(data);
        await showFanCurveModal(0);
    });
    await page.waitForFunction(() => fanCurveModalOwner.phase === 'ready');
    const points = page.locator('#fan-curve-points input');
    await points.nth(1).fill('80');
    await points.nth(3).fill('88');
    await points.nth(3).press('Tab');
    await page.evaluate(() => applyFanCurve());
    assert.deepEqual(await page.evaluate(() => callsAfterSubmit), [['fan.curve',0],['fan.config',0]]);
    assert.equal(await page.locator('#fan-curve-modal').count(), 1);
    assert.equal(await page.locator('.fan-curve-nodes-text').textContent(), '');
    assert.equal(await page.locator('.fan-speed-num').textContent(), '30');
    await page.evaluate(() => {
        closeFanCurveModal();
        runtimeRead.resolve({code:0,data:{curve:[{temp:30,duty:80},{temp:50,duty:88}]}});
    });
    await page.waitForFunction(() => document.querySelector('.fan-curve-summary-duty b')?.textContent === '84%');
    assert.equal(await page.locator('.fan-speed-num').textContent(), '30');
    await page.evaluate(() => {
        const frame = fanFrame(84);
        Object.assign(frame.fans[0], {mode:'curve',temperature:40});
        updateFanInfo(frame, true);
    });
    assert.equal(await page.locator('.fan-speed-num').textContent(), '84');
    assert.equal(await page.locator('.fan-curve-summary-duty b').textContent(), '84%');
    assert.deepEqual(await page.evaluate(() => callsAfterSubmit), [['fan.curve',0],['fan.config',0]]);
}));

for (const language of ['zh-CN','en-US']) test(`${language}: TTI needs an explicit choice, preserves mode on cancel and on read failure`,async()=>{
 const {page,context,errors}=await fixture(language);
 try {
  await manualFan(page);
  for (const [status,key] of [['unregistered','ttiDeviceInactiveTitle'],['registered','ttiUnlicensedTitle'],['','ttiStatusFailedTitle']]){
   await page.evaluate(status=>{
    const frame=fanFrame();
    frame.fans[0].tti_licensed=false;
    updateFanInfo(frame,false);
    window.licenseRequest=async()=>{if(!status)throw Error('offline');return {identity:{status}}};
   },status);
   await page.locator('[data-mode="tti"]').first().click();
   const dialog=page.locator('.confirm-sheet');
   await dialog.waitFor({timeout:3000});
   if (status==='unregistered') {
    await page.evaluate(()=>showToast('Test notification'));
    await page.waitForFunction(()=>document.querySelector('#toast').getBoundingClientRect().top >
      document.querySelector('.confirm-sheet').getBoundingClientRect().bottom, null, {timeout:2500});
    await page.evaluate(()=>clearAllToasts());
   }
   assert((await dialog.innerText()).includes(await page.evaluate(k=>t('fanPage.'+k),key)));
   await page.keyboard.press('Escape');
   await page.locator('.closing-question').waitFor({state:'detached'});
   assert.deepEqual(await page.evaluate(()=>[fanWrites,fanAcceptedFans.get(0).mode]),[[],'manual']);
   assert(!page.url().includes('focus=license'));
  }
  assert.deepEqual(errors,[]);
 } finally {await context.close();}
});

for(const language of ['zh-CN','en-US'])test(language+': variable search keeps the latest picker and filters locally',async()=>{
 const {page,context,errors}=await fixture(language,{viewport:{width:390,height:844}})
 try{
  await page.evaluate(()=>{
   window.lookups=[]
   const original=api.call
   api.call=(op,params,method)=>op==='automation.variables.list'
     ?new Promise(resolve=>lookups.push({params,method,send:variables=>resolve({code:0,data:{variables}})}))
     :original(op,params,method)
   const input=document.createElement('input')
   input.id='edit-expression'
   input.value='1+2'
   document.body.appendChild(input)
   input.setSelectionRange(2,3)
   void showVariableSelectModal('edit-expression')
   void selectVariableForWidget()
   lookups[1].send([{name:'cpu.temp',source_id:'local',value:42,type:'float'},{name:'other',type:'int'}])
  })
  await page.locator('.var-group-header').first().waitFor()
  await page.evaluate(()=>lookups[0].send([{name:'late'}]))
  assert.equal(await page.locator('.var-group').count(),2)
  assert.equal(await page.locator('[data-name=late]').count(),0)
  await page.locator('#var-search input').fill('cpu')
  await page.locator('[role=option]').first().waitFor()
  assert.equal(await page.locator('.var-select-item:visible').count(),1)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  await page.keyboard.press('Enter')
  await page.locator('#variable-select-modal').waitFor({state:'detached'})
  assert.equal(await page.locator('#edit-expression').inputValue(),'1+$'+'{cpu.temp}')
  assert.deepEqual(await page.evaluate(()=>lookups.map(({method,params})=>[method,params])),
    Array(2).fill(['GET',{include_value:false,include_meta:false}]))
  assert.deepEqual(errors,[])
 }finally{await context.close()}
})

test('light editor discards late fonts and calibration after reopening',async()=>{
 const f=await fixture('en-US',{viewport:{width:320,height:700},hasTouch:true});
 try {
  await f.page.evaluate(async()=>{
   const fonts=name=>({code:0,data:{entries:[{name:name+'.fnt',type:'file'}]}});
   api.storageList=()=>new Promise(resolve=>{window.lateFont=()=>resolve(fonts('stale'));});
   openLedModal('matrix','text');
   closeLedModal();
   api.storageList=async()=>fonts('fresh');
   openLedModal('matrix','text');
   await new Promise(resolve=>setTimeout(resolve,0));
   lateFont();
  });
  await f.page.waitForFunction(()=>document.querySelector('#modal-text-font')?.value==='fresh');
  await f.page.evaluate(async()=>{
   const cc=r=>({code:0,data:{enabled:true,white_point:{r}}});
   api.ledColorCorrectionGet=()=>new Promise(resolve=>{window.lateCorrection=()=>resolve(cc(0.6));});
   openLedModal('matrix','colorcorrection');
   await new Promise(resolve=>setTimeout(resolve,0));
   if (!document.querySelector('[data-action="applyColorCorrection"]').disabled) throw Error('calibration is not ready');
   closeLedModal();
   api.ledColorCorrectionGet=async()=>cc(1.21);
   openLedModal('matrix','colorcorrection');
  });
  await f.page.waitForFunction(()=>document.getElementById('cc-wp-r')?.value==='121');
  await f.page.evaluate(()=>lateCorrection());
  await f.page.waitForTimeout(450);
  assert.deepEqual(await f.page.evaluate(()=>[ccInitialConfig.white_point.r,document.getElementById('cc-wp-r').value,document.documentElement.scrollWidth]),[1.21,'121',320]);
  assert.deepEqual(f.errors,[]);
 } finally {await f.context.close();}
});
