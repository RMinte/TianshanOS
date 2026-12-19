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
    const hosts = {jetson:{ready:true},n305:{ready:true}};
    let locked = false, licensed = true;
    const render = async n => {
        if (process.env.SECURITY_PREVIEW) await page.waitForTimeout(500);
        if (process.env.SECURITY_PREVIEW) await page.screenshot({path:process.env.SECURITY_PREVIEW+'/'+n+'.png'});
    };
    await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url()), host = url.searchParams.get('host');
        const path = url.pathname.replace('/api/v1/', '');
        let data;
        if (path === 'license/status') {
            data = {result:'TS_LIC_OK',vault_active:licensed,device_binding:'TSD1-TEST-ONLY', os_version:'0.7.3',
                identity:{status:'registered',model_no:'RM-01',sn:'TEST-01',manufactured_on:'2026-12-10',issued_at:'2026-12-19'},features:licensed?[{id:'tti.1',name:'TTI 智能温控',state:'active',min_os_version:'0.7.2',issued_at:'2026-12-18'},{id:'vault.1',state:'active',name:'商业加密保护',min_os_version:'0.7.3',issued_at:'2026-12-19'}]:[]};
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
                data={recovery_key:'TEST-ONLY-'+host+'-12345678'};
            } else {
                locked=true;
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
    await page.waitForURL(u=>u.protocol==='https:'&&u.hash.includes('resume=jetson'));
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
    await render('security-day');
    await page.evaluate(()=>document.documentElement.dataset.theme='dark');
    for (const [id,name] of [['jetson','Jetson'],['n305','N305']]) {
        if (id==='n305') await page.setViewportSize({width:390,height:844});
        await page.click('#btn-enc-'+id);
        const key=page.locator('#rk-value');
        assert.equal(await key.textContent(),'TEST-ONLY-'+id+'-12345678');
        await page.keyboard.press('Escape');
        const slider=page.locator('#rk-slide .lg-slide-thumb');
        await slider.press('End');
        assert(await key.isVisible());
        const [download]=await Promise.all([page.waitForEvent('download'),page.click('#rk-dl')]);
        assert.equal(download.suggestedFilename(),'RM01-'+name+'-recovery-key.txt');
        assert((await require('node:fs/promises').readFile(await download.path(),'utf8')).includes(await key.textContent()));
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
    await page.waitForSelector('#sw-admin-lock[aria-checked="true"]');
    await page.waitForSelector('#btn-keys-modal:disabled');
    await render('mobile');
    assert.deepEqual(calls,[['vault/enable','jetson'],['vault/enable','n305'],['vault/lockdown','jetson'],['vault/lockdown','n305']]);
    await page.click('#sw-admin-lock');
    await render('unlock');
    await page.fill('#u-pwd','fixture');
    await page.click('#confirm-unlock');
    await page.click('#btn-keys-modal:enabled');
    await page.locator('.modal.show .xbtn').click();
    await page.locator('#key-details').waitFor({state:'detached'});
    await page.click('#btn-keys-modal:enabled');
    await page.click('#key-details');
    await page.locator('#sec-ssh-trust').waitFor();
    hosts.jetson.ready=false;
    hosts.n305.encrypted=false;
    await page.reload();
    await page.locator('#btn-enc-n305:enabled').waitFor();
    assert.equal(await page.locator('#btn-enc-jetson').count(),0);
    assert.equal(await page.locator('#sec-vault .sec-inline-note.warn').count(),1);
    licensed=false;
    await goto('/security','en-US');
    await page.locator('#go-license').waitFor();
    assert.equal(await page.locator('#sec-vault [id^=btn-enc-]').count(),0);
    assert(await page.locator('.page-security').evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.deepEqual(errors,[]);
});
