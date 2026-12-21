// Run directly with node, or pass a page on the local macOS fixture to the probe.
const assert = require('node:assert/strict');
const {startFixture, pageUrl} = require('../macos27-r2/lib.cjs');

async function criticalShell(page) {
    const origin = new URL(page.url()).origin;
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    const results = [];
    const login = ['#login-modal','.auth-tools','.auth-stage','.auth-crest',
        '#login-form','#username','#password','#toggle-pw','#login-submit','.auth-foot'];
    const workspace = ['.header','.brand','.nav','.nav-link','.user-menu','#lang-switch button',
        '#login-btn','.main','#page-content','#app-footer','.loading'];
    for (const width of [320,390,768,1024,1440]) for (const state of ['locked','checking','authenticated']) {
        const context = await page.context().browser().newContext({viewport:{width,height:900}, reducedMotion:'reduce'});
        const probe = await context.newPage();
        probe.setDefaultTimeout(6000);
        const css = Promise.withResolvers(), session = Promise.withResolvers();
        const errors = [];
        probe.on('pageerror', e => errors.push(e.message));
        await probe.route('**/css/style.css*', async route => { await css.promise; await route.continue(); });
        if (state === 'authenticated') {
            await probe.route('**/api/v1/auth/status', async route => { await session.promise; await route.continue(); });
        } else {
            // Prove that the head alone selects the correct shell before deferred JS.
            await probe.route('**/js/**', route => new URL(route.request().url()).pathname.startsWith('/js/lang/')
                ? route.continue() : route.abort());
        }
        try {
            await probe.goto(pageUrl(origin,'/',{role:state === 'locked' ? 'guest' : 'root'}),{waitUntil:'domcontentloaded'});
            await probe.evaluate(() => window.languageReady);
            if (state === 'authenticated') {
                // Preserve the initial loading markup. Authentication itself runs unmodified.
                await probe.evaluate(() => router.register('/', () => {}));
                session.resolve();
                await probe.waitForFunction(() => router.startupStarted);
            }
            const read = async () => {
                await probe.evaluate(() => document.fonts.ready);
                assert.equal(await probe.evaluate(() => document.documentElement.dataset.auth),state);
                assert.equal(await probe.locator('#language-status').isVisible(),false);
                assert.equal(await probe.locator('#login-modal').isVisible(),state === 'locked');
                assert.equal(await probe.locator('#app').isVisible(),state === 'authenticated');
                if (state === 'locked') {
                    const offset = await probe.evaluate(() => {
                        const mark = document.querySelector('.auth-crest .mark');
                        const word = document.querySelector('.auth-crest .wm');
                        const form = document.getElementById('login-form').getBoundingClientRect();
                        const left = mark.getBBox().x * mark.getScreenCTM().a + mark.getScreenCTM().e;
                        const right = (word.getBBox().x + word.getBBox().width) * word.getScreenCTM().a + word.getScreenCTM().e;
                        return (left + right - form.left - form.right) / 2;
                    });
                    assert(Math.abs(offset) < .5,'Uncentered brand at ' + width + 'px: ' + offset);
                }
                const selectors = state === 'locked' ? login : state === 'authenticated' ? workspace : ['body::before'];
                return probe.evaluate(list => Object.fromEntries(list.map(selector => {
                    if (selector === 'body::before') {
                        const style = getComputedStyle(document.body,'::before');
                        return [selector, {background:style.backgroundImage, color:style.backgroundColor}];
                    }
                    const e = document.querySelector(selector), r = e.getBoundingClientRect(), c = getComputedStyle(e);
                    return [selector,{x:r.x,y:r.y,width:r.width,height:r.height,fontSize:c.fontSize,
                        lineHeight:c.lineHeight,padding:c.padding,background:c.backgroundColor,color:c.color}];
                })), selectors);
            };
            const before = await read();
            for (const [name, box] of Object.entries(before)) {
                if (state === 'checking') assert.match(box.background,/gradient/);
                else assert(box.width > 0 && box.height > 0, name + ' must be visible at ' + width);
            }
            const prefix = 'output/playwright/login/critical-' + state + '-' + width;
            await probe.screenshot({path:prefix+'-before.png'});
            css.resolve();
            await probe.waitForFunction(() => [...document.styleSheets].some(s => s.href?.includes('/css/style.css')));
            const after = await read();
            await probe.screenshot({path:prefix+'-after.png'});
            for (const name of Object.keys(before)) {
                assert.deepEqual(after[name],before[name],state + ' ' + width + 'px ' + name);
            }
            assert.deepEqual(errors,[]);
            results.push({width,state,before,after});
        } finally {
            css.resolve();
            session.resolve();
            await context.close();
        }
    }
    return results;
}

module.exports = criticalShell;
if (require.main === module) (async () => {
    const {chromium} = require('../prompts/node_modules/playwright');
    const fixture = await startFixture(process.env.PROJECT_WEB_ROOT || 'components/ts_webui/web');
    let browser;
    try {
        browser = await chromium.launch({channel:'chrome'});
        const page = await browser.newPage();
        await page.goto(pageUrl(fixture.origin,'/',{role:'guest'}));
        const results = await criticalShell(page);
        console.log('PASS',results.length,'critical CSS comparisons across locked, checking and authenticated');
    } finally {
        await browser?.close();
        await fixture.stop();
    }
})().catch(error => {console.error(error); process.exitCode = 1;});
