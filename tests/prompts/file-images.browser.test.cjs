const {test} = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');
const {fixture} = require('./configuration-fixture.cjs');
kit.install();
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="green"/><script>parent.__privateFileExecuted=true</script></svg>';
const headers = {'content-type':'image/svg+xml','cache-control':'no-store','content-disposition':'attachment; filename="download"', 'x-content-type-options':'nosniff', 'content-security-policy':"sandbox; default-src 'none'; frame-ancestors 'none'"};
const deferred = () => {let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function prepare(page) {
    await page.evaluate(() => {
        api.token='synthetic-file-session-A';api.level='root';api.username='root';
        window.fileUrls={created:[],revoked:[]};
        const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
        URL.createObjectURL=blob=>{const url=create(blob);fileUrls.created.push(url);return url;};
        URL.revokeObjectURL=url=>{fileUrls.revoked.push(url);revoke(url);};
    });
    await page.evaluate(()=>loadCommandsPage());
    await page.evaluate(()=>showAddRuleModal());
}
test('rule image picker owns clicks and Escape, then returns to the same draft', async()=>{
    const d=fixture();
    const rule={id:'r1',name:'Original',icon:'ri-notification-line',enabled:true,revision:1,actions:[{type:'log',message:'test'}]};
    await kit.withPage('zh-CN',call=>{
        if(call.endpoint==='automation/rules/get')return {code:0,data:d.status(rule)};
        if(call.endpoint==='storage/list')return {code:0,data:{entries:[{name:'test.png',type:'file',size:100}]}};
        return d.respond(call);
    },async({page,calls})=>{
        await page.route('**/api/v1/file/download?*',route=>route.fulfill({headers,body:svg}));
        await page.evaluate(()=>loadAutomationPage());
        await page.click('#rules-list .sc-edit');
        await page.fill('#rule-name','Draft');
        await page.click('details:has(#rule-icon-panel) > summary');
        await page.click('#add-rule-modal [data-icon-tabs=rule] [role=radio]:nth-of-type(2)');
        const browse=page.locator('#rule-icon-image-picker [data-action=browse-icon]').first();
        await browse.click();
        const file=page.locator('#file-picker-list [data-path="/sdcard/images/test.png"]');
        await file.waitFor();
        assert.equal(await page.evaluate(()=>{const picker=document.querySelector('#file-picker-modal'),box=picker.getBoundingClientRect();return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('.modal')?.id}),'file-picker-modal');
        await page.keyboard.press('Escape');
        assert(await page.isHidden('#file-picker-modal'));
        assert(await browse.evaluate(b=>b===document.activeElement));
        assert.equal(await page.inputValue('#rule-icon'),'ri-notification-line');
        await browse.click();
        await file.click({timeout:3000});
        await page.waitForFunction(()=>document.querySelector('#rule-icon-preview img')?.naturalWidth>0);
        assert.equal(await page.inputValue('#rule-icon'),'/sdcard/images/test.png');
        assert.equal(await page.inputValue('#rule-name'),'Draft');
        await browse.click();
        await file.waitFor();
        await page.evaluate(()=>router.beginNavigation());
        assert.equal(await page.locator('#add-rule-modal').count(),0);
        assert(await page.isHidden('#file-picker-modal'));
        assert(await page.evaluate(()=>!Tianshan.pickerActive() && !document.getElementById('file-picker-modal')));
        assert(!calls.some(c=>c.endpoint==='automation/rules/update'));
    });
});

test('disabled rule and command pictures lose color without dimming the card', async()=>{
    const d=fixture(),ok=items=>({code:0,data:d.status(items)});
    const items=[true,false].map((enabled,i)=>({id:'item'+i,name:'Item '+i,enabled,icon:'/sdcard/images/logo.png'}));
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='automation/rules/list')return ok({rules:items});
        if(call.endpoint==='ssh/hosts/list')return ok({hosts:[{id:'h',host:'192.0.2.1',username:'test',port:22}]});
        if(call.endpoint==='ssh/commands/list')return ok({commands:items.map(item=>({...item,host_id:'h',command:'true'}))});
        return d.respond(call);
    },async({page})=>{
        await page.route('**/api/v1/file/download?*',route=>route.fulfill({headers,body:svg}));
        for(const view of ['rules','commands']){
            await page.evaluate(v=>v==='rules'?loadAutomationPage():loadCommandsPage(),view);
            const selector=view==='rules'?'.sc-top .sc-icon img':'.command-icon img';
            await page.waitForFunction(sel=>[...document.querySelectorAll(sel)].filter(i=>i.naturalWidth).length===2,selector);
            assert.deepEqual(await page.locator(selector).evaluateAll(images=>images.map(img=>[
                getComputedStyle(img.parentElement).filter,getComputedStyle(img.closest('.sc-tile,.command-card')).opacity
            ])),[['none','1'],['grayscale(1)','1']]);
        }
    });
});

test('home, rule and command icons use theme ink without a badge or image tint',async()=>{
    const d=fixture(),ok=items=>({code:0,data:d.status(items)});
    const icons=['⚡','ri-notification-line','ri-lightbulb-line','ri-temp-hot-line','ri-global-line','/sdcard/images/logo.png'];
    const rules=icons.map((icon,i)=>({id:'r'+i,name:'Test '+i,icon,enabled:true,allow_manual_trigger:true,show_on_dashboard:true}));
    const commands=['🚀','ri-play-line','🧰',icons.at(-1)].map((icon,i)=>({id:'c'+i,host_id:'h',icon,name:'Command '+i,command:'true'}));
    await kit.withPage('en-US',call=>{
        if(call.endpoint==='automation/rules/list')return ok({rules});
        if(call.endpoint==='ssh/hosts/list')return ok({hosts:[{id:'h',host:'192.0.2.1',username:'test',port:22}]});
        if(call.endpoint==='ssh/commands/list')return ok({commands});
        if(call.endpoint==='ui/widgets/get')return ok({widgets:[],refresh_interval:5000});
        return d.respond(call);
    },async({page})=>{
        await page.route('**/api/v1/file/download?*',route=>route.fulfill({headers,body:svg}));
        async function checkIcons(selector,count){
            const icons=page.locator(selector);
            assert.equal(await icons.count(),count);
            await page.waitForFunction(sel=>[...document.querySelectorAll(sel)].some(e=>e.querySelector('img')?.naturalWidth>0),selector);
            for(const theme of ['light','dark']){
                await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
                const styles=await icons.evaluateAll(nodes=>nodes.map(node=>{
                    const box=getComputedStyle(node), glyph=node.firstElementChild;
                    const style=getComputedStyle(glyph);
                    const content=glyph.tagName==='IMG' ? style.filter==='none' :
                        glyph.tagName==='SPAN' ? style.filter==='grayscale(1)' : style.stroke===getComputedStyle(document.body).color;
                    return [box.backgroundImage,box.backgroundColor,box.borderTopWidth,box.filter,content];
                }));
                for(const style of styles)assert.deepEqual(style,['none','rgba(0, 0, 0, 0)','0px','none',true],selector+' '+theme);
            }
        }
        await page.evaluate(async()=>{await loadSystemPage();stopSystemPageTimers();await refreshQuickActions();});
        await checkIcons('.quick-action-head > :first-child',rules.length);
        await page.evaluate(()=>loadAutomationPage());
        await checkIcons('.sc-top > :first-child',rules.length);
        await page.evaluate(()=>loadCommandsPage());
        await checkIcons('.host-card > :first-child, .command-icon',commands.length+1);
        assert.equal(await page.locator('.command-icon use').first().getAttribute('href'),'#ri-rocket-line');
    });
});

for (const language of ['zh-CN','en-US']) {
    test(`${language}: authenticated file icons, sandboxed SVG and original file download remain usable`,async()=>{
        const base=fixture();
        await kit.withPage(language,base.respond,async({page})=>{
            await prepare(page);
            const requests=[];
            await page.route('**/api/v1/file/download?*',async route=>{
                const request=route.request(),url=new URL(request.url()),path=url.searchParams.get('path');
                requests.push({url:url.href,authorization:request.headers().authorization,path});
                if(path.includes('missing'))return route.fulfill({status:404,contentType:'application/json',body:'{"error":"File not found"}'});
                await route.fulfill({status:200,headers,body:path.includes('invalid')?'<html>not an image</html>':svg});
            });
            const path='/sdcard/images/例 图+"1.svg';
            await page.evaluate(path=>{
                selectedHostId='file-fixture';sshCommands[selectedHostId]=[{id:'icon',name:'Existing command',command:'printf ok',icon:path}];refreshCommandsList();
                updateCmdIconPreview(path);updateRuleIconPreview(path);
            },path);
            await page.waitForFunction(()=>['#commands-list .command-icon img','#cmd-icon-preview img','#rule-icon-preview img'].every(selector=>document.querySelector(selector)?.naturalWidth>0));
            await page.waitForFunction(()=>fileUrls.revoked.length===3);
            assert.equal(requests.length,3);
            for(const request of requests){assert.equal(request.authorization,'Bearer synthetic-file-session-A');assert.equal(request.path,path);assert.deepEqual([...new URL(request.url).searchParams.keys()],['path']);assert(!request.url.includes('synthetic-file-session'));}
            assert.equal(await page.evaluate(()=>window.__privateFileExecuted),undefined);
            const downloadPromise=page.waitForEvent('download');
            const downloadable='/sdcard/例 图+1.svg';
            assert.deepEqual(await page.evaluate(path=>downloadFile(path,true),downloadable),{started:true});
            const download=await downloadPromise;assert.equal(download.suggestedFilename(),'例 图+1.svg');assert.equal(await download.failure(),null);
            await page.evaluate(()=>{updateCmdIconPreview('/sdcard/missing.svg');updateRuleIconPreview('/sdcard/invalid.svg');sshCommands[selectedHostId][0].icon='/sdcard/missing.svg';refreshCommandsList();});
            await page.waitForFunction(()=>document.querySelector('#cmd-icon-preview .preview-placeholder')&&document.querySelector('#rule-icon-preview .preview-placeholder')&&!document.querySelector('#commands-list [data-command-image-note]').hidden);
            assert.equal(await page.locator('#cmd-icon-preview').innerText(),language==='zh-CN'?'加载失败':'Could not load the icon preview.');
            await page.waitForFunction(()=>fileUrls.created.length===fileUrls.revoked.length);
            assert.equal(await page.evaluate(()=>window.__privateFileExecuted),undefined);
        });
    });
    test(`${language}: late private image cannot update a removed node or changed login`,async()=>{
        const base=fixture();
        await kit.withPage(language,base.respond,async({page})=>{
            await prepare(page);
            const holds=new Map();
            await page.route('**/api/v1/file/download?*',async route=>{
                const path=new URL(route.request().url()).searchParams.get('path'),hold=holds.get(path);
                if(hold){hold.seen.resolve();await hold.release.promise;}
                await route.fulfill({status:200,headers,body:svg});
            });
            for(const mode of ['login','removed']){
                const path=`/sdcard/late-${mode}.svg`,hold={seen:deferred(),release:deferred()};holds.set(path,hold);
                await page.evaluate(path=>{const image=document.createElement('img');image.id='late-file-icon';document.body.appendChild(image);window.lateFileLoad=loadFileIcon(image,path,()=>{window.staleFileFailure=true;});},path);
                await hold.seen.promise;
                await page.evaluate(mode=>{if(mode==='login')api.token='synthetic-file-session-B';else document.getElementById('late-file-icon').remove();},mode);
                hold.release.resolve();await page.evaluate(()=>window.lateFileLoad);
                assert.equal(await page.evaluate(()=>fileUrls.created.length),0);assert.equal(await page.evaluate(()=>window.staleFileFailure),undefined);
                await page.evaluate(()=>document.getElementById('late-file-icon')?.remove());
            }
            await page.evaluate(()=>{updateCmdIconPreview('/sdcard/current.svg');});
            await page.waitForFunction(()=>document.querySelector('#cmd-icon-preview img')?.naturalWidth>0&&fileUrls.revoked.length===1);
            assert.equal(await page.evaluate(()=>fileUrls.created.length),1);
        });
    });
}
