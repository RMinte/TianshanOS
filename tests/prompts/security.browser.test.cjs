const {primary}=require('./glass-pixels.cjs')
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startFixture, pageUrl } = require('../macos27-r2/lib.cjs');

// The fingerprint list is the final read in refreshSecurityPage. Subscribe
// before submitting the form, then let the active route handlers drain.
async function signInAfterSwitch(page, enabled) {
    const hosts=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/hosts/list');
    await page.locator('#login-form button[type=submit]').click();
    const response=await hosts;
    assert(response.ok());
    await response.finished();
    await page.locator(`#sw-https [role=switch][aria-checked=${enabled}]`).waitFor({state:'attached'});
    assert(await page.evaluate(()=>window._sshHostsData!=null));
}

async function closeInterceptedPage(page) {
    await page.unrouteAll({behavior:'wait'});
    await page.close();
}

for(const [scenario,start,role,lang] of [
    ['timeout on home','/','admin','zh-CN'],
    ['retry on Security','/security','root','en-US'],
    ['read-only account','/security','admin','zh-CN'],
    ['expired login','/security','root','en-US']
]){
    test('Stored session: '+scenario,async t=>{
        const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
        t.after(()=>fx.stop());
        const browser=await chromium.launch({channel:'chrome'});
        t.after(()=>browser.close());
        const page=await browser.newPage({reducedMotion:'reduce'});
        page.setDefaultTimeout(5000);
        const errors=[], first=Promise.withResolvers();
        let checks=0, licenses=0;
        page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/api/v1/auth/status',async route=>{
            if(++checks===1){
                await first.promise;
                if(scenario==='timeout on home') return route.abort('timedout');
                if(scenario==='retry on Security') return route.fulfill({status:503,json:{error:'busy'}});
            }
            const data={valid:scenario!=='expired login',level:scenario==='read-only account'?'read':role};
            return route.fulfill({json:{code:0,data}});
        });
        await page.route('**/api/v1/license/status',route=>{
            licenses++;
            return route.fulfill({json:{code:0,data:{result:'TS_LIC_OK',identity:{status:'registered',sn:'RESTORED'},features:[]}}});
        });
        const started=page.waitForRequest('**/api/v1/auth/status');
        try {
            await Promise.all([page.goto(pageUrl(fx.origin,start,{role,lang})),started]);
            assert.equal(await page.evaluate(()=>document.documentElement.dataset.auth),'checking');
            assert.equal(await page.locator('#usb-mux-btn,#sec-device-license').count(),0);
            assert.equal(await page.evaluate(()=>!!window.ws?.ws),false);
        } finally { first.resolve(); }
        await page.waitForFunction(()=>router.appReady);
        assert.equal(checks,1);
        assert.equal(licenses,0);
        if(scenario==='expired login'){
            assert(await page.locator('#login-modal').isVisible());
            assert(await page.locator('#app').isHidden());
            assert.equal(await page.locator('#page-content > *').count(),0);
            assert(await page.locator('#auth-notice-wrap.show').isVisible());
        }else if(scenario==='read-only account'){
            await page.locator('#sec-device-license[hidden]').waitFor({state:'attached'});
            assert(await page.locator('#sec-vault').isHidden());
            assert.equal(await page.locator('#retry-license').count(),0);
            assert(await page.locator('#login-modal').isHidden());
            assert.equal(licenses,0);
        }else{
            if(start==='/') await page.click('a[href="#/security"],nav.mobile-sections [role=tab][id$="/security"]');
            else {
                await page.locator('#retry-license').waitFor();
                assert.match(await page.locator('#dl-card-body').innerText(),/Could not verify your session/);
                assert(await page.locator('#sec-vault').isVisible());
                assert.equal(await page.locator('#btn-import-tslic').count(),0);
                await page.click('#retry-license');
            }
            await page.locator('#sec-device-license').getByText('RESTORED').waitFor();
            await page.locator('#sec-vault [data-go-license]').first().waitFor();
            assert.equal(licenses,1);
            assert(!await page.locator('#login-modal').isVisible());
            assert(!await page.locator('#act-modal').isVisible());
            await page.evaluate(()=>router.navigate());
            await page.locator('#sec-device-license').getByText('RESTORED').waitFor();
            assert.equal(checks,2);
        }
        assert.deepEqual(errors,[]);
        await closeInterceptedPage(page);
    });
}

test('Security page keeps host keys, operations, login and delivery separate', async t => {
    const fx = await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(() => fx.stop());
    const browser = await chromium.launch({channel:'chrome'});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width:1440,height:1050}, reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors = [], calls = [];
    page.on('pageerror', e => errors.push(e.message));
    const hosts = {jetson:{ready:true,encrypted:false,ssh_restricted:false},n305:{ready:true,encrypted:false,ssh_restricted:false}};
    let locked = false, licensed = true, lostResponse = '', failAck = true;
    const render = async n => {
        if (process.env.SECURITY_PREVIEW) await page.waitForTimeout(500);
        if (process.env.SECURITY_PREVIEW) await page.screenshot({path:process.env.SECURITY_PREVIEW+'/'+n+'.png'});
    };
    await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url()), host = url.searchParams.get('host');
        const path = url.pathname.replace('/api/v1/', '');
        let data;
        if (path === 'license/status') {
            data = {result:'TS_LIC_OK',vault_agx_active:licensed,vault_lpmu_active:licensed,device_binding:'TSD1-TEST-ONLY', os_version:'0.7.3',
                identity:{status:'registered',model_no:'RM-01',sn:'TEST-01',manufactured_on:'2026-12-10',issued_at:'2026-12-19'},features:licensed?[{id:'tti.1',name:'TTI 智能温控',state:'active',min_os_version:'0.7.2',issued_at:'2026-12-18'},{id:'vault.agx.1',state:'active',name:'vault.agx.1',min_os_version:'0.7.3',issued_at:'2026-12-19'},{id:'vault.lpmu.1',state:'active',name:'vault.lpmu.1',min_os_version:'0.7.3',issued_at:'2026-12-19'}]:[]};
        } else if (path === 'security/https') data = request.method()==='POST'
            ? {switching:true,target_scheme:'https',target_port:443}
            : {source:'self',enabled:url.protocol==='https:',expiry:'2029-12-19'};
        else if (path === 'security/lock') {
            if (request.method()==='POST') locked=request.postData()!=='unlock:fixture';
            data={locked,complete:true};
        } else if (path === 'vault/status') data={...hosts[host],tpm_or_hw_available:true};
        else if (path === 'vault/ack') {
            assert.equal(request.method(),'POST');
            assert(!request.postData());
            calls.push([path,host]);
            if (failAck) { failAck=false; return route.abort(); }
            hosts[host].recovery_confirmed=true;
            data={recovery_confirmed:true};
        } else if (path === 'vault/enable' || path === 'vault/lockdown') {
            assert.equal(url.protocol,'http:');
            assert.equal(request.method(),'POST');
            calls.push([path,host]);
            if (path.endsWith('enable')) {
                hosts[host].encrypted=true;hosts[host].recovery_confirmed=false;
                if (host===lostResponse) return route.abort();
                data={recovery_key:'TEST-ONLY-'+host+'-12345678'};
            } else {
                locked=true;
                if (host===lostResponse) return route.fulfill({status:503,json:{error:'agent_unavailable'}});
                hosts[host].ssh_restricted=true;
                data={ssh_restricted:true};
            }
        } else return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
        await route.fulfill({json:{code:0,data}});
    });
    const goto = (route,lang='zh-CN',protocol='https') => page.goto(pageUrl(protocol+'://controller.invalid',route,{lang}));
    await goto('/security','zh-CN','http');
    await render('http');
    await page.evaluate(()=>{
        document.execCommand=command=>{
            window.copied=command==='copy' && document.activeElement.tagName==='TEXTAREA' &&
                document.activeElement.value===document.getElementById('rk-value').textContent;
            return window.copied;
        };
    });
    const text=await page.locator('.page-security').innerText();
    assert.doesNotMatch(text,/jetson|n305|vault\.|tti\.1|NVMe|CFexpress|烧熔丝|保护内容/i);
    const methods=page.locator('#sec-vault .sec-vault-tile .kv:first-child');
    assert.deepEqual(await methods.locator('span:first-child').allTextContents(),['加密方式','加密方式']);
    assert.deepEqual(await methods.locator('span:last-child').allTextContents(),['LUKS AES-256','LUKS AES-256']);
    assert.deepEqual(await page.locator('#sec-vault .kv:last-child span:last-child').allTextContents(),['本机硬件绑定','TPM 2.0 绑定']);
    assert.equal(await page.locator('#sec-vault .dl-head .tag').count(),0);
    assert.match(text,/推理计算机/);
    assert.match(text,/应用计算机/);
    await render('security-day');
    await page.evaluate(()=>document.documentElement.dataset.theme='dark');
    for (const [id,name] of [['jetson','推理计算机'],['n305','应用计算机']]) {
        if (id==='n305') await page.setViewportSize({width:390,height:844});
        await page.click('#btn-enc-'+id);
        const key=page.locator('#rk-value');
        assert.equal(await key.textContent(),'TEST-ONLY-'+id+'-12345678');
        await page.keyboard.press('Escape');
        const slider=page.locator('#rk-slide input[type=range]');
        assert(await slider.isDisabled());
        await page.keyboard.press('End');
        assert(await key.isVisible());
        const [download]=await Promise.all([page.waitForEvent('download'),page.click('#rk-dl')]);
        assert.equal(download.suggestedFilename(),'RM01-'+name+'-恢复密钥.txt');
        const card=await require('node:fs/promises').readFile(await download.path(),'utf8');
        assert(card.includes(name) && card.includes(await key.textContent()));
        assert((await page.locator('#recovery-dialog .st').innerText()).includes(name));
        await page.locator('#rk-ack').getByRole('checkbox').check();
        await page.click('#rk-copy');
        assert(await page.evaluate(()=>window.copied));
        assert(await page.locator('#sw-admin-lock [role=switch]').isDisabled());
        await render('recovery-'+id);
        if(id==='jetson'){
            const box=await page.locator('#rk-slide [data-glass-slide=thumb]').boundingBox();
            const track=await page.locator('#rk-slide').boundingBox();
            await page.mouse.move(box.x+8,box.y+8);
            await page.mouse.down();
            await page.mouse.move(track.x+track.width-4,box.y+8,{steps:12});
            await page.mouse.up();
            await page.locator('#rk-error:not(:empty)').waitFor();
            await page.waitForFunction(()=>document.querySelector('#rk-slide [data-glass-value]')?.getAttribute('data-glass-value')==='0');
            assert(await key.isVisible());
            assert.equal(await page.locator('#btn-delivery-lock:enabled').count(),0);
        }
        await slider.press('End');
        await key.waitFor({state:'detached'});
        assert(!(await page.locator('body').innerText()).includes('TEST-ONLY-'));
        await page.locator('#btn-delivery-lock:'+(id==='jetson'?'disabled':'enabled')).waitFor();
    }
    const deliver=page.locator('#btn-delivery-lock');
    await deliver.scrollIntoViewIfNeeded();
    await page.waitForTimeout(470);
    await primary(page,deliver);
    await page.click('#btn-delivery-lock');
    const confirm=page.locator('[data-lg-slide] input[type=range]');
    await confirm.waitFor();
    assert(!locked);
    await render('delivery-confirm');
    await page.keyboard.press('Escape');
    assert(!locked && !calls.some(([path])=>path==='vault/lockdown'));
    await page.click('#btn-delivery-lock');
    await confirm.press('End');
    await page.locator('#sec-ssh-lock summary').getByText('已锁定',{exact:true}).waitFor();
    await page.locator('#sec-vault .dl-head').getByText('已交付锁定',{exact:true}).waitFor();
    assert.equal(await page.locator('#sec-vault > .sep, #sec-vault > .acts').count(),0);
    assert.equal(await page.locator('.page-security details[open]').count(),0);
    await page.click('#sec-ssh-lock summary');
    await page.waitForSelector('#sw-admin-lock [role=switch][aria-checked="true"]');
    await page.waitForSelector('#btn-keys-modal:disabled');
    await render('mobile');
    assert.deepEqual(calls,[['vault/enable','jetson'],['vault/ack','jetson'],['vault/ack','jetson'],['vault/enable','n305'],['vault/ack','n305'],['vault/lockdown','jetson'],['vault/lockdown','n305']]);
    await page.click('#sw-admin-lock [role=switch]');
    await render('unlock');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.click('#btn-keys-modal:enabled');
    await page.locator('#sec-ssh-trust [data-remote-close]').click();
    await page.locator('#key-details').waitFor({state:'detached'});
    await page.click('#btn-keys-modal:enabled');
    await page.locator('#sec-ssh-trust').waitFor();
    lostResponse='n305';
    hosts.n305.ssh_restricted=false;
    await page.reload();
    await page.locator('#btn-delivery-lock:enabled').click();
    await confirm.press('End');
    const note=page.locator('#sec-vault .sec-inline-note.warn');
    await note.getByText(/推理计算机已完成交付锁定。\s*应用计算机尚未锁定/).waitFor();
    assert.doesNotMatch(await note.innerText(), /jetson|n305|agent_unavailable|vault\./i);
    assert(await page.locator('#sec-vault').evaluate(el=>el.scrollWidth<=el.clientWidth));
    hosts.jetson.encrypted=false;
    hosts.n305.encrypted=false;
    lostResponse='jetson';
    await page.reload();
    await page.locator('#btn-enc-jetson:enabled').click();
    await note.getByText(/推理计算机已加密，但未收到恢复密钥/).waitFor();
    assert.equal(await page.locator('#btn-enc-jetson').count(),0);
    assert(await page.locator('#btn-enc-n305').isEnabled());
    assert(await page.locator('#btn-delivery-lock').isDisabled());
    assert.equal(await page.locator('#recovery-dialog').count(),0);
    await page.reload();
    await note.getByText(/推理计算机.*签收/).waitFor();
    assert(await page.locator('#btn-delivery-lock').isDisabled());
    lostResponse='';
    hosts.jetson.ready=false;hosts.jetson.encrypted=false;
    hosts.n305.encrypted=false;
    await page.reload();
    await page.locator('#btn-enc-n305:enabled').waitFor();
    assert.equal(await page.locator('#btn-enc-jetson').count(),0);
    assert.equal(await page.locator('#sec-vault .sec-inline-note.warn').count(),1);
    hosts.jetson.ready=true;
    await goto('/security','en-US');
    await page.locator('#btn-enc-n305:enabled').waitFor();
    assert.deepEqual(await page.locator('#sec-vault .kv span:last-child').allTextContents(),
        ['LUKS AES-256','Hardware-bound','LUKS AES-256','TPM 2.0-bound']);
    licensed=false;
    await page.reload();
    await page.locator('[data-go-license]').first().waitFor();
    const englishVault=await page.locator('#sec-vault').innerText();
    assert.match(englishVault,/Inference Computer.*Application Computer/);
    assert.doesNotMatch(englishVault,/jetson|n305|vault[. ]?1|\.tslic/i);
    assert.equal(await page.locator('#sec-vault [id^=btn-enc-]').count(),0);
    assert(await page.locator('.page-security').evaluate(el=>el.scrollWidth<=el.clientWidth));
    // Neither maintenance nor passwordless access needs a commercial grant.
    const before=calls.length;
    assert.doesNotMatch(await page.locator('#sec-ssh-lock').innerText(),/license|activate|upgrade/i);
    // The preceding delivery attempt left the administrator lock on.
    await page.locator('#sec-ssh-lock summary').getByText('Locked',{exact:true}).click();
    await page.waitForSelector('#sw-admin-lock [role=switch][aria-checked=true]');
    assert(await page.locator('#btn-keys-modal').isDisabled());
    await page.click('#sw-admin-lock [role=switch]');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.click('#btn-keys-modal:enabled');
    assert(await page.locator('#sec-ssh-trust .sec-group-body button').first().isEnabled());
    await page.click('#sec-ssh-trust .sh button');
    await page.click('#sw-admin-lock [role=switch]:enabled');
    await page.waitForSelector('#sw-admin-lock [role=switch][aria-checked=true]');
    assert.equal(locked,true);
    assert(await page.locator('#btn-keys-modal').isDisabled());
    await page.click('#sw-admin-lock [role=switch]');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.waitForSelector('#btn-keys-modal:enabled');
    assert.equal(locked,false);
    assert.equal(calls.length,before);
    await goto('/security','zh-CN','http');
    await page.locator('#sec-https summary').click();
    await page.click('#sw-https [role=switch]:enabled');
    await page.waitForURL(u=>u.protocol==='https:'&&u.hash.includes('reauth=1'));
    await page.locator('#login-modal:not(.hidden)').waitFor();
    await page.fill('#login-form input[type=text]','root');
    const password=page.locator('#login-form input[type=password]');
    await password.fill('fixture');
    await page.evaluate(()=>showLoginModal());
    assert(await password.evaluate(input=>input===document.activeElement));
    await signInAfterSwitch(page,true);
    await closeInterceptedPage(page);
    assert.equal(calls.length,before);
    assert.deepEqual(errors,[]);
});

test('System to Security distinguishes unsupported controls, connection loss and rejected actions', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    let mode='legacy', imports=0;
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/v1/security/*',async route=>{
        const req=route.request(),lock=req.url().endsWith('/lock');
        if (mode==='legacy') return route.fulfill({status:404,json:{error:'not_found'}});
        if (mode==='offline') return route.abort();
        if (req.method()==='GET') return route.fulfill({json:{code:0,data:lock?{locked:true}:{enabled:false,source:'self'}}});
        if (mode==='busy') return route.fulfill({status:409,json:{error:'busy'}});
        return route.fulfill({status:403,json:{error:lock?'no_permission':'Root permission required'}});
    });
    await page.route('**/api/v1/license/*',async route=>{
        const req=route.request();
        if (req.url().endsWith('/status')) {
            if (mode==='offline') return route.abort();
            return route.fulfill({json:{code:0,data:{result:'TS_LIC_OK',os_version:'0.7.2',identity:{status:'registered',model_no:'RM-01',sn:'TEST'},device_binding:'TEST',
                features:[{id:'tti.1',name:'TTI',state:'active',min_os_version:'0.7.2'}]}}});
        }
        if (req.url().endsWith('/import')) imports++;
        const result=req.postDataJSON().file==='other'?'TS_LIC_ERR_DEVICE_MISMATCH':'TS_LIC_ERR_SIGNATURE';
        return route.fulfill({json:{code:0,data:{result}}});
    });
    await page.goto(pageUrl(fx.origin,'/'));
    await page.waitForSelector('#usb-mux-btn');
    await page.evaluate(()=>{
        const original=showToast;
        window.notices=[];
        showToast=(msg,...rest)=>{window.notices.push(msg); return original(msg,...rest);};
    });
    const navigate=async()=>{
        await page.locator('a[href="#/security"],nav.mobile-sections [role=tab][id$="/security"]').click();
        await page.locator('#sec-vault').waitFor();
    };
    await navigate();
    await page.locator('#sec-https summary').getByText('当前设备不支持').waitFor();
    assert.equal(await page.locator('#sec-https .sec-group-body > .sec-stack > .grp #sw-https [role=switch]').count(),1);
    await page.locator('#sec-ssh-lock .state').getByText('当前设备不支持').waitFor({state:'attached'});
    await page.locator('[data-go-license]').first().waitFor();
    assert.match(await page.locator('#sec-vault').innerText(),/推理计算机上的模型和应用计算机上的软件/);
    assert.deepEqual(await page.evaluate(()=>notices),[]);
    assert.doesNotMatch(await page.locator('.page-security').innerText(),/正在检查|未锁定|升级系统后可用|jetson|n305|vault\.|tti\.1|\.tslic/i);
    assert.doesNotMatch(await page.locator('#sec-ssh-lock').innerText(),/授权|开通|激活|升级|导入/);
    assert(await page.locator('#sw-admin-lock [role=switch]').isDisabled());
    assert(await page.locator('#sw-https [role=switch]').isDisabled());
    assert.equal(await page.locator('[data-manage]').count(),0);
    assert(await page.locator('#btn-keys-modal').isDisabled());
    await page.locator('[data-go-license]').first().click();
    assert(await page.locator('#license-import-modal').isVisible());
    await page.keyboard.press('Escape');
    await page.locator('[data-go-license]').last().click();
    assert(await page.locator('#license-import-modal').isVisible());
    const input=page.locator('#lic-import-content');
    assert(!/format_version|ES256|key_id/.test(await input.getAttribute('placeholder')));
    await page.setInputFiles('#lic-import-file',{name:'empty.tslic',mimeType:'text/plain',buffer:Buffer.from('')});
    await page.locator('#lic-import-result').getByText(/授权文件为空/).waitFor();
    await input.fill('other');
    await page.locator('#lic-import-result').getByText(/属于其他设备/).waitFor();
    await input.fill('invalid');
    await page.locator('#lic-import-result').getByText(/无法验证授权文件的来源/).waitFor();
    assert(await page.locator('#lic-confirm-btn').isDisabled());
    assert.equal(imports,0);
    await page.keyboard.press('Escape');
    await page.locator('a[href="#/"],nav.mobile-sections [role=tab][id$="/"]').first().click();
    await page.waitForSelector('#usb-mux-btn');
    mode='offline';
    await navigate();
    await page.click('#sec-https summary');
    await page.click('#sec-ssh-lock summary');
    for(const id of ['retry-https','retry-lock','retry-license']) await page.locator('#'+id).waitFor();
    assert(await page.locator('#sec-https .sec-stack > .grp').evaluate(el=>{
        const style=getComputedStyle(el);
        return style.paddingTop===style.paddingBottom;
    }));
    assert(await page.locator('#btn-keys-modal').isDisabled());
    assert.doesNotMatch(await page.locator('#sec-vault').innerText(),/未开通|已开通/);
    assert.deepEqual(await page.evaluate(()=>notices),[]);
    mode='online';
    for(const id of ['retry-https','retry-lock','retry-license']) await page.click('#'+id);
    await page.locator('#sw-admin-lock [role=switch][aria-checked=true]').waitFor();
    await page.click('#sw-https [role=switch]:enabled');
    await page.waitForFunction(()=>notices.at(-1)?.includes('请使用 root 账号开启安全访问'));
    await page.click('#sw-admin-lock [role=switch]');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.waitForFunction(()=>notices.at(-1)?.includes('登录密码'));
    mode='busy';
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.waitForFunction(()=>notices.at(-1)?.includes('设备正忙'));
    assert(!(await page.evaluate(()=>notices.at(-1))).includes('登录密码'));
    mode='legacy';
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.waitForFunction(()=>notices.at(-1)?.includes('当前设备无法解除运维锁定'));
    assert.doesNotMatch(await page.evaluate(()=>notices.at(-1)),/升级|激活|授权/);
    assert.deepEqual(errors,[]);
});

test('Single-computer grants, delivery, root-only controls and user-visible product names', async t=>{
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:850},reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message));
    let target,encrypted,locked,complete=true;
    const products=[['jetson','agx','推理计算机加密','Inference Computer Encryption'],['n305','lpmu','应用计算机加密','Application Computer Encryption']];
    const features=products.map(([,id])=>({id:'vault.'+id+'.1',name:'vault.'+id+'.1',min_os_version:'0.7.3',state:'active',issued_at:'2026-12-19'}));
    const forbidden=/vault\.|tti\.1|jetson|n305|lpmu|\bagx\b|\{host\}/i;
    await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),path=url.pathname.slice('/api/v1/'.length);
        const host=url.searchParams.get('host');
        let data;
        if(path==='license/status') data={result:'TS_LIC_OK',identity:{status:'unregistered'},os_version:'0.7.3',features:[features[target]],
            vault_agx_active:target===0,vault_lpmu_active:target===1,device_binding:'TEST'};
        else if(path==='license/preview') data={result:'TS_LIC_OK',payload:{features,device_binding:'TEST'},changes:{[features[1-target].id]:'add'}};
        else if(path==='security/lock') data={locked,complete};
        else if(path==='security/https') data={enabled:true,source:'self',expiry:'2028-12-01'};
        else if(path.startsWith('vault/')){
            calls.push([path,host]);
            if(path==='vault/status') data={ready:true,encrypted,recovery_confirmed:encrypted,ssh_restricted:locked,tpm_or_hw_available:true};
            if(path==='vault/ack')data={recovery_confirmed:true};
            if(path==='vault/enable'){encrypted=true;data={recovery_key:'SAMPLE-RECOVERY-CARD'};}
            if(path==='vault/lockdown'){locked=true;data={ssh_restricted:true};}
        } else return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
        if(req.method()==='POST' && path.startsWith('security/')) calls.push([path,host]);
        return route.fulfill({json:{code:0,data}});
    });
    const open=(role,lang)=>page.goto(pageUrl('https://controller.invalid','/security',{role,lang}));
    for (const [i,[host,,zh,en]] of products.entries()){
        target=i; locked=encrypted=false;calls.length=0;
        const lang=i?'en-US':'zh-CN';
        await open('admin',lang);
        await page.locator('#sec-vault').getByText(i?'Not encrypted':'未加密',{exact:true}).waitFor();
        for(const id of ['sw-admin-lock [role=switch]','sw-https [role=switch]','btn-regen-https']) assert(await page.locator('#'+id).isDisabled());
        assert.equal(await page.locator('#sec-vault [id^=btn-enc-],#btn-delivery-lock').count(),0);
        await open('root',lang);
        await page.locator('#btn-enc-'+host+':enabled').waitFor();
        assert.equal(await page.locator('[data-go-license]').count(),1);
        assert.equal(await page.locator('[data-go-license]').innerText(),i?'Import license':'导入授权文件');
        assert.equal(await page.locator('#sec-ssh-lock summary .t-section').innerText(),i?'Remote access and maintenance lock':'远程连接与运维锁定');
        const passwordNote=i?'Changing this password signs this account out of all sessions.':'修改密码后，该账号在所有设备上都需要重新登录。';
        assert.deepEqual(await page.locator('#sec-account form').evaluateAll(forms=>forms.map(form=>form.previousElementSibling.textContent)),[passwordNote,passwordNote]);
        assert.equal(await page.locator('#sec-vault [id^=btn-enc-]').count(),1);
        assert.equal(await page.locator('#sec-ssh-lock [data-manage]').count(),0);
        assert.match(await page.locator('#sec-device-license').innerText(),new RegExp(i?en:zh));
        assert.doesNotMatch(await page.locator('.page-security').innerText(),forbidden);
        await page.click('#btn-import-tslic');
        await page.fill('#lic-import-content','fixture');
        await page.locator('#lic-confirm-btn:enabled').waitFor();
        const preview=await page.locator('#lic-import-preview').innerText();
        for(const product of products) assert(preview.includes(product[i?3:2]));
        assert(preview.includes(i?'Already licensed':'已授权'));
        assert(preview.includes(i?'New license · Permanent':'新增授权 · 永久有效'));
        assert.doesNotMatch(preview,forbidden);
        await page.keyboard.press('Escape');
        await page.click('#btn-enc-'+host);
        await page.locator('#rk-ack').getByRole('checkbox').check();
        await page.locator('#rk-slide input[type=range]').press('End');
        await page.click('#btn-delivery-lock:enabled');
        await page.locator('[data-lg-slide] input[type=range]').press('End');
        await page.locator('#sw-admin-lock [role=switch][aria-checked=true]').waitFor({state:'attached'});
        assert(locked && encrypted);
        assert(calls.every(([,h])=>h===host));
        assert.deepEqual(calls.filter(([path])=>path!=='vault/status'),[['vault/enable',host],['vault/ack',host],['vault/lockdown',host]]);
        await open('admin',lang);
        await page.locator('#sw-admin-lock [role=switch][aria-checked=true]').waitFor({state:'attached'});
        assert(await page.locator('#sw-admin-lock [role=switch]').isDisabled());
        assert(await page.locator('#btn-keys-modal').isDisabled());
        await page.locator('#sec-vault').getByText(i?'Locked for delivery':'已交付锁定',{exact:true}).waitFor();
    }
    for(complete of [false,undefined]){
        await open('root','zh-CN');
        await page.locator('#sec-vault').getByText('已加密',{exact:true}).waitFor();
        assert.equal(await page.locator('#sec-vault').getByText('已交付锁定',{exact:true}).count(),0);
        assert(await page.locator('#btn-delivery-lock').isDisabled());
    }
    assert.deepEqual(errors,[]);
});

test('Remote access handles empty lists, long labels and keyboard navigation in both languages', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const rows=require('../macos27/security-long-profile.json');
    for (const lang of ['zh-CN','en-US']) for (const empty of [true,false]) {
        const page=await browser.newPage({reducedMotion:'reduce'});
        page.setDefaultTimeout(5000);
        const sheet=page.locator('#sec-ssh-trust');
        for (const [path,data] of Object.entries(rows)) {
            await page.route('**/api/v1/'+path+'*',route=>route.fulfill({json:{code:0,data:empty?{keys:[],hosts:[]}:data}}));
        }
        await page.goto(pageUrl(fx.origin,'/security',{lang}));
        await page.click('#sec-ssh-lock summary');
        await page.click('#btn-keys-modal:enabled');
        const tables=sheet.locator('.table-body');
        assert.equal(await tables.count(),3);
        for (const table of await tables.all()) {
            const items=table.locator(empty?'.table-message':'.tr .act');
            await items.first().waitFor();
            assert.equal(await items.count(),empty?1:4);
        }
        for (const width of [320,390,780,781,1024,1440]) {
            await page.setViewportSize({width,height:850});
            await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
            assert(await sheet.evaluate(el=>[el,...el.querySelectorAll('.sheet,.table-body,.tr,.act')]
                .every(node=>node.scrollWidth<=node.clientWidth+1)),lang+' '+width);
        }
        if (!empty) {
            assert.equal(await sheet.locator('#keys-table-body button').count(),4*rows['key/list'].keys.length);
            assert.equal(await sheet.locator('[onclick*="exportPrivateKey"],[data-action="export-private"]').count(),0);
            assert.equal(await sheet.locator('[data-action="export-public"]').count(),rows['key/list'].keys.length);
            const fingerprints=await sheet.locator('#known-hosts-table-body').innerText();
            for (const host of rows['hosts/list'].hosts) {
                const value=host.fingerprint.slice('SHA256:'.length);
                assert(fingerprints.includes(value.slice(0,10)+'…') && !fingerprints.includes(value));
            }
            // Tab moves between groups. The arrow keys move within a group.
            for (const [i,key] of rows['key/list'].keys.entries()) {
                const controls=sheet.locator('#keys-table-body .act').nth(i).locator('button');
                for(let j=0;j<4;j++)assert.equal(await controls.nth(j).isDisabled(),!key.has_pubkey&&j<3);
            }
            const buttons=sheet.locator('button:visible:enabled:not([aria-disabled=true])');
            const grouped=await buttons.evaluateAll(items=>items.map((b,i)=>
                i>0 && !!b.closest('[role=toolbar]') && b.closest('[role=toolbar]')===items[i-1].closest('[role=toolbar]')));
            await buttons.first().focus();
            for (let i=1;i<grouped.length;i++) {
                await page.keyboard.press(grouped[i]?'ArrowRight':'Tab');
                assert(await buttons.nth(i).evaluate(b=>b===document.activeElement),await page.evaluate(i=>[i,document.activeElement.outerHTML.slice(0,210)].join(' '),i));
            }
            for (let i=grouped.length-1;i>0;i--) {
                await page.keyboard.press(grouped[i]?'ArrowLeft':'Shift+Tab');
                assert(await buttons.nth(i-1).evaluate(b=>b===document.activeElement));
            }
        }
        await page.close();
    }
});

test('Incomplete lock stays restricted, retries the write and clears a resolved USB error', async t => {
    const fx = await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(() => fx.stop());
    const browser = await chromium.launch({channel:'chrome'});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:'reduce'});
    page.setDefaultTimeout(5500);
    let reason=null,locked=false,attempts=0;
    await page.route('**/api/v1/security/lock',route=>{
        if(route.request().method()==='POST'){
            assert.equal(route.request().postData(),'lock');
            locked=true;
            reason=++attempts===1?'lock_save_failed':null;
            if(reason)return route.fulfill({status:500,json:{error:reason}});
        }
        return route.fulfill({json:{code:0,data:{locked,complete:!reason,reason}}});
    });
    await page.goto(pageUrl(fx.origin,'/security',{lang:'zh-CN'}));
    const card=page.locator('#sec-ssh-lock');
    await card.locator('summary').getByText('未锁定',{exact:true}).click();
    await page.click('#sw-admin-lock [role=switch]');
    await card.locator('summary').getByText('锁定未完成').waitFor();
    assert(await page.isDisabled('#btn-keys-modal'));
    assert.match(await card.innerText(),/重启/);
    await page.click('#retry-lock');
    await card.locator('summary').getByText('已锁定',{exact:true}).waitFor();
    assert.equal(attempts,2);
    reason='usb_read_failed';
    await page.reload();
    await card.locator('summary').getByText('锁定未完成').waitFor();
    if(!await card.evaluate(el=>el.open))await card.locator('summary').click();
    await card.getByText(/无法确认 USB/).waitFor();
    assert(await page.isDisabled('#btn-keys-modal'));
    if(process.env.SECURITY_PREVIEW)await card.screenshot({path:process.env.SECURITY_PREVIEW+'/incomplete.png'});
    reason=null;
    await card.locator('summary').getByText('已锁定',{exact:true}).waitFor({timeout:12000});
    assert.equal(attempts,2);
    assert.equal(await page.locator('#retry-lock').count(),0);
});

test('HTTPS rejects unsupported keys and invalid dates without switching the active listener', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const page=await browser.newPage();
    page.setDefaultTimeout(5500);
    let uploads=0;
    await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if (url.pathname==='/api/v1/security/https'){
            if(req.method()==='POST'){
                uploads++;
                return route.fulfill({status:400,json:{error:uploads%2?'certificate_key_type':'certificate_dates'}});
            }
            return route.fulfill({json:{code:0,data:{enabled:true,source:'self',expiry:'2028-01-01'}}});
        }
        return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
    });
    for(const lang of ['zh-CN','en-US']){
        await page.goto(pageUrl('https://controller.invalid','/security',{lang}));
        await page.locator('#sec-https summary').click();
        await page.click('#cert-source [role=radio]:last-of-type');
        for(const id of ['crt','key'])await page.setInputFiles('#file-'+id,{name:'sample.'+id,mimeType:'text/plain',buffer:Buffer.from('fixture')});
        const before=page.url();
        await page.evaluate(()=>{securityOp=true;drawHttps(securityView);});
        assert(await page.locator('#apply-cert').isDisabled());
        await page.evaluate(()=>{securityOp=false;drawHttps(securityView);});
        assert.match(await page.locator('#sec-https').innerText(),/sample.key/);
        await page.click('#apply-cert');
        await page.getByText(/ECDSA P-256.*RSA.*2048/).first().waitFor();
        for(const id of ['crt','key'])await page.setInputFiles('#file-'+id,{name:'early.'+id,mimeType:'text/plain',buffer:Buffer.from('fixture')});
        await page.click('#apply-cert');
        await page.getByText(lang==='zh-CN'?/设备时间不在证书有效期内/:/device time is outside/).first().waitFor();
        assert.equal(page.url(),before);
        assert.equal(await page.locator('#sw-https [role=switch]').getAttribute('aria-checked'),'true');
    }
    assert.equal(uploads,4);
});

test('A one-time result belongs to the initiating session and computer, not a card', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const cases=['timeout','import','other import','navigate','language','logout','lost cache','delivery','waiting','snapshot','render'];
    for(const scenario of cases) await t.test(scenario,async t=>{
        const page=await browser.newPage({reducedMotion:'reduce'});
        t.after(()=>page.close());
        page.setDefaultTimeout(6000);
        const host=['other import','language','lost cache'].includes(scenario)?'n305':'jetson';
        const delivery=scenario==='delivery';
        const replied=Promise.withResolvers();
        const writes=[],errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        let imported=false,done=false;
        await page.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url()),path=url.pathname.slice('/api/v1/'.length);
            let data;
            if(path==='license/status')data={result:'TS_LIC_OK',features:[],device_binding:'FIXTURE',
                identity:{status:'registered',model_no:'TEST-MODEL',sn:imported?'UPDATED':'ORIGINAL'},
                vault_agx_active:host==='jetson',vault_lpmu_active:host==='n305'};
            else if(path==='license/preview')data={result:'TS_LIC_OK',payload:{device_binding:'FIXTURE'},changes:{}};
            else if(path==='license/import'){imported=true;data={result:'TS_LIC_OK'};}
            else if(path==='security/lock')data={locked:delivery&&done,complete:true};
            else if(path==='security/https')data={enabled:true,source:'self'};
            else if(path==='vault/status')data={ready:true,tpm_or_hw_available:true,encrypted:delivery||done,recovery_confirmed:delivery||done,ssh_restricted:delivery&&done};
            else if(path==='vault/ack'){writes.push([path,host]);data={recovery_confirmed:true};}
            else if(path==='vault/enable'||path==='vault/lockdown'){
                writes.push([path,url.searchParams.get('host')]);
                await replied.promise;
                done=true;
                data=delivery?{ssh_restricted:true}:{recovery_key:'TEST-ONLY-'+host};
            }else return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
            return route.fulfill({json:{code:0,data}});
        });
        const leaving=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
        await page.goto(pageUrl('https://controller.invalid','/security'));
        if(scenario==='timeout')await page.evaluate(()=>{
            const timer=window.setTimeout;
            window.setTimeout=(cb,ms,...rest)=>ms===300000?(window.expireKey=cb,0):timer(cb,ms,...rest);
        });
        const endpoint=delivery?'vault/lockdown':'vault/enable';
        if(scenario==='snapshot'){
            await page.locator('#btn-enc-'+host+':enabled').waitFor();
            await page.evaluate(()=>{securityView.probing=true;});
        }
        const pending=page.waitForRequest(req=>req.url().includes(endpoint));
        await page.click(delivery?'#btn-delivery-lock:enabled':'#btn-enc-'+host+':enabled');
        if(delivery)await page.locator('[data-lg-slide] input[type=range]').press('End');
        if(scenario==='snapshot')await page.evaluate(()=>{
            deviceLicense.identity.sn='UPDATED';
            securityView.probing=false;
        });
        await pending;
        if(scenario==='waiting')assert(await leaving());
        if(scenario.endsWith('import')||delivery){
            await page.click('#btn-import-tslic');
            await page.fill('#lic-import-content','fixture');
            await page.click('#lic-confirm-btn:enabled');
            await page.locator('#dl-card-body').getByText('UPDATED',{exact:true}).waitFor();
            if(delivery)await page.evaluate(()=>{securityView.hosts={};});
        }
        if(scenario==='navigate'){
            await page.evaluate(()=>router.navigate('/'));
            await page.locator('#sec-vault').waitFor({state:'detached'});
        }
        if(scenario==='language'){
            await page.evaluate(()=>selectLanguage('en-US'));
            await page.locator('#sec-vault').getByText('Storage encryption',{exact:true}).waitFor();
        }
        if(scenario==='lost cache')await page.evaluate(()=>{securityView.hosts={};});
        if(scenario==='render')await page.evaluate(()=>{
            const original=drawVault;
            drawVault=()=>{throw new Error('card unavailable');};
            window.restoreVaultCard=()=>{drawVault=original;};
        });
        if(scenario==='logout')await page.evaluate(()=>api.clearAuth());
        replied.resolve();
        if(delivery||scenario==='logout'){
            await page.waitForFunction(()=>!securityOp);
            assert.equal(await page.locator('#recovery-dialog').count(),0);
            if(delivery){
                await page.locator('#sec-vault .dl-head .tag').waitFor();
                assert.equal(await page.locator('.toast-error').count(),0);
            }
        }else{
            const key=page.locator('#rk-value');
            await key.waitFor();
            assert.equal(await page.locator('#recovery-dialog').count(),1);
            if(scenario==='render')await page.evaluate(()=>restoreVaultCard());
            assert.equal(await key.innerText(),'TEST-ONLY-'+host);
            assert(await leaving());
            const [download]=await Promise.all([page.waitForEvent('download'),page.click('#rk-dl')]);
            const text=await require('node:fs/promises').readFile(await download.path(),'utf8');
            assert(text.includes('ORIGINAL')&&!text.includes('UPDATED')&&text.includes('TEST-ONLY-'+host));
            assert(download.suggestedFilename().includes(scenario==='language'?'Application-Computer':host==='jetson'?'推理计算机':'应用计算机'));
            if(scenario==='timeout'){
                const expire = async () => {
                    await page.evaluate(()=>window.expireKey());
                    await page.locator('#rk-value.masked').waitFor();
                };
                await expire();
                assert(await page.locator('#recovery-dialog').isVisible());
                assert(!(await page.locator('#recovery-dialog').innerText()).includes('TEST-ONLY-'));
                assert.equal(writes.length,1);
                const [saved]=await Promise.all([page.waitForEvent('download'),page.click('#rk-dl')]);
                assert((await require('node:fs/promises').readFile(await saved.path(),'utf8')).includes('TEST-ONLY-'+host));
                assert.equal(await key.innerText(),'••••-••••-••••-••••');
                for (const [width,theme] of [[1280,'light'],[1280,'dark'],[320,'dark'],[390,'light']]){
                    await page.setViewportSize({width,height:860});
                    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
                    await page.waitForFunction(()=>!document.querySelector('.rk-box').getAnimations({subtree:true}).length);
                    const layout=await page.locator('.rk-box').evaluate(box=>{
                        const [value,show,copy]=['value','show','copy'].map(id=>box.querySelector('#rk-'+id));
                        const [v,s,c]=[value,show,copy].map(el=>el.getBoundingClientRect());
                        const css=getComputedStyle(box), sample=document.createElement('span').style;
                        const token=name=>{sample.color=css.getPropertyValue(name);return sample.color;};
                        return {
                            themed:css.backgroundColor===token('--panel-2')&&css.borderTopColor===token('--hair-strong')&&
                                css.borderRadius===css.getPropertyValue('--r-inner').trim()&&getComputedStyle(value).color===token('--ink-3'),
                            aligned:s.width===c.width&&s.height===c.height&&s.top===c.top,
                            fits:v.right<s.left&&s.right<c.left&&c.right<=box.getBoundingClientRect().right&&
                                 box.scrollWidth<=box.clientWidth&&value.scrollWidth<=value.clientWidth
                        };
                    });
                    assert(layout.themed,JSON.stringify({width,theme,layout}));
                    if(process.env.SECURITY_PREVIEW)await page.locator('#recovery-dialog').screenshot({
                        animations:'disabled',path:process.env.SECURITY_PREVIEW+'/masked-'+width+'-'+theme+'.png'});
                    assert(layout.aligned&&layout.fits,JSON.stringify({width,theme,layout}));
                }
                await page.click('#rk-show');
                await page.waitForFunction(()=>!document.querySelector('.rk-box').getAnimations({subtree:true}).length);
                assert.deepEqual(await key.evaluate(el=>{
                    const css=getComputedStyle(el);
                    const sample=document.createElement('span').style;
                    sample.color=css.getPropertyValue('--ink');
                    sample.fontFamily=css.getPropertyValue('--mono');
                    return [css.color===sample.color,css.fontFamily===sample.fontFamily,css.fontWeight,
                        Math.round(100*parseFloat(css.letterSpacing)/parseFloat(css.fontSize))];
                }),[true,true,'600',4]);
                if(process.env.SECURITY_PREVIEW)await page.locator('#recovery-dialog').screenshot({
                    animations:'disabled',path:process.env.SECURITY_PREVIEW+'/visible-390-light.png'});
                assert.equal(await key.innerText(),'TEST-ONLY-'+host);
                await expire();
                assert(!(await key.innerText()).includes('TEST-ONLY-'));
            }
            if(scenario==='waiting')await page.evaluate(()=>api.clearAuth());
            else {
                await page.locator('#rk-ack').getByRole('checkbox').check();
                await page.locator('#rk-slide input[type=range]').press('End');
            }
            await key.waitFor({state:'detached'});
        }
        assert(!await leaving());
        assert.deepEqual(writes,delivery||['logout','waiting'].includes(scenario)?[[endpoint,host]]:[[endpoint,host],['vault/ack',host]]);
        assert.deepEqual(errors,[]);
    });
});

for (const [source, suffix] of [['renew',''],['custom','?reauth=1&resume=custom']]) {
    test('Same-origin HTTPS '+source+' reloads the document once without replaying login or upload',async t=>{
        const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
        t.after(()=>fx.stop());
        const browser=await chromium.launch({channel:'chrome'});
        t.after(()=>browser.close());
        const page=await browser.newPage({reducedMotion:'reduce'});
        page.setDefaultTimeout(6000);
        let documents=0, writes=0;
        await page.route('**/*',async route=>{
            const req=route.request(), url=new URL(req.url());
            if(req.resourceType()==='document') documents++;
            if(url.pathname==='/api/v1/security/https'){
                if(req.method()==='POST') {
                    writes++;
                    return route.fulfill({json:{code:0,data:{switching:true,target_scheme:'https',target_port:443}}});
                }
                return route.fulfill({json:{code:0,data:{enabled:true,source:'self'}}});
            }
            return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
        });
        await page.goto(pageUrl('https://controller.invalid','/security'));
        await page.locator('#sec-https summary').click();
        if(source==='custom'){
            await page.click('#cert-source [role=radio]:last-of-type');
            for(const id of ['crt','key'])await page.setInputFiles('#file-'+id,{name:'sample.'+id,mimeType:'text/plain',buffer:Buffer.from('fixture')});
        }
        await page.evaluate(s=>history.replaceState(null,'','#/security'+s),suffix);
        await Promise.all([page.waitForEvent('domcontentloaded'),page.click(source==='renew'?'#btn-regen-https':'#apply-cert')]);
        await page.locator('#sw-https [role=switch][aria-checked=true]').waitFor({state:'attached'});
        assert.equal(new URL(page.url()).hash,'#/security');
        assert.equal(documents,2);
        assert.equal(writes,1);
        assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'reload');
        await closeInterceptedPage(page);
    });
}

test('HTTPS switch uses the device port, preserves the hostname and never guesses a legacy port',async t=>{
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    for(const [host,port] of [['controller.invalid',80],['127.0.0.1',8080],['controller.invalid',8080],['controller.invalid',null]]){
        const page=await browser.newPage({reducedMotion:'reduce'});
        page.setDefaultTimeout(6000);
        const writes=[];
        await page.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url());
            if(url.pathname==='/api/v1/security/https'){
                if(req.method()==='GET')return route.fulfill({json:{code:0,data:{enabled:url.protocol==='https:',source:'self'}}});
                writes.push(req.postData());
                const data=port?{switching:true,target_scheme:'http',target_port:port}:{switching:true};
                return route.fulfill({json:{code:0,data}});
            }
            return route.fulfill({response:await route.fetch({url:fx.origin+url.pathname+url.search})});
        });
        await page.goto(pageUrl('https://'+host,'/security',{lang:port?'en-US':'zh-CN'}));
        await page.locator('#sec-https summary').click();
        await page.click('#sw-https [role=switch]:enabled');
        if(port){
            const origin='http://'+host+(port===80?'':':'+port);
            await page.waitForURL(u=>u.origin===origin && u.hash.startsWith('#/security'));
            await page.locator('#login-modal:not(.hidden)').waitFor();
            assert(!page.url().includes('local-fixture'));
            await page.fill('#login-form input[type=text]','root');
            await page.fill('#login-form input[type=password]','fixture');
            await signInAfterSwitch(page,false);
            assert.equal(new URL(page.url()).origin,origin);
        }else{
            await page.getByText(/正在切换.*手动访问/).waitFor();
            assert.equal(new URL(page.url()).protocol,'https:');
        }
        assert.deepEqual(writes,['off']);
        await closeInterceptedPage(page);
    }
});

test('Busy HTTPS recovers, a failed USB preference save reads the live route, and command buttons follow the lock',async t=>{
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const page=await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    let reads=0;
    await page.route('**/api/v1/security/https',route=>route.fulfill({json:{code:0,data:{enabled:true,source:'custom',busy:++reads===1,expired:true}}}));
    await page.goto(pageUrl(fx.origin,'/security',{lang:'zh-CN'}));
    await page.locator('#sec-https summary').getByText('证书已过期').click();
    await page.locator('#sw-https [role=switch]:disabled').waitFor();
    await page.locator('#sw-https [role=switch]:enabled').waitFor({timeout:12500});
    assert.equal(reads,2);
    const result=await page.evaluate(async()=>{
        const original=api.call;
        api.call=async name=>name==='device.usb.set'?{code:10}:{code:0,data:{target:'agx',configured:true}};
        usbMuxConfigured=true;usbMuxTarget='esp32';
        await toggleUsbMux();
        api.call=original;
        return usbMuxTarget;
    });
    assert.equal(result,'agx');
    await page.route('**/api/v1/ssh/commands/list*',route=>route.fulfill({json:{code:0,data:{commands:[],maintenance_locked:true}}}));
    await page.goto(pageUrl(fx.origin,'/commands',{lang:'en-US'}));
    await page.locator('.command-empty-action:disabled').waitFor();
    assert.equal(await page.locator(':is(#command-create,.command-empty-action):disabled').count(),2);
});

test('Root confirms an existing backup after restart without re-encrypting or transmitting a key',async t=>{
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/frontend/dist');
    const browser=await chromium.launch({channel:'chrome'});
    t.after(async()=>{await browser.close();await fx.stop();});
    for (const [role,lang,width] of [['admin','zh-CN',390],['root','zh-CN',390],['root','en-US',1280]]){
        const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce'});
        page.setDefaultTimeout(5500);
        const writes=[];
        let confirmed=false,hardware='fixture-A';
        await page.route('**/api/v1/**',async route=>{
            const request=route.request(),url=new URL(request.url()),path=url.pathname.slice(8);
            let data;
            if(path==='license/status')data={result:'TS_LIC_OK',features:[],identity:{status:'registered'},vault_agx_active:true};
            else if(path==='security/https')data={enabled:false,source:'self'};
            else if(path==='security/lock')data={locked:false,complete:true};
            else if(path==='vault/status')data={hardware_id:hardware,encrypted:true,recovery_confirmed:confirmed,ready:true,tpm_or_hw_available:true,ssh_restricted:false};
            else if(path.startsWith('vault/')){
                writes.push([path,url.searchParams.get('host'),request.postData()]);
                if(request.postData()!==hardware)return route.fulfill({status:409,json:{error:'receipt_mismatch'}});
                confirmed=true;
                data={recovery_confirmed:true};
            }else return route.continue();
            return route.fulfill({json:{code:0,data}});
        });
        const open=()=>page.goto(pageUrl(fx.origin,'/security',{role,lang}));
        await open();
        await page.locator('#sec-vault .sec-vault-tile .state.ok, #sec-vault .sec-inline-note.warn').first().waitFor();
        const button=page.locator('#btn-ack-jetson');
        if(role==='root'){
            const slide=page.locator('[data-lg-slide] input[type=range]');
            assert.equal(await button.innerText(),lang==='zh-CN'?'确认已保存恢复密钥':'Confirm recovery key backup');
            if(lang==='en-US')await page.evaluate(()=>document.documentElement.dataset.theme='dark');
            await button.click();
            await slide.waitFor();
            assert.equal(await page.locator('#rk-value').count(),0);
            assert(!(await page.locator('.confirm-sheet').innerText()).includes('fixture-A'));
            if(process.env.SECURITY_PREVIEW)await page.screenshot({animations:'disabled',path:process.env.SECURITY_PREVIEW+'/confirm-'+lang+'.png'});
            await page.keyboard.press('Escape');
            assert.deepEqual(writes,[]);
            await button.click();
            hardware='fixture-B';
            await slide.press('End');
            await page.waitForFunction(()=>!securityOp&&securityView.hosts.jetson?.hardware_id==='fixture-B');
            assert(await page.locator('#btn-delivery-lock').isDisabled());
            await button.click();
            await slide.press('End');
            await page.locator('#btn-delivery-lock:enabled').waitFor();
            assert.deepEqual(writes,[['vault/ack','jetson','fixture-A'],['vault/ack','jetson','fixture-B']]);
            await open();
            await page.locator('#btn-delivery-lock:enabled').waitFor();
        }
        assert.equal(await button.count(),0);
        await closeInterceptedPage(page);
    }
});
