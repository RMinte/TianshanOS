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
            await loadDirectory('/sdcard/images');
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

            currentFilePath = '/sdcard/images';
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
            api.storageStatus = async () => ({ code: 0, data: { sd: { mounted: true }, spiffs: { mounted: true } } });
            api.storageList = async () => ({ code: 0, data: { entries: [] } });
            await loadFilesPage();
            showUploadDialog();
            handleFileSelect({ target: { files: [new File(['img'], 'logo.png')] } });
            const hintBtn = document.querySelector('#upload-route-hint button');
            hintBtn.click();
            const afterAccept = filesUploadDestination;
            const restoreVisible = !document.getElementById('upload-dest-restore').classList.contains('hidden');
            // Append non-image file -> automatically resets back to /sdcard
            handleFileSelect({ target: { files: [new File(['txt'], 'notes.txt')] } });
            const afterMixed = filesUploadDestination;
            return { afterAccept, restoreVisible, afterMixed };
        });
        assert.equal(r.afterAccept, '/sdcard/images');
        assert.equal(r.restoreVisible, true);
        assert.equal(r.afterMixed, '/sdcard');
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
