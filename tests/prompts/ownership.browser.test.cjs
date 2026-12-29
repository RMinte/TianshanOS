const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {launchChrome} = require('./browser-launch.cjs');
const {root}=require('./harness.cjs');
let server,browser,base;
before(async()=>{
 server=http.createServer((req,res)=>{
  const rel=decodeURIComponent(new URL(req.url,'http://local').pathname),file=path.resolve(root,'.'+(rel==='/'?'/index.html':rel));
  if(!file.startsWith(root+'/')){res.writeHead(403).end();return;}
  fs.readFile(file,(e,data)=>{if(e){res.writeHead(404).end();return;}const ext=path.extname(file);res.setHeader('Content-Type',({'.js':'application/javascript','.html':'text/html','.css':'text/css'})[ext]||'application/octet-stream');res.end(data);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
 browser=await launchChrome();
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));});
async function pageFor(language='en-US',handler){
 const context=await browser.newContext({locale:language,viewport:{width:1280,height:900}});
 await context.addInitScript(({language})=>{
   localStorage.setItem('ts_language',language);
   window.__sockets=[];
   class Socket {
     static OPEN=1;static CONNECTING=0;static CLOSING=2;static CLOSED=3;
     constructor(){this.readyState=0;this.sent=[];window.__sockets.push(this);}
     send(text){this.sent.push(JSON.parse(text));}
     open(){this.readyState=1;this.onopen?.();}
     message(msg){this.onmessage?.({data:JSON.stringify(msg)});}
     close(){this.readyState=3;queueMicrotask(()=>this.onclose?.({code:1000}));}
     emitClose(code=1006){this.readyState=3;this.onclose?.({code});}
   }
   window.WebSocket=Socket;
 },{language});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==base){await route.abort();return;}
   if(u.pathname.startsWith('/api/')){await route.fulfill({json:{code:0,data:{}}});return;}
   if(handler&&await handler(route,u))return;
   if (process.env.PROMPT_TEST_BASELINE && /^\/js\/(app|api|router|lang\/(en-US|zh-CN))\.js$/.test(u.pathname)) {
     const name=u.pathname.split('/').pop();await route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(process.env.PROMPT_TEST_BASELINE,name),'utf8')});return;
   }
   await route.continue();
 });
 return {page,context,errors};
}

// F09 uses the production login form and api.js. Only HTTP responses are controlled.
async function sessionPage(language) {
 const fixture=await pageFor(language),{page}=fixture,requests=[];
 page.setDefaultTimeout(5000);
 let sequence=0;
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url()),params=request.postDataJSON();
  if(url.pathname.endsWith('/auth/login')) {
   requests.push({endpoint:'login',params});
   await route.fulfill({json:{code:0,data:{token:`${params.username}-session-${++sequence}`,username:params.username,level:params.username,expires_in:3600,password_changed:true}}});
  } else if(url.pathname.endsWith('/auth/status')) {
   requests.push({endpoint:'status',params,authorization:request.headers().authorization});
   const username=params.token.split('-')[0];
   await route.fulfill({json:{code:0,data:{valid:true,username,level:username,password_changed:true,expires_in:3600}}});
  } else if(url.pathname.endsWith('/auth/logout')) {
   requests.push({endpoint:'logout',params});await route.fulfill({json:{success:true}});
  } else if(url.pathname.endsWith('/system/reboot')) {
   requests.push({endpoint:'reboot',params});await route.fulfill({json:{code:0,data:{status:'rebooting',delay_ms:500}}});
  } else await route.fulfill({json:{code:0,data:{}}});
 });
 await page.goto(base);await page.waitForFunction(()=>i18n.isReady()&&router.appReady);
 return {...fixture,requests};
}
async function formLogin(page,username) {
 await page.evaluate(()=>showLoginModal());
 assert.equal(await page.evaluate(()=>document.activeElement.id),'password');
 await page.locator('#username').fill(username);await page.locator('#password').fill('local-test-password');
 await page.locator('#login-form button[type="submit"]').click();
 try {await page.waitForFunction(username=>api.username===username&&document.getElementById('login-modal').classList.contains('hidden'),username);}
 catch(error){console.log('F09 login fixture failure',await page.evaluate(()=>({token:api.token,username:api.username,error:document.getElementById('login-error').textContent,field:document.getElementById('username').value,invalid:[...document.querySelectorAll('#login-form :invalid')].map(e=>e.id)})));throw error;}
}

test('terminal logs receive history and live messages only while the modal is open',async()=>{
 const {page,context,errors}=await sessionPage('en-US');
 try {
  await formLogin(page,'root');
  await page.locator('a.nav-link[href="#/terminal"]').click();
  await page.evaluate(()=>{ws.ws.open();ws.ws.message({type:'auth_ok'});});
  const modal=page.locator('#terminal-logs-modal');
  const message=text=>modal.locator('.log-message').getByText(text,{exact:true});
  const send=frame=>page.evaluate(frame=>ws.ws.message(frame),frame);
  const logCommands=()=>page.evaluate(()=>ws.ws.sent.map(frame=>frame.type).filter(type=>type.startsWith('log_')));
  const open=()=>page.getByRole('button',{name:'System logs',exact:true}).click();
  const refresh=()=>modal.getByRole('button',{name:'Refresh logs',exact:true}).click();
  const ack=()=>send({type:'log_subscribed',minLevel:3});
  const history=message=>send({type:'log_history',logs:[{message}]});
  const close=async()=>{await modal.locator('#terminal-logs-close').click();await modal.waitFor({state:'hidden'});};
  await open();
  await modal.waitFor({state:'visible'});
  assert.deepEqual(await logCommands(),['log_subscribe']);
  await page.evaluate(()=>window.dispatchEvent(new Event('languageChanged')));
  await modal.locator('#modal-ws-status.connecting').waitFor();
  await ack();
  await modal.locator('#modal-ws-status.connected').waitFor();
  assert.deepEqual(await logCommands(),['log_subscribe','log_get_history']);
  await history('initial history');
  await message('initial history').waitFor();
  await refresh();
  assert.deepEqual(await logCommands(),['log_subscribe','log_get_history','log_get_history']);
  await send({type:'log',message:'live update'});
  await history('refreshed history');
  await message('refreshed history').waitFor();
  await message('live update').waitFor();
  assert.equal(await message('initial history').count(),0);

  await refresh();
  await modal.getByRole('button',{name:'Clear logs',exact:true}).click();
  await history('before clear');
  assert.equal(await page.evaluate(()=>modalLogEntries.size),0);
  await page.evaluate(()=>ws.suspend());
  await modal.locator('#modal-ws-status.connecting').waitFor();
  await page.evaluate(()=>{ws.connect();ws.ws.open();ws.ws.message({type:'auth_ok'});});
  await ack();
  assert.deepEqual(await logCommands(),['log_subscribe']);
  await refresh();
  await close();
  await open();
  await history('old window');
  assert.equal(await page.evaluate(()=>modalLogEntries.size),0);
  await ack();
  assert.deepEqual(await logCommands(),['log_subscribe','log_get_history','log_unsubscribe','log_subscribe','log_get_history']);
  // Previous history did not reply. A retry cannot mistake it for the next snapshot.
  await refresh();
  await history('late history');
  await ack();
  assert.deepEqual((await logCommands()).slice(5),['log_subscribe','log_get_history']);
  await history('fresh');
  assert.deepEqual(await page.evaluate(()=>[...modalLogEntries.values()].map(e=>e.message)),['fresh']);
  await close();
  await page.evaluate(()=>ws.onConnect());
  assert.deepEqual((await logCommands()).slice(7),['log_unsubscribe']);
  await send({type:'log',message:'late live update'});
  await history('late history');
  assert.equal(await page.evaluate(()=>modalLogEntries.size),0);
  await open();
  await close();
  await open();
  await ack(); // closing the previous window did not retract its pending acknowledgement
  await modal.locator('#modal-ws-status.connecting').waitFor();
  await ack();
  await modal.locator('#modal-ws-status.connected').waitFor();
  await page.evaluate(()=>{ws.suspend();ws.connect();ws.ws.open();ws.ws.message({type:'auth_ok'});});
  await ack();
  assert.deepEqual(await logCommands(),['log_subscribe','log_get_history']);
  await send({type:'auth_error',message:'Permission denied'});
  assert(await page.evaluate(()=>ws.authenticated));
  await modal.locator('#modal-ws-status.connecting').waitFor();
  assert.deepEqual(errors,[]);
 } finally {await context.close();}
});

test('terminal history and live frames share a sequence across refresh, clear and reconnect',async()=>{
 const {page,context,errors}=await sessionPage('en-US');
 try {
  await formLogin(page,'root');
  await page.locator('a.nav-link[href="#/terminal"]').click();
  const connect=()=>page.evaluate(()=>{ws.connect();ws.ws.open();ws.ws.message({type:'auth_ok'});});
  await connect();
  await page.getByRole('button',{name:'System logs',exact:true}).click();
  const modal=page.locator('#terminal-logs-modal');
  const refresh=()=>modal.getByRole('button',{name:'Refresh logs',exact:true}).click();
  const send=frame=>page.evaluate(frame=>ws.ws.message(frame),frame);
  const ack=()=>send({type:'log_subscribed',minLevel:3});
  const row=(seq,message=String(seq))=>({seq,message,timestamp:1234,level:2,tag:'same'});
  const live=(seq,message)=>send({type:'log',...row(seq,message)});
  const history=(...logs)=>send({type:'log_history',logs});
  const rows=()=>modal.locator('.log-message').allTextContents();
  await ack();
  await live(2);
  await history(row(1),row(2));
  assert.deepEqual(await rows(),['1','2']);
  await live(2);
  assert.deepEqual(await rows(),['1','2']);

  await refresh();
  await live(4);
  await live(5);
  await history(row(3),row(4));
  assert.deepEqual(await rows(),['3','4','5']);
  await live(8,'later');
  await live(7,'alarm');
  await live(6,'alarm');
  assert.deepEqual(await rows(),['3','4','5','alarm','alarm','later']);

  await refresh();
  await modal.getByRole('button',{name:'Clear logs',exact:true}).click();
  await history(row(7));
  await live(6);
  await live(9);
  assert.deepEqual(await rows(),['9']);
  await refresh();
  await history(row(6),row(7),row(8));
  assert.deepEqual(await rows(),['6','7','8']);

  await page.evaluate(()=>ws.suspend());
  await connect();await ack();
  await live(2,'new');
  await history(row(1,'boot'),row(2,'new'));
  assert.deepEqual(await rows(),['boot','new']);
  await refresh();
  await live(2,'new');
  await history(row(1,'boot'));
  assert.deepEqual(await rows(),['boot','new']);
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
});

async function sessionView(page) {
 return page.evaluate(()=>({token:api.token,username:api.username,level:api.level,loggedIn:api.isLoggedIn(),
  stored:['ts_token','ts_username','ts_level','ts_expires'].map(k=>localStorage.getItem(k)),
  name:document.getElementById('user-name').textContent,title:document.getElementById('user-name').title,
  loginHidden:document.getElementById('login-modal').classList.contains('hidden'),
  navigation:[...document.querySelectorAll('.nav-link')].map(e=>[e.getAttribute('href'),e.style.display])}));
}
async function holdSessionStatus(page) {
 let held,arrive;const arrived=new Promise(resolve=>arrive=resolve);
 await page.route('**/api/v1/auth/status',route=>{held=route;arrive();});
 await page.evaluate(()=>{window.f09ValidationDone=false;void validateStoredSession().then(()=>f09ValidationDone=true);});
 await arrived;
 return {request:held.request().postDataJSON(),release:async valid=>{
  if(valid==='network')await held.abort('failed');else await held.fulfill({json:{code:0,data:{valid}}});
  await page.waitForFunction(()=>f09ValidationDone);
 }};
}
for(const language of ['zh-CN','en-US']) {
 test(`F09 normal: login refresh logout and relogin ${language}`,async()=>{
  const {page,context,errors,requests}=await sessionPage(language);try{
   await formLogin(page,'admin');const first=await sessionView(page);
   await page.reload();await page.waitForFunction(()=>i18n.isReady()&&document.getElementById('user-name').textContent==='admin');
   await page.evaluate(()=>validateStoredSession());assert.deepEqual(await sessionView(page),first);
   assert(requests.some(r=>r.endpoint==='status'&&r.params.token===first.token&&r.authorization===`Bearer ${first.token}`));
   await page.locator('#login-btn').click();await page.waitForFunction(()=>api.token===null);
   await formLogin(page,'root');const next=await sessionView(page);
   assert.equal(next.username,'root');assert.equal(next.level,'root');assert.equal(next.stored[0],next.token);
   assert.equal(next.stored[2],'root');assert(next.loggedIn&&next.loginHidden);assert.notEqual(next.token,first.token);
   console.log(JSON.stringify({case:'F09 login-refresh-logout-relogin',language,first,next}));assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
 test(`F09 defect: old invalid status preserves newer login ${language}`,async()=>{
  const {page,context,errors}=await sessionPage(language);try{
   await formLogin(page,'admin');const old=await sessionView(page),pending=await holdSessionStatus(page);
   assert.equal(pending.request.token,old.token);
   const signOut=page.waitForResponse('**/api/v1/auth/logout');
   await page.locator('#login-btn').click();const response=await signOut;
   assert.deepEqual(response.request().postDataJSON(),{token:old.token});assert.deepEqual(await response.json(),{success:true});
   await page.waitForFunction(()=>api.token===null&&document.getElementById('login-btn').getAttribute('aria-label')===t('security.login')&&!document.getElementById('login-btn').classList.contains('is-logout'));
   const loggedOut=await sessionView(page);
   assert.equal(loggedOut.username,null);assert.equal(loggedOut.level,null);assert.equal(loggedOut.loggedIn,false);
   assert.deepEqual(loggedOut.stored,[null,null,null,null]);assert.equal(loggedOut.loginHidden,false);
   assert.equal(await page.evaluate(()=>f09ValidationDone),false);
   await formLogin(page,'root');const before=await sessionView(page);assert.notEqual(before.token,old.token);
   await pending.release(false);const after=await sessionView(page);
   console.log(JSON.stringify({case:'F09 stale-invalid',language,old,loggedOut,before,after}));
   assert.deepEqual(after,before);assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
 test(`F09 normal: late logout preserves form-based newer login ${language}`,async()=>{
  const {page,context,errors}=await sessionPage(language);try{
   await formLogin(page,'admin');let held,arrive;const arrived=new Promise(resolve=>arrive=resolve);
   await page.route('**/api/v1/auth/logout',route=>{held=route;arrive();});
   await page.evaluate(()=>{window.f09LogoutDone=false;void logout().then(()=>f09LogoutDone=true);});await arrived;
   assert.equal(await page.evaluate(()=>api.token),null);
   await formLogin(page,'root');const before=await sessionView(page);
   await held.fulfill({json:{success:true}});await page.waitForFunction(()=>f09LogoutDone);
   assert.deepEqual(await sessionView(page),before);assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
 for(const mode of ['current-invalid','logout-old-valid','network'])test(`F09 normal: ${mode} ${language}`,async()=>{
  const {page,context,errors}=await sessionPage(language);try{
   await formLogin(page,'admin');const before=await sessionView(page),pending=await holdSessionStatus(page);
   if(mode==='logout-old-valid') {await page.locator('#login-btn').click();await page.waitForFunction(()=>api.token===null);}
   await pending.release(mode==='current-invalid'?false:mode==='network'?'network':true);
   const after=await sessionView(page);console.log(JSON.stringify({case:`F09 ${mode}`,language,before,after}));
   if(mode==='network')assert.deepEqual(after,before);
   else {assert.equal(after.token,null);assert.equal(after.loggedIn,false);assert.deepEqual(after.stored,[null,null,null,null]);}
   if(mode==='current-invalid')assert.equal(after.loginHidden,false);
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
}
test('F60 normal: real webpage confirmation retains its 500ms API request',async()=>{
 const {page,context,errors,requests}=await sessionPage('en-US');try{
  await formLogin(page,'admin');await page.evaluate(()=>{void confirmReboot();});
  const response=page.waitForResponse('**/api/v1/system/reboot');
  const slideThumb=page.locator('.confirm-sheet [data-lg-slide] input[type=range]');
  if(await slideThumb.count()){await slideThumb.focus();await page.keyboard.press('End');}
  else await page.locator('.confirm-sheet button[data-r="1"]').click();
  await response;
  assert.deepEqual(requests.filter(r=>r.endpoint==='reboot'),[{endpoint:'reboot',params:{delay:500}}]);assert.deepEqual(errors,[]);
 }finally{await context.close();}
});
for(const language of ['zh-CN','en-US'])test(`F71 normal: settings form saves nondefault values and reads them back ${language}`,async()=>{
 const {page,context,errors}=await sessionPage(language);let config={low_voltage_threshold:12.6,recovery_voltage_threshold:18,shutdown_delay_sec:60,recovery_hold_sec:5,fan_stop_delay_sec:60};const writes=[];
 try{
  await formLogin(page,'admin');
  await page.route('**/api/v1/power/protection/config',route=>route.fulfill({json:{code:0,data:config}}));
  await page.route('**/api/v1/power/protection/set',route=>{
   const params=route.request().postDataJSON();writes.push(params);
   config={low_voltage_threshold:params.low_threshold,recovery_voltage_threshold:params.recovery_threshold,shutdown_delay_sec:params.shutdown_delay,recovery_hold_sec:params.recovery_hold,fan_stop_delay_sec:params.fan_stop_delay};
   return route.fulfill({json:{code:0,data:{persisted:true}}});
  });
  await page.evaluate(()=>showShutdownSettingsModal());
  const fields={'ss-low-voltage':'13.25','ss-recovery-voltage':'19.5','ss-shutdown-delay':'120','ss-recovery-hold':'17','ss-fan-stop-delay':'23'};
  for(const [id,value] of Object.entries(fields))await page.locator('#'+id).fill(value);
  await page.locator('#shutdown-settings-modal button#shutdown-save-btn').click();
  await page.locator('#shutdown-settings-modal').waitFor({state:'detached'});
  assert.deepEqual(writes,[{low_threshold:13.25,recovery_threshold:19.5,shutdown_delay:120,recovery_hold:17,fan_stop_delay:23,persist:true}]);
  await page.evaluate(()=>showShutdownSettingsModal());
  for(const [id,value] of Object.entries(fields))assert.equal(await page.locator('#'+id).inputValue(),value);
  assert.equal(writes.length,1);console.log(JSON.stringify({case:'F71 real form request and config read',language,request:writes[0],config}));assert.deepEqual(errors,[]);
 }finally{await context.close();}
});


for(const language of ['zh-CN','en-US']) {
 test('review2: uploaded file missing after dialog close '+language,async()=>{
  const {page,context,errors}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const result=await page.evaluate(async()=>{
    closeLoginModal();api.token='fixture';api.level='admin';let entries=[],listCalls=0;
    api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});
    api.storageList=async()=>{listCalls++;return {code:0,data:{entries:[...entries]}};};
    await loadFilesPage();showUploadDialog();
    api.fileUpload=async()=>{entries=[{name:'new-file.txt',type:'file',size:3}];return {status:'uploaded'};};
    handleFileSelect({target:{files:[new File(['abc'],'new-file.txt')]}});
    const callsBefore=listCalls;await uploadFiles();closeUploadDialog();
    const visibleAfterUpload=document.getElementById('file-list').textContent.includes('new-file.txt');
    const callsAfter=listCalls;await refreshFilesPage();
    return {callsBefore,callsAfter,visibleAfterUpload,visibleAfterManualRefresh:document.getElementById('file-list').textContent.includes('new-file.txt')};
   });
   console.log(JSON.stringify({case:'stale file list',language,...result,errors}));
   assert.equal(result.visibleAfterUpload,true);assert.equal(result.visibleAfterManualRefresh,true);assert(result.callsAfter>result.callsBefore);assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
}

for (const language of ['zh-CN','en-US']) {
 test(`R1: endpoint-specific logout and HTTP errors ${language}`,async()=>{
  const {page,context}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const r=await page.evaluate(async()=>{
    const response=(ok,status,body)=>({ok,status,text:async()=>JSON.stringify(body)});
    window.fetch=async()=>response(false,401,{error:'Invalid credentials'});
    let login;try{await api.login('bad','bad');}catch(e){login={raw:e.rawMessage,uncertain:!!e.uncertain,status:e.httpStatus,message:e.message};}
    window.fetch=async()=>response(true,200,{success:true});api.token='fixture';const confirmed=await api.logout();
    let otherRejected=false;try{await api.request('/storage/delete','POST');}catch(e){otherRejected=true;}
    window.fetch=async()=>response(true,200,{success:false});api.token='fixture';const failed=await api.logout();
    window.fetch=async()=>{throw new Error('offline');};api.token='fixture';const offline=await api.logout();
    return {login,confirmed,failed:failed.serverConfirmed,offline:offline.serverConfirmed,cleared:api.token===null,otherRejected};
   });
   assert.equal(r.login.raw,'Invalid credentials');assert.equal(r.login.uncertain,false);assert.equal(r.login.status,401);
   assert.equal(r.confirmed.serverConfirmed,true);assert.equal(r.failed,false);assert.equal(r.offline,false);assert(r.cleared&&r.otherRejected);
  }finally{await context.close();}
 });
 test(`R6: fixed upload destination and separate refresh failure ${language}`,async()=>{
  const {page,context}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const r=await page.evaluate(async()=>{
    closeLoginModal();api.token='fixture';api.level='admin';api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});api.storageList=async()=>({code:0,data:{entries:[]}});
    await loadFilesPage();await loadDirectory('/sdcard/a');showUploadDialog();handleFileSelect({target:{files:[new File(['a'],'a.txt'),new File(['b'],'b.txt')]}});
    let resolve;const paths=[];api.fileUpload=async path=>{paths.push(path);if(paths.length===1)await new Promise(r=>resolve=r);return {status:'uploaded'};};
    const pending=uploadFiles();currentFilePath='/sdcard/b';resolve();await pending;
    await loadDirectory('/sdcard/b');showUploadDialog();handleFileSelect({target:{files:[new File(['c'],'c.txt')]}});api.storageList=async()=>({code:7,error:'read failed'});const result=await uploadFiles();
    return {paths,result,list:document.getElementById('file-list').textContent,summary:document.getElementById('operation-summary').textContent,said:describeFailure({op:'file.list',error:new ApiOperationError({code:7,error:'read failed'},'storage.list'),endpoint:'storage.list',write:false}).message,note:t('promptRepair.listRefreshFailed')};
   });assert.deepEqual(r.paths.slice(0,2),['/sdcard/a/a.txt','/sdcard/a/b.txt']);assert.equal(r.result.success,1);assert.equal(r.result.failures.length,0);assert(r.list.includes(r.said),r.list);assert(r.summary.includes(r.note),r.summary);
  }finally{await context.close();}
 });
 test(`R6: out-of-order directory success and error do not replace latest list ${language}`,async()=>{
  const {page,context,errors}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const r=await page.evaluate(async()=>{
    closeLoginModal();api.token='fixture';api.level='admin';
    api.storageStatus=async()=>({code:0,data:{sd:{mounted:true},spiffs:{mounted:true}}});api.storageList=async()=>({code:0,data:{entries:[]}});await loadFilesPage();
    // 1) SD out-of-order success with explicit entered/release barrier
    let enteredOld,releaseOld;const waitOld=new Promise(res=>{enteredOld=res;});const sdListCalls=[];
    api.storageList=path=>{sdListCalls.push(path);if(path==='/sdcard/old'){enteredOld();return new Promise(res=>{releaseOld=res;});}return Promise.resolve({code:0,data:{entries:[{name:'latest.txt',type:'file',size:1}]}});};
    const oldReq=loadDirectory('/sdcard/old');await waitOld;
    await loadDirectory('/sdcard/new');
    releaseOld({code:0,data:{entries:[{name:'obsolete.txt',type:'file',size:1}]}});await oldReq;
    const first=document.getElementById('file-list').textContent;
    // 2) SD out-of-order error with explicit entered/release barrier
    let enteredFail,releaseFail;const waitFail=new Promise(res=>{enteredFail=res;});let failCount=0;
    api.storageList=path=>{sdListCalls.push(path);if(path==='/sdcard/new'&&++failCount===1){enteredFail();return new Promise(res=>{releaseFail=res;});}return Promise.resolve({code:0,data:{entries:[{name:'newest.txt',type:'file',size:1}]}});};
    const oldFail=loadDirectory('/sdcard/new');await waitFail;
    await loadDirectory('/sdcard/new');
    releaseFail({code:7,error:'old error'});await oldFail;
    const last=document.getElementById('file-list').textContent;
    // 3) Stale storageStatus must not start obsolete storageList
    let enteredStaleStatus,releaseStaleStatus;const waitStatus=new Promise(res=>{enteredStaleStatus=res;});const afterStaleList=[];
    api.storageStatus=()=>{enteredStaleStatus();return new Promise(res=>{releaseStaleStatus=res;});};
    api.storageList=async path=>{afterStaleList.push(path);return {code:0,data:{entries:[{name:'fresh.txt',type:'file',size:1}]}};};
    const staleStatusReq=loadDirectory('/sdcard/stale-dir');await waitStatus;
    api.storageStatus=async()=>({code:0,data:{sd:{mounted:true},spiffs:{mounted:true}}});
    await loadDirectory('/sdcard/fresh-dir');
    releaseStaleStatus({code:0,data:{sd:{mounted:true},spiffs:{mounted:true}}});await staleStatusReq;
    // 4) SPIFFS out-of-order & cross-volume isolation
    let enteredSpiffs,releaseSpiffs;const waitSpiffs=new Promise(res=>{enteredSpiffs=res;});
    api.storageList=path=>{if(path==='/spiffs/old'){enteredSpiffs();return new Promise(res=>{releaseSpiffs=res;});}return Promise.resolve({code:0,data:{entries:[{name:'board.json',type:'file',size:12}]}});};
    const oldSpiffs=loadSpiffsDirectory('/spiffs/old');await waitSpiffs;
    await loadSpiffsDirectory('/spiffs/new');
    releaseSpiffs({code:0,data:{entries:[{name:'stale.json',type:'file',size:12}]}});await oldSpiffs;
    return {
     first,last,
     sdFresh:document.getElementById('file-list').textContent,
     afterStaleList,
     spiffs:document.getElementById('spiffs-file-list').textContent,
     path:currentFilePath,spiffsPath:spiffsState.path,sdListCalls
    };
   });
   assert(r.first.includes('latest.txt')&&!r.first.includes('obsolete.txt'));
   assert(r.last.includes('newest.txt')&&!r.last.includes('old error'));
   assert.deepEqual(r.afterStaleList,['/sdcard/fresh-dir']);
   assert(r.sdFresh.includes('fresh.txt'));
   assert(r.spiffs.includes('board.json')&&!r.spiffs.includes('stale.json'));
   assert.equal(r.path,'/sdcard/fresh-dir');assert.equal(r.spiffsPath,'/spiffs/new');
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
}

test('R2: authenticated startup initializes once',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await context.addInitScript(()=>{
   localStorage.setItem('ts_token','fixture');localStorage.setItem('ts_username','root');localStorage.setItem('ts_level','root');localStorage.setItem('ts_expires',String(Date.now()+3600000));window.loads=0;
   document.addEventListener('DOMContentLoaded',()=>{const load=window.loadSystemPage;window.loadSystemPage=async function(){loads++;return load();};},{once:true});
  });
  await page.route('**/api/**',async route=>{if(route.request().url().includes('system/info'))await new Promise(r=>setTimeout(r,100));await route.fulfill({json:{code:0,data:{valid:true}}});});
  await page.goto(base);await page.waitForFunction(()=>window.subscriptionManager?.subscriptions.get('system.dashboard')?.size);
  assert.equal(await page.evaluate(()=>loads),1);assert.equal(await page.evaluate(()=>subscriptionManager.subscriptions.get('system.dashboard').size),1);
  const transitions=await page.evaluate(()=>{
   const sent=[]
   const manager=subscriptionManager
   manager.ws.send=m=>{if(m.topic)sent.push([m.type,m.topic,m.params?.interval??null])}
   for(const hidden of [true,false,false]){
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
   }
   return sent
  })
  assert.deepEqual(transitions,[['unsubscribe','system.dashboard',null],['subscribe','system.dashboard',1000]])
 }finally{await context.close();}
});
for (const endpoint of ['automation/services/list','automation/status']) {
 test(`R2: dashboard updates while ${endpoint} is pending`,async()=>{
  const {page,context,errors}=await pageFor('en-US');
  const pending=Promise.withResolvers();
  try {
   await page.addInitScript(()=>{
    localStorage.setItem('ts_token','dashboard-fixture');localStorage.setItem('ts_level','root');
   });
   await page.route('**/api/v1/auth/status',route=>route.fulfill({json:{code:0,data:{valid:true,level:'root'}}}));
   // Cached language resources can let the first route start synchronously on appReady.
   await page.route('**/js/controllers.js*',async route=>{
    await page.waitForFunction(()=>window.i18n?.isReady());
    await route.continue();
   });
   await page.route('**/api/v1/automation/rules/list',route=>route.fulfill({json:{code:0,data:{
    loaded:true,rules:[{id:'demo',name:'Demo',enabled:true,show_on_dashboard:true,allow_manual_trigger:true}]
   }}}));
   await page.route('**/api/v1/'+endpoint,async route=>{
    await pending.promise;
    await route.fulfill({json:{code:0,data:{}}});
   });
   const started=page.waitForRequest('**/api/v1/'+endpoint,{timeout:5000});
   await page.goto(base);
   await started;
   const snapshot=await page.evaluate(()=>{
    const transport=ws.ws;
    transport.open();
    transport.message({type:'data',topic:'system.dashboard',data:{
     cpu:{cores:[{id:0,usage:37}],total_usage:37},
     power:{power_chip:{valid:true,crc_valid:true,voltage_v:20}},
     fan:{fans:[{id:0,mode:'auto',enabled:true,duty:42,duty_valid:true}]}
    }});
    return ['#cpu-avg','#voltage','.fan-speed-num'].map(selector=>document.querySelector(selector)?.textContent);
   });
   assert.deepEqual(snapshot,['37','20.0 V','42']);
   assert.equal(await page.evaluate(()=>ws.ws.sent.filter(m=>m.type==='subscribe'&&m.topic==='system.dashboard').length),1);
   assert.deepEqual(errors,[]);
  } finally {pending.resolve();await context.close();}
 });
}

test('R2: obsolete system loader cannot update new page; failed navigation retries',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
  const r=await page.evaluate(async()=>{
   closeLoginModal();api.isLoggedIn=()=>true;api.isRoot=()=>true;
   const started=Promise.withResolvers();
   api.getSystemInfo=()=>new Promise(resolve=>started.resolve(resolve));
   let oldUpdates=0;updateSystemInfo=()=>oldUpdates++;
   const old=router.navigate();
   const release=await started.promise;
   router.routes['/']=async()=>{Tianshan.clearPage();document.getElementById('page-content').textContent='new page';};await router.navigate();
   release({code:0,data:{hostname:'obsolete'}});await old;
   const preserved=document.getElementById('page-content').textContent==='new page';
   let calls=0;router.routes['/']=async()=>{calls++;if(calls===1)throw new Error('fixture load failure');Tianshan.clearPage();document.getElementById('page-content').textContent='recovered';};
   await router.navigate();const retry=document.getElementById('page-content').querySelector('button');
   const retryPresent=!!retry;if(retry){retry.click();await new Promise(requestAnimationFrame)}
   return {oldUpdates,preserved,retryPresent,recovered:document.getElementById('page-content').textContent==='recovered'};
  });assert.equal(r.oldUpdates,0);assert(r.preserved&&r.retryPresent&&r.recovered);
 }finally{await context.close();}
});

test('R3: late upload completion preserves the latest result and single remove button',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
  const r=await page.evaluate(async()=>{
   closeLoginModal();api.token='fixture';api.level='admin';
   api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});api.storageList=async()=>({code:0,data:{entries:[]}});
   currentFilePath='/sdcard';await loadFilesPage();showUploadDialog();
   handleFileSelect({target:{files:[new File(['x'],'old.json')]}});
   let finishOld;const calls=[];
   api.fileUpload=async p=>{calls.push(p);if(calls.length===1)return new Promise(r=>finishOld=r);return {status:'uploaded'};};
   const old=uploadFiles();
   // Duplicate submit while active in same dialog is blocked
   await uploadFiles();
   const dupBlocked=calls.length===1;
   // Close dialog while first upload is in-flight, reopen with new file: old completion must not touch new dialog
   closeUploadDialog();
   showUploadDialog();
   handleFileSelect({target:{files:[new File(['y'],'fresh.json')]}});
   const list=document.getElementById('upload-list');
   const before=list.textContent;
   finishOld({status:'uploaded'});await old;
   const afterOld=list.textContent;
   const btnUnlocked=!document.getElementById('upload-btn').disabled;
   await uploadFiles();
   return {dupBlocked,buttons:list.querySelectorAll('button').length,before,afterOld,btnUnlocked,calls};
  });
  assert.equal(r.dupBlocked,true);
  assert.equal(r.buttons,1);
  assert.equal(r.before,r.afterOld);
  assert.equal(r.btnUnlocked,true);
  assert.deepEqual(r.calls,['/sdcard/old.json','/sdcard/fresh.json']);
 }finally{await context.close();}
});
test('R2: disposed page only removes its dashboard callback',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
  const r=await page.evaluate(async()=>{
   closeLoginModal();api.isLoggedIn=()=>true;api.isRoot=()=>true;
   const foreign=()=>{};subscriptionManager.subscribe('system.dashboard',foreign);await router.navigate();
   const before=subscriptionManager.subscriptions.get('system.dashboard').size;
   router.routes['/']=()=>{document.getElementById('page-content').textContent='other';};await router.navigate();
   const callbacks=subscriptionManager.subscriptions.get('system.dashboard');return {before,after:callbacks?.size,foreign:callbacks?.has(foreign)};
  });assert.equal(r.before,2);assert.equal(r.after,1);assert(r.foreign);
 }finally{await context.close();}
});

test('R2: stale finally cannot unlock the new page read',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
  const r=await page.evaluate(async()=>{
   closeLoginModal();api.isLoggedIn=()=>true;api.isRoot=()=>true;dataWidgets=[{id:'fixture',type:'value',expression:'${fixture}'}];updateWidgetValue=()=>{};
   let finishOld,finishNew;api.call=()=>new Promise(r=>finishOld=r);const old=refreshDataWidgets();
   router.routes['/']=()=>{};await router.navigate();api.call=()=>new Promise(r=>finishNew=r);const newer=refreshDataWidgets();
   const newStarted=typeof finishNew==='function';finishOld({code:0,data:{variables:[]}});await old;
   const stillLocked=!!dataWidgetsRefreshing;if(finishNew)finishNew({code:0,data:{variables:[]}});await newer;
   return {newStarted,stillLocked,released:!dataWidgetsRefreshing};
  });assert(r.newStarted&&r.stillLocked&&r.released);
 }finally{await context.close();}
});

test('R1: delayed sign-out does not clear a newer sign-in',async()=>{
 const {page,context}=await pageFor('en-US');try{
  await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
  const r=await page.evaluate(async()=>{
   let release;api.token='old';window.fetch=()=>new Promise(r=>release=r);const pending=api.logout();const clearedImmediately=api.token===null;
   api.token='new';release({ok:true,status:200,text:async()=>JSON.stringify({success:true})});const result=await pending;
   return {clearedImmediately,token:api.token,confirmed:result.serverConfirmed};
  });assert(r.clearedImmediately&&r.confirmed);assert.equal(r.token,'new');
 }finally{await context.close();}
});

for (const language of ['zh-CN','en-US']) {
 test(`WS protocol: actual page subscription class, independent intervals and acknowledgements ${language}`,async()=>{
  const first=await pageFor(language),second=await pageFor(language);
  try {
   await Promise.all([first.page.goto(base),second.page.goto(base)]);
   await Promise.all([first.page.waitForFunction(()=>i18n.isReady()),second.page.waitForFunction(()=>i18n.isReady())]);
   async function exercise(page,interval) {
    return page.evaluate(interval=>{
     const sent=[],received=[];
     const mgr=new SubscriptionManager({send:message=>sent.push(message)});
     const callback=message=>received.push(message.data);
     mgr.subscribe('system.cpu',callback,{interval});
     mgr.handleMessage({type:'subscribed',topic:'system.cpu',success:true});
     mgr.handleMessage({type:'data',topic:'system.cpu',data:{usage:12},timestamp:1});
     mgr.unsubscribe('system.cpu',callback);
     mgr.handleMessage({type:'unsubscribed',topic:'system.cpu',success:true});
     mgr.handleMessage({type:'data',topic:'system.cpu',data:{usage:99},timestamp:2});
     return {sent,received,active:mgr.subscriptions.size};
    },interval);
   }
   const [a,b]=await Promise.all([exercise(first.page,1000),exercise(second.page,10000)]);
   assert.equal(a.sent[0].params.interval,1000);assert.equal(b.sent[0].params.interval,10000);
   for(const result of [a,b]) {
    assert.deepEqual(result.received,[{usage:12}]);assert.equal(result.active,0);
    assert.deepEqual(result.sent[1],{type:'unsubscribe',topic:'system.cpu'});
   }
  }finally{await first.context.close();await second.context.close();}
 });
}

for(const language of ['zh-CN','en-US']) {
 test(`A02: login/logout replaces only current main and terminal sockets ${language}`,async()=>{
  const {page,context,errors}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady()&&window.ws);
   const result=await page.evaluate(async()=>{
    closeLoginModal();
    api.call=async(name,params)=>name==='auth.login'?{code:0,data:{token:params.username+'-token',username:params.username,level:params.username,expires_in:3600}}:{code:0,data:{}};
    const initiallyOffline=!ws.ws&&!ws.shouldReconnect&&__sockets.length===0;
    await api.login('root','fixture');
    const old=ws.ws,events=[];window.addEventListener('authChanged',()=>events.push(api.token));
    const set=window.setTimeout,clear=window.clearTimeout;let staleReconnect,clearedReconnect=false;
    window.setTimeout=(fn,delay,...args)=>{if(delay===1000){staleReconnect=fn;return 271828;}return set(fn,delay,...args);};
    window.clearTimeout=id=>{if(id===271828){clearedReconnect=true;return;}return clear(id);};
    old.emitClose();
    subscriptionManager.subscribe('system.cpu',()=>{},{interval:2345});
    await api.login('admin','fixture');const admin=ws.ws;admin.open();
    const order=admin.sent.map(m=>m.type),restored=admin.sent.find(m=>m.topic==='system.cpu');
    staleReconnect();window.setTimeout=set;window.clearTimeout=clear;
    old.onmessage({data:JSON.stringify({type:'auth_error',reason:'session_expired'})});old.onclose({code:1006});
    const oldIgnored=api.token==='admin-token'&&ws.ws===admin&&clearedReconnect;
    const term=new WebTerminal('unused');term.connect();term.ws.open();const firstTerminal=term.ws.sent[0];
    const oldTerminal=term.ws;
    await api.login('root','fixture');const root=ws.ws;root.open();const rootTerminal=term.ws;rootTerminal.open();rootTerminal.message({type:'connected'});
    term.startSshShell({host:'fixture.invalid',port:22,user:'u',password:'p'});
    const ssh=rootTerminal.sent.find(m=>m.type==='ssh_connect');
    oldTerminal.onmessage({data:JSON.stringify({type:'auth_error',reason:'session_expired'})});oldTerminal.onclose({code:1006});
    const terminalIgnored=term.ws===rootTerminal&&api.token==='root-token';
    root.message({type:'auth_ok'});const prepared=await ws.prepareOutputIdentity();
    root.message({type:'auth_error',reason:'session_expired'});
    const expired=api.token===null&&ws.ws!==root;
    const offline=ws.ws===null&&!ws.authenticated&&!ws.shouldReconnect&&root.readyState===WebSocket.CLOSED;
    term.destroy();const count=__sockets.length;api.clearAuth();const destroyedListenerRemoved=__sockets.length===count;
    return {order,restored,oldIgnored,firstTerminal,ssh,terminalIgnored,prepared,expired,initiallyOffline,offline,destroyedListenerRemoved,events};
   });
   assert.equal(result.order[0],'auth');assert.equal(result.order[1],'subscribe');assert.deepEqual(result.restored.params,{interval:2345});
   assert(result.oldIgnored&&result.terminalIgnored&&result.prepared&&result.expired&&result.initiallyOffline&&result.offline&&result.destroyedListenerRemoved);
   assert.equal(result.firstTerminal.token,'admin-token');assert.equal(result.ssh.token,'root-token');assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
 test(`A02: upload paths retain their original body/result and send current token ${language}`,async()=>{
  const {page,context,errors}=await pageFor(language);try{
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const result=await page.evaluate(async()=>{
    closeLoginModal();api.token='admin-token';api.level='admin';api.username='admin';const calls=[];
    window.fetch=async(url,options)=>{calls.push({url,headers:options.headers,body:options.body});return {ok:true,status:200,json:async()=>({status:String(url).includes('/file/upload')?'uploaded':'success'})};};
    const file=await api.fileUpload('/sdcard/ordinary file.txt','ordinary');
    api.token='root-token';api.level='root';api.username='root';
    const firmware=await uploadImageToDevice('/api/v1/ota/firmware?auto_reboot=false','firmware','ota.firmware');
    const www=await uploadImageToDevice('/api/v1/ota/www','www','ota.www');
    return {calls,file,firmware,www};
   });
   assert.equal(result.file.status,'uploaded');assert(result.firmware.success&&result.www.success);
   assert.deepEqual(result.calls.map(c=>c.headers.Authorization),['Bearer admin-token','Bearer root-token','Bearer root-token']);
   assert.deepEqual(result.calls.map(c=>c.body),['ordinary','firmware','www']);assert.equal(result.calls[1].headers['Content-Type'],'application/octet-stream');assert.match(result.calls[1].url,/auto_reboot=false$/);assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
 for(const mode of ['early','late','auth-error','timeout','closed','http-error','logout','same-token-auth-change','cancel','page-replaced']) {
  test(`A02: immediate foreground execution ${mode} ${language}`,async()=>{
   const {page,context,errors}=await pageFor(language);try{
    await page.goto(base);await page.waitForFunction(()=>i18n.isReady()&&window.ws);
    const result=await page.evaluate(async mode=>{
     closeLoginModal();window.submitted=[];
     api.call=async(name,params)=>{
      if(name==='auth.login')return {code:0,data:{token:'admin-token',username:'admin',level:'admin',expires_in:3600}};
      if(name==='ssh.exec_stream'){submitted.push(structuredClone(params));return mode==='http-error'?{code:4,message:'ssh_exec_busy'}:{code:0,data:{session_id:25}};}
      return {code:0,data:{hosts:name==='ssh.hosts.list'?[{id:'local',username:'ordinary',host:'fixture.invalid',port:22,keyid:'default'}]:[],commands:[]}};
     };
     await api.login('admin','fixture');updateAuthUI();await loadCommandsPage();
     window._cmdHostsList=[{id:'local',username:'ordinary',host:'fixture.invalid',port:22,keyid:'default'}];
     sshCommands={local:[{id:'foreground',name:'Normal command',command:'printf ordinary',enabled:true}]};selectHost('local');
     const socket=ws.ws;socket.open();
     if(mode==='early')socket.message({type:'auth_ok'});
     if(mode==='closed')socket.emitClose(1000);
     const set=window.setTimeout,clear=window.clearTimeout;let deadline,deadlines=0,cleared=0;
     if(mode==='timeout') {
      window.setTimeout=(fn,delay,...args)=>{if(delay===1000){deadlines++;deadline=fn;return 314159;}return set(fn,delay,...args);};
      window.clearTimeout=id=>{if(id===314159){cleared++;return;}return clear(id);};
     }
     const pending=executeCommand(0);await Promise.resolve();const before=submitted.length;
     if(mode==='late')socket.message({type:'auth_ok'});
     if(mode==='auth-error'||mode==='http-error')socket.message({type:'auth_error',message:'Unauthorized'});
     if(mode==='timeout'){deadline();window.setTimeout=set;window.clearTimeout=clear;}
     if(mode==='logout')api.clearAuth();
     if(mode==='same-token-auth-change')window.dispatchEvent(new CustomEvent('authChanged'));
     if(mode==='cancel')await cancelExecution();
     if(mode==='page-replaced')releaseExecDisplay();
     await pending;
     const after=submitted.length,text=document.getElementById('exec-result').textContent,token=api.token;
     socket.onmessage({data:JSON.stringify({type:'auth_ok'})});await Promise.resolve();
     return {before,after,final:submitted.length,text,token,deadlines,cleared,waiters:ws.authWaiters?.size||0,hasSession:currentExecSessionId===25,params:submitted[0]};
    },mode);
    const cancelled=['logout','same-token-auth-change','cancel','page-replaced'].includes(mode);
    assert.equal(result.after,cancelled?0:1);assert.equal(result.final,result.after);assert.equal(result.waiters,0);
    if(!['early','closed'].includes(mode))assert.equal(result.before,0);
    if(mode==='timeout'){assert.equal(result.deadlines,1);assert.equal(result.cleared,1);}
    if(!cancelled&&mode!=='http-error')assert(result.hasSession);
    if(['auth-error','timeout','closed'].includes(mode))assert.match(result.text,language==='zh-CN'?/指令已提交，实时输出尚未连接/:/Command submitted\. Live output is unavailable\./);
    if(mode==='http-error'){assert(!result.hasSession);assert.doesNotMatch(result.text,/实时输出尚未连接|Live output is unavailable/);}
    if(mode==='auth-error')assert.equal(result.token,'admin-token');
    if(result.params)assert.equal(result.params.command,'printf ordinary');
    assert.deepEqual(errors,[]);
    if(mode==='auth-error'&&process.env.TS_TEST_EVIDENCE_DIR)await page.screenshot({path:path.join(process.env.TS_TEST_EVIDENCE_DIR,`a02-${language}-submitted-output-unavailable.png`)});
   }finally{await context.close();}
  });
 }
}

for(const language of ['zh-CN','en-US'])test(`A02: logout disposes commands and ignores late socket events ${language}`,async()=>{
 const {page,context,errors}=await pageFor(language);const submissions=[];try{
  const version='00000000000000000000000000000001';
  await page.route('**/api/**',async route=>{
   const request=route.request(),u=new URL(request.url());let data={};
   if(u.pathname.endsWith('/auth/logout')){await route.fulfill({json:{success:true}});return;}
   if(u.pathname.endsWith('/auth/login'))data={token:'root-token',username:'root',level:'root',expires_in:3600,password_changed:true};
   if(u.pathname.endsWith('/auth/status'))data={valid:true,username:'root',level:'root'};
   if(u.pathname.endsWith('/ssh/hosts/list'))data={active_version:version,hosts:[{id:'local',host:'fixture.invalid',port:22,username:'ordinary',keyid:'default'}]};
   if(u.pathname.endsWith('/ssh/commands/list'))data={active_version:version,commands:[{id:'foreground',host_id:'local',name:'Normal command',command:'printf ordinary',enabled:true}]};
   if(u.pathname.endsWith('/ssh/exec_stream')){submissions.push({authorization:request.headers().authorization||null,params:request.postDataJSON()});data={session_id:25};}
   await route.fulfill({json:{code:0,data}});
  });
  await page.goto(base);
  await page.waitForFunction(()=>i18n.isReady()&&router.appReady&&window.ws&&
   !document.getElementById('login-modal').classList.contains('hidden'));
  // Submit both values together so delayed autofocus cannot redirect the password input.
  await page.locator('#login-form').evaluate(form=>{
   form.elements.username.value='root';
   form.elements.password.value='fixture';
   form.requestSubmit();
  });
  await page.waitForFunction(()=>api.token==='root-token'&&document.getElementById('login-modal').classList.contains('hidden'));
  await page.evaluate(()=>{window.oldTransport=ws.ws;ws.ws.open();ws.ws.message({type:'auth_ok'});location.hash='/commands';});
  await page.locator('.page-commands .host-card').click();await page.locator('.page-commands .btn-exec').waitFor({state:'visible'});
  await page.locator('#login-btn').click();await page.waitForFunction(()=>api.token===null&&!document.getElementById('login-modal').classList.contains('hidden'));
  await page.locator('#toggle-pw').click();
  const state=await page.evaluate(()=>{
   oldTransport.message({type:'auth_ok'});
   document.dispatchEvent(new Event('visibilitychange'));
   return {online:!!ws.ws || ws.authenticated || ws.shouldReconnect, closed:oldTransport.readyState===WebSocket.CLOSED,
    commands:!!document.querySelector('.page-commands'),allowed:router.checkAccess('/commands').allowed,
    route:location.hash,gate:document.documentElement.dataset.auth,visible:!!document.querySelector('#app').offsetWidth};
  });
  assert.deepEqual(state,{online:false,closed:true,commands:false,allowed:false,route:'#/',gate:'locked',visible:false});
  assert.deepEqual(submissions,[]);assert.deepEqual(errors,[]);
 }finally{await context.close();}
});

async function batchFilesPage(language,{hold=false,failSecond=false}={}){
 const f=await pageFor(language);
 await f.page.goto(base);await f.page.waitForFunction(()=>i18n.isReady());
 await f.page.evaluate(async({hold,failSecond})=>{
  closeLoginModal();
  api.token='fixture';api.level='admin';
  window.batchEntries=[{name:'A 中文.txt',type:'file',size:3},{name:'B folder',type:'dir'},{name:'C.txt',type:'file',size:5}];
  window.deleteCalls=[];window.fileListReads=0;
  api.storageStatus=async()=>({code:0,data:{sd:{mounted:true},spiffs:{mounted:true}}});
  api.storageList=async()=>{++fileListReads;return {code:0,data:{entries:structuredClone(batchEntries)}};};
  api.storageDelete=async path=>{
   deleteCalls.push(path);
   if(hold&&deleteCalls.length===1)await new Promise(resolve=>{window.releaseDelete=resolve;});
   if(failSecond&&path==='/sdcard/B folder')return {code:3,error:'Permission denied'};
   batchEntries=batchEntries.filter(entry=>'/sdcard/'+entry.name!==path);
   return {code:0,data:{}};
  };
  currentFilePath='/sdcard';await loadFilesPage();
 },{hold,failSecond});
 return f;
}
for(const language of ['zh-CN','en-US']){
 test(language+': A04 normal one/multiple file deletion and cancellation retain request counts and refresh behavior',async()=>{
  for(const count of [1,2]){
   const f=await batchFilesPage(language);try{
    const {page}=f;
    await page.getByRole('checkbox',{name:'A 中文.txt',exact:true}).check();
    if(count===2)await page.getByRole('checkbox',{name:'B folder',exact:true}).check();
    const before=await page.evaluate(()=>fileListReads);
    await page.locator('#batch-toolbar #batch-delete-btn').click();
    assert.match(await page.locator('.confirm-sheet').innerText(), count === 1
      ? (language==='zh-CN' ? /选中的 1 个/ : /Delete this item\?/)
      : (language==='zh-CN' ? /选中的 2 个/ : /Delete 2 selected items\?/));
    await page.locator('.confirm-sheet button[data-r="1"]').click();
    await page.waitForFunction(()=>document.getElementById('operation-summary'));
    assert.deepEqual(await page.evaluate(()=>deleteCalls),['/sdcard/A 中文.txt','/sdcard/B folder'].slice(0,count));
    assert.equal(await page.evaluate(()=>selectedFiles.size),0);
    assert.equal(await page.evaluate(()=>fileListReads),before+1);
    assert.equal(await page.locator('#toast').getAttribute('class').then(x=>x.includes('toast-success')),true);
    assert.equal(await page.getByRole('checkbox',{name:'C.txt',exact:true}).isChecked(),false);
    if(count===2){
     await page.locator('a.nav-link[href="#/network"]').click();
     await page.locator('.page-network').waitFor();
     assert.equal(await page.locator('#operation-summary').count(),0);
    }
    assert.deepEqual(f.errors,[]);
   }finally{await f.context.close();}
  }
  const f=await batchFilesPage(language);try{
   await f.page.getByRole('checkbox',{name:'A 中文.txt',exact:true}).check();
   const before=await f.page.evaluate(()=>fileListReads);
   await f.page.locator('#batch-toolbar #batch-delete-btn').click();
   await f.page.locator('.confirm-sheet button[data-r="0"]').click();
   assert.deepEqual(await f.page.evaluate(()=>deleteCalls),[]);
   assert.equal(await f.page.evaluate(()=>fileListReads),before);
   assert.deepEqual(await f.page.evaluate(()=>[...selectedFiles]),['/sdcard/A 中文.txt']);
   assert.equal(await f.page.getByRole('checkbox',{name:'A 中文.txt',exact:true}).isChecked(),true);
   assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
 for(const failSecond of [false,true]){
  test(language+': A04 confirmed paths stay fixed while awaiting the first delete; second failure='+failSecond,async()=>{
   const f=await batchFilesPage(language,{hold:true,failSecond});try{
    const {page}=f;
    await page.getByRole('checkbox',{name:'A 中文.txt',exact:true}).check();
    await page.getByRole('checkbox',{name:'B folder',exact:true}).check();
    const before=await page.evaluate(()=>fileListReads);
    await page.locator('#batch-toolbar #batch-delete-btn').click();
    assert.match(await page.locator('.confirm-sheet').innerText(),/2/);
    await page.locator('.confirm-sheet button[data-r="1"]').click();
    await page.waitForFunction(()=>deleteCalls.length===1&&typeof releaseDelete==='function');
    await page.getByRole('checkbox',{name:'C.txt',exact:true}).check();
    await page.getByRole('checkbox',{name:'B folder',exact:true}).uncheck();
    assert.deepEqual(await page.evaluate(()=>[...selectedFiles]),['/sdcard/A 中文.txt','/sdcard/C.txt']);
    await page.evaluate(()=>releaseDelete());
    await page.waitForFunction(()=>document.getElementById('operation-summary'));
    assert.deepEqual(await page.evaluate(()=>deleteCalls),['/sdcard/A 中文.txt','/sdcard/B folder']);
    const expected=await page.evaluate(failSecond=>t('promptRepair.deleteSummary',{success:failSecond?1:2,fail:failSecond?1:0}),failSecond);
    assert.equal(await page.locator('#toast').innerText(),expected);
    const summary=await page.locator('#operation-summary').innerText();
    assert(summary.startsWith(expected));assert.equal(summary.includes('/sdcard/B folder'),failSecond);
    assert.equal(summary.includes('/sdcard/C.txt'),false);
    assert.equal(await page.evaluate(()=>fileListReads),before+1);
    assert.equal(await page.evaluate(()=>selectedFiles.size),0);
    assert.equal(await page.getByRole('checkbox',{name:'C.txt',exact:true}).isChecked(),false);
    assert.equal(await page.locator('#toast').getAttribute('class').then(x=>x.includes('toast-'+(failSecond?'warning':'success'))),true);
    assert.deepEqual(f.errors,[]);
   }finally{await f.context.close();}
  });
 }
}

for(const language of ['zh-CN','en-US']) {
 test('ordinary file names survive upload and download '+language,async()=>{
  const f=await pageFor(language);try{
   const names=['report.txt','report+v1.txt','report v1.txt','report%20v1.txt','report%25v1.txt','进度100%.txt','记录.txt'];
   const directory='/sdcard/b02',stored=new Map(),uploads=[],downloads=[];
   // Register these routes after the common fixture; only this flow models file bytes.
   await f.page.route('**/api/v1/storage/list',async route=>{
    assert.equal(route.request().postDataJSON().path,directory);
    await route.fulfill({json:{code:0,data:{entries:[...stored].map(([file,body])=>({name:file.slice(directory.length+1),type:'file',size:body.length}))}}});
   });
   await f.page.route('**/api/v1/file/*',async route=>{
    const request=route.request(),url=new URL(request.url()),file=url.searchParams.get('path');
    assert(names.some(name=>file===directory+'/'+name));
    assert.equal(request.url(),base+url.pathname+'?path='+encodeURIComponent(file));
    if(url.pathname.endsWith('/upload')){
     assert.equal(request.method(),'POST');const body=request.postDataBuffer();assert(body);
     stored.set(file,body);uploads.push(file);
     await route.fulfill({json:{path:file,size:body.length,status:'uploaded'}});
    }else{
     assert(url.pathname.endsWith('/download'));assert(stored.has(file));downloads.push(file);
     await route.fulfill({status:200,contentType:'text/plain',body:stored.get(file)});
    }
   });
   await f.page.goto(base);await f.page.waitForFunction(()=>i18n.isReady());
   await f.page.evaluate(async directory=>{
    closeLoginModal();api.token='fixture';api.level='admin';currentFilePath=directory;
    api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});
    await loadFilesPage();showUploadDialog();
   },directory);
   const files=names.map((name,i)=>({name,mimeType:'text/plain',buffer:Buffer.from('independent file contents '+i)}));
   await f.page.locator('#file-input').setInputFiles(files);
   await f.page.evaluate(()=>uploadFiles());
   assert.deepEqual(uploads,names.map(name=>directory+'/'+name));assert.equal(stored.size,names.length);
   for(let i=0;i<names.length;i++){
    const pending=f.page.waitForEvent('download');
    assert.deepEqual(await f.page.evaluate(file=>downloadFile(file),directory+'/'+names[i]),{started:true});
    const download=await pending;assert.equal(download.suggestedFilename(),names[i]);
    const stream=await download.createReadStream(),parts=[];for await(const part of stream)parts.push(part);
    assert.deepEqual(Buffer.concat(parts),files[i].buffer);
   }
   assert.deepEqual(downloads,names.map(name=>directory+'/'+name));assert.deepEqual(f.errors,[]);
  }finally{await f.context.close();}
 });
}

test('LED draft survives a late dashboard read, Matrix tabs and a late stop',async()=>{
 const {page,context,errors}=await pageFor('en-US');
 try{
  await page.goto(base);
  await page.waitForFunction(()=>i18n.isReady());
  await page.evaluate(async()=>{
   closeLoginModal();
   const list=animation=>({code:0,data:{devices:[{name:'matrix',effects:['solid','breathing'],current:{on:false,animation,speed:13}}]}});
   api.ledList=async()=>list('');
   await loadSystemPage();
   window.startRead=()=>{
    api.ledList=()=>new Promise(resolve=>window.releaseRead=name=>resolve(list(name)));
    window.reading=refreshSystemLeds();
   };
   window.starts=[];
   api.ledEffectStart=async(...args)=>{starts.push(args);return {code:0}};
   startRead();
  });
  await page.locator('[data-device="matrix"] .led-quick-effect').first().click();
  const effects=page.locator('#led-modal .effect-btn');
  await effects.last().click();
  await page.evaluate(async()=>{
   updateEffectSliderValue('matrix',82);
   releaseRead('');await reading;
   startRead();openLedModal('matrix','text');
   releaseRead('solid');await reading;
   openLedModal('matrix','effect');
  });
  assert.equal(await effects.last().getAttribute('aria-pressed'),'true');
  await page.locator('#led-modal [role=switch]').click();
  assert.deepEqual(await page.evaluate(()=>starts),[['matrix','breathing',{speed:82}]]);
  await page.evaluate(()=>{
   api.ledEffectStop=()=>new Promise(resolve=>window.releaseStop=()=>resolve({code:0}));
   window.stopping=stopEffect('matrix');
  });
  await effects.first().click();
  await page.evaluate(async()=>{releaseStop();await stopping});
  assert.equal(await effects.first().getAttribute('aria-pressed'),'true');
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
});

for (const language of ['zh-CN','en-US']) {
 test(`B07 LED buttons: explicit device off, all off and existing on policy ${language}`,async()=>{
  const {page,context,errors}=await pageFor(language),writes=[];
  const batch=Promise.withResolvers();
  let rejectOff=false;
  const devices=['touch','board','matrix'].map(name=>({name,layout:name==='matrix'?'matrix':'strip',brightness:80,effects:['solid','breathing'],current:{on:true,animation:'breathing',speed:73,color:{r:0,g:0,b:255}}}));
  try {
   await page.route('**/api/v1/led/**',async route=>{
    const request=route.request(),endpoint=new URL(request.url()).pathname;
    if(request.method()==='POST')writes.push({endpoint,params:request.postDataJSON()});
    if(rejectOff&&endpoint.endsWith('/clear'))return route.fulfill({json:{code:1}});
    if(endpoint.endsWith('/clear')&&request.postDataJSON().device==='touch')await batch.promise;
    if(request.method()==='POST'){
     const {device,effect,speed,color}=request.postDataJSON(),row=devices.find(d=>d.name===device);
     if(endpoint.endsWith('/clear'))row.current.on=false;
     if(endpoint.endsWith('/stop'))row.current.animation='';
     if(endpoint.endsWith('/fill')||effect){
      row.current={on:true,animation:effect||'solid',speed:speed||50};
      if(color){
       const [r,g,b]=color.slice(1).match(/../g).map(x=>parseInt(x,16));
       row.current.color={r,g,b};
      }
     }
    }
    await route.fulfill({json:{code:0,data:endpoint.endsWith('/list')?{devices}:{}}});
   });
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   await page.evaluate(async()=>{
    closeLoginModal();api.token='local-fixture';
    await loadSystemPage();
   });
   const header=page.locator('[data-device="matrix"] .led-h');
   const status=header.locator('.led-device-status');
   const [effect,desc]=await page.evaluate(()=>[t('promptRepair.effect_breathing'),t('ledPage.descMatrix')]);
   assert.equal(await status.textContent(),effect);
   assert(!(await header.innerText()).includes(desc));
   await header.locator('.sys-info-tip').click();
   const info=page.locator('.sys-info-pop:visible');
   await info.waitFor();
   // The kit only synchronizes descendants marked as glass items with the opening lens.
   assert.equal(await info.locator('[data-glass-item]').innerText(),desc);
   await page.keyboard.press('Escape');await info.waitFor({state:'hidden'});
   assert.equal(writes.length,0);
   const board=page.locator('[data-device="board"] .led-h');
   await board.locator('button:has(use[href="#ri-stop-line"])').click();
   await board.getByText(await page.evaluate(()=>t('ledPage.statusOn')),{exact:true}).waitFor();
   await page.locator('#toggle-matrix').click();
   await page.locator('#toggle-matrix[aria-pressed="false"]').waitFor();
   assert.equal(await status.textContent(),await page.evaluate(()=>t('ledPage.statusOff')));
   assert.deepEqual(writes.at(-1),{endpoint:'/api/v1/led/clear',params:{device:'matrix',off:true}});
   await page.locator('#toggle-matrix').click();
   await page.locator('#toggle-matrix[aria-pressed="true"]').waitFor();
   assert.deepEqual(writes.at(-1),{endpoint:'/api/v1/led/fill',params:{device:'matrix',color:'#ffffff'}});
   await page.evaluate(()=>refreshSystemLeds());
   const before=writes.length;
   await page.locator('#all-leds-off').dblclick();
   await page.evaluate(()=>openLedModal('matrix','effect'));
   const power=page.locator('#led-modal [role=switch]');
   assert(await power.isChecked());
   batch.resolve();
   await page.waitForFunction(()=>document.querySelectorAll('.led-power-btn[aria-pressed="false"]').length===3);
   assert.equal(await power.isChecked(),false);
   await page.evaluate(()=>closeLedModal());
   assert.deepEqual(writes.slice(before),['touch','board','matrix'].map(device=>({endpoint:'/api/v1/led/clear',params:{device,off:true}})));
   await page.evaluate(()=>openLedModal('matrix','effect'));
   assert.equal(await power.isChecked(),false);
   await power.click();
   await page.locator('#toggle-matrix[aria-pressed="true"]').waitFor();
   assert(await power.isChecked());
   assert.deepEqual(writes.at(-1),{endpoint:'/api/v1/led/effect/start',params:{device:'matrix',effect:'breathing',speed:73,color:'#0000ff'}});
   rejectOff=true;
   const denied=page.waitForResponse('**/api/v1/led/clear');
   await power.click();
   await denied;
   await page.locator('#led-modal [role=switch]:enabled').waitFor();
   assert(await power.isChecked());
   assert.equal(await page.locator('#toggle-matrix').getAttribute('aria-pressed'),'true');
   if(language==='en-US'){
    await page.evaluate(()=>openLedModal('matrix','text'));
    await page.locator('#modal-text-content').fill('ABC');
    const submit=path=>Promise.all([page.waitForResponse('**/api/v1/led/'+path),page.locator('#led-modal button[form=led-editor-form][type=submit]').click()]);
    await submit('text');
    assert.equal(await status.textContent(),effect);
    devices[2].current={on:true,animation:'solid',speed:50,color:{r:0,g:255,b:0}};
    await page.evaluate(async()=>{await refreshSystemLeds();openLedModal('matrix','effect')});
    assert.equal(await page.locator('#modal-effect-color-matrix').inputValue(),'#00ff00');
    const start=writes.length;
    await submit('effect/start');
    assert.deepEqual(writes.slice(start),[{endpoint:'/api/v1/led/effect/start',params:{device:'matrix',effect:'solid',speed:50,color:'#00ff00'}}]);
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 });
}

for (const language of ['zh-CN', 'en-US']) {
 test(`F50: network-only automatic reconnect restores visible home data and current listeners ${language}`, async () => {
  const {page,context,errors}=await pageFor(language);
  try {
   await page.addInitScript(()=>{
    localStorage.setItem('ts_token','f50-fixture-root');localStorage.setItem('ts_username','root');
    localStorage.setItem('ts_level','root');localStorage.setItem('ts_expires',String(Date.now()+3600000));
   });
   await page.route('**/api/v1/auth/status',route=>route.fulfill({json:{code:0,data:{valid:true,username:'root',level:'root'}}}));
   await page.route('**/api/v1/ui/widgets/get',route=>route.fulfill({json:{code:0,data:{widgets:[],refresh_interval:0,source:'nvs'}}}));
   await page.goto(base);
   await page.waitForFunction(()=>i18n.isReady()&&subscriptionManager?.subscriptions.has('system.dashboard'));
   const initial=await page.evaluate(()=>{
    closeLoginModal();window.__f50Cpu=document.getElementById('cpu-avg');window.__f50Identity=api.token;
    const transport=ws.ws;transport.open();transport.message({type:'auth_ok'});
    // Two independent current listeners legitimately share this telemetry topic.
    window.__f50Shared=[[],[]];
    subscriptionManager.subscribe('system.memory',msg=>__f50Shared[0].push(msg.data.internal.free),{interval:2345});
    subscriptionManager.subscribe('system.memory',msg=>__f50Shared[1].push(msg.data.internal.free),{interval:2345});
    return {count:__sockets.length,topics:[...subscriptionManager.subscriptionParams].map(([topic,params])=>({type:'subscribe',topic,params}))};
   });
   const topicFrames=()=>page.evaluate(()=>ws.ws.sent.filter(message=>message.type==='subscribe'&&message.topic));
   assert.deepEqual(await topicFrames(),initial.topics);
   assert.equal(await page.evaluate(()=>{
    ws.ws.message({type:'event'});
    return subscriptionManager.subscriptions.get('system.dashboard').size;
   }),1);
   const dashboard=usage=>page.evaluate(usage=>ws.ws.message({type:'data',topic:'system.dashboard',data:{cpu:{cores:[{id:0,usage},{id:1,usage}],total_usage:usage}},timestamp:1}),usage);
   await dashboard(13);await page.waitForFunction(()=>document.getElementById('cpu-avg')?.textContent==='13');
   assert.equal(await page.locator('#cpu-avg').isVisible(),true);
   for (const [round,usage] of [37,52].entries()) {
    await page.evaluate(()=>ws.ws.emitClose());
    // Let the production onclose timer create the next transport itself.
    await page.waitForFunction(count=>__sockets.length===count,initial.count+round+1);
    const connection=await page.evaluate(()=>{
     const transport=ws.ws;transport.open();transport.message({type:'auth_ok'});
     return {token:transport.sent[0].token,identity:__f50Identity,samePage:document.getElementById('cpu-avg')===__f50Cpu};
    });
    assert.equal(connection.token,connection.identity);assert.equal(connection.samePage,true);
    assert.deepEqual(await topicFrames(),initial.topics,'each current topic is restored once with its original params');
    await dashboard(usage);await page.waitForFunction(value=>document.getElementById('cpu-avg')?.textContent===String(value),usage);
    assert.equal(await page.locator('#cpu-avg').isVisible(),true);
   }
   const beforeAway=await page.evaluate(()=>{const count=__sockets.length;ws.ws.emitClose();return count;});
   await page.locator('a.nav-link[href="#/network"]').click();
   await page.locator('.page-network').waitFor();
   assert.equal(await page.evaluate(()=>subscriptionManager.subscriptions.has('system.dashboard')),false);
   assert.equal(await page.evaluate(()=>__sockets.length),beforeAway,'leave the page before the pending reconnect timer fires');
   await page.waitForFunction(count=>__sockets.length===count,beforeAway+1);
   const away=await page.evaluate(()=>{
    const transport=ws.ws;transport.open();transport.message({type:'auth_ok'});
    transport.message({type:'data',topic:'system.memory',data:{internal:{total:1000,free:444,allocated:556}},timestamp:2});
    return {token:transport.sent[0].token,identity:__f50Identity,shared:__f50Shared,homeGone:!document.getElementById('cpu-avg')};
   });
   assert.equal(away.token,away.identity);assert.equal(away.homeGone,true);assert.deepEqual(away.shared,[[444],[444]]);
   assert.deepEqual(await topicFrames(),[{type:'subscribe',topic:'system.memory',params:{interval:2345}}],'disposed home topic stays absent while shared listeners survive');
   await page.locator('a.nav-link[href="#/"]').click();
   await page.waitForFunction(()=>subscriptionManager.subscriptions.has('system.dashboard'));
   await dashboard(76);await page.waitForFunction(()=>document.getElementById('cpu-avg')?.textContent==='76');
   assert.equal(await page.locator('#cpu-avg').isVisible(),true);
   const final=await topicFrames();
   assert.equal(final.filter(message=>message.topic==='system.dashboard').length,1);
   assert.equal(final.filter(message=>message.topic==='system.memory').length,1);
   assert.deepEqual(final.find(message=>message.topic==='system.dashboard').params,{interval:1000});
   assert.equal(await page.evaluate(()=>__sockets.length),beforeAway+1);assert.deepEqual(errors,[]);
  } finally {await context.close();}
 });
}

for(const language of ['zh-CN','en-US']){
 test(language+': F72 memory estimates, real HWM, absent versus numeric zero, sorting and reopening',async()=>{
  const f=await pageFor(language);try{const {page}=f;await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   await page.evaluate(async()=>{closeLoginModal();const original=api.call.bind(api);api.call=(name,...args)=>name==='ui.widgets.get'?Promise.resolve({code:0,data:{widgets:[],source:'sdcard',refresh_interval:5000}}):original(name,...args);window.memoryReads=0;api.getMemoryDetail=async()=>{++memoryReads;return {code:0,data:{stack_allocation_estimated:true,dram:{total:4096,free:1024,used:3072,used_percent:75},tasks:[{name:'missing',stack_hwm:333,priority:1,state:'Ready'},{name:'zero',stack_alloc:0,stack_used:0,stack_usage_pct:0,stack_hwm:600,priority:2,state:'Ready'},{name:'used',stack_alloc:2048,stack_used:1024,stack_usage_pct:50,stack_hwm:1024,priority:3,state:'Blocked'}],total_stack_allocated:2048,task_count:3}};};await loadSystemPage();});
   const detail=page.locator('#memory-details');await detail.click();
   const modal=page.locator('#memory-detail-modal');await page.locator('#task-memory-table').waitFor();
   for(const key of ['stack_alloc','stack_used','stack_usage_pct'])assert.match(await page.locator(`th[data-sort="${key}"]`).innerText(),language==='zh-CN'?/估算/:/est\./);
   assert.doesNotMatch(await page.locator('th[data-sort="stack_hwm"]').innerText(),/估算|est\./);
   const hint=language==='zh-CN'?/测得的最低剩余量/:/Minimum free stack is the lowest amount recorded since each task started/;
   const help=modal.locator('section:has(#task-memory-table) .sys-info-tip');
   const pop=page.locator('.memory-help:visible');
   async function checkHelp(){
    assert.doesNotMatch(await modal.innerText(),hint);
    await help.click();await pop.waitFor();
    assert.match(await pop.innerText(),hint);
    assert.match(await pop.innerText(),language==='zh-CN'?/剩余栈 <256B 为危险区域，<512B 为警告区域/:/Warning: 256–511 B\. Critical: below 256 B/);
    await page.keyboard.press('Escape');await pop.waitFor({state:'hidden'});
    assert(await modal.isVisible());
   }
   await checkHelp();
   const row=name=>page.locator('#task-table-body tr').filter({has:page.locator('td:first-child',{hasText:new RegExp('^'+name+'$')})});
   assert.deepEqual(await row('missing').locator('td').allTextContents().then(c=>c.slice(1,5)),['-','-','333 B','-']);
   assert.deepEqual(await row('zero').locator('td').allTextContents().then(c=>c.slice(1,5)),['0 B','0 B','600 B','0%']);
   await page.locator('th[data-sort="stack_hwm"]').click();
   assert.deepEqual(await page.locator('#task-table-body td:first-child').allTextContents(),['used','zero','missing']);
   await checkHelp();
   await modal.locator('button[data-action="close"]').click();
   await modal.waitFor({state:'detached'}); // The closing dialog still consumes clicks outside it.
   await detail.click();await page.locator('#task-memory-table').waitFor();assert.equal(await page.evaluate(()=>memoryReads),2);
   assert.deepEqual(f.errors,[]);
   if(process.env.TS_TEST_EVIDENCE_DIR){
    const close=page.locator('[data-glass-toast]:has(#toast) > button[aria-label]');if(await close.isVisible())await close.click();
    await help.click();await pop.waitFor();
    await page.screenshot({path:path.join(process.env.TS_TEST_EVIDENCE_DIR,`F72-${language}.png`)});
   }
  }finally{await f.context.close();}
 });
}

// Upload errors from ts_http_send_error carry {error} without an API code.
for (const language of ['zh-CN','en-US']) for (const [reason, uncertain, status = 409, error = reason] of [
 ['automation_configuration_managed', false],
 ['file_replace_uncertain', true],
 ['storage_busy', false],
 ['sd_unavailable', false, 404, 'SD card not mounted']
]) {
 test(`R06: file upload ${status} preserves ${reason} without retry ${language}`,async()=>{
  const {page,context,errors}=await pageFor(language);let attempts=0;
  try {
   await page.route('**/api/v1/file/upload?*',async route=>{
    attempts++;assert.equal(route.request().method(),'POST');
    assert.equal(new URL(route.request().url()).searchParams.get('path'),'/sdcard/replacement.bin');
    assert.equal(route.request().headers().authorization,'Bearer local-root');
    await route.fulfill(attempts===1?{status,json:{error}}:{status:200,json:{status:'uploaded',path:'/sdcard/replacement.bin',size:3}});
   });
   await page.goto(base);await page.waitForFunction(()=>i18n.isReady());
   const first=await page.evaluate(async({reason,uncertain})=>{
    closeLoginModal();api.token='local-root';api.level='root';api.username='root';
    api.storageStatus=async()=>({code:0,data:{sd:{mounted:true}}});api.storageList=async()=>({code:0,data:{entries:[]}});
    currentFilePath='/sdcard';await loadFilesPage();showUploadDialog();handleFileSelect({target:{files:[new File([new Uint8Array([1,0,3])],'replacement.bin')]}});
    const describe=describeFailure;let failure;
    describeFailure=spec=>{
     const value=describe(spec);
     if(spec.op==='file.upload') failure=value;
     return value;
    };
    const result=await uploadFiles();
    const list=document.getElementById('upload-list');
    const selection=Array.from(list.querySelectorAll('.upload-item'),row=>row.firstElementChild.textContent);
    return {result,failure,text:list.textContent,selection,
     heading:t('failure.ops.file.upload.'+(uncertain?'unknown':'failed')),
     why:t('failure.reasons.'+reason+'.why'),hint:t('failure.reasons.'+reason+'.hint')};
   },{reason,uncertain});
   assert.equal(first.result.success,0);assert.equal(first.result.failures.length,1);
   assert.equal(first.failure.token,reason);assert.equal(first.failure.uncertain,uncertain);
   assert.deepEqual(first.selection,['replacement.bin']);assert(first.text.includes(first.heading));assert(first.text.includes(first.hint));assert(!first.text.includes(reason));assert.equal(attempts,1);
   if(!uncertain) assert(first.text.includes(first.why));
   if(status===404) assert.match(first.text,language==='zh-CN'?/SD 卡未挂载/:/SD card is not mounted/);
   const second=await page.evaluate(()=>uploadFiles());assert.equal(second.success,1);assert.equal(second.failures.length,0);assert.equal(attempts,2);assert.deepEqual(errors,[]);
  } finally {await context.close();}
 });
}

for (const success of [false,true]) test('slide waits for one reboot reply and '+(success?'completes':'resets on failure'),async()=>{
 const {page,context,errors}=await sessionPage('en-US');
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 const calls=[];
 try {
  await page.route('**/api/v1/ui/widgets/get',route=>route.fulfill({json:{code:0,data:{widgets:[],refresh_interval:5000,source:'default'}}}));
  await formLogin(page,'admin');
  await page.evaluate(()=>clearAllToasts());
  await page.route('**/api/v1/system/reboot',async route=>{
    calls.push(route.request().postDataJSON());
    entered.resolve();
    await release.promise;
    await route.fulfill({json:success?{code:0,data:{status:'rebooting'}}:{code:3,error:'rejected'}});
  });
  await page.evaluate(()=>{void confirmReboot()});
  const slider=page.locator('.confirm-sheet input[type=range]');
  await slider.press('End');
  await entered.promise;
  const pending=page.locator('.confirm-sheet [data-lg-slide] [aria-busy=true]');
  await pending.waitFor();
  await page.keyboard.press('End');
  await page.waitForTimeout(350);
  assert.equal(await pending.count(),1);
  assert.equal(await page.locator('#toast.toast-success').count(),0);
  assert.deepEqual(calls,[{delay:500}]);
  release.resolve();
  if(success){
    await page.locator('#toast.toast-success').waitFor();
    await page.locator('.confirm-sheet').waitFor({state:'detached'});
  }else{
    await pending.waitFor({state:'detached'});
    await page.locator('#toast.toast-error').waitFor();
    assert.equal(await slider.inputValue(),'0');
    await page.locator('.confirm-sheet button[data-r="0"]').click();
  }
  assert.deepEqual(calls,[{delay:500}]);
  assert.deepEqual(errors,[]);
 }finally{release.resolve();await context.close()}
});

for(const width of [320,390]) test('English rail fits six tabs, then scrolls both ways at enlarged text without activation at '+width,async()=>{
 const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
 const fixture=await startFixture(root)
 const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true})
 try{
  await page.route('**/*',r=>r.request().url().startsWith(fixture.origin+'/')?r.continue():r.abort())
  await page.goto(pageUrl(fixture.origin,'/',{role:'root',lang:'en-US'}))
  const nav=page.locator('nav.mobile-sections'),tabs=nav.getByRole('tab')
  await tabs.last().waitFor()
  assert.equal(await tabs.count(),6)
  const session=await page.context().newCDPSession(page)
  async function swipe(a,b,route){
   const rect=await nav.boundingBox(),y=Math.round(rect.y+rect.height/2)
   const dispatch=(type,x)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y,id:1,radiusX:3,radiusY:3}]:[]})
   await dispatch('touchStart',a)
   for(let i=1;i<=14;i++){await dispatch('touchMove',a+(b-a)*i/14);await page.waitForTimeout(15)}
   await dispatch('touchEnd')
   await page.waitForTimeout(1050)
   assert.equal(new URL(page.url()).hash,route)
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
   assert.deepEqual(await nav.evaluate(e=>[...e.querySelectorAll('*')].filter(i=>i.scrollWidth>i.clientWidth+1&&getComputedStyle(i).textOverflow==='ellipsis').map(i=>i.textContent)),[])
  }
  // The SDK installs drag-to-select with the WebGL lens. CSS tabs use taps.
  if(process.env.TS_TEST_DISABLE_WEBGL==='1'){
   await tabs.nth(2).tap()
   await page.waitForFunction(()=>location.hash==='#/files')
   await tabs.first().tap()
   await page.waitForFunction(()=>location.hash==='#/')
  }else{
   // A drag from an unselected tab must commit on release when the row fits.
   const center=async i=>tabs.nth(i).evaluate(el=>{const r=el.getBoundingClientRect();return r.x+r.width/2})
   await swipe(await center(1),await center(2),'#/files')
   await swipe(width-46,35,'#/')
  }
  assert(await nav.evaluate(e=>e.scrollWidth===e.clientWidth&&e.scrollLeft===0))
  assert(await tabs.evaluateAll(items=>items.every(el=>{
   const r=el.getBoundingClientRect()
   return r.x>=0&&r.right<=innerWidth&&r.width>=44&&r.height>=44
  })))
  await page.evaluate(()=>document.documentElement.style.fontSize='165%')
  await page.waitForTimeout(420)
  assert(await nav.evaluate(e=>e.scrollWidth-e.clientWidth>100))
  await swipe(width-46,35,'#/')
  assert.ok(await nav.evaluate(e=>e.scrollLeft>100))
  const last=await tabs.last().boundingBox()
  assert.ok(last.x>0&&last.x+last.width<=width)
  await tabs.last().tap()
  await page.waitForFunction(()=>location.hash==='#/security')
  await page.waitForTimeout(950)
  await swipe(32,width-50,'#/security')
  const first=await tabs.first().boundingBox()
  assert.ok(first.x>=0&&first.x+first.width<=width)
  await tabs.first().tap()
  await page.waitForFunction(()=>location.hash==='#/')
 }finally{await page.close();await fixture.stop()}
})
