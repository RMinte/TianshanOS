// Real production pages, local synthetic APIs only. Geometry proves the reported defects.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs');
const {launchChrome, savePreview, saveFailure} = require('../prompts/browser-launch.cjs');
const L = require('../webui/fixture.cjs');
const out = path.join(L.REPO, 'output/playwright/ui-correction');
let browser, fixture;
before(async () => {
    fs.mkdirSync(out, {recursive:true});
    fixture = await L.startFixture(process.env.TS_UI_LAYOUT_WEB || path.join(L.REPO,'components/ts_webui/frontend/dist'), {extra:path.join(__dirname,'../webui/ui-correction-profile.json')});
    browser = await launchChrome();
});
after(async () => {await browser?.close();await fixture?.stop();});
async function tableTracks(page, root) {
    const tables = await page.locator(root+' .data-table').evaluateAll(tables=>tables.map(table=>{
        const rows=[...table.querySelectorAll('.tr')];
        const controls=[...table.querySelectorAll('.act')].flatMap(cell=>{const a=cell.getBoundingClientRect();return [...cell.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return r.left>=a.left-.1&&r.right<=a.right+.1;});});
        return {controls,viewport:table.clientWidth,scroll:table.scrollWidth,rows:rows.map(row=>[...row.children].map(cell=>({x:cell.getBoundingClientRect().x,w:cell.getBoundingClientRect().width})))};
    }));
    assert(tables.length,root+' has tables');
    for(const table of tables) {
        assert(table.controls.every(Boolean),root+' action buttons fit their own column');
        assert(table.rows.length>=2,root+' includes header and data');
        for(const row of table.rows.slice(1)) for(let i=0;i<row.length;i++) {
            assert(Math.abs(row[i].x-table.rows[0][i].x)<.1,root+' column '+i+' x');
            assert(Math.abs(row[i].w-table.rows[0][i].w)<.1,root+' column '+i+' width');
        }
    }
}
for (const language of ['zh-CN','en-US']) test(language+': responsive shared components and modal ownership', async()=>{
    const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const go=async route=>{await page.goto(`${fixture.origin}/?state=populated&lang=${language}#${route}`);await page.locator('.loading').waitFor({state:'detached'});};
    const shot=async name=>savePreview(page, {path:path.join(out,`after-${name}-${language}.png`)});
    try {
        for(const width of [390,600,601,819,820,1200,1201,1440]) {
            await page.setViewportSize({width,height:1000});await go('/automation');
            await page.locator('#rules-list .sc-tile').first().waitFor();
            const header=await page.evaluate(()=>({header:document.querySelector('.header').getBoundingClientRect().right,user:document.querySelector('.user-menu').getBoundingClientRect().right,body:document.documentElement.scrollWidth,width:innerWidth}));
            assert(header.user<=header.width-10&&header.user<=header.header+.5,'user controls retain header padding at '+width);
            assert.equal(header.body,header.width,'tables scroll inside page at '+width);
            await page.click('#auto-sources');
            await tableTracks(page,'#sources-list');
            if(width===390) {
                await page.locator('#sources-list .data-table').evaluate(e=>{e.scrollLeft=e.scrollWidth;});
                await tableTracks(page,'#sources-list');
                assert(await page.locator('#sources-list .act button').last().isVisible(),'operations remain in the scrollable table');
                await page.locator('#sources-list .data-table').evaluate(e=>{e.scrollLeft=0;});
            }
            await page.click('#sources-modal .xbtn');
            if(width===390||width===1440)await shot('automation-'+width);
            await page.click('#rule-create');
            await page.click('[data-add-step=cli]');
            assert.equal(await page.locator('.step-palette button').count(),6);
            assert.equal(await page.locator('.sc-rule>section').first().evaluate(e=>getComputedStyle(e).position),width>=860?'sticky':'static');
            if(width===390||width===1440)await shot('rule-'+width);
            await page.keyboard.press('Escape');await page.locator('#add-rule-modal').waitFor({state:'hidden'});
            await go('/commands');await page.locator('[data-host-id="fixture-host"]').click();
            const centered=await page.locator('.command-icon,.orphan-group .inline-icon').evaluateAll(es=>es.every(e=>{const a=e.getBoundingClientRect(),b=e.querySelector('svg').getBoundingClientRect();return Math.abs(b.top+b.height/2-a.top-a.height/2)<.1;}));
            assert(centered,'table and warning icons have no baseline offset');
            await page.locator('#command-create').click();
            await page.locator('#command-modal:not(.hidden)').waitFor();
            await page.click("#command-modal .sc-extra summary");
            const modal=await page.evaluate(()=>{
                const e=document.querySelector('#command-modal'), title=e.querySelector('.st'),r=title.getBoundingClientRect();
                return {parent:e.parentElement.tagName,hit:e.contains(document.elementFromPoint(r.x+8,r.y+8)),focus:e.contains(document.activeElement),icons:[...e.querySelectorAll('#icon-emoji-picker button')].map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y}))};
            });
            assert.equal(modal.parent,'BODY');assert(modal.hit,'title is above header');assert(modal.focus,'focus starts in modal');
            assert.equal(new Set(modal.icons.map(e=>e.y)).size,4);assert.equal(new Set(modal.icons.map(e=>e.x)).size,6);
            if(width===390||width===1440)await shot('command-'+width);
            await page.keyboard.press('Escape');await page.locator('#command-modal').waitFor({state:'hidden'});
            await page.locator('.auto-bar [role=radio]').first().click();await page.locator('#rules-list').waitFor();
            assert.equal(await page.locator('#command-modal').count(),0,'page-owned modal is removed on navigation');
        }
        await page.setViewportSize({width:390,height:1000});await go('/automation');
        await page.click('#auto-sources');
        await page.locator('#sources-add').click();await page.locator('#source-enabled').waitFor();
        assert.equal(await page.locator('#add-source-modal .sf #source-enabled').count(),0);
        const source=await page.locator('#source-type-tabs button').evaluateAll(es=>es.map(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})));
        assert(source.every(e=>e.w>140&&e.h>=34),'source segment labels have space');
        await shot('source-390');await page.keyboard.press('Escape');
        await page.locator('#add-source-modal').waitFor({state:'hidden'});await page.click('#sources-modal .xbtn');
        await page.locator('#auto-settings').click();await page.locator('[data-config-operation="backup"]').waitFor();
        assert.equal(await page.locator('.config-section').count(),2);
        assert.equal(await page.locator('[data-config-operation]').count(),5);
        await shot('config-390');await page.keyboard.press('Escape');
        await go('/network');
        const offsets=await page.locator('.tile-i').evaluateAll(es=>es.map(e=>{const a=e.getBoundingClientRect(),b=e.querySelector('svg').getBoundingClientRect();return b.top+b.height/2-a.top-a.height/2;}));
        assert(offsets.length===3&&offsets.every(x=>Math.abs(x)<.1),'network icons centered in containers');
        await shot('network-390');
        for(const [show,id] of [[()=>showApStations(),'#ap-stations-section'],[()=>showDhcpClients(),'#dhcp-clients-section']]) {
            await page.evaluate(show);
            const panel=page.locator(id),rows=panel.locator('.table-body .tr:not(.table-message)');
            await rows.first().waitFor();
            assert(await rows.evaluateAll(items=>items.every(row=>{
                const [mac,ip,detail]=row.children;
                return row.closest('.data-table').scrollWidth<=row.closest('.data-table').clientWidth+1 &&
                    [mac,ip,detail].every(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1) &&
                    mac.getBoundingClientRect().top!==ip.getBoundingClientRect().top;
            })),id+' groups each device without horizontal scrolling');
            await page.setViewportSize({width:1200,height:1000});
            await tableTracks(page,id);
            await page.keyboard.press('Escape');
            await panel.waitFor({state:'detached'});
            await page.setViewportSize({width:390,height:1000});
        }
        await go('/files');await page.locator('#file-list .tr.th').waitFor();await tableTracks(page,'#file-list');
        await go('/security');
        await page.click('#sec-ssh-lock summary');await page.click('#btn-keys-modal:enabled');
        for(const id of ['keys-table-body','ssh-hosts-table-body']) {
            const rows=page.locator('#'+id+' .tr:not(.table-message)');
            assert(await rows.count());
            assert(await rows.evaluateAll(es=>es.every(e=>{const r=e.getBoundingClientRect(), a=e.querySelector('.act').getBoundingClientRect();
                return r.width<=innerWidth && e.scrollWidth<=e.clientWidth+1 && a.top>=e.children[0].getBoundingClientRect().bottom;})),'mobile actions occupy their own line');
            const contained=await page.locator('#'+id+' .act').evaluateAll(es=>es.every(e=>{const a=e.getBoundingClientRect();return [...e.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return r.left>=a.left-.1&&r.right<=a.right+.1;});}));assert(contained,'security actions do not overlap neighbouring values');
        }
        await page.keyboard.press('Escape');await shot('security-390');
        await go('/');await page.evaluate(()=>openLedModal('matrix','text'));await page.locator('#modal-text-x').waitFor();
        const xy=await page.locator('#modal-text-x,#modal-text-y').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().x));assert.equal(xy[0],xy[1]);
        await shot('led-390');
        await go('/automation');await page.locator('#rule-create').click();
        await page.evaluate(()=>configurationEditorRead('add-rule-modal')({active_version:'different-version'}));
        assert(await page.locator('#add-rule-modal .configuration-edit-note').isVisible(),'configuration-change warning is visible');
        assert(await page.locator('#add-rule-modal .sf .primary').isDisabled(),'stale editor cannot overwrite a changed configuration');
        await go('/network');
        await page.route('**/api/v1/automation/variables/list*',route=>route.fulfill({json:{code:0,data:{variables:[
            {source_id:'fixture',name:'short',value:1,type:'number'},{source_id:'fixture',name:'long.variable.name',value:'Long value',type:'string'}
        ]}}}),{times:1});
        await page.evaluate(()=>showSourceVariables('fixture'));
        await tableTracks(page,'#source-variables-body');
        await go('/automation');await page.locator('#rules-list').waitFor();
        assert(await page.locator('#source-variables-modal').isHidden(),'variable window closes with its page');
        await page.evaluate(()=>document.fonts.ready);
        const material=await page.evaluate(()=>({blur:getComputedStyle(document.querySelector('.card')).backdropFilter,weight:getComputedStyle(document.querySelector('.foot .q')).fontWeight,loaded:document.fonts.check('700 13px Quantify')}));
        assert.equal(material.blur,'none');assert.equal(material.weight,'700');assert(material.loaded);
        assert.deepEqual(errors,[]);
    } catch (error) {
        await saveFailure(page);
        throw error;
    } finally {await page.close();}
});
for(const language of ['zh-CN','en-US']) test(language+': all eight pages at desktop and phone sizes',async()=>{
    const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
    try {
        for(const width of [390,1440]) for(const route of ['/','/network','/files','/terminal','/automation','/commands','/security','/ota']) {
            await page.setViewportSize({width,height:1000});
            await page.goto(`${fixture.origin}/?state=populated&lang=${language}#${route}`);
            await page.locator('.loading').waitFor({state:'detached'});
            // Wait for xterm to paint the greeting before navigating away and disposing it.
            if (route === '/terminal') await page.locator('.xterm-rows').filter({hasText: 'TianshanOS'}).waitFor();
            if(route==='/ota'&&width===390){
                // The clear button takes space inside the glass field as the URL arrives.
                await page.waitForFunction(()=>document.getElementById('ota-server-input')?.value);
                const field=await page.locator('#ota-server-input').evaluate(async input=>{
                    const host=input.closest('[data-glass-host]');
                    await Promise.allSettled(host.getAnimations({subtree:true}).filter(a=>a.transitionProperty==='width').map(a=>a.finished));
                    return {width:host.offsetWidth,row:host.closest('.ota-server').clientWidth,fits:input.scrollWidth<=input.clientWidth+1};
                });
                assert(field.width>280&&field.width===field.row&&field.fits,JSON.stringify(field));
            }
            if(route==='/')await page.waitForFunction(()=>!document.getElementById('quick-actions-grid').textContent.includes(t('common.loading')));
            await savePreview(page, {path:path.join(out,`after-page-${route.slice(1)||'system'}-${width}-${language}.png`)});
        }
        assert.deepEqual(errors,[]);
    } catch (error) {
        await saveFailure(page);
        throw error;
    } finally {await page.close();}
});

test('phone: certificate controls, fan mode controls, service sheet and network error fit the viewport', async () => {
    const page = await browser.newPage({ viewport: { width: 393, height: 694 } });
    page.setDefaultTimeout(5000);
    const go = route => page.goto(L.pageUrl(fixture.origin, route));
    const fitsViewport = () => page.evaluate(() => document.documentElement.scrollWidth === innerWidth);
    try {
        await go('/security');
        await page.click('#sec-https summary');
        await page.locator('#sec-https #cert-source [role=radio]:last-of-type').click();
        assert(await fitsViewport(), 'certificate controls stays inside the document');
        assert(await page.locator('#sec-https').evaluate(card => card.scrollWidth <= card.clientWidth));

        await page.route('**/api/v1/service/list*', route => route.fulfill({ json: { code: 0, data: {
            services: Array.from({ length: 16 }, (_, index) => ({ name: `service-${index}`, state: 'RUNNING', healthy: true }))
        } } }));
        await go('/');
        const modes = page.locator('.fan-modes').first().locator('button');
        await modes.first().waitFor();
        const headerGap = await page.evaluate(() => {
            const header = document.querySelector('.header');
            const main = document.querySelector('.main');
            return main.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
        });
        assert.equal(headerGap, 12, 'the main panel starts below the two-row header with a gap');
        const modeMeta = await modes.evaluateAll(buttons => buttons.map(button => ({
            mode: button.dataset.mode,
            top: button.getBoundingClientRect().top
        })));
        assert.deepEqual(modeMeta.map(m => m.mode), ['manual', 'smart', 'tti']);
        assert.equal(new Set(modeMeta.map(m => m.top)).size, 1);
        assert.equal(await page.locator('.fan-modes [role=radio][aria-checked=true]').count(), 1);

        await page.locator('#services-trigger').click();
        const services = page.locator('#services-modal');
        await services.getByText('service-15', { exact: true }).waitFor();
        assert(await services.evaluate(modal => {
            const title = modal.querySelector('[role=heading], h2').getBoundingClientRect();
            return modal.parentElement === document.body && modal.contains(document.elementFromPoint(title.x + 4, title.y + 4));
        }), 'the service sheet is above the header');
        await page.keyboard.press('Escape');
        await services.waitFor({ state: 'hidden' });
        assert(await page.locator('#services-trigger').evaluate(button => button === document.activeElement));

        await page.route('**/api/v1/network/lpmu_access/status*', route => route.fulfill({ json: { code: 0, data: {
            run_id: 501, stage: 'failed', running: false, reason: 'access_script_failed',
            output_tail: '✗ 错误: 没有找到可用的互联网连接'
        } } }));
        await go('/network');
        const summary = page.locator('#network-lpmu-access-summary:not(:empty)');
        await summary.waitFor();
        assert.match(await summary.textContent(), /没有找到可用的互联网连接/);
        assert(await summary.evaluate(text => {
            const message = text.getBoundingClientRect();
            const button = document.getElementById('network-lpmu-access-btn').getBoundingClientRect();
            return text.offsetWidth === text.parentElement.clientWidth && message.bottom < button.top;
        }), 'the error has the full status row above the actions');
        assert(await fitsViewport());
    } catch (error) {
        await saveFailure(page);
        throw error;
    } finally {
        await page.close();
    }
});
