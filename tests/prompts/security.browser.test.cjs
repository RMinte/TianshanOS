const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startFixture, pageUrl } = require('../macos27-r2/lib.cjs');

test('Security page keeps host keys, operations, login and delivery separate', async t => {
    const fx = await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/web');
    t.after(() => fx.stop());
    const browser = await chromium.launch({channel:'chrome'});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width:1440,height:1050}, reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors = [], calls = [];
    page.on('pageerror', e => errors.push(e.message));
    const hosts = {jetson:{ready:true,encrypted:false,ssh_restricted:false},n305:{ready:true,encrypted:false,ssh_restricted:false}};
    let locked = false, licensed = true, lostResponse = '';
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
        } else if (path === 'security/https') data = {source:'self',enabled:url.protocol==='https:',expiry:'2029-12-19'};
        else if (path === 'security/lock') {
            if (request.method()==='POST') locked=request.postData()!=='unlock:fixture';
            data={locked};
        } else if (path === 'vault/status') data={...hosts[host],tpm_or_hw_available:true};
        else if (path === 'vault/enable' || path === 'vault/lockdown') {
            assert.equal(url.protocol,'https:');
            assert.equal(request.method(),'POST');
            calls.push([path,host]);
            if (path.endsWith('enable')) {
                hosts[host].encrypted=true;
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
    await page.click('#btn-enc-jetson');
    await page.locator('.modal:not(.hidden) .sheet').first().waitFor();
    assert.deepEqual(calls,[]);
    await render('guide');
    await page.locator('.confirm-sheet .btn.primary').click();
    await page.waitForURL(u=>u.protocol==='https:'&&u.hash.includes('resume=inference'));
    await page.locator('#login-modal:not(.hidden)').waitFor();
    await render('reauth');
    assert.deepEqual(calls,[]);
    await page.locator('#login-form input[type=text]').fill('root');
    const password=page.locator('#login-form input[type=password]');
    await password.fill('fixture');
    await page.evaluate(()=>showLoginModal());
    assert(await password.evaluate(input=>input===document.activeElement));
    await page.locator('#login-form button[type=submit]').click();
    await page.waitForFunction(()=>document.activeElement?.id==='btn-enc-jetson');
    assert.deepEqual(calls,[]);
    const text=await page.locator('.page-security').innerText();
    assert.doesNotMatch(text,/jetson|n305|vault\.|tti\.1|TPM|NVMe|CFexpress|烧熔丝/i);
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
        const slider=page.locator('#rk-slide .lg-slide-thumb');
        await slider.press('End');
        assert(await key.isVisible());
        const [download]=await Promise.all([page.waitForEvent('download'),page.click('#rk-dl')]);
        assert.equal(download.suggestedFilename(),'RM01-'+name+'-恢复密钥.txt');
        const card=await require('node:fs/promises').readFile(await download.path(),'utf8');
        assert(card.includes(name) && card.includes(await key.textContent()));
        assert((await page.locator('#recovery-dialog .st').innerText()).includes(name));
        await page.check('#rk-ack');
        await render('recovery-'+id);
        if(id==='jetson'){
            const box=await slider.boundingBox();
            const track=await page.locator('#rk-slide').boundingBox();
            await page.mouse.move(box.x+8,box.y+8);
            await page.mouse.down();
            await page.mouse.move(track.x+track.width-4,box.y+8,{steps:12});
            await page.mouse.up();
        }else await slider.press('End');
        await key.waitFor({state:'detached'});
        assert(!(await page.locator('body').innerText()).includes('TEST-ONLY-'));
        await page.locator('#btn-delivery-lock:enabled').waitFor();
    }
    await page.click('#btn-delivery-lock');
    await page.locator('#sec-ssh-lock summary').getByText('已锁定',{exact:true}).waitFor();
    assert.equal(await page.locator('.page-security details[open]').count(),0);
    await page.click('#sec-ssh-lock summary');
    await page.waitForSelector('#sw-admin-lock[aria-checked="true"]');
    await page.waitForSelector('#btn-keys-modal:disabled');
    await render('mobile');
    assert.deepEqual(calls,[['vault/enable','jetson'],['vault/enable','n305'],['vault/lockdown','jetson'],['vault/lockdown','n305']]);
    await page.click('#sw-admin-lock');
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
    lostResponse='';
    hosts.jetson.ready=false;
    hosts.n305.encrypted=false;
    await page.reload();
    await page.locator('#btn-enc-n305:enabled').waitFor();
    assert.equal(await page.locator('#btn-enc-jetson').count(),0);
    assert.equal(await page.locator('#sec-vault .sec-inline-note.warn').count(),1);
    licensed=false;
    await goto('/security','en-US');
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
    await page.waitForSelector('#sw-admin-lock[aria-checked=true]');
    assert(await page.locator('#btn-keys-modal').isDisabled());
    await page.click('#sw-admin-lock');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.click('#btn-keys-modal:enabled');
    assert(await page.locator('#sec-ssh-trust .sec-group-body button').first().isEnabled());
    await page.click('#sec-ssh-trust .sh button');
    await page.click('#sw-admin-lock:enabled');
    await page.waitForSelector('#sw-admin-lock[aria-checked=true]');
    assert.equal(locked,true);
    assert(await page.locator('#btn-keys-modal').isDisabled());
    await page.click('#sw-admin-lock');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.waitForSelector('#btn-keys-modal:enabled');
    assert.equal(locked,false);
    assert.equal(calls.length,before);
    assert.deepEqual(errors,[]);
});

test('System to Security distinguishes unsupported controls, connection loss and rejected actions', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/web');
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
        await page.locator('a[href="#/security"]').click();
        await page.locator('#sec-vault').waitFor();
    };
    await navigate();
    await page.locator('#sec-https summary').getByText('当前设备不支持').waitFor();
    assert.equal(await page.locator('#sec-https .sec-group-body > .sec-stack > .grp #sw-https').count(),1);
    await page.locator('#sec-ssh-lock .state').getByText('当前设备不支持').waitFor({state:'attached'});
    await page.locator('[data-go-license]').first().waitFor();
    assert.match(await page.locator('#sec-vault').innerText(),/推理计算机上的模型和应用计算机上的软件/);
    assert.deepEqual(await page.evaluate(()=>notices),[]);
    assert.doesNotMatch(await page.locator('.page-security').innerText(),/正在检查|未锁定|升级系统后可用|jetson|n305|vault\.|tti\.1|\.tslic/i);
    assert.doesNotMatch(await page.locator('#sec-ssh-lock').innerText(),/授权|开通|激活|升级|导入/);
    assert(await page.locator('#sw-admin-lock').isDisabled());
    assert(await page.locator('#sw-https').isDisabled());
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
    await page.locator('a[href="#/"]').first().click();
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
    await page.locator('#sw-admin-lock[aria-checked=true]').waitFor();
    await page.click('#sw-https:enabled');
    await page.waitForFunction(()=>notices.at(-1)?.includes('请使用 root 账号开启安全访问'));
    await page.click('#sw-admin-lock');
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
    await page.waitForFunction(()=>notices.at(-1)?.includes('当前设备无法解除管理员锁定'));
    assert.doesNotMatch(await page.evaluate(()=>notices.at(-1)),/升级|激活|授权/);
    assert.deepEqual(errors,[]);
});

test('Single-computer grants, delivery, root-only controls and user-visible product names', async t=>{
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/web');
    t.after(()=>fx.stop());
    const browser=await chromium.launch({channel:'chrome'});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:850},reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message));
    let target,encrypted,locked;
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
        else if(path==='security/lock') data={locked};
        else if(path==='security/https') data={enabled:true,source:'self',expiry:'2028-12-01'};
        else if(path.startsWith('vault/')){
            calls.push([path,host]);
            if(path==='vault/status') data={ready:true,encrypted,ssh_restricted:locked,tpm_or_hw_available:true};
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
        for(const id of ['sw-admin-lock','sw-https','btn-regen-https']) assert(await page.locator('#'+id).isDisabled());
        assert.equal(await page.locator('#sec-vault [id^=btn-enc-],#btn-delivery-lock').count(),0);
        await open('root',lang);
        await page.locator('#btn-enc-'+host+':enabled').waitFor();
        assert.equal(await page.locator('[data-go-license]').count(),1);
        assert.equal(await page.locator('#sec-vault [id^=btn-enc-]').count(),1);
        assert.equal(await page.locator('#sec-ssh-lock [data-manage]').count(),0);
        assert.match(await page.locator('#sec-device-license').innerText(),new RegExp(i?en:zh));
        assert.doesNotMatch(await page.locator('.page-security').innerText(),forbidden);
        await page.click('#btn-import-tslic');
        await page.fill('#lic-import-content','fixture');
        await page.locator('#lic-confirm-btn:enabled').waitFor();
        const preview=await page.locator('#lic-import-preview').innerText();
        for(const product of products) assert(preview.includes(product[i?3:2]));
        assert.doesNotMatch(preview,forbidden);
        await page.keyboard.press('Escape');
        await page.click('#btn-enc-'+host);
        await page.check('#rk-ack');
        await page.locator('#rk-slide .lg-slide-thumb').press('End');
        await page.click('#btn-delivery-lock:enabled');
        await page.locator('#sw-admin-lock[aria-checked=true]').waitFor({state:'attached'});
        assert(locked && encrypted);
        assert(calls.every(([,h])=>h===host));
        assert.deepEqual(calls.filter(([path])=>path!=='vault/status'),[['vault/enable',host],['vault/lockdown',host]]);
        await open('admin',lang);
        await page.locator('#sw-admin-lock[aria-checked=true]').waitFor({state:'attached'});
        assert(await page.locator('#sw-admin-lock').isDisabled());
        assert(await page.locator('#btn-keys-modal').isDisabled());
    }
    assert.deepEqual(errors,[]);
});

test('Remote access handles empty lists, long labels and keyboard navigation in both languages', async t => {
    const fx=await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/web');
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
            assert(await sheet.evaluate(el=>[el,...el.querySelectorAll('.sheet,.table-body,.tr,.act')]
                .every(node=>node.scrollWidth<=node.clientWidth+1)),lang+' '+width);
        }
        if (!empty) {
            assert.equal(await sheet.locator('#keys-table-body button').count(),4*rows['key/list'].keys.length);
            assert.equal(await sheet.locator('[onclick*="exportPrivateKey"]').count(),0);
            const fingerprints=await sheet.locator('#known-hosts-table-body').innerText();
            for (const host of rows['hosts/list'].hosts) {
                const value=host.fingerprint.slice('SHA256:'.length);
                assert(fingerprints.includes(value.slice(0,10)+'…') && !fingerprints.includes(value));
            }
            // Tab moves between groups. The arrow keys move within a group.
            const buttons=sheet.locator('button:visible:enabled');
            const grouped=await buttons.evaluateAll(items=>items.map((b,i)=>
                i>0 && b.parentElement.matches('.btn-group') && b.parentElement===items[i-1].parentElement));
            await buttons.first().focus();
            for (let i=1;i<grouped.length;i++) {
                await page.keyboard.press(grouped[i]?'ArrowRight':'Tab');
                assert(await buttons.nth(i).evaluate(b=>b===document.activeElement));
            }
            for (let i=grouped.length-1;i>0;i--) {
                await page.keyboard.press(grouped[i]?'ArrowLeft':'Shift+Tab');
                assert(await buttons.nth(i-1).evaluate(b=>b===document.activeElement));
            }
        }
        await page.close();
    }
});
