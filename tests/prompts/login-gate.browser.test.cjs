const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {startFixture} = require('../macos27-r2/lib.cjs');
const {root} = require('./harness.cjs');
let browser, fixture;

before(async () => {
    fixture = await startFixture(root);
    browser = await chromium.launch({channel:'chrome'});
});
after(async () => { await browser?.close(); await fixture?.stop(); });

async function open(t, width=1280) {
    const page = await browser.newPage({locale:'en-US', viewport:{width,height:840}, reducedMotion:'reduce'});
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
        const url = fixture.origin + '/?state=populated&observe&role=' + (reason === 'guest'?'guest':'root')
            + '#/security?' + (reauth ? 'reauth=1&' : '') + 'resume=custom';
        try {
            await page.goto(url);
            if (remote) {
                await page.waitForFunction(() => window.ws && window.__macos27Observation.requests.length);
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
        assert.equal(await page.evaluate(() => window.__macos27Observation.sockets.created),0);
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
    const {page,requests} = await open(t,390);
    await page.goto(fixture.origin+'/?state=populated&role=guest&lang=en-US#/network');
    await expectLock(page,false);
    assert.equal(await page.locator('#login-form button').count(),2);
    assert.equal(await page.locator('#login-modal .auth-meta,#auth-version,#login-submit svg').count(),0);
    assert.equal(await page.evaluate(() => document.activeElement.id),'password');
    await page.locator('#toggle-pw').click();
    assert.equal(await page.locator('#password').getAttribute('type'),'text');
    assert.equal(await page.locator('#toggle-pw').getAttribute('aria-pressed'),'true');
    const language = page.locator('.auth-tools .lang-btn');
    await language.click();
    const menu = page.locator('#lang-menu');
    assert(await menu.isVisible());
    const m = await menu.boundingBox(), b = await language.boundingBox();
    assert(Math.abs(m.x+m.width-b.x-b.width) <= 1);
    await page.locator('#lang-menu button').first().click();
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
        window.addEventListener('authChanged', () => {
            const started = performance.now();
            new MutationObserver((_,observer) => {
                if (!document.getElementById('login-modal').classList.contains('hidden')) return;
                window.unlockTime = performance.now() - started;
                observer.disconnect();
            }).observe(document.getElementById('login-modal'),{attributes:true});
        },{once:true});
    });
    await page.locator('#password').fill('fixture');
    await page.locator('#password').press('Enter');
    await page.locator('.page-network').waitFor();
    assert((await page.evaluate(() => window.unlockTime)) <= 150);
    assert.equal(requests.filter(path => path === 'ota/version').length,1);
    assert(await page.locator('.nav-link[href="#/terminal"]').isHidden());
    assert.equal(await page.locator('#password').getAttribute('type'),'password');
    assert.equal(await page.locator('#password').inputValue(),'');
    await page.evaluate(() => {
        document.getElementById('memory-detail-modal').classList.remove('hidden');
        ws.ws.emit({type:'auth_error',reason:'session_expired'});
    });
    await expectLock(page,true);
    assert.equal(new URL(page.url()).hash,'#/network');
    await page.locator('#username').fill('root');
    await page.locator('#password').fill('fixture');
    await page.locator('#login-submit').click();
    await page.locator('.page-network').waitFor();
    assert(await page.locator('.nav-link[href="#/terminal"]').isVisible());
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
