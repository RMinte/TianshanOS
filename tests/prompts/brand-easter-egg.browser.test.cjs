const { test } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');
kit.install();

test('top-left brand Easter egg: lazy hydration, Emoji2Pixel single click, anti-interruption, and 5-click 42°02′N · 7439m ice-blue inscription', async () => {
    await kit.withPage('zh-CN', call => call.endpoint === 'auth/status' ? { code: 0, data: { valid: true, username: 'root', level: 'root' } } : { code: 0, data: {} }, async ({ page }) => {
        page.setDefaultTimeout(5000);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => {
            localStorage.setItem('ts_token', 'fixture-token');
            localStorage.setItem('ts_username', 'root');
            localStorage.setItem('ts_level', 'root');
            localStorage.setItem('ts_expires', String(Date.now() + 3600000));
            closeLoginModal(true);
            location.hash = '#/network';
        });
        await page.waitForFunction(() => document.documentElement.dataset.auth === 'authenticated' && getComputedStyle(document.querySelector('.header > .brand')).getPropertyValue('--brand-ice').trim() !== '');

        // 1. Cold start keeps .brand free of extra DOM nodes
        const idle = await page.evaluate(() => ({
            hash: location.hash,
            px: document.querySelectorAll('.header > .brand .brand-px').length,
            alt: document.querySelectorAll('.header > .brand .brand-alt').length
        }));
        assert.equal(idle.hash, '#/network');
        assert.equal(idle.px, 0);
        assert.equal(idle.alt, 0);

        // 2. Hover lazily hydrates the micro-grid, 12x9 LED matrix, snowfall and 42°02′N · 7439m while keeping the default cursor
        await page.hover('.header > .brand');
        await page.waitForFunction(() => document.querySelector('.header > .brand.is-fx-ready'));
        const hov = await page.evaluate(() => {
            const b = document.querySelector('.header > .brand');
            const alt = b.querySelector('.brand-alt');
            return {
                cursor: getComputedStyle(b).cursor,
                bgPath: b.querySelectorAll('path.brand-bg-dots').length,
                px: b.querySelectorAll('.brand-px').length,
                snowPx: b.querySelectorAll('.brand-px.is-snow').length,
                flakes: b.querySelectorAll('.brand-flake').length,
                reticle: b.querySelectorAll('.survey-reticle, .survey-summit-lock').length,
                altText: alt ? alt.textContent : null,
                altOpacity: Number(getComputedStyle(alt).opacity)
            };
        });
        assert.equal(hov.cursor, 'default');
        assert.equal(hov.bgPath, 1);
        assert.equal(hov.px, 42);
        assert.equal(hov.snowPx, 9);
        assert.equal(hov.flakes, 5);
        assert.equal(hov.reticle, 0);
        assert.equal(hov.altText, '42°02′N · 7439m');
        assert.equal(hov.altOpacity, 0);

        // 3. Single click + 3 rapid clicks: pure Emoji2Pixel, zero route jump, no hard interruption
        await page.click('.header > .brand');
        await page.waitForTimeout(40);
        await page.click('.header > .brand');
        await page.waitForTimeout(30);
        await page.click('.header > .brand');
        const midThree = await page.evaluate(() => {
            const b = document.querySelector('.header > .brand');
            return {
                hash: location.hash,
                playing: b.classList.contains('is-playing'),
                pixelized: b.classList.contains('is-pixelized'),
                overdrive: b.classList.contains('is-overdrive'),
                tapped: b.classList.contains('is-tapped')
            };
        });
        assert.equal(midThree.hash, '#/network');
        assert.equal(midThree.playing, true);
        assert.equal(midThree.pixelized, true);
        assert.equal(midThree.overdrive, false);
        assert.equal(midThree.tapped, true);

        // 4. 4th & 5th clicks mid-flight seamlessly upgrade to 5-click Easter egg with matching light ice-blue (#0072ce)
        await page.click('.header > .brand');
        await page.click('.header > .brand');
        await page.waitForTimeout(320);
        const light5 = await page.evaluate(() => {
            const b = document.querySelector('.header > .brand');
            const alt = b.querySelector('.brand-alt');
            const snow = b.querySelector('.brand-px.is-snow');
            return {
                hash: location.hash,
                overdrive: b.classList.contains('is-overdrive'),
                pixelized: b.classList.contains('is-pixelized'),
                altColor: getComputedStyle(alt).color,
                snowFill: getComputedStyle(snow).fill,
                altOpacity: Number(getComputedStyle(alt).opacity)
            };
        });
        assert.equal(light5.hash, '#/network');
        assert.equal(light5.overdrive, true);
        assert.equal(light5.pixelized, true);
        assert.equal(light5.altColor, 'rgb(0, 114, 206)');
        assert.equal(light5.snowFill, 'rgb(0, 114, 206)');
        assert(light5.altOpacity > 0.85);

        await page.waitForFunction(() => !document.querySelector('.header > .brand').classList.contains('is-playing'));

        // 5. Dark mode 5 rapid clicks match dark snow-cap pixel blue (#b8f2ff)
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
        for (let i = 0; i < 5; i++) {
            await page.click('.header > .brand');
            await page.waitForTimeout(20);
        }
        await page.waitForTimeout(320);
        const dark5 = await page.evaluate(() => {
            const b = document.querySelector('.header > .brand');
            const alt = b.querySelector('.brand-alt');
            const snow = b.querySelector('.brand-px.is-snow');
            return {
                overdrive: b.classList.contains('is-overdrive'),
                altColor: getComputedStyle(alt).color,
                snowFill: getComputedStyle(snow).fill
            };
        });
        assert.equal(dark5.overdrive, true);
        assert.equal(dark5.altColor, 'rgb(184, 242, 255)');
        assert.equal(dark5.snowFill, 'rgb(184, 242, 255)');

        // 6. Reduced-motion mode keeps 42°02′N · 7439m statically visible during overdrive despite global .01ms animation override
        await page.waitForFunction(() => !document.querySelector('.header > .brand').classList.contains('is-playing'));
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(await page.evaluate(() => Number(getComputedStyle(document.querySelector('.header > .brand .brand-alt')).opacity)), 0);
        for (let i = 0; i < 5; i++) {
            await page.click('.header > .brand');
            await page.waitForTimeout(20);
        }
        await page.waitForTimeout(150);
        const reduced5 = await page.evaluate(() => {
            const alt = document.querySelector('.header > .brand .brand-alt');
            const cs = getComputedStyle(alt);
            return { opacity: Number(cs.opacity), animationName: cs.animationName };
        });
        assert.equal(reduced5.opacity, 1);
        assert.equal(reduced5.animationName, 'none');
        await page.waitForFunction(() => !document.querySelector('.header > .brand').classList.contains('is-playing') && Number(getComputedStyle(document.querySelector('.header > .brand .brand-alt')).opacity) === 0);
    });
});

test('narrow mobile and tablet viewports: touch target expansion, non-sticky touch hover, and zero header collision', async () => {
    const overlap = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const d = await kit.open('en-US', call => call.endpoint === 'auth/status'
        ? { code: 0, data: { valid: true, username: 'root', level: 'root' } }
        : { code: 0, data: {} }, { viewport: { width: 360, height: 780 }, hasTouch: true });
    try {
        const { page } = d;
        page.setDefaultTimeout(5000);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => {
            localStorage.setItem('ts_token', 'fixture-token');
            localStorage.setItem('ts_username', 'root');
            localStorage.setItem('ts_level', 'root');
            localStorage.setItem('ts_expires', String(Date.now() + 3600000));
            closeLoginModal(true);
        });
        await page.waitForFunction(() => document.documentElement.dataset.auth === 'authenticated' && getComputedStyle(document.querySelector('.header > .brand')).getPropertyValue('--brand-ice').trim() !== '');

        // Cold first tap without prior hover must still stagger column 0 ahead of column 11
        await page.tap('.header > .brand');
        await page.waitForTimeout(45);
        const coldStagger = await page.evaluate(() => {
            const col0 = document.querySelector('.header > .brand .brand-px[style*="--col: 0"]');
            const col11 = document.querySelector('.header > .brand .brand-px[style*="--col: 11"]');
            return { op0: Number(getComputedStyle(col0).opacity), op11: Number(getComputedStyle(col11).opacity) };
        });
        assert(coldStagger.op0 > 0, `Expected cold tap col 0 opacity > 0, got ${coldStagger.op0}`);
        assert.equal(coldStagger.op11, 0);
        await page.waitForFunction(() => !document.querySelector('.header > .brand').classList.contains('is-playing'));

        for (const [mode, wsClass, wsText] of [['connected', 'state connected', 'Connected'], ['disconnected', 'state', 'Disconnected']]) {
            await page.evaluate(({ wsClass, wsText }) => {
                const ws = document.getElementById('ws-status');
                ws.className = wsClass;
                ws.textContent = wsText;
            }, { wsClass, wsText });
            for (let i = 0; i < 5; i++) {
                await page.tap('.header > .brand');
                await page.waitForTimeout(20);
            }
            await page.waitForTimeout(300);
            const boxes = await page.evaluate(() => {
                const rect = s => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
                return {
                    alt: rect('.header > .brand .brand-alt'),
                    um: rect('.header > .user-menu'),
                    main: rect('.main')
                };
            });
            assert(!overlap(boxes.alt, boxes.um), `Mobile ${mode} alt overlapped user-menu: ${JSON.stringify(boxes)}`);
            assert(!overlap(boxes.alt, boxes.main), `Mobile ${mode} alt overlapped main content: ${JSON.stringify(boxes)}`);
            await page.waitForFunction(() => !document.querySelector('.header > .brand').classList.contains('is-playing'));
            // After tap finishes on a touch screen, background dot matrix must not remain stuck via synthetic :hover
            const bgOpacity = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.header > .brand .brand-bg-dots')).opacity));
            assert.equal(bgOpacity, 0);
        }
        assert.deepEqual(d.errors, []);
    } finally {
        await d.close();
    }
});

