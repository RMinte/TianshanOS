const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {launchChrome} = require('./browser-launch.cjs');
const {startFixture} = require('../webui/fixture.cjs');
const {root} = require('./harness.cjs');
let browser, fixture;

before(async () => {
    fixture = await startFixture(root);
    browser = await launchChrome();
});
after(async () => { await browser?.close(); await fixture?.stop(); });

async function open(t, width=1280, locale='en-US') {
    const page = await browser.newPage({locale, viewport:{width,height:840}, reducedMotion:'reduce'});
    page.setDefaultTimeout(6000);
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => {
        const path = new URL(req.url()).pathname;
        if (path.startsWith('/api/v1/')) requests.push(path.slice(8));
    });
    t.after(async () => {
        await page.close();
        assert.deepEqual(errors,[]);
    });
    return {page,requests};
}

async function expectLock(page, expired) {
    await page.waitForFunction(() => window.ws && router.appReady && document.documentElement.dataset.auth === 'locked');
    assert(await page.locator('#login-modal:not(.hidden)').isVisible());
    assert(await page.locator('#app').isHidden());
    assert.equal(await page.locator('#app').evaluate(el => el.inert), false);
    assert.equal(await page.locator('#auth-notice-wrap.show').count(), Number(expired));
    assert.equal(await page.locator('#page-content > *, #toast.show').count(),0);
    assert.equal(await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
        return !!ws.ws || ws.shouldReconnect;
    }),false);
}

for (const reason of ['guest','local expiry','invalid','401','AUTH','reauth']) {
    test('auth gate suppresses background work on ' + reason, async t => {
        const {page,requests} = await open(t);
        const reauth = reason === 'reauth';
        const remote = ['invalid','401','AUTH'].includes(reason);
        const answer = Promise.withResolvers();
        if (remote) {
            await page.route('**/api/v1/auth/status',async route => {
                await answer.promise;
                await route.fulfill({status: reason === '401' ? 401 : 200,
                    json:reason === 'invalid' ? {code:0,data:{valid:false}} : {code:'AUTH'}});
            });
        }
        if (reason === 'local expiry') {
            // The fixture seeds its session at the beginning of <head>.
            await page.route('**/?state=*', async route => {
                const response = await route.fetch();
                const body = (await response.text()).replace('Date.now()+86400000','Date.now()-1000');
                await route.fulfill({response,body});
            });
        }
        const url = fixture.origin + '/?state=populated&role=' + (reason === 'guest'?'guest':'root')
            + '#/security?' + (reauth ? 'reauth=1&' : '') + 'resume=custom';
        try {
            await Promise.all([remote && page.waitForRequest('**/api/v1/auth/status'), page.goto(url)]);
            if (remote) {
                await page.waitForFunction(() => !!window.ws);
                assert.equal(await page.evaluate(() => document.documentElement.dataset.auth),'checking');
                assert(await page.locator('#app').isHidden());
                assert(await page.locator('#login-modal').isHidden());
                await page.evaluate(async () => {
                    await router.navigate();
                    dispatchEvent(new Event('hashchange'));
                    dispatchEvent(new Event('languageReady'));
                    document.dispatchEvent(new Event('visibilitychange'));
                });
                assert.deepEqual(requests,['auth/status']);
            }
        } finally { answer.resolve(); }
        await expectLock(page,remote || reason === 'local expiry');
        assert.equal(new URL(page.url()).hash,'#/security?resume=custom');
        assert.equal(await page.evaluate(() => localStorage.getItem('ts_token')),null);
        assert.equal(await page.evaluate(() => WebSocket.created),0);
        assert.deepEqual(requests,remote ? ['auth/status'] : []);
        if (reauth) {
            await page.locator('#password').fill('fixture');
            await page.locator('#login-submit').click();
            await page.locator('.page-security').waitFor();
            assert.equal(new URL(page.url()).hash,'#/security?resume=custom');
            assert(!requests.includes('auth/status'));
        }
    });
}

test('login controls, inline errors, real submission, expiry, re-entry and logout', async t => {
    const {page,requests} = await open(t,390,'zh-CN');
    await page.goto(fixture.origin+'/?state=populated&role=guest#/network');
    await expectLock(page,false);
    assert.equal(await page.locator('html').getAttribute('lang'),'en-US');
    const copyright = await page.locator('#login-foot-copy').innerText();
    assert.equal(copyright,await page.locator('#foot-copy').textContent());
    assert.match(copyright,/RMinte and its affiliates\./);
    assert.deepEqual(await page.locator('#login-form button:not([data-glass-drop])').evaluateAll(nodes=>nodes.map(n=>n.id)),['toggle-pw','login-submit']);
    assert.deepEqual(await page.locator('#login-form button[data-glass-drop]').evaluateAll(nodes=>nodes.map(n=>[n.type,n.tabIndex,n.getAttribute('aria-label')])),[['button',0,'Clear'],['button',-1,'Clear']]);
    assert.equal(await page.locator('#login-modal .auth-meta,#auth-version,#login-submit svg').count(),0);
    assert.equal(await page.evaluate(() => document.activeElement.id),'password');
    const fieldOutline = id => page.locator('#'+id).evaluate(el=>getComputedStyle(el.parentElement).outlineStyle);
    assert.equal(await fieldOutline('password'),'none');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id),'username');
    assert.equal(await fieldOutline('username'),'solid');
    await page.fill('#username','admin');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id),'password');
    await page.locator('#toggle-pw').click();
    assert.equal(await page.locator('#password').getAttribute('type'),'text');
    assert.equal(await fieldOutline('password'),'none');
    assert.equal(await page.locator('#toggle-pw').getAttribute('aria-pressed'),'true');
    const language = page.locator('.auth-tools .lang-btn');
    await language.click();
    const menu = page.locator('#lang-menu');
    assert(await menu.isVisible());
    const m = await menu.boundingBox(), b = await language.boundingBox();
    assert(Math.abs(m.x+m.width-b.x-b.width) <= 1);
    assert.deepEqual(await menu.getByRole('menuitemradio').allTextContents(),['English','中文']);
    await menu.getByRole('menuitemradio',{name:'中文'}).click();
    await page.waitForFunction(() => getLanguage() === 'zh-CN');
    assert.equal(await page.locator('#toggle-pw').getAttribute('aria-label'),'隐藏密码');
    await page.locator('.auth-tools .theme-btn').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    await page.locator('#login-submit').click();
    assert.equal(await page.locator('#login-error').textContent(),'请输入密码');
    assert.deepEqual(requests,[]);
    await page.route('**/api/v1/auth/login', r => r.fulfill({json:{code:3,error:'Invalid username or password'}}),{times:1});
    await page.locator('#password').fill('fixture');
    await page.locator('#login-submit').click();
    await page.locator('#auth-error-wrap.show #login-error').waitFor();
    assert(await page.locator('#app').isHidden());
    assert.deepEqual(requests,['auth/login']);
    await page.evaluate(() => {
        // With reduced motion the workspace should be ready for the first paint
        // after authentication, even on a busy runner.
        window.addEventListener('authChanged', () => requestAnimationFrame(() => {
            window.unlockedAtPaint = document.documentElement.dataset.auth === 'authenticated' &&
                document.getElementById('login-modal').classList.contains('hidden');
        }), {once: true});
    });
    await page.locator('#password').fill('fixture');
    await page.locator('#password').press('Enter');
    await page.locator('.page-network').waitFor();
    await page.waitForFunction(() => window.unlockedAtPaint !== undefined);
    assert(await page.evaluate(() => window.unlockedAtPaint), 'Login gate still active at first paint');
    assert(!requests.includes('ota/version'));
    assert(await page.locator('.mobile-sections').getByRole('tab',{name:'终端',exact:true}).isHidden());
    assert.equal(await page.locator('#password').getAttribute('type'),'password');
    assert.equal(await page.locator('#password').inputValue(),'');
    await page.evaluate(() => {
        void showMemoryDetailModal();
        ws.ws.emit({type:'auth_error',reason:'session_expired'});
    });
    await expectLock(page,true);
    assert.equal(new URL(page.url()).hash,'#/network');
    await page.locator('#username').fill('root');
    await page.locator('#password').fill('fixture');
    await page.locator('#login-submit').click();
    await page.locator('.page-network').waitFor();
    assert(await page.locator('.mobile-sections').getByRole('tab',{name:'终端',exact:true}).isVisible());
    assert(await page.locator('#memory-detail-modal').isHidden());
    await page.locator('#login-btn').click();
    await expectLock(page,false);
    assert.equal(new URL(page.url()).hash,'#/');
});

test('a failed login does not replay the entrance, then the default password reminder opens', async t => {
    const {page} = await open(t);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(fixture.origin+'/?state=populated&role=guest&lang=en-US#/');
    await expectLock(page,false);
    const shell = page.locator('.auth-card-shell');
    await shell.evaluate(el => Promise.all(el.getAnimations().map(a=>a.finished)));
    await page.locator('#login-submit').click();
    await page.waitForFunction(() => document.querySelector('#auth-error-wrap.show') &&
        !document.querySelector('.auth-card-shell.is-shake'));
    assert.equal(await shell.evaluate(el => getComputedStyle(el).opacity),'1');
    assert.equal(await shell.evaluate(el => el.getAnimations().some(a=>a.animationName === 'card-rise')),false);
    await page.route('**/api/v1/auth/login', route => route.fulfill({json:{code:0,data:{
        token:'fixture-admin',username:'admin',level:'admin',password_changed:false,expires_in:3600
    }}}));
    await page.locator('#password').fill('fixture');
    await page.locator('#login-submit').click();
    await page.locator('#password-change-modal').waitFor();
    assert(await page.locator('#login-modal').isHidden());
    await page.waitForFunction(() => document.getElementById('dot-canvas').width === 0);
});

for (const action of ['security 401','logout']) {
    test(action + ' cancels the old confirmation before the first login Enter', async t => {
        const {page,requests} = await open(t);
        await page.goto(fixture.origin+'/?state=populated&role=root&lang=en-US#/');
        await page.waitForFunction(() => router.startupStarted);
        await page.route('**/api/v1/security/https', r => r.fulfill({status:401,json:{error:'Unauthorized'}}));
        await page.evaluate(async action => {
            window.answer = 'pending';
            confirmSheet({title:'Confirm'}).then(value => window.answer = value);
            if (action === 'logout') await logout();
            else await secRequest('security/https').catch(error => {
                if (error.httpStatus !== 401) throw error;
            });
        }, action);
        await expectLock(page,action === 'security 401');
        assert.equal(await page.evaluate(() => window.answer),false);
        assert.equal(await page.locator('.confirm-sheet').count(),0);
        await page.locator('#password').fill('fixture');
        await page.keyboard.press('Enter');
        await page.locator('#app').waitFor();
        assert.equal(requests.filter(path => path === 'auth/login').length,1);
    });
}

test('checking shows the brand at 300ms and the connection message at 3s without starting the app', async t => {
    const {page,requests} = await open(t);
    await page.emulateMedia({reducedMotion:'no-preference'});
    const pending = Promise.withResolvers();
    await page.route('**/api/v1/auth/status',async route => {
        await pending.promise;
        await route.continue();
    });
    try {
        await page.goto(fixture.origin+'/?state=populated&role=root&lang=en-US#/');
        await page.waitForFunction(() => window.ws && i18n.isReady());
        // Seek the actual CSS animations so slow test machines see the same phases.
        const phases = await page.locator('#auth-check').evaluate(check => {
            const animations = check.getAnimations({subtree:true});
            for (const a of animations) a.pause();
            return [250,600,2900,3300].map(time => {
                for (const a of animations) a.currentTime = time;
                return ['.auth-crest-row','span'].map(selector =>
                    getComputedStyle(check.querySelector(selector)).visibility === 'visible');
            });
        });
        assert.deepEqual(phases,[[false,false],[true,false],[true,false],[true,true]]);
        assert.equal(await page.locator('#auth-check span').innerText(),'Connecting to the device…');
        assert.deepEqual(requests,['auth/status']);
        assert(await page.evaluate(() => !ws.ws && !router.startupStarted));
    } finally { pending.resolve(); }
    await page.locator('#app').waitFor();
    assert(await page.locator('#auth-check').isHidden());
});

test('locking clears power warnings once and repeated prompts keep the language menu open', async t => {
    const {page} = await open(t);
    await page.goto(fixture.origin+'/?state=populated&role=root&lang=en-US#/');
    await page.waitForFunction(() => router.startupStarted);
    await page.evaluate(() => handlePowerEvent({state:'LOW_VOLTAGE',voltage:12.3,countdown:60}));
    assert(await page.locator('[data-slot=toast-region] .device-notice.show[data-power]').isVisible());
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('authExpired')));
    await expectLock(page,true);
    assert.equal(await page.locator('[data-slot=toast-region] .device-notice.show[data-power]').count(),0);
    await page.locator('.auth-tools .lang-btn').click();
    const notices = await page.evaluate(() => {
        const owner = router.navigation, focused = document.activeElement;
        return [undefined,{expired:false},{expired:true}].map(options => {
            showLoginModal(options);
            return [document.getElementById('auth-notice-wrap').classList.contains('show'),
                router.navigation === owner, document.activeElement === focused];
        });
    });
    assert.deepEqual(notices,[[true,true,true],[false,true,true],[true,true,true]]);
    await page.locator('#lang-menu').getByRole('menuitemradio',{name:'中文'}).click();
    await page.waitForFunction(() => getLanguage() === 'zh-CN');
    assert.equal(await page.locator('[data-slot=toast-region] .device-notice.show[data-power]').count(),0);
});

test('canvas is released without another frame and a new login cancels the previous fade', async t => {
    const {page} = await open(t);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(fixture.origin+'/?state=populated&role=guest&lang=en-US#/');
    await expectLock(page,false);
    const sizes = await page.evaluate(() => {
        const canvas = document.getElementById('dot-canvas');
        const size = () => [canvas.width,canvas.height];
        const before = size();
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        closeLoginModal(true);
        const background = size();
        delete document.hidden;
        showLoginModal();
        closeLoginModal();
        const immediate = size();
        showLoginModal();
        closeLoginModal(true);
        const fading = size();
        showLoginModal();
        return {before,background,immediate,fading};
    });
    assert.deepEqual(sizes.background,[0,0]);
    assert.deepEqual(sizes.immediate,[0,0]);
    assert.deepEqual(sizes.fading,sizes.before);
    await page.waitForTimeout(550);
    assert.deepEqual(await page.locator('#dot-canvas').evaluate(el => [el.width,el.height]),sizes.before);
});

for (const width of [320,390]) test('glass login stays within the touch viewport at '+width, async t=>{
    const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
    t.after(()=>page.close());
    await page.goto(fixture.origin+'/?state=populated&role=guest&lang=zh-CN#/');
    await expectLock(page,false);
    await page.waitForTimeout(5500);
    const measure=()=>page.evaluate(()=>{
        scrollTo({left:40,behavior:'instant'});
        return [innerWidth,document.documentElement.scrollWidth,scrollX];
    });
    assert.deepEqual(await measure(),[width,width,0]);
    await page.locator('#password').fill('fixture');
    assert.deepEqual(await measure(),[width,width,0]);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'password');
    assert(await page.locator('#login-submit').isVisible());
});
