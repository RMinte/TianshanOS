const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { root } = require('./harness.cjs');

let server, browser, base;

before(async () => {
    server = http.createServer((req, res) => {
        const rel = decodeURIComponent(new URL(req.url, 'http://local').pathname);
        const file = path.resolve(root, '.' + (rel === '/' ? '/index.html' : rel));
        if (!file.startsWith(root + '/')) { res.writeHead(403).end(); return; }
        fs.readFile(file, (e, data) => {
            if (e) { res.writeHead(404).end(); return; }
            const ext = path.extname(file);
            res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css' })[ext] || 'application/octet-stream');
            res.end(data);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ channel: 'chrome', headless: true });
});

after(async () => {
    await browser?.close();
    await new Promise(resolve => server?.close(resolve));
});

async function openPage(language = 'zh-CN', viewport = { width: 1280, height: 900 }, extra = {}) {
    const context = await browser.newContext({ locale: language, viewport, ...extra });
    await context.addInitScript(({ language }) => {
        localStorage.setItem('ts_language', language);
        localStorage.setItem('ts_token', 'fixture-admin');
        localStorage.setItem('ts_username', 'root');
        localStorage.setItem('ts_level', 'root');
        localStorage.setItem('ts_expires', String(Date.now() + 3600000));
        class Socket {
            constructor() { this.readyState = 1; }
            send() {}
            close() {}
        }
        window.WebSocket = Socket;
    }, { language });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin === base && u.pathname.startsWith('/api/')) {
            if (u.pathname.endsWith('/auth/status')) {
                await route.fulfill({ json: { code: 0, data: { valid: true, username: 'root', level: 'root' } } });
                return;
            }
            await route.fulfill({ json: { code: 0, data: {} } });
            return;
        }
        if (u.origin !== base) { await route.abort(); return; }
        await route.continue();
    });
    await page.goto(base);
    await page.waitForFunction(() => window.i18n && i18n.isReady());
    return { page, context, errors };
}

test('Entering or reloading Files opens the image gallery; refreshing a chosen directory stays there', async () => {
    const { page, context, errors } = await openPage();
    try {
        const paths = [];
        await page.route('**/api/v1/storage/status', route => route.fulfill({ json: { code: 0, data: { sd: { mounted: true } } } }));
        await page.route('**/api/v1/storage/list', route => {
            const path = route.request().postDataJSON().path;
            paths.push(path);
            const entries = [{ name: 'sample.png', type: 'file', size: 200000 }];
            return route.fulfill({ json: { code: 0, data: { path, entries } } });
        });
        const checkGallery = async () => {
            await page.locator('#file-list [data-name="sample.png"]').waitFor();
            assert.deepEqual(paths.splice(0), ['/sdcard/images']);
            assert.equal(await page.locator('.files-nav-item.on').innerText(), '灯板图片');
            assert.equal(await page.locator('.files-grid .img-tile').count(), 1);
            assert.equal(await page.locator('#files-spiffs-fold').evaluate(fold => fold.open), false);
        };
        await page.locator('.nav-link[href="#/files"]').click();
        await checkGallery();
        await page.locator('.files-nav-item').filter({ hasText: 'SD 卡根目录' }).click();
        await page.locator('#file-list .file-row').waitFor();
        await page.locator('#files-head-acts #files-refresh').click();
        await page.locator('#file-list .file-row').waitFor();
        assert.deepEqual(paths.splice(0), ['/sdcard', '/sdcard']);
        await page.reload();
        await checkGallery();
        await page.locator('.files-nav-item').filter({ hasText: 'SD 卡根目录' }).click();
        await page.locator('#file-list .file-row').waitFor();
        assert.deepEqual(paths.splice(0), ['/sdcard']);
        await page.locator('.nav-link[href="#/"]').click();
        await page.locator('.page-files').waitFor({ state: 'detached' });
        await page.locator('.nav-link[href="#/files"]').click();
        await checkGallery();
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F1: slow directory switch removes old rows, blocks stale view switch, prunes type-swapped and empty refresh selection', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            let releaseImages;
            let enteredImages;
            const waitImages = new Promise(res => { enteredImages = res; });
            const deleted = [];
            let rootEntries = [{ name: 'prior.txt', type: 'file', size: 10 }, { name: 'swap', type: 'file', size: 5 }];
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/images') {
                    enteredImages();
                    return new Promise(res => { releaseImages = res; });
                }
                return { code: 0, data: { entries: structuredClone(rootEntries) } };
            };
            api.storageDelete = async path => { deleted.push(path); return { code: 0, data: {} }; };
            confirmAction = async () => true;

            currentFilePath = '/sdcard';
            await loadFilesPage();
            // Select prior.txt & swap, then refresh same dir where 'swap' became a directory
            document.querySelector('.file-checkbox[data-path="/sdcard/prior.txt"]').click();
            document.querySelector('.file-checkbox[data-path="/sdcard/swap"]').click();
            rootEntries = [{ name: 'prior.txt', type: 'file', size: 10 }, { name: 'swap', type: 'dir' }];
            await refreshFilesPage();
            const keptAfterTypeSwap = [...selectedFiles];

            // Navigate to /sdcard/images while list is held pending
            const nav = loadDirectory('/sdcard/images');
            await waitImages;
            const oldRowsDuringLoad = document.querySelectorAll('#file-list .file-row').length;
            const selDuringLoad = selectedFiles.size;
            setFilesViewMode('list');
            const fabricatedRow = document.querySelector('[data-path="/sdcard/images/prior.txt"]');
            releaseImages({ code: 0, data: { entries: [{ name: 'new.png', type: 'file', size: 120 }] } });
            await nav;
            const selAfterImages = selectedFiles.size;
            await batchDelete();

            // Refresh to empty clears selection
            document.querySelector('.file-checkbox[data-path="/sdcard/images/new.png"]').click();
            const beforeEmpty = selectedFiles.size;
            api.storageList = async () => ({ code: 0, data: { entries: [] } });
            await refreshFilesPage();
            const afterEmpty = selectedFiles.size;
            const toolbarHiddenAfterEmpty = document.getElementById('batch-toolbar').classList.contains('hidden');

            return { keptAfterTypeSwap, oldRowsDuringLoad, selDuringLoad, fabricated: !!fabricatedRow, selAfterImages, deleted, beforeEmpty, afterEmpty, toolbarHiddenAfterEmpty };
        });

        assert.deepEqual(r.keptAfterTypeSwap, ['/sdcard/prior.txt']);
        assert.equal(r.oldRowsDuringLoad, 0);
        assert.equal(r.selDuringLoad, 0);
        assert.equal(r.fabricated, false);
        assert.equal(r.selAfterImages, 0);
        assert.deepEqual(r.deleted, []);
        assert.equal(r.beforeEmpty, 1);
        assert.equal(r.afterEmpty, 0);
        assert.equal(r.toolbarHiddenAfterEmpty, true);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F1/F2: protected paths never reach storageDelete while normal paths do', async () => {
    const { page, context, errors } = await openPage('en-US');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const deleted = [];
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({
                code: 0,
                data: {
                    entries: [
                        { name: 'config', type: 'dir' },
                        { name: 'ok.txt', type: 'file', size: 3 }
                    ]
                }
            });
            api.storageDelete = async path => { deleted.push(path); return { code: 0, data: {} }; };
            confirmAction = async () => true;

            currentFilePath = '/sdcard';
            await loadFilesPage();
            selectedFiles.clear();
            selectedFiles.add('/sdcard');
            selectedFiles.add('/sdcard/config');
            selectedFiles.add('/sdcard/config/automation');
            selectedFiles.add('/sdcard/ok.txt');
            await batchDelete();

            // Pure protected set sends zero requests
            const afterMixed = [...deleted];
            selectedFiles.clear();
            selectedFiles.add('/sdcard');
            selectedFiles.add('/sdcard/config');
            selectedFiles.add('/sdcard/config/automation/state.json');
            await batchDelete();

            return { afterMixed, finalDeleted: deleted };
        });
        assert.deepEqual(r.afterMixed, ['/sdcard/ok.txt']);
        assert.deepEqual(r.finalDeleted, ['/sdcard/ok.txt']);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F3: A->B->A keeps new selection, clearAuth aborts confirm & clears private DOM & keeps listener alive', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            let releaseDel;
            let enteredDel;
            const waitDel = new Promise(res => { enteredDel = res; });
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/logs') return { code: 0, data: { entries: [{ name: 'sys.log', type: 'file', size: 10 }] } };
                if (path === '/sdcard/config') return { code: 0, data: { entries: [{ name: 'net.json', type: 'file', size: 10 }] } };
                return { code: 0, data: { entries: [{ name: 'A.txt', type: 'file', size: 1 }, { name: 'C.txt', type: 'file', size: 1 }] } };
            };
            api.storageDelete = async () => { enteredDel(); return new Promise(res => { releaseDel = res; }); };
            confirmAction = async () => true;

            currentFilePath = '/sdcard';
            await loadFilesPage();
            document.querySelector('.file-checkbox[data-path="/sdcard/A.txt"]').click();
            const pendingBatch = batchDelete();
            await waitDel;

            // Navigate A -> B -> A and select C
            await loadDirectory('/sdcard/logs');
            await loadDirectory('/sdcard');
            document.querySelector('.file-checkbox[data-path="/sdcard/C.txt"]').click();
            releaseDel({ code: 0, data: {} });
            await pendingBatch;
            const selAfterABA = [...selectedFiles];

            // Open real confirm on /sdcard/config then clearAuth() -> confirm aborts & private DOM cleared
            await loadDirectory('/sdcard/config');
            confirmAction = window.__origConfirm || confirmAction;
            let abortedObserved = false;
            const realConfirm = confirmAction;
            confirmAction = (msg, opts) => new Promise(resolve => {
                if (opts && opts.signal) {
                    opts.signal.addEventListener('abort', () => { abortedObserved = true; resolve(false); }, { once: true });
                }
            });
            const pendingDelete = deleteFile('/sdcard/config/net.json');
            api.clearAuth();
            const confirmResult = await pendingDelete;
            const listAfterClearAuth = document.getElementById('file-list').textContent.trim();

            // Re-login and trigger second authChanged to prove listener did NOT self-unbind
            api.token = 'second'; api.level = 'admin';
            await loadDirectory('/sdcard/config');
            const hasNetBeforeSecondClear = document.getElementById('file-list').textContent.includes('net.json');
            api.clearAuth();
            const listAfterSecondClear = document.getElementById('file-list').textContent.trim();
            confirmAction = realConfirm;

            return { selAfterABA, abortedObserved, listAfterClearAuth, hasNetBeforeSecondClear, listAfterSecondClear };
        });

        assert.deepEqual(r.selAfterABA, ['/sdcard/C.txt']);
        assert.equal(r.abortedObserved, true);
        assert.equal(r.listAfterClearAuth, '');
        assert.equal(r.hasNetBeforeSecondClear, true);
        assert.equal(r.listAfterSecondClear, '');
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F4: mount/unmount consistency and stale status cannot override unmount', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            let releaseStaleStatus;
            let enteredStale;
            const waitStale = new Promise(res => { enteredStale = res; });
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [{ name: 'a.txt', type: 'file', size: 1 }] } });
            api.storageUnmount = async () => ({ code: 0, data: { status: 'unmounted' } });
            confirmAction = async () => true;

            await loadFilesPage();
            // Start a slow status check returning mounted=true, then unmount before it resolves
            api.storageStatus = () => { enteredStale(); return new Promise(res => { releaseStaleStatus = res; }); };
            const staleStatus = loadStorageStatus();
            await waitStale;
            await unmountSdCard();
            releaseStaleStatus({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            await staleStatus;

            const mountedAfterStale = sdMountState.mounted;
            const hasRowAfterUnmount = document.querySelectorAll('#file-list .file-row').length;
            const dotOk = document.getElementById('files-sd-dot').classList.contains('ok');
            const writeBtns = document.querySelectorAll('#files-head-acts .files-write-group button').length;
            return { mountedAfterStale, hasRowAfterUnmount, dotOk, writeBtns };
        });

        assert.equal(r.mountedAfterStale, false);
        assert.equal(r.hasRowAfterUnmount, 0);
        assert.equal(r.dotOk, false);
        assert.equal(r.writeBtns, 0);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F5: 320px English images header zero clipping, unique #select-all-cb, keyboard button for dirs', async () => {
    const { page, context, errors } = await openPage('en-US', { width: 320, height: 800 }, { hasTouch: true });
    try {
        await page.evaluate(async () => {
            closeLoginModal();
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/images') {
                    return { code: 0, data: { entries: [{ name: 'logo.png', type: 'file', size: 120 }, { name: 'sub', type: 'dir' }] } };
                }
                return { code: 0, data: { entries: [{ name: 'images', type: 'dir' }] } };
            };
            api.fileDownload = async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
            await loadFilesPage();
        });

        const geom = await page.evaluate(() => {
            const card = document.querySelector('.files-card').getBoundingClientRect();
            const btns = [...document.querySelectorAll('#files-head-acts button')].map(b => {
                const r = b.getBoundingClientRect();
                return { label: b.textContent.trim() || b.getAttribute('aria-label'), right: r.right, left: r.left, cardRight: card.right };
            });
            const selectAllCount = document.querySelectorAll('#select-all-cb').length;
            const dirBtn = document.querySelector('.file-row[data-type="dir"] button.file-name-btn');
            return { cardRight: card.right, btns, selectAllCount, hasDirButton: !!dirBtn };
        });

        assert.equal(geom.selectAllCount, 1);
        assert.equal(geom.hasDirButton, true);
        for (const b of geom.btns) {
            assert(b.right <= geom.cardRight + 0.5, `Button "${b.label}" clipped: ${b.right} > ${geom.cardRight}`);
        }
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F6 & upload lock: thumb queue resumes after failed upload, broken image retries, upload button prevents double submit', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const downloads = [];
            let releaseFirstThumb;
            let enteredFirstThumb;
            const waitFirstThumb = new Promise(res => { enteredFirstThumb = res; });
            let failOnce = true;

            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({
                code: 0,
                data: {
                    entries: [
                        { name: 'a.png', type: 'file', size: 100 },
                        { name: 'b.png', type: 'file', size: 100 },
                        { name: 'c.png', type: 'file', size: 100 }
                    ]
                }
            });
            api.fileDownload = async path => {
                downloads.push(path);
                if (path === '/sdcard/images/a.png' && downloads.length === 1) {
                    enteredFirstThumb();
                    return new Promise(res => { releaseFirstThumb = res; });
                }
                if (path === '/sdcard/images/b.png' && failOnce) {
                    failOnce = false;
                    throw new Error('network error');
                }
                return new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
            };

            let releaseUpload;
            let enteredUpload;
            const waitUpload = new Promise(res => { enteredUpload = res; });
            const uploadCalls = [];
            api.fileUpload = async path => {
                uploadCalls.push(path);
                enteredUpload();
                return new Promise((_, rej) => { releaseUpload = () => rej(new Error('upload failed')); });
            };

            await loadFilesPage();
            await waitFirstThumb;

            // Start upload via submitUploadDialog (double click must only send once)
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['x'], 'd.png')] } });
            const sub1 = submitUploadDialog();
            const sub2 = submitUploadDialog();
            await waitUpload;
            // Calling handleFileSelect while busy must NOT re-enable #upload-btn
            handleFileSelect({ target: { files: [new File(['y'], 'e.png')] } });
            const btnDisabledWhileBusy = document.getElementById('upload-btn').disabled;

            // Finish first thumb while upload is still paused, then fail upload -> queue must resume b.png & c.png
            releaseFirstThumb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
            await new Promise(res => setTimeout(res, 20));
            releaseUpload();
            await Promise.all([sub1, sub2]);

            // Wait for b.png & c.png to drain
            const deadline = Date.now() + 2000;
            while (downloads.length < 3 && Date.now() < deadline) {
                await new Promise(res => setTimeout(res, 20));
            }
            const retryBtn = document.querySelector('.img-tile[data-path="/sdcard/images/b.png"] .btn-retry-thumb');
            const hasRetryOnB = !!retryBtn;
            if (retryBtn) {
                retryBtn.click();
                const retryDeadline = Date.now() + 2000;
                while (downloads.length < 4 && Date.now() < retryDeadline) {
                    await new Promise(res => setTimeout(res, 20));
                }
            }
            return { uploadCalls, btnDisabledWhileBusy, downloads, hasRetryOnB };
        });

        assert.deepEqual(r.uploadCalls, ['/sdcard/images/d.png']);
        assert.equal(r.btnDisabledWhileBusy, true);
        assert.equal(r.downloads.length, 4);
        assert.equal(r.hasRetryOnB, true);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('F7: suggestion restore and reset on mixed file addition', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const uploads = [];
            api.fileUpload = async path => { uploads.push(path); return { status: 'uploaded' }; };
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [] } });
            currentFilePath = '/sdcard';
            await loadFilesPage();
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['img'], 'logo.png')] } });
            const hintBtn = document.querySelector('#upload-route-hint button');
            hintBtn.click();
            const afterAccept = document.getElementById('upload-dest-path').textContent;
            const restoreVisible = !document.getElementById('upload-dest-restore').classList.contains('hidden');
            // Append non-image file -> automatically resets back to /sdcard
            handleFileSelect({ target: { files: [new File(['txt'], 'notes.txt')] } });
            const afterMixed = document.getElementById('upload-dest-path').textContent;
            await submitUploadDialog();
            return { afterAccept, restoreVisible, afterMixed, uploads };
        });
        assert.equal(r.afterAccept, '/sdcard/images');
        assert.equal(r.restoreVisible, true);
        assert.equal(r.afterMixed, '/sdcard');
        assert.deepEqual(r.uploads, ['/sdcard/logo.png', '/sdcard/notes.txt']);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Layout: #file-list data-table tracks and action buttons align at 390px and 1440px', async () => {
    for (const lang of ['zh-CN', 'en-US']) {
        for (const width of [390, 1440]) {
            const { page, context, errors } = await openPage(lang, { width, height: 900 });
            try {
                await page.evaluate(async () => {
                    closeLoginModal();
                    api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
                    api.storageList = async () => ({
                        code: 0,
                        data: {
                            entries: [
                                { name: 'images', type: 'dir' },
                                { name: 'config.json', type: 'file', size: 1024 }
                            ]
                        }
                    });
                    currentFilePath = '/sdcard';
                    await loadFilesPage();
                });
                const stats = await page.locator('#file-list .data-table').evaluateAll(tables => tables.map(table => {
                    const rows = [...table.querySelectorAll('.tr')];
                    const controls = [...table.querySelectorAll('.act')].flatMap(cell => {
                        const a = cell.getBoundingClientRect();
                        return [...cell.querySelectorAll('button')].map(b => {
                            const r = b.getBoundingClientRect();
                            return r.left >= a.left - 0.1 && r.right <= a.right + 0.1;
                        });
                    });
                    return {
                        controls,
                        rows: rows.map(row => [...row.children].map(cell => ({ x: cell.getBoundingClientRect().x, w: cell.getBoundingClientRect().width })))
                    };
                }));
                assert(stats.length === 1, `${lang}@${width}: #file-list has data-table`);
                for (const table of stats) {
                    assert(table.controls.every(Boolean), `${lang}@${width}: action buttons fit their column`);
                    assert(table.rows.length >= 2, `${lang}@${width}: includes header and data rows`);
                    for (const row of table.rows.slice(1)) {
                        for (let i = 0; i < row.length; i++) {
                            assert(Math.abs(row[i].x - table.rows[0][i].x) < 0.1, `${lang}@${width}: column ${i} x`);
                            assert(Math.abs(row[i].w - table.rows[0][i].w) < 0.1, `${lang}@${width}: column ${i} w`);
                        }
                    }
                }
                assert.deepEqual(errors, []);
            } finally {
                await context.close();
            }
        }
    }
});

test('Review 5c41baa #1: frozen modal targets, focus trap blocks background Shift+Tab, and write entry boundaries', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        await page.evaluate(async () => {
            closeLoginModal();
            window.__uploads = [];
            window.__mkdirs = [];
            window.__deletes = [];
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/images') return { code: 2, error: 'Directory not found' };
                if (path === '/sdcard/logs') return { code: 0, data: { entries: [{ name: 'images', type: 'dir' }] } };
                return { code: 0, data: { entries: [{ name: 'config', type: 'dir' }, { name: 'logs', type: 'dir' }] } };
            };
            api.fileUpload = async p => { window.__uploads.push(p); return { status: 'uploaded' }; };
            api.storageMkdir = async p => { window.__mkdirs.push(p); return { code: 0, data: {} }; };
            api.storageDelete = async p => { window.__deletes.push(p); return { code: 0, data: {} }; };
            currentFilePath = '/sdcard';
            await loadFilesPage();
        });

        // 1) Open upload modal via real button, Shift+Tab repeatedly cannot activate background sidebar
        await page.locator('#files-head-acts .files-write-group button').first().click();
        await page.locator('#upload-modal:not(.hidden)').waitFor();
        // Traverse the actual two controls. Enter on Cancel correctly closes
        // the sheet, so exercise Enter on the file chooser after wrapping.
        await page.locator('#upload-area').focus();
        await page.keyboard.press('Shift+Tab');
        assert(await page.locator('#upload-modal .sf button:not(.primary)').evaluate(el => el === document.activeElement));
        await page.keyboard.press('Shift+Tab');
        assert(await page.locator('#upload-area').evaluate(el => el === document.activeElement));
        await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
        const focusTrap = await page.evaluate(() => ({
            appInert: document.getElementById('app').inert,
            insideModal: document.getElementById('upload-modal').contains(document.activeElement),
            curPath: currentFilePath
        }));
        assert.equal(focusTrap.appInert, true);
        assert.equal(focusTrap.insideModal, true);
        assert.equal(focusTrap.curPath, '/sdcard');

        // 2) Controlled background navigation while upload modal shows /sdcard must still write to /sdcard/review.txt
        await page.evaluate(async () => {
            handleFileSelect({ target: { files: [new File(['hello'], 'review.txt')] } });
            await loadDirectory('/sdcard/logs');
            await submitUploadDialog();
            closeUploadDialog();
        });
        assert.deepEqual(await page.evaluate(() => window.__uploads), ['/sdcard/review.txt']);

        // 3) Controlled navigation while newfolder modal is open at /sdcard still creates /sdcard/check
        await page.evaluate(async () => {
            await loadDirectory('/sdcard');
            showNewFolderDialog();
            document.getElementById('new-folder-name').value = 'check';
            await loadDirectory('/sdcard/logs');
            await createNewFolder();
            closeNewFolderDialog();
        });
        assert.deepEqual(await page.evaluate(() => window.__mkdirs), ['/sdcard/check']);

        // 4) Single delete in /sdcard/logs aborted if background directory changes during confirm; /sdcard/config blocked
        await page.evaluate(async () => {
            await loadDirectory('/sdcard/logs');
            const pending = deleteFile('/sdcard/logs/images');
            await loadDirectory('/sdcard');
            document.querySelector('.confirm-sheet button[data-r="1"]')?.click();
            await pending;
            // Config parent protected from single delete & rename
            await deleteFile('/sdcard/config');
            showRenameDialog('/sdcard/config', 'config');
        });
        assert.deepEqual(await page.evaluate(() => window.__deletes), []);
        assert.equal(await page.evaluate(() => document.getElementById('rename-modal').classList.contains('hidden')), true);

        // 5) Missing /sdcard/images allows upload; slow loading dir blocks showUploadDialog
        const entryCheck = await page.evaluate(async () => {
            await loadDirectory('/sdcard/images');
            const stateMissing = sdViewState.state;
            showUploadDialog();
            const openOnMissing = !document.getElementById('upload-modal').classList.contains('hidden');
            handleFileSelect({ target: { files: [new File(['img'], 'dot.png')] } });
            await submitUploadDialog();
            closeUploadDialog();

            // Slow loading dir blocks both showUploadDialog and drag-and-drop
            let releaseSlow;
            let enteredSlow;
            const waitSlow = new Promise(res => { enteredSlow = res; });
            api.storageList = () => {
                enteredSlow();
                return new Promise(res => { releaseSlow = res; });
            };
            const slow = loadDirectory('/sdcard');
            await waitSlow;
            showUploadDialog();
            const openOnLoading = !document.getElementById('upload-modal').classList.contains('hidden');
            const dt = new DataTransfer();
            dt.items.add(new File(['z'], 'loading.txt'));
            const card = document.getElementById('files-drop-zone');
            card.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
            card.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
            const queuedOnLoading = filesUploadSession?.items.length ?? 0;
            releaseSlow({ code: 0, data: { entries: [] } });
            await slow;
            return { stateMissing, openOnMissing, openOnLoading, queuedOnLoading, uploads: window.__uploads };
        });
        assert.equal(entryCheck.stateMissing, 'missing');
        assert.equal(entryCheck.openOnMissing, true);
        assert.equal(entryCheck.openOnLoading, false);
        assert.equal(entryCheck.queuedOnLoading, 0);
        assert.deepEqual(entryCheck.uploads, ['/sdcard/review.txt', '/sdcard/images/dot.png']);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 5c41baa #2: Esc keeps inflight write protection against unmount, blocks reopen submit until settle, and unmount blocks row writes', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const uploadCalls = [];
            const unmountCalls = [];
            const writeCalls = [];
            let releaseFirst;
            let enteredFirst;
            const waitFirst = new Promise(res => { enteredFirst = res; });

            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [{ name: 'keep.txt', type: 'file', size: 5 }] } });
            api.fileUpload = async p => {
                uploadCalls.push(p);
                if (uploadCalls.length === 1) {
                    enteredFirst();
                    return new Promise(res => { releaseFirst = res; });
                }
                return { status: 'uploaded' };
            };
            api.storageUnmount = async () => { unmountCalls.push('unmount'); return { code: 0, data: { status: 'unmounted' } }; };
            api.storageDelete = async p => { writeCalls.push('del:' + p); return { code: 0, data: {} }; };
            api.storageRename = async (a, b) => { writeCalls.push('ren:' + a + '->' + b); return { code: 0, data: {} }; };
            api.storageMkdir = async p => { writeCalls.push('mk:' + p); return { code: 0, data: {} }; };
            confirmAction = async () => true;

            currentFilePath = '/sdcard';
            await loadFilesPage();

            // Scenario 1: hang a.txt, Esc/close dialog, click unmount -> 0 unmount calls, b.txt never sent
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')] } });
            const batch1 = submitUploadDialog();
            await waitFirst;
            closeUploadDialog();
            await unmountSdCard();
            const unmountWhileInflight = unmountCalls.length;

            // Scenario 2: reopen upload while first is still inflight -> submit disabled; after settle -> unlocked and old does not clobber new modal
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['c'], 'c.txt')] } });
            const btnDisabledDuringInflight = document.getElementById('upload-btn').disabled;
            const newRowsBeforeSettle = document.getElementById('upload-list').textContent;
            releaseFirst({ status: 'uploaded' });
            await batch1;
            const newRowsAfterSettle = document.getElementById('upload-list').textContent;
            const btnEnabledAfterSettle = !document.getElementById('upload-btn').disabled;
            await submitUploadDialog();
            closeUploadDialog();

            // Scenario 3: reverse - hang storageUnmount -> row delete/rename disabled & writes blocked
            let releaseUnmount;
            let enteredUnmount;
            const waitUnmount = new Promise(res => { enteredUnmount = res; });
            api.storageUnmount = () => {
                unmountCalls.push('unmount-hang');
                enteredUnmount();
                return new Promise(res => { releaseUnmount = res; });
            };
            const unmounting = unmountSdCard();
            await waitUnmount;
            const rowDelDisabled = document.querySelector('#file-list .btn-delete')?.disabled;
            await deleteFile('/sdcard/keep.txt');
            showRenameDialog('/sdcard/keep.txt', 'keep.txt');
            showNewFolderDialog();
            releaseUnmount({ code: 0, data: { status: 'unmounted' } });
            await unmounting;

            return {
                uploadCalls,
                unmountWhileInflight,
                btnDisabledDuringInflight,
                newRowsUnchanged: newRowsBeforeSettle === newRowsAfterSettle,
                btnEnabledAfterSettle,
                rowDelDisabled,
                writeCalls
            };
        });

        assert.deepEqual(r.uploadCalls, ['/sdcard/a.txt', '/sdcard/c.txt']);
        assert.equal(r.unmountWhileInflight, 0);
        assert.equal(r.btnDisabledDuringInflight, true);
        assert.equal(r.newRowsUnchanged, true);
        assert.equal(r.btnEnabledAfterSettle, true);
        assert.equal(r.rowDelDisabled, true);
        assert.deepEqual(r.writeCalls, []);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 5c41baa #3 & #4: mount true->false->true stops batch, unknown/unmounted blocks submit, rename A cannot close B', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const uploads = [];
            let sdMountedVal = true;
            let releaseFirst;
            let enteredFirst;
            const waitFirst = new Promise(res => { enteredFirst = res; });

            api.storageStatus = async () => ({ code: 0, data: { sd: sdMountedVal === 'unknown' ? {} : { mounted: sdMountedVal }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [{ name: 'a.txt', type: 'file', size: 1 }, { name: 'b.txt', type: 'file', size: 1 }] } });
            api.fileUpload = async p => {
                uploads.push(p);
                if (uploads.length === 1) {
                    enteredFirst();
                    return new Promise(res => { releaseFirst = res; });
                }
                return { status: 'uploaded' };
            };

            currentFilePath = '/sdcard';
            await loadFilesPage();
            // 1) true -> false -> true while first file inflight -> second file must NOT send
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['1'], 'f1.txt'), new File(['2'], 'f2.txt')] } });
            const batch = submitUploadDialog();
            await waitFirst;
            sdMountedVal = false;
            await loadStorageStatus();
            sdMountedVal = true;
            await loadStorageStatus();
            releaseFirst({ status: 'uploaded' });
            await batch;
            closeUploadDialog();

            // 2) Open dialog when mounted=true, then status becomes unknown -> submit sends 0
            await loadDirectory('/sdcard');
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['3'], 'f3.txt')] } });
            sdMountedVal = 'unknown';
            await loadStorageStatus();
            await submitUploadDialog();
            closeUploadDialog();

            // 3) Rename A pending, close and open rename B, release A -> B stays open with its value
            sdMountedVal = true;
            await loadDirectory('/sdcard');
            let releaseRenameA;
            let enteredRenameA;
            const waitRenameA = new Promise(res => { enteredRenameA = res; });
            api.storageRename = async () => {
                enteredRenameA();
                return new Promise(res => { releaseRenameA = res; });
            };
            showRenameDialog('/sdcard/a.txt', 'a.txt');
            document.getElementById('rename-input').value = 'a2.txt';
            const renameA = doRename();
            await waitRenameA;
            closeRenameDialog();
            showRenameDialog('/sdcard/b.txt', 'b.txt');
            document.getElementById('rename-input').value = 'b2.txt';
            document.getElementById('rename-input').focus();
            releaseRenameA({ code: 0, data: {} });
            await renameA;
            const bOpen = !document.getElementById('rename-modal').classList.contains('hidden');
            const bValue = document.getElementById('rename-input').value;
            const bFocused = document.activeElement?.id === 'rename-input';
            closeRenameDialog();

            return { uploads, bOpen, bValue, bFocused };
        });

        assert.deepEqual(r.uploads, ['/sdcard/f1.txt']);
        assert.equal(r.bOpen, true);
        assert.equal(r.bValue, 'b2.txt');
        assert.equal(r.bFocused, true);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 5c41baa #5: completed item preserves its real written path after restore and appending new file', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            const uploads = [];
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [] } });
            api.fileUpload = async p => { uploads.push(p); return { status: 'uploaded' }; };
            currentFilePath = '/sdcard';
            await loadFilesPage();
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['img'], 'A.png')] } });
            document.querySelector('#upload-route-hint button').click();
            await submitUploadDialog();
            restoreUploadDestination();
            handleFileSelect({ target: { files: [new File(['img2'], 'B.png')] } });
            await submitUploadDialog();
            const rows = [...document.querySelectorAll('#upload-list .upload-item')].map(el => el.textContent);
            closeUploadDialog();
            return { uploads, rows };
        });

        assert.deepEqual(r.uploads, ['/sdcard/images/A.png', '/sdcard/B.png']);
        assert(r.rows[0].includes('/sdcard/images/A.png'), `Row 0 missing written path: ${r.rows[0]}`);
        assert(r.rows[1].includes('/sdcard/B.png'), `Row 1 missing written path: ${r.rows[1]}`);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 5c41baa #4: mobile SPIFFS readable filename, in-viewport batch bar, and zero touch gallery overlap', async () => {
    for (const lang of ['zh-CN', 'en-US']) {
        for (const width of [320, 375, 390, 480]) {
            const { page, context, errors } = await openPage(lang, { width, height: 840 }, { hasTouch: true });
            try {
                await page.evaluate(async () => {
                    closeLoginModal();
                    document.documentElement.setAttribute('data-theme', 'dark');
                    api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
                    api.storageList = async path => {
                        if (path === '/spiffs') return { code: 0, data: { entries: [{ name: 'fixture.txt', type: 'file', size: 128 }] } };
                        if (path === '/sdcard/images') return { code: 0, data: { entries: [{ name: 'big.png', type: 'file', size: 300000 }] } };
                        return { code: 0, data: { entries: [{ name: 'one.txt', type: 'file', size: 10 }, { name: 'two.txt', type: 'file', size: 20 }] } };
                    };
                    currentFilePath = '/sdcard';
                    await loadFilesPage();
                    document.querySelectorAll('#file-list .file-checkbox').forEach(cb => { cb.checked = true; toggleFileSelection(cb.dataset.path, cb); });
                    const fold = document.getElementById('files-spiffs-fold');
                    fold.open = true;
                    await loadSpiffsDirectory('/spiffs');
                });

                const rootGeom = await page.evaluate(() => {
                    const label = document.querySelector('#spiffs-file-list .fn-label');
                    const lr = label.getBoundingClientRect();
                    const row = label.closest('.spiffs-row').getBoundingClientRect();
                    const visibleWidth = Math.max(0, Math.min(lr.right, row.right) - Math.max(lr.left, row.left));
                    const bar = document.getElementById('batch-toolbar').getBoundingClientRect();
                    const barBtns = [...document.querySelectorAll('#batch-toolbar button')].map(b => {
                        const r = b.getBoundingClientRect();
                        return { left: r.left, right: r.right };
                    });
                    return { innerWidth, visibleWidth, barLeft: bar.left, barRight: bar.right, barBtns };
                });
                assert(rootGeom.visibleWidth >= 45, `${lang}@${width}: SPIFFS filename clipped (${rootGeom.visibleWidth}px)`);
                assert(rootGeom.barLeft >= -0.5 && rootGeom.barRight <= rootGeom.innerWidth + 0.5, `${lang}@${width}: batch bar overflow [${rootGeom.barLeft}, ${rootGeom.barRight}] vs ${rootGeom.innerWidth}`);
                for (const b of rootGeom.barBtns) {
                    assert(b.left >= -0.5 && b.right <= rootGeom.innerWidth + 0.5, `${lang}@${width}: batch button overflow`);
                }

                if (width === 480) {
                    await page.evaluate(() => loadDirectory('/sdcard/images'));
                    const imgGeom = await page.evaluate(() => {
                        const ph = document.querySelector('.img-placeholder').getBoundingClientRect();
                        const acts = document.querySelector('.img-tile-acts').getBoundingClientRect();
                        return { phBottom: ph.bottom, actsTop: acts.top };
                    });
                    assert(imgGeom.phBottom <= imgGeom.actsTop + 0.5, `${lang}@480: oversize placeholder overlaps touch action bar (${imgGeom.phBottom} > ${imgGeom.actsTop})`);
                }
                assert.deepEqual(errors, []);
            } finally {
                await context.close();
            }
        }
    }
});

test('Review 5c41baa #6 & #7: real DragEvent on whole SD card, invalidated drag after nav, language switch keeps dir+view, and dispose clears inert', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            window.location.hash = '#/files';
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/images') return { code: 0, data: { entries: [{ name: 'a.png', type: 'file', size: 50 }] } };
                return { code: 0, data: { entries: [{ name: 'logs', type: 'dir' }] } };
            };
            await loadFilesPage();

            const makeDragEvent = (type, file) => {
                const dt = new DataTransfer();
                if (file) dt.items.add(file);
                return new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
            };

            // 1) Drop on left nav inside .files-card enqueues once
            const nav = document.querySelector('.files-nav');
            const f1 = new File(['abc'], 'drop.txt');
            nav.dispatchEvent(makeDragEvent('dragenter', f1));
            nav.dispatchEvent(makeDragEvent('dragover', f1));
            nav.dispatchEvent(makeDragEvent('drop', f1));
            const queuedNames = () => filesUploadSession?.items.map(item => item.file.name) ?? [];
            const queuedOnCard = queuedNames();
            closeUploadDialog();

            // 2) Drag invalidated by directory switch must NOT re-activate on child dragenter or enqueue on drop
            const main = document.querySelector('.files-main');
            const f2 = new File(['def'], 'stale.txt');
            main.dispatchEvent(makeDragEvent('dragenter', f2));
            await loadDirectory('/sdcard/logs');
            nav.dispatchEvent(makeDragEvent('dragenter', f2));
            main.dispatchEvent(makeDragEvent('drop', f2));
            const queuedAfterInvalidated = queuedNames();

            // 3) Drop on SPIFFS card is rejected
            const spiffs = document.getElementById('files-spiffs-fold');
            spiffs.dispatchEvent(makeDragEvent('drop', f2));
            const queuedOnSpiffs = queuedNames();

            // 4) Language switch in /sdcard/images list view preserves both path and list view, and clears inert
            await loadDirectory('/sdcard/images');
            setFilesViewMode('list');
            showUploadDialog();
            const inertBeforeLang = document.getElementById('app').inert;
            captureFilesLanguageReloadState();
            await loadFilesPage();
            const inertAfterLang = document.getElementById('app').inert;
            const pathAfterLang = currentFilePath;
            const viewAfterLang = filesViewMode;

            // 5) Expiry clears the modal and resets the selected directory.
            await loadDirectory('/sdcard/logs');
            showUploadDialog();
            window.dispatchEvent(new CustomEvent('authExpired'));
            const inertAfterAuthExpired = document.getElementById('app').inert;
            const pathAfterAuthExpired = currentFilePath;

            return {
                queuedOnCard,
                queuedAfterInvalidated,
                queuedOnSpiffs,
                inertBeforeLang,
                inertAfterLang,
                pathAfterLang,
                viewAfterLang,
                inertAfterAuthExpired,
                pathAfterAuthExpired
            };
        });

        assert.deepEqual(r.queuedOnCard, ['drop.txt']);
        assert.deepEqual(r.queuedAfterInvalidated, []);
        assert.deepEqual(r.queuedOnSpiffs, []);
        assert.equal(r.inertBeforeLang, true);
        assert.equal(r.inertAfterLang, false);
        assert.equal(r.pathAfterLang, '/sdcard/images');
        assert.equal(r.viewAfterLang, 'list');
        assert.equal(r.inertAfterAuthExpired, false);
        assert.equal(r.pathAfterAuthExpired, '/sdcard/images');
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 9ab9ad2 #1 & #3: consecutive rename A->B submits cleanly, missing target rejects honestly, and double-click sends once', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            let entries = [
                { name: 'A.txt', type: 'file', size: 1 },
                { name: 'B.txt', type: 'file', size: 1 }
            ];
            const renameCalls = [];
            const mkdirCalls = [];
            let releaseA;
            let enteredA;
            const waitA = new Promise(res => { enteredA = res; });

            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: entries.map(e => ({ ...e })) } });
            api.storageRename = async (from, to) => {
                renameCalls.push([from, to]);
                if (from === '/sdcard/A.txt') {
                    enteredA();
                    await new Promise(res => { releaseA = res; });
                    entries = entries.map(e => e.name === 'A.txt' ? { ...e, name: 'A2.txt' } : e);
                    return { code: 0, data: {} };
                }
                entries = entries.map(e => e.name === 'B.txt' ? { ...e, name: 'B2.txt' } : e);
                return { code: 0, data: {} };
            };

            currentFilePath = '/sdcard';
            await loadFilesPage();
            // 1) Start rename A, hang it, close A, open B, let A finish & refresh list, then submit B
            showRenameDialog('/sdcard/A.txt', 'A.txt');
            document.getElementById('rename-input').value = 'A2.txt';
            const pA = doRename();
            await waitA;
            // Double-click guard while A is submitting
            await doRename();
            const callsDuringA = renameCalls.length;
            closeRenameDialog();

            showRenameDialog('/sdcard/B.txt', 'B.txt');
            document.getElementById('rename-input').value = 'B2.txt';
            releaseA();
            await pA;
            // Wait for A's refresh to render A2.txt while B modal stays open
            const deadline = Date.now() + 1500;
            while (!document.getElementById('file-list').textContent.includes('A2.txt') && Date.now() < deadline) {
                await new Promise(res => setTimeout(res, 15));
            }
            const bStillOpen = !document.getElementById('rename-modal').classList.contains('hidden');
            await doRename();
            const deadline2 = Date.now() + 1500;
            while (!document.getElementById('file-list').textContent.includes('B2.txt') && Date.now() < deadline2) {
                await new Promise(res => setTimeout(res, 15));
            }
            const finalListText = document.getElementById('file-list').textContent;

            // 2) If target itself disappeared before submit, reject with fileMissing (not sdUnavailable)
            showRenameDialog('/sdcard/B2.txt', 'B2.txt');
            entries = entries.filter(e => e.name !== 'B2.txt');
            await refreshFilesPage();
            document.getElementById('rename-input').value = 'B3.txt';
            const beforeMissingCalls = renameCalls.length;
            toastDeadline = 0;
            toastPriority = 0;
            await doRename();
            const missingToast = (document.getElementById('toast-stack')?.textContent || '') + (document.getElementById('toast')?.textContent || '');
            const callsAfterMissing = renameCalls.length;
            closeRenameDialog();

            // 3) Double-click on New Folder sends strictly once, and recovers on failure
            let releaseMkdir;
            let enteredMkdir;
            const waitMkdir = new Promise(res => { enteredMkdir = res; });
            api.storageMkdir = async p => {
                mkdirCalls.push(p);
                enteredMkdir();
                return new Promise(res => { releaseMkdir = res; });
            };
            showNewFolderDialog();
            document.getElementById('new-folder-name').value = 'archives';
            const mk1 = createNewFolder();
            await waitMkdir;
            const mk2 = createNewFolder();
            const mkdirBtnDisabled = document.getElementById('newfolder-confirm-btn').disabled;
            releaseMkdir({ code: 7, error: 'Failed to create directory' });
            await Promise.all([mk1, mk2]);
            const mkdirBtnReenabled = !document.getElementById('newfolder-confirm-btn').disabled;
            closeNewFolderDialog();

            return {
                callsDuringA,
                bStillOpen,
                renameCalls,
                hasA2: finalListText.includes('A2.txt'),
                hasB2: finalListText.includes('B2.txt'),
                beforeMissingCalls,
                callsAfterMissing,
                missingToast,
                expectedMissing: t('promptRepair.fileMissing'),
                mkdirCalls,
                mkdirBtnDisabled,
                mkdirBtnReenabled
            };
        });

        assert.equal(r.callsDuringA, 1);
        assert.equal(r.bStillOpen, true);
        assert.deepEqual(r.renameCalls, [['/sdcard/A.txt', '/sdcard/A2.txt'], ['/sdcard/B.txt', '/sdcard/B2.txt']]);
        assert.equal(r.hasA2, true);
        assert.equal(r.hasB2, true);
        assert.equal(r.callsAfterMissing, r.beforeMissingCalls);
        assert(r.missingToast.includes(r.expectedMissing), `Expected fileMissing toast, got: ${r.missingToast}`);
        assert.deepEqual(r.mkdirCalls, ['/sdcard/archives']);
        assert.equal(r.mkdirBtnDisabled, true);
        assert.equal(r.mkdirBtnReenabled, true);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('File actions cannot follow a path that disappeared or changed type during refresh', async () => {
    const { page, context, errors } = await openPage();
    try {
        const results = await page.evaluate(async () => {
            closeLoginModal();
            const file = { name: 'daily', type: 'file', size: 8 };
            const directory = { name: 'daily', type: 'dir' };
            const backup = { ...file, name: 'daily.bak' };
            const path = '/sdcard/daily';
            let entries = [file];
            const writes = [];
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: structuredClone(entries) } });
            api.storageRename = async (from, to) => { writes.push([from, to]); return { code: 0 }; };
            api.storageDelete = async target => { writes.push([target]); return { code: 0 }; };
            currentFilePath = '/sdcard';
            await loadFilesPage();

            const refresh = async next => {
                entries = next;
                await refreshFilesPage();
            };
            const pending = deleteFile(path);
            await refresh([backup]);
            await refresh([backup, directory]);
            document.querySelector('.confirm-sheet button[data-r="1"]').click();
            await pending;

            const tryRenameAfter = async (...listings) => {
                await refresh([file]);
                showRenameDialog(path, file.name);
                document.getElementById('rename-input').value = 'new';
                for (const next of listings) await refresh(next);
                await doRename();
                closeRenameDialog();
            };
            await tryRenameAfter([]);                       // Last item disappeared.
            await tryRenameAfter([directory]);              // Same name, different type.
            await tryRenameAfter([backup], [backup, file]); // Reused name, same type.
            return writes;
        });
        assert.deepEqual(results, []);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('Review 9ab9ad2 #2: fine-pointer narrow gallery hover clicks checkbox cleanly without triggering preview', async () => {
    for (const lang of ['zh-CN', 'en-US']) {
        for (const width of [344, 480]) {
            const { page, context, errors } = await openPage(lang, { width, height: 840 }, { hasTouch: false });
            try {
                await page.evaluate(async () => {
                    closeLoginModal();
                    api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
                    api.storageList = async () => ({
                        code: 0,
                        data: {
                            entries: [
                                { name: 'icon1.png', type: 'file', size: 120 },
                                { name: 'icon2.png', type: 'file', size: 140 }
                            ]
                        }
                    });
                    api.fileDownload = async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
                    await loadFilesPage();
                });

                const tile = page.locator('.img-tile').first();
                await tile.hover();
                const cb = tile.locator('.boolean-field:has(.file-checkbox) [role=checkbox]');
                const box = await cb.boundingBox();
                assert(box && box.width > 0 && box.height > 0, `${lang}@${width}: checkbox visible on hover`);
                await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

                const afterCheck = await page.evaluate(() => ({
                    selected: selectedFiles.size,
                    previewHidden: document.getElementById('file-preview-modal').classList.contains('hidden')
                }));
                assert.equal(afterCheck.selected, 1, `${lang}@${width}: checkbox center must select item`);
                assert.equal(afterCheck.previewHidden, true, `${lang}@${width}: checkbox center must not open preview`);

                // Preview button still works cleanly
                await tile.locator('.btn-preview').click();
                await page.locator('#file-preview-modal:not(.hidden)').waitFor();
                await page.evaluate(() => closeFileQuickLook());
                assert.deepEqual(errors, []);
            } finally {
                await context.close();
            }
        }
    }
});

test('Review 9ab9ad2 #4: navigating during failed unmount restores row write controls automatically', async () => {
    const { page, context, errors } = await openPage('zh-CN');
    try {
        const r = await page.evaluate(async () => {
            closeLoginModal();
            let releaseUnmount;
            let enteredUnmount;
            const waitUnmount = new Promise(res => { enteredUnmount = res; });
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async path => {
                if (path === '/sdcard/logs') {
                    return { code: 0, data: { entries: [{ name: 'boot.log', type: 'file', size: 12 }, { name: 'app.log', type: 'file', size: 24 }] } };
                }
                return { code: 0, data: { entries: [{ name: 'logs', type: 'dir' }] } };
            };
            api.storageUnmount = () => {
                enteredUnmount();
                return new Promise(res => { releaseUnmount = res; });
            };
            confirmAction = async () => true;

            await loadFilesPage();
            const unmounting = unmountSdCard();
            await waitUnmount;
            await loadDirectory('/sdcard/logs');
            const duringBusy = [...document.querySelectorAll('#file-list .btn-delete')].map(b => b.disabled);
            releaseUnmount({ code: 7, error: 'Failed to unmount SD card' });
            await unmounting;
            const afterFail = [...document.querySelectorAll('#file-list .btn-delete')].map(b => b.disabled);
            return { duringBusy, afterFail };
        });

        assert.deepEqual(r.duringBusy, [true, true]);
        assert.deepEqual(r.afterFail, [false, false]);
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
});

test('UI: directory read failure uses centered error empty state with retry, and view toggle reveal labels clip without ellipsis', async () => {
    for (const language of ['zh-CN', 'en-US']) {
        const { page, context, errors } = await openPage(language);
        try {
            await page.goto(base);
            await page.waitForFunction(() => i18n.isReady());
            const r = await page.evaluate(async () => {
                closeLoginModal();
                let fail = true;
                api.storageStatus = async () => fail ? Promise.reject(Object.assign(new ApiOperationError({ code: 10, error: 'Failed to fetch' }, 'storage.status'), { kind: 'network' })) : { code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } };
                api.storageList = async () => {
                    if (fail) throw Object.assign(new ApiOperationError({ code: 10, error: 'Failed to fetch' }, 'storage.list'), { kind: 'network' });
                    return { code: 0, data: { entries: [{ name: 'ok.png', type: 'file', size: 12 }] } };
                };
                await loadFilesPage();
                const list = document.getElementById('file-list');
                const expectedMsg = describeFailure({ op: 'file.list', error: Object.assign(new ApiOperationError({ code: 10, error: 'Failed to fetch' }, 'storage.list'), { kind: 'network' }), endpoint: 'storage.list', write: false }).message;
                const before = {
                    hasEmpty: !!list.querySelector('.files-empty'),
                    hasBadIco: !!list.querySelector('.files-empty-ico.bad'),
                    title: list.querySelector('.files-empty-title')?.childNodes[0]?.textContent || '',
                    desc: list.querySelector('.files-empty-desc')?.textContent || '',
                    includesFull: list.textContent.includes(expectedMsg),
                    hasRetry: !!list.querySelector('.btn-retry-dir')
                };
                fail = false;
                list.querySelector('.btn-retry-dir').click();
                await new Promise(resolve => {
                    const check = () => document.querySelector('#file-list [data-name="ok.png"]') ? resolve() : setTimeout(check, 20);
                    check();
                });
                const viewTextOverflow = [...document.querySelectorAll('.files-view-group button[aria-pressed]')].map(el => getComputedStyle(el).textOverflow);
                return { before, recovered: !!document.querySelector('#file-list [data-name="ok.png"]'), viewTextOverflow };
            });

            assert.equal(r.before.hasEmpty, true);
            assert.equal(r.before.hasBadIco, true);
            assert.equal(r.before.title, language === 'zh-CN' ? '读取文件夹内容失败' : 'Failed to read the folder contents');
            assert(r.before.desc.length > 0);
            assert.equal(r.before.includesFull, true);
            assert.equal(r.before.hasRetry, true);
            assert.equal(r.recovered, true);
            assert.deepEqual(r.viewTextOverflow, ['clip', 'clip']);
            assert.deepEqual(errors, []);
        } finally {
            await context.close();
        }
    }
});
