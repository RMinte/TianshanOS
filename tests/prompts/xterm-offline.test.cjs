const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(process.env.PROJECT_WEB_ROOT||'components/ts_webui/frontend/dist');
for(const language of ['en-US','zh-CN'])test(`${language}: cold offline real xterm and terminal lifecycle`,async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:900}});
 const requests=[],errors=[],resourceFailures=[];const origin='http://fixture.local';
 try{
  await context.route('**/*',async route=>{const u=new URL(route.request().url());
   if(u.origin!==origin){resourceFailures.push({url:u.href,reason:'External request'});await route.abort();return;}
   if(u.pathname.startsWith('/api/')){await route.fulfill({json:{code:0,data:{}}});return;}
   const file=path.join(root,u.pathname==='/'?'index.html':u.pathname);
   try{await route.fulfill({body:fs.readFileSync(file),contentType:({'.js':'application/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream'});}catch(error){resourceFailures.push({url:u.href,reason:error.message});await route.abort();}
  });
  await context.addInitScript(language=>{
   localStorage.setItem('ts_language',language);window.sent=[];
   window.WebSocket=class{static OPEN=1;static CONNECTING=0;constructor(){this.readyState=0;setTimeout(()=>{this.readyState=1;this.onopen?.();},0);}send(s){sent.push(JSON.parse(s));}close(){this.readyState=3;}};
  },language);
  const page=await context.newPage();page.on('request',r=>requests.push({url:r.url(),origin:new URL(r.url()).origin}));page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>resourceFailures.push({url:r.url(),reason:r.failure()?.errorText}));
  await page.goto(origin);await page.waitForFunction(()=>i18n.isReady());await page.waitForLoadState('networkidle');
  assert.deepEqual(resourceFailures,[],'Unexpected resource failures');
  assert.equal(await page.evaluate(()=>typeof Terminal),'undefined');
  await page.evaluate(()=>{api.token='fixture-token';closeLoginModal();return loadTerminalPage();});
  await page.waitForFunction(()=>webTerminal?.ws?.readyState===1);
  assert(await page.evaluate(()=>sent.some(m=>m.type==='terminal_start'&&m.token==='fixture-token')));
  assert(await page.evaluate(()=>typeof Terminal==='function'&&typeof FitAddon.FitAddon==='function'&&webTerminal.terminal instanceof Terminal&&!!webTerminal.fitAddon));
  assert.equal(await page.locator('.xterm').count(),1);
  assert(!(await page.locator('#terminal-container').innerText()).includes('could not be loaded'));
  const frame=m=>page.evaluate(m=>webTerminal.ws.onmessage({data:JSON.stringify(m)}),m);
  await frame({type:'connected'});
  await page.locator('.xterm-helper-textarea').focus();await page.keyboard.type('help');await page.keyboard.press('Enter');
  assert(await page.evaluate(()=>sent.some(m=>m.type==='terminal_input'&&m.data==='help')));
  await frame({type:'done'});
  await checkTerminal(page,frame,language);
  await page.evaluate(()=>webTerminal.startSshShell({host:'192.0.2.1',user:'fixture',password:'fake'}));
  await frame({type:'ssh_status',status:'connected'});
  await page.evaluate(()=>{window.writes=[];const t=webTerminal.terminal;for(const name of ['write','writeln']){const original=t[name].bind(t);t[name]=(...a)=>{writes.push(a[0]);return original(...a);};}});
  await frame({type:'power_event',event:'low_voltage',voltage:10.5});
  assert(await page.evaluate(()=>webTerminal.sshMode&&writes.length>0&&!writes.join('').includes('tianshan>')));
  await page.locator('.xterm-helper-textarea').focus();await page.keyboard.type('z');
  assert(await page.evaluate(()=>sent.at(-1).type==='ssh_input'&&sent.at(-1).data==='z'));
  await page.setViewportSize({width:1100,height:800});await page.evaluate(()=>webTerminal.fit());
  assert(await page.evaluate(()=>webTerminal.terminal.cols>0));
  await page.keyboard.press('Tab');assert(await page.evaluate(()=>sent.at(-1).type==='ssh_input'&&sent.at(-1).data==='\t'));
  await page.keyboard.press('Control+c');assert(await page.evaluate(()=>sent.at(-1).type==='ssh_input'&&sent.at(-1).data==='\x03'));
  await page.keyboard.press('Control+Backslash');assert(await page.evaluate(()=>sent.at(-1).type==='ssh_disconnect'&&webTerminal.sshMode));
  await frame({type:'ssh_status',status:'closed'});assert(await page.evaluate(()=>!webTerminal.sshMode&&writes.join('').includes('tianshan>')));
  await page.evaluate(()=>{window.oldTerminal=webTerminal;destroyWebTerminal();});
  assert(await page.evaluate(()=>oldTerminal.destroyed&&oldTerminal.terminal===null));
  await page.evaluate(()=>loadTerminalPage());await page.waitForFunction(()=>webTerminal?.terminal&&webTerminal.ws?.readyState===1);
  assert.equal(requests.filter(r=>r.url.includes('/vendor/xterm/')).length,3);
  await page.waitForLoadState('networkidle');
  assert(requests.every(r=>r.origin===origin));assert.deepEqual(errors,[]);assert.deepEqual(resourceFailures,[],'Unexpected resource failures');
  const out=process.env.OFFLINE_RESULTS||'output/xterm-local';fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,`requests-${language}.json`),JSON.stringify({requests,errors,resourceFailures,realXterm:true,externalRequests:0},null,2));
 }finally{await context.close();await browser.close();}
});

async function checkTerminal(page,frame,language) {
 const focus=()=>page.locator('.xterm-helper-textarea').focus();
 await page.evaluate(()=>{
  window.initialSocket=webTerminal.ws;
  const probe=document.createElement('div');
  probe.id='color-probe';probe.hidden=true;
  probe.innerHTML='<div class="term"></div><div class="dw-log-container"></div><div class="dw-log-error"></div><div class="terminal-error"></div>'+
   ['info','warn','error','debug','verbose'].map(x=>'<div class="log-entry level-'+x+'"></div>').join('');
  document.body.append(probe);
 });
 for(const dark of [false,true,false]){
  const theme=dark?'dark':'light';
  await page.evaluate(theme=>{
   if(document.documentElement.dataset.theme!==theme)window.toggleTheme();
  },theme);
  // The view transition applies the theme asynchronously unless motion is reduced.
  await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme,{timeout:5000});
  const colors=await page.evaluate(()=>{
   const get=(selector,prop='color')=>getComputedStyle(document.querySelector(selector))[prop];
   const c=webTerminal.terminal.options.theme;
   return {socket:webTerminal.ws===initialSocket,bg:['.terminal-box','.terminal-box .xterm-viewport','.terminal-box .composition-view'].map(x=>get(x,'backgroundColor')),
      ansi:[c.background,c.foreground,c.red,c.brightGreen,c.brightWhite],ime:get('.terminal-box .composition-view'),
      levels:['info','warn','error','debug','verbose'].map(x=>get('#color-probe .level-'+x)),
      widget:get('#color-probe .dw-log-error'),error:get('#color-probe .terminal-error'),
      same:get('#color-probe .term','backgroundColor')===get('#color-probe .dw-log-container','backgroundColor')};
  });
  const rgb=hex=>'rgb('+hex.match(/../g).map(v=>parseInt(v,16)).join(', ')+')';
  assert(colors.socket&&colors.same);
  assert.deepEqual(colors.bg,Array(3).fill(rgb(dark?'0c0e0e':'fafcfd')));
  assert.deepEqual(colors.ansi,dark?['#0c0e0e','#f2f4f3','#f38ba8','#8ee59a','#f2f4f3']:['#fafcfd','#1d1d1f','#ad1b21','#1a7f37','#4f5761']);
  assert.equal(colors.ime,rgb(dark?'f2f4f3':'1d1d1f'));
  assert.deepEqual(colors.levels,(dark?['8ee59a','ffd98a','ff9f9a','57c7c0','9a9fb0']:['187030','944b00','ad1b21','0b6e78','656d78']).map(rgb));
  assert.equal(colors.widget,colors.levels[2]);
  assert.equal(colors.error,rgb(dark?'e6e6ef':'4f5761'));
  if(process.env.TERM_SCREENSHOTS)await page.waitForTimeout(450);
  if(process.env.TERM_SCREENSHOTS)await page.screenshot({path:path.join(process.env.TERM_SCREENSHOTS,language+(dark?'-dark':'-light')+'.png')});
 }
 await page.evaluate(()=>document.querySelector('#color-probe').remove());
 await focus();await page.keyboard.type('ssh-k');await page.keyboard.press('Tab');
 assert(await page.evaluate(()=>webTerminal.inputBuffer==='ssh-keygen '&&document.activeElement.classList.contains('xterm-helper-textarea')));
 await page.keyboard.press('Control+c');
 await focus();await page.keyboard.type('fan --set --id 0 --sp');await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>webTerminal.inputBuffer),'fan --set --id 0 --speed ');
 await page.keyboard.press('Control+c');
 for(const extra of ['uname -a','uname -a\n']){
  await focus();
  assert(await page.evaluate(extra=>{
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain','ssh u@h\n'+extra);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    return !!webTerminal.pendingSshParams&&!webTerminal.secretBuffer&&!sent.some(m=>m.type==='ssh_connect');
  },extra));
  await page.keyboard.press('Control+c');
 }
 for(const cancel of [true,false]){
  await focus();await page.keyboard.type('ssh u@h');await page.keyboard.press('Enter');
  await page.keyboard.type('test-SECRET');
  assert.equal(await page.locator('.terminal-box .composition-view').evaluate(e=>getComputedStyle(e).opacity),'0');
  await frame({type:'power_event',event:'low_voltage',voltage:10.5});
  await page.evaluate(()=>terminalClear());await page.keyboard.press('Control+l');
  await page.evaluate(()=>new Promise(r=>webTerminal.terminal.write('',r)));
  assert(await page.evaluate(()=>{
   const t=webTerminal,b=t.terminal.buffer.active;
   const visible=Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString()).join('');
   return t.secretBuffer==='test-SECRET'&&!t.inputBuffer&&!t.history.join('').includes('SECRET')&&!visible.includes('SECRET')&&visible.includes("u@h's password:");
  }));
  const sentBefore=await page.evaluate(()=>sent.length);
  if(cancel){
   await page.keyboard.press('Control+c');
   assert.equal(await page.evaluate(()=>sent.length),sentBefore);
  }else{
   await page.evaluate(()=>{webTerminal.ws.onclose({code:1000});webTerminal.connect();});
   await page.waitForFunction(()=>webTerminal.ws.readyState===1);
   await frame({type:'connected'});
   assert(await page.evaluate(()=>!sent.some(x=>x.type==='ssh_connect')));
  }
  assert(await page.evaluate(()=>!webTerminal.pendingSshParams&&!webTerminal.secretBuffer&&!document.querySelector('.is-secret-input')));
 }
 // Exercise the SDK-style login order and an independent password paste.
 await focus();await page.keyboard.type('ssh h -l u --timeout 25');await page.keyboard.press('Enter');
 assert(await page.evaluate(()=>{
  const clipboardData=new DataTransfer();
  clipboardData.setData('text/plain',' spaced \nignored\n');
  document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  const frames=sent.filter(m=>m.type==='ssh_connect'),req=frames[0];
  return frames.length===1&&req.user==='u'&&req.host==='h'&&req.timeout_ms===25000&&req.password===' spaced '&&
    !webTerminal.pendingSshParams&&!webTerminal.secretBuffer&&!webTerminal.history.join('').includes('spaced');
 }));
 await frame({type:'ssh_status',status:'error',message:'Failed to open shell'});
 await page.evaluate(()=>new Promise(r=>webTerminal.terminal.write('',r)));
 assert(await page.evaluate(()=>{
  const b=webTerminal.terminal.buffer.active;
  const text=Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('');
  return text.includes(t('terminal.sshOpenFailed'))&&!text.includes('spaced')&&!text.includes('ignored');
 }));
}

test('WebUI language follows local commands without replacing xterm, SSH, secret input or logs', async t => {
 const {startFixture, pageUrl} = require('../macos27-r2/lib.cjs');
 const fixture = await startFixture(root);
 t.after(() => fixture.stop());
 const browser = await chromium.launch({channel:'chrome',headless:true});
 t.after(() => browser.close());
 const page = await browser.newPage({reducedMotion:'reduce'});
 const errors = [];
 page.on('pageerror', error => errors.push(error.message));
 await page.goto(pageUrl(fixture.origin, '/terminal', {role:'root',lang:'zh-CN'}));
 await page.waitForFunction(() => typeof webTerminal !== 'undefined' && webTerminal?.connected);
 await page.evaluate(() => {
  window.original = {term:webTerminal, socket:webTerminal.ws, screen:webTerminal.terminal};
 });
 const focus = () => page.locator('.xterm-helper-textarea').focus();
 async function switchTo(lang) {
  await page.locator('#lang-switch button').click();
  await page.locator('#lang-menu [role=menuitemradio]').filter({hasText:lang==='zh-CN'?'中文':'English'}).click();
  await page.waitForFunction(lang => i18n.getLanguage() === lang, lang);
  assert(await page.evaluate(() => {
   const button = document.getElementById('terminal-disconnect');
   return webTerminal === original.term && webTerminal.ws === original.socket &&
    webTerminal.terminal === original.screen && webTerminal.connected &&
    !original.socket.sent.some(m => m.type === 'terminal_stop') &&
    button.getAttribute('aria-label') === t('terminal.disconnect') &&
    document.querySelector('.terminal-help span').innerHTML === t('terminal.terminalHintBrief') &&
    document.querySelector('#terminal-logs-modal .st').textContent === t('terminal.systemLogTitle');
  }));
 }
 for (const lang of ['zh-CN','en-US','zh-CN']) {
  await focus();
  await page.keyboard.type('help fan');
  if (lang !== await page.evaluate(() => i18n.getLanguage())) await switchTo(lang);
  await focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !webTerminal.commandRunning);
  assert.deepEqual(await page.evaluate(() => original.socket.sent.filter(m => m.type==='terminal_input').at(-1)),
                   {type:'terminal_input',data:'help fan',lang});
 }
 await focus();
 await page.keyboard.type('ssh test@fixture');
 await page.keyboard.press('Enter');
 await page.keyboard.type('blind-input');
 for (const lang of ['en-US','zh-CN']) {
  await switchTo(lang);
  assert(await page.evaluate(() => webTerminal.pendingSshParams && webTerminal.secretBuffer === 'blind-input' &&
   !webTerminal.history.join('').includes('blind-input') && !webTerminal.inputBuffer &&
   !document.body.innerText.includes('blind-input') && !original.socket.sent.some(m => m.type==='ssh_connect') &&
   getComputedStyle(document.querySelector('.composition-view')).opacity === '0'));
 }
 await focus();
 await page.keyboard.press('Control+c');
 await page.keyboard.type('ssh -i key test@fixture');
 await page.keyboard.press('Enter');
 await page.evaluate(() => original.socket.emit({type:'ssh_status',status:'connected'}));
 await page.waitForFunction(() => webTerminal.sshMode);
 for (const lang of ['en-US','zh-CN']) {
  await switchTo(lang);
  assert(await page.evaluate(() => webTerminal.sshMode && original.socket.sent.filter(m => m.type==='ssh_connect').length === 1));
 }
 await focus();
 await page.keyboard.press('Tab');
 assert.deepEqual(await page.evaluate(() => original.socket.sent.at(-1)), {type:'ssh_input',data:'\t'});

 await page.evaluate(() => showTerminalLogsModal());
 // Wait for the initial history snapshot before adding a live entry.
 await page.locator('#modal-log-container .log-entry').first().waitFor();
 await page.evaluate(() => {
  document.querySelector('#modal-log-tag-filter').value = 'fixture';
  document.querySelector('#modal-log-auto-scroll [role=switch]').click();
  handleModalLogMessage({tag:'fixture',message:'keep this line'});
 });
 for (const lang of ['en-US','zh-CN']) {
  assert(await page.evaluate(lang => selectLanguage(lang), lang));
  assert(await page.evaluate(() => {
   const tag = document.getElementById('modal-log-tag-filter');
   return tag.value === 'fixture' && tag.placeholder === t('common.filterTag') &&
    tag.getAttribute('aria-label') === tag.placeholder && document.querySelector('#modal-log-auto-scroll [role=switch]').getAttribute('aria-checked')==='false' &&
    document.querySelector('#modal-log-container').textContent.includes('keep this line') &&
    webTerminal === original.term && webTerminal.sshMode;
  }));
 }
 await page.evaluate(() => { closeTerminalLogsModal(); location.hash = '/'; });
 await page.waitForFunction(() => original.term.destroyed);
 assert.equal(await page.evaluate(() => original.socket.sent.filter(m => m.type==='terminal_stop').length),1);
 assert.deepEqual(errors, []);
});
