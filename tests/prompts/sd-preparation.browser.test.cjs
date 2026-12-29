// Real WebUI, local in-memory device responses. Never access a card or a controller.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const kit = require('./pagekit.cjs');
kit.install();
const card = '1234-ABCD';

async function files(lang, role, state, run) {
    const mounted = () => state.media === 'mounted';
    let operation;
    const ok = data => ({code:0,data});
    const respond = ({endpoint,params}) => {
        if (endpoint === 'automation/config/status') return ok({source:state.source || 'internal', maintenance_locked:state.locked});
        if (endpoint === 'storage/unmount') {
            state.ejects = (state.ejects || 0) + 1;
            if (state.busy) return {code:7,error:'sd_font_in_use'};
            state.media='mountable';
            return state.ejectError || ok({status:'unmounted'});
        }
        if (endpoint === 'storage/status') return ok({sd:{mounted:mounted()}});
        if (endpoint === 'storage/mount') {state.mounts=(state.mounts||0)+1;state.media='mounted';return ok({});}
        if (endpoint === 'storage/list') return ok({entries:params.path==='/sdcard/config'
            ? [{type:'dir',name:'automation'}] : []});
        if (endpoint === 'storage/sd/inspect') {
            if (state.blocked) return ok({media_state:'busy',mounted:true,actions:{fill:false,format:false}});
            if (state.running) return ok({operation:{mode:'format',phase:'format',running:true,seq:17,card_id:card}});
            if (operation) {
                state.media = state.failed==='mount'?'mountable':'mounted';
                operation = {...operation, running:false, phase:'done',result:'success',
                    completed_phases:['prepare','format','mount','fill','verify'],created:['backups'],kept:[],conflicts:[]};
                if (state.failed) Object.assign(operation,{result:'partial',failed_phase:state.failed,phase:state.failed,
                    completed_phases:state.failed==='mount'?['prepare','format']:['prepare'],
                    reason:state.failed==='mount'?'mount_failed':'sd_write_interrupted',failed_item:'config/automation'});
            }
            return ok({card_id:card,capacity_bytes:32000000000,used_bytes:1234,free_bytes:31000000000,
                media_state:state.media,mounted:mounted(),actions:{fill:mounted(),format:role==='root'&&!state.locked},
                maintenance_locked:state.locked, filesystem:mounted()?'FAT32':null,operation,missing_count:operation?0:1,
                manifest:[{path:'backups',type:'dir',status:operation?'kept':'missing'}]});
        }
        if (endpoint === 'storage/sd/prepare') {
            operation = {seq:37,mode:params.mode,card_id:card,running:true,phase:'prepare'};
            if (params.mode === 'fill') return respond({endpoint:'storage/sd/inspect'});
            return ok({operation});
        }
    };
    await kit.withPage(lang, respond, async ({page,calls,errors}) => {
        page.setDefaultTimeout(4200);
        await page.evaluate(role=>{
            api.token='fixture';api.username=role;api.level=role;
            closeLoginModal();router.navigate('/files');
        },role);
        await page.waitForSelector('#file-list');
        await run(page,()=>calls.filter(c=>c.endpoint==='storage/sd/prepare'),calls);
        assert.deepEqual(errors,[]);
    });
}
for (const lang of ['zh-CN','en-US']) {
    const eject = '#storage-controls [data-storage=unmount]';
    const confirm = '.confirm-sheet button[data-r="1"]';
    test(lang+' SD automation requires unlocked Root and an explicit choice', async()=>{
        const state={media:'mounted',source:'sd',locked:true};
        await files(lang,'root',state,async p=>{
            await p.click(eject);
            await p.waitForFunction(()=>document.body.innerText.includes(t('filePage.ejectDenied')));
            assert.equal(await p.locator(confirm).count(),0);
            state.locked=false;
            await p.click(eject);
            await p.waitForSelector(confirm);
            assert.match(await p.locator('.confirm-sheet').innerText(),/自动化|Automation/);
            await p.click('.confirm-sheet button[data-r="0"]');
            assert(!state.ejects);
            await p.click(eject);
            await p.click(confirm);
            await p.waitForFunction(()=>document.body.innerText.includes(t('filePage.unmountSdSuccess')));
            assert.equal(state.ejects,1);
        });
    });
    for (const ejectError of [{code:2,error:'SD card not mounted'}, {code:7,error:'result_unknown'}]) {
        test(lang+' rechecks an unconfirmed eject without replaying it: '+ejectError.error,async()=>{
            const state={media:'mounted',ejectError};
            await files(lang,'admin',state,async(p,_,calls)=>{
                await p.click(eject);
                await p.click(confirm);
                await p.waitForSelector('#file-list [data-action=triggerUnmountedInspect]');
                const after=calls.slice(calls.findIndex(c=>c.endpoint==='storage/unmount'));
                assert.equal(state.ejects,1);
                assert.equal(after.filter(c=>c.endpoint==='storage/status').length,1);
                assert(!state.mounts);
                assert(await p.evaluate(()=>document.body.innerText.includes(t('failure.ops.file.unmountsd.unknown')) &&
                    !document.body.innerText.includes(t('filePage.unmountSdSuccess'))));
            });
        });
    }
    test(lang+' Admin can eject with internal settings, never override active use',async()=>{
        const state={media:'mounted',source:'sd',busy:true};
        await files(lang,'admin',state,async p=>{
            await p.click(eject);
            await p.waitForFunction(()=>document.body.innerText.includes(t('filePage.ejectDenied')));
            assert(!state.ejects);
            state.source='internal';
            await p.click(eject);
            await p.click(confirm);
            await p.waitForFunction(()=>document.body.innerText.includes(t('failure.reasons.sd_font_in_use.why')));
            assert.equal(state.ejects,1);
            assert(await p.isVisible(eject));
            assert.equal(await p.locator('.confirm-sheet').count(),0);
        });
    });

    test(lang+' six categories keep the managed automation folder under config',async()=>{
        await files(lang,'admin',{media:'mounted'},async(p,writes)=>{
            const nav=p.locator('#files-nav-body .spaces .files-nav-item');
            assert.equal(await nav.count(),6);
            for (const dir of ['images','fonts','logs','backups','recovery','config']) {
                await nav.and(p.locator(`[data-path="/sdcard/${dir}"]`)).click();
                await p.locator(`.files-path-note[title="/sdcard/${dir}"]`).waitFor();
            }
            await p.click('#file-list [data-name="automation"] .file-name-btn');
            await p.waitForSelector('#files-context-strip.managed');
            await p.waitForSelector('#file-list .files-empty');
            assert.equal(await nav.and(p.locator('.on')).count(),1);
            assert.equal(await nav.and(p.locator('.on')).getAttribute('data-path'),'/sdcard/config');
            assert.equal(await p.locator('#file-list .btn-empty-upload').count(),0);
            assert(!(await p.locator('#file-list').innerText()).includes(await p.evaluate(()=>t('filePage.emptyDropHint'))));
            assert.equal(writes().length,0);
        });
    });
    test(lang+' busy inspection has one explanation and never claims a missing card', async()=>{
        await files(lang,'admin',{media:'mounted',blocked:true},async(p,writes)=>{
            await p.click('#sd-manage-btn');
            await p.click('[data-sd-action=fill]');
            await p.waitForFunction(()=>document.body.innerText.includes(t('sdCard.reason_busy')));
            assert(!await p.evaluate(()=>document.body.innerText.includes(t('sdCard.reason_not_mounted'))));
            assert.equal(writes().length,0);
        });
    });
    test(lang+' reopen active format from unmounted view without another write',async()=>{
        await files(lang,'root',{media:'unmounted',running:true},async(p,writes)=>{
            for(let i=0;i<2;i++){
                await p.click('#file-list [data-action=triggerUnmountedInspect]');
                await p.click('#sd-fmt-hide');
            }
            assert.equal(writes().length,0);
        });
    });
    test(lang+' closing a slow inspection permits an immediate new request',async()=>{
        await files(lang,'root',{media:'mounted'},async(p,writes)=>{
            let resume;
            const wait=new Promise(done=>{resume=done;});
            await p.route('**/storage/sd/inspect',async route=>{await wait;await route.continue();},{times:1});
            await p.click('#sd-manage-btn');
            const pending=p.waitForRequest('**/storage/sd/inspect');
            await p.click('[data-sd-action=fill]');
            await pending;
            await p.keyboard.press('Escape');
            try {
                await p.click('#sd-manage-btn');
                await p.click('[data-sd-action=format]');
                await p.waitForSelector('#sd-format-ack',{state:'attached'});
            } finally {resume();}
            assert.equal(await p.locator('#sd-format-dialog').count(),1);
            assert.equal(writes().length,0);
        });
    });
    test(lang+' Root confirms one erase, disconnection only checks that operation', async()=>{
        await files(lang,'root',{media:'filesystem_unavailable'},async(p,writes)=>{
            await p.setViewportSize({width:390,height:844});
            await p.click('#file-list [data-action=triggerUnmountedInspect]');
            await p.click('#sd-unmounted-format-btn');
            assert.equal(await p.isDisabled('#sd-fmt-submit'),true);
            assert.equal(await p.locator('#sd-format-ack [role=checkbox]').isChecked(),false);
            assert.equal(await p.evaluate(()=>document.activeElement.id),'sd-fmt-cancel');
            await p.click('#sd-fmt-cancel');
            assert.equal(writes().length,0);
            await p.click('#sd-unmounted-format-btn');
            await p.click('#sd-format-ack label');
            await p.route('**/storage/sd/inspect?status=1',route=>route.abort('failed'));
            await p.click('#sd-fmt-submit');
            await p.waitForSelector('#sd-fmt-recheck');
            await p.unroute('**/storage/sd/inspect?status=1');
            await p.click('#sd-fmt-recheck');
            await p.waitForSelector('#sd-fmt-open-root');
            assert.deepEqual(writes().map(c=>c.params),[{mode:'format',card_id:card,confirm_erase:true}]);
        });
    });
    test(lang+' Admin can fill missing items without erase access',async()=>{
        await files(lang,'admin',{media:'mounted'},async(p,writes)=>{
            await p.waitForSelector('#storage-controls [data-storage=unmount]');
            await p.click('#sd-manage-btn');
            assert.equal(await p.locator('[data-sd-action=format]').count(),0);
            await p.click('[data-sd-action=fill]');
            await p.click('#sd-fill-submit');
            await p.waitForSelector('#sd-fill-done');
            assert.deepEqual(writes().map(c=>c.params),[{mode:'fill',card_id:card}]);
        });
    });
    test(lang+' partial fill keeps the failed directory visible and does not retry',async()=>{
        await files(lang,'admin',{media:'mounted',failed:'fill'},async(p,writes)=>{
            await p.click('#sd-manage-btn');
            await p.click('[data-sd-action=fill]');
            await p.click('#sd-fill-submit');
            await p.waitForSelector('#sd-fill-done');
            const content=await p.locator('#sd-fill-dialog').innerText();
            assert.match(content,/config\/automation/);
            assert.match(content,/backups/);
            assert.equal(writes().length,1);
        });
    });
    test(lang+' a failed remount retries only mount',async()=>{
        const state={media:'filesystem_unavailable',failed:'mount'};
        await files(lang,'root',state,async(p,writes)=>{
            await p.click('#file-list [data-action=triggerUnmountedInspect]');
            await p.click('#sd-unmounted-format-btn');
            await p.waitForSelector('#sd-format-ack',{state:'attached'});
            assert.match(await p.locator('#sd-format-dialog').innerText(),/7 (个目录|folders)/);
            await p.click('#sd-format-ack label');
            await p.click('#sd-fmt-submit');
            await p.click('#sd-fmt-go-fill');
            await p.waitForSelector('#storage-controls [data-storage=unmount]');
            assert.equal(state.mounts,1);
            assert.equal(writes().length,1);
        });
    });
    test(lang+' power stays in the bottom stack above a file dialog and low-priority notices',async()=>{
        await files(lang,'root',{media:'mounted'},async(p)=>{
            await p.waitForSelector('#storage-controls [data-storage=unmount]');
            await p.click('#sd-manage-btn');
            await p.click('[data-sd-action=fill]');
            await p.waitForSelector('#sd-fill-submit');
            await p.evaluate(()=>{
                for (const countdown of [12,11,10]) handlePowerEvent({state:'LOW_VOLTAGE',voltage:11.2,countdown});
                for (let i=0;i<4;i++)showToast('ok'+i,'success');
                showFailureToast('check','diagnostics');
            });
            const notice=p.locator('[data-slot=toast-region] .device-notice.show[data-power]');
            await notice.waitFor();
            assert.equal(await notice.count(),1);
            assert(await notice.evaluate(el=>!el.inert && el.getBoundingClientRect().height>0));
            assert.match(await notice.textContent(),/11.20/);
            await p.click('#toast .toast-more');
            assert(await p.locator('#toast .toast-detail').isVisible());
            await p.evaluate(()=>handlePowerEvent({state:'SHUTDOWN',voltage:10.5}));
            await p.locator('#toast .toast-detail').waitFor({state:'hidden'});
            await p.waitForFunction(()=>{
                const alert=document.querySelector('[data-power="shutdownStarted"]');
                if(!alert||alert.closest('[inert]'))return false;
                const {x,y,width,height}=alert.getBoundingClientRect();
                return alert.contains(document.elementFromPoint(x+width/2,y+height/2));
            });
            await p.click('#toast .toast-more');
            assert(await notice.isVisible());
            await p.click('[data-glass-toast]:has(#toast) > button[aria-label]');
            await p.focus('#sd-fill-submit');
            await p.keyboard.press('Escape');
            await p.waitForSelector('[data-slot=toast-region] .device-notice.show[data-power]');
            await p.evaluate(()=>{
                showToast('check','error',8000);
                handlePowerEvent({state:'NORMAL',event:'recovery_complete',voltage:12.7});
            });
            assert.match(await p.locator('.device-notice.show[data-power]').textContent(), /12.70/);
        });
    });
}
