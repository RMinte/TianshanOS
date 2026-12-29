import { ledDevices, writeLed } from "./dashboard.js"
import { animateSheetHeight } from "../shared/controls.js"
import { filterConfig, getParamLabel, paramLabels, openFilePickerFor } from "./matrix.js"
import { capturePageValidity } from "../config/store.js"
import { showOperationSummary } from "../files/directory.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

// =========================================================================
//                         LED 页面
// =========================================================================

// LED 取色：h 0–359，s 0–100，V 固定 100%（亮度由亮度条单独控制）
function hsvToHex(h, s) {
    const S = s / 100, f = n => { const k = (n + h / 60) % 6; return 1 - S * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function hexToHs(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: Math.round(h * 60) % 360, s: max ? Math.round(d / max * 100) : 0 };
}
function ledDisplayName(name){
    const key={touch:'ledPage.nameTouch',board:'ledPage.nameBoard',matrix:'ledPage.nameMatrix'}[name.toLowerCase()];
    return key?t(key):name.charAt(0).toUpperCase()+name.slice(1);
}
function defaultEffectColor(effect) {
    return effect==='rain' ? '#6496ff' : '#ffffff';
}
function lightModel(dev){
    const name=dev.name,current=dev.current||{};
    const description=t({board:'ledPage.descBoard',touch:'ledPage.descTouch',matrix:'ledPage.descMatrix'}[name.toLowerCase()]||'ledPage.deviceDefault');
    const {h,s}=hexToHs(current.color ?? defaultEffectColor(current.animation));
    return {name,label:ledDisplayName(name),description,brightness:dev.brightness??0,h:s===0?(dev.hue??h):h,s,
        matrix:name==='matrix'||dev.layout==='matrix',...lightStatus(current.on,current.animation)};
}
function lightStatus(on,effect){
    return {on,status:on===undefined?t('common.unknown'):!on?t('ledPage.statusOff'):effect?effectDisplayName(effect):t('ledPage.statusOn')};
}
const lightHooks={open:openLedModal,stop:stopEffect,save:saveLedConfig,toggle:toggleLed,brightness:setBrightness,hex:hsvToHex,
    color(device,h,s){
        return quickFillColor(device,hsvToHex(h,s),h);
    }
};

function rgbToHex(color) {
    const r = (color.r || 0).toString(16).padStart(2, '0');
    const g = (color.g || 0).toString(16).padStart(2, '0');
    const b = (color.b || 0).toString(16).padStart(2, '0');
    return '#' + r + g + b;
}

async function quickFillColor(device, color, hue) {
    try {
        if (!await writeLed(device, async () => requireApiSuccess(await api.ledFill(device, color), 'led.fill'),
            {on:true,content:{animation:'solid',speed:50,color},hue})) return;
        showToast(t('toast.ledFilled', { device: getDeviceDescription(device), color }), 'success');
    } catch (error) {
        reportFailure({ op: 'led.fill', error, write: true });
        return false;
    }
}

function powerLed(device, on) {
    if (currentLedModal.device === device) clearTimeout(effectPreviewDebounce);
    return writeLed(device, async () => on
        ? requireApiSuccess(await api.ledFill(device, '#ffffff'), 'led.fill')
        : requireApiSuccess(await api.call('led.clear', {device, off:true}, 'POST'), 'led.clear'),
        on ? {on,wake:true,content:{animation:'solid',speed:50,color:'#ffffff'}} : {on});
}

let ledClearSession = null;
async function allLedsOff() {
    const session = api.token;
    if (!session || ledClearSession === session || !ledDevices.size) return;
    const pageCurrent = capturePageValidity();
    ledClearSession = session;
    try {
        let success = 0;
        const failures = [];
        for (const dev of [...ledDevices.values()]) {
            try {
                await powerLed(dev.name, false);
            } catch (error) {
                if (api.token !== session) return;
                failures.push({path: dev.name, message: failureText({ op: 'led.clear', error, endpoint: 'led.clear', write: true })});
                continue;
            }
            if (api.token !== session) return;
            success++;
        }
        if (pageCurrent()) showOperationSummary('promptRepair.ledSummary', success, failures);
    } finally {
        if (ledClearSession === session) ledClearSession = null;
    }
}

// LED 模态框存储
let currentLedModal = { device:null, type:null, edit:null };
let selectedModalFilter = null;

function effectFields(record) {
    const {animation:effect,speed,color} = record?.beforeFill ?? record?.current ?? {};
    return {effect:effect || '',speed:speed || 50,color:colorSupportedEffects.includes(effect) ? color : undefined};
}

function syncLedEditor(record) {
    if (currentLedModal.device !== record.name) return;
    const patch = {enabled:record.current?.on};
    if (!currentLedModal.edit) Object.assign(patch, effectFields(record));
    const shown = Tianshan.readLightEditor();
    if (Object.keys(patch).some(key => patch[key] !== shown[key])) Tianshan.lightEditor(patch);
}

// 打开 LED 模态框（矩阵屏有 5 个标签，其它设备只有程序动画）
function openLedModal(device, type) {
    endLedPreviews();
    const prevDevice = currentLedModal.device;
    currentLedModal = { device, type, edit:prevDevice===device ? currentLedModal.edit : null };
    ccInitialConfig = null;
    selectedModalFilter = null;

    const deviceName = ledDisplayName(device);
    const deviceData = ledDevices.get(device);
    const isMatrix = device === 'matrix' || deviceData?.layout === 'matrix';
    const titleText = `${t('led.settingsTitle')} · ${type === 'colorcorrection' ? t('ledPage.colorCorrectionTitle') : deviceName}`;
    const modal = document.getElementById('led-modal');
    const sheetEl = modal.querySelector(':scope > .sheet');
    if (!prevDevice) router.navigation.onDispose(closeLedModal);
    const render=()=>Tianshan.lightEditor({
        device,type,title:titleText,matrix:isMatrix,actions:editorActions,
        effects:deviceData?.effects||[],enabled:deviceData?.current?.on,
        ...(currentLedModal.edit ? {} : effectFields(deviceData)),
        filter:'',params:[],fonts:undefined,qr:false,cc:undefined
    });
    if(prevDevice===device&&sheetEl&&isMatrix)animateSheetHeight(sheetEl,render,{resetScroll:true});
    else render();

    // 加载字体列表（如果是文本模态框）
    if (type === 'text') {
        loadFontListForModal();
    }

    // 加载色彩校正配置
    if (type === 'colorcorrection') {
        loadColorCorrectionConfig();
    }
}

// 关闭 LED 模态框
function closeLedModal() {
    endLedPreviews();
    Tianshan.lightEditor(null);
    currentLedModal = { device:null, type:null, edit:null };
    selectedModalFilter = null;
}

function changePanel(patch){
    animateSheetHeight(document.querySelector('#led-modal > .sheet'),()=>Tianshan.lightEditor(patch));
}
function selectEffectInModal(device,effect){
    changePanel(colorSupportedEffects.includes(effect) ? {effect} : {effect,color:undefined});
    previewEffectFromModal(device);
}

async function toggleLedFromModal(device,enabled){
    if (enabled && Tianshan.readLightEditor().effect) await applyEffectFromModal(device);
    else await toggleLed(device,enabled);
}

function updateEffectSliderValue(device, value) {
    Tianshan.lightEditor({speed:Number(value)});
    previewEffectFromModal(device);
}

let effectPreviewDebounce = null;
function previewEffectFromModal(device) {
    currentLedModal.edit = {};
    clearTimeout(effectPreviewDebounce);
    effectPreviewDebounce = setTimeout(() => startEditorEffect(device,true), 200);
}

function resetEffectFromModal(device) {
    Tianshan.lightEditor({speed:50,color:undefined});
    showToast(t('ledPage.ccResetSuccess'), 'success');
    previewEffectFromModal(device);
}

function applyEffectFromModal(device) {
    clearTimeout(effectPreviewDebounce);
    return startEditorEffect(device,false);
}

async function startEditorEffect(device,preview) {
    if (preview && !ledDevices.get(device)?.current?.on) return;
    const {effect,speed,color} = Tianshan.readLightEditor();
    if (!effect) {
        if (!preview) showToast(t('toast.selectAnimation'), 'warning');
        return;
    }
    const params = colorSupportedEffects.includes(effect) && color ? {speed,color} : {speed};
    const owner = currentLedModal;
    const edit = owner.edit;
    try {
        const changed = await writeLed(device, async () =>
            requireApiSuccess(await api.ledEffectStart(device,effect,params), 'led.effect.start'),
            {on:true,content:{animation:effect,...params}});
        if (changed && !preview && currentLedModal.device===device && currentLedModal.edit===edit)
            currentLedModal.edit = null;
        if (changed && !preview && owner===currentLedModal)
            showToast(t('toast.ledEffectStarted', { device:getDeviceDescription(device), effect }), 'success');
    } catch (error) {
        if (preview) console.warn('Effect preview failed:', error);
        else if (owner===currentLedModal) reportFailure({op:'led.starteffect', error, write:true});
    }
}

async function stopEffect(device) {
    const edit = currentLedModal.edit;
    if (currentLedModal.device === device) clearTimeout(effectPreviewDebounce);
    try {
        const changed = await writeLed(device, async () => requireApiSuccess(await api.ledEffectStop(device),'led.effect.stop'),
            {content:{animation:null,color:ledDevices.get(device)?.current?.color}});
        if (!changed) return;
        if (currentLedModal.device===device && currentLedModal.edit===edit) {
            currentLedModal.edit = null;
            Tianshan.lightEditor(effectFields(ledDevices.get(device)));
        }
        showToast(t('toast.ledEffectStopped', { device:getDeviceDescription(device) }), 'success');
    } catch (error) {
        reportFailure({ op:'led.stopeffect', error, write:true });
    }
}

function displayMatrix(endpoint,params,content) {
    return writeLed('matrix',async () => requireApiSuccess(await api.call(endpoint,params,'POST'),endpoint),
        {on:true,content});
}

// 模态框内显示图像
async function displayImageFromModal() {
    const path = document.getElementById('modal-image-path')?.value;
    const center = document.getElementById('modal-image-center')?.checked;

    if (!path) {
        showToast(t('toast.enterImagePath'), 'warning');
        return;
    }

    try {
        if (!await displayMatrix('led.image', { device: 'matrix', path, center }, {animation:null})) return;
        showToast(t('toast.imageDisplayed'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.image', error: e, write: true });
    }
}

// 模态框内生成 QR 码
async function generateQrCodeFromModal() {
    const text = document.getElementById('modal-qr-text')?.value;
    const ecc = document.getElementById('modal-qr-ecc')?.value || 'M';
    const fg = document.getElementById('modal-qr-fg')?.value || '#ffffff';
    const bgImage = document.getElementById('modal-qr-bg-image')?.value || '';

    if (!text) {
        showToast(t('toast.enterTextToEncode'), 'warning');
        return;
    }

    try {
        if (!await displayMatrix('led.qrcode', { device: 'matrix', text, ecc, color: fg, bg_image: bgImage || undefined },
            {animation:null,color:fg})) return;
        showToast(t('toast.qrGenerated'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.qr', error: e, write: true });
    }
}

// 加载字体列表（模态框版本）
let fontRequest=0;
async function loadFontListForModal(){
    const owner=currentLedModal, request=++fontRequest;
    try{
        const result=await api.storageList('/sdcard/fonts');
        if(owner!==currentLedModal||request!==fontRequest)return;
        const fonts=(result.data?.entries||[]).filter(f=>!['dir','directory'].includes(f.type)&&/\.fnt$/i.test(f.name)).map(f=>f.name);
        Tianshan.lightEditor({fonts});
    }catch(e){
        if(owner===currentLedModal&&request===fontRequest)Tianshan.lightEditor({fonts:[]});
        console.error('加载字体失败:',e);
    }
}

// 模态框内显示文本
async function displayTextFromModal() {
    const text = document.getElementById('modal-text-content')?.value;
    const font = document.getElementById('modal-text-font')?.value;
    const align = document.getElementById('modal-text-align')?.value || 'center';
    const color = document.getElementById('modal-text-color')?.value || '#00ff00';
    const x = parseInt(document.getElementById('modal-text-x')?.value || '0');
    const y = parseInt(document.getElementById('modal-text-y')?.value || '0');
    const autoPos = document.getElementById('modal-text-auto-pos')?.checked;
    const scroll = document.getElementById('modal-text-scroll')?.value || 'none';
    const speed = parseInt(document.getElementById('modal-text-speed')?.value || '50');
    const loop = document.getElementById('modal-text-loop')?.checked;

    if (!text) {
        showToast(t('toast.enterTextToDisplay'), 'warning');
        return;
    }

    try {
        const params = {
            device: 'matrix',
            text,
            align,
            color,
            scroll: scroll !== 'none' ? scroll : undefined,
            speed,
            loop
        };
        // 只有当用户选择了字体时才传递 font 参数
        if (font && font !== '') {
            params.font = font;
        }
        if (!autoPos) {
            params.x = x;
            params.y = y;
        }
        if (!await displayMatrix('led.text', params)) return;
        showToast(t('toast.textDisplayed'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.text', error: e, write: true });
    }
}

// 模态框内停止文本
async function stopTextFromModal() {
    try {
        requireApiSuccess(await api.call('led.text.stop', { device: 'matrix' }, 'POST'), 'call');
        showToast(t('toast.textScrollStopped'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.stoptext', error: e, write: true });
    }
}

// 模态框内选择滤镜
function selectFilterInModal(filter){
    selectedModalFilter=filter;
    const config=filterConfig[filter];
    const params=(config?.params||[]).map(key=>({key,label:getParamLabel(key),...paramLabels[key],value:config.defaults[key]??50}));
    changePanel({filter,params});
}

async function applyFilterFromModal() {
    if (!selectedModalFilter) {
        showToast(t('toast.selectFilter'), 'warning');
        return;
    }

    // \u6536\u96c6\u6240\u6709\u53c2\u6570
    const params = { device: 'matrix', filter: selectedModalFilter };
    const config = filterConfig[selectedModalFilter];

    if (config && config.params) {
        config.params.forEach(param => {
            const input = document.getElementById(`modal-filter-${param}`);
            if (input) {
                let value = parseInt(input.value);
                // \u6839\u636e\u53c2\u6570\u7c7b\u578b\u8f6c\u6362\u503c
                if (param === 'saturation' || param === 'frequency') {
                    value = Math.round(value * 2.55); // 0-100 \u8f6c 0-255

                } else if (param === 'amount') {
                    value = value - 50; // 0-100 \u8f6c -50 to +50
                }
                params[param] = value;
            }
        });
    }

    try {
        requireApiSuccess(await api.call('led.filter.start', params, 'POST'), 'call');
        showToast(t('toast.filterApplied', { filter: filterDisplayName(params.filter) }), 'success');
    } catch (e) {
        reportFailure({ op: 'led.filterapply', error: e, write: true });
    }
}

// 模态框内停止滤镜
async function stopFilterFromModal() {
    try {
        requireApiSuccess(await api.call('led.filter.stop', { device: 'matrix' }, 'POST'), 'call');
        showToast(t('toast.filterStopped'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.filterstop', error: e, write: true });
    }
}

// ============================================================
// 色彩校正功能
// ============================================================

// 保存进入模态框时的初始配置（用于重置）
let ccInitialConfig = null;

// 防抖定时器
let ccPreviewDebounce = null;
let ccPreviewActive = false;
let ccWrite = Promise.resolve();

// Keep apply/restore behind an in-flight preview, even on slow links.
function writeColorCorrection(config) {
    const send = () => api.ledColorCorrectionSet(config);
    ccWrite = ccWrite.then(send, send);
    return ccWrite;
}

function endLedPreviews() {
    clearTimeout(effectPreviewDebounce);
    clearTimeout(ccPreviewDebounce);
    if (!ccPreviewActive) return;
    ccPreviewActive = false;
    // The device merges a partial preview with its latest saved config.
    writeColorCorrection({ preview: true })
        .then(result => requireApiSuccess(result, 'ledColorCorrectionSet'))
        .catch(error => reportFailure({ op: 'led.ccreset', error, write: true }));
}

// 更新滑块值显示并实时预览
function updateCcSliderValue(elementId, value) {
    // 防抖实时预览（200ms 延迟）
    if (ccPreviewDebounce) clearTimeout(ccPreviewDebounce);
    ccPreviewDebounce = setTimeout(() => {
        previewColorCorrection();
    }, 200);
}

// 实时预览色彩校正（不保存到 NVS）
async function previewColorCorrection() {
    if (!ccInitialConfig) return;
    clearTimeout(ccPreviewDebounce);
    const config = buildCcConfigFromUI();
    try {
        ccPreviewActive = true;
        requireApiSuccess(await writeColorCorrection({ ...config, preview: true }), 'ledColorCorrectionSet');
    } catch (e) {
        console.warn('Preview failed:', e);
    }
}

// 从 UI 构建配置对象
function buildCcConfigFromUI() {
    return {
        enabled: document.getElementById('cc-enabled')?.checked || false,
        white_point: {
            r: parseFloat(document.getElementById('cc-wp-r')?.value || 100) / 100,
            g: parseFloat(document.getElementById('cc-wp-g')?.value || 100) / 100,
            b: parseFloat(document.getElementById('cc-wp-b')?.value || 100) / 100,
            enabled: true
        },
        gamma: {
            value: parseFloat(document.getElementById('cc-gamma')?.value || 100) / 100,
            enabled: true
        },
        brightness: {
            factor: parseFloat(document.getElementById('cc-brightness')?.value || 100) / 100,
            enabled: true
        },
        saturation: {
            factor: parseFloat(document.getElementById('cc-saturation')?.value || 100) / 100,
            enabled: true
        }
    };
}

// 加载色彩校正配置
async function loadColorCorrectionConfig() {
    const owner=currentLedModal;
    try {
        await ccWrite.catch(() => {});
        const result = requireApiSuccess(await api.ledColorCorrectionGet(), "led.color_correction.get");
        if(owner!==currentLedModal)return;
        if (result.code === 0 && result.data) {
            const config = result.data;

            // 保存初始配置（用于重置）
            ccInitialConfig = JSON.parse(JSON.stringify(config));

            // 更新 UI
            applyCcConfigToUI(config);
        }
    } catch (e) {
        if (owner===currentLedModal) reportFailure({error:e,endpoint:'led.color_correction.get',write:false});
    }
}

// 将配置应用到 UI
function applyCcConfigToUI(config) {
    const wp=config.white_point||{},gamma=config.gamma||{};
    Tianshan.lightEditor({cc:{enabled:!!config.enabled,values:{
        'wp-r':wp.red_scale??wp.r??1,'wp-g':wp.green_scale??wp.g??1,'wp-b':wp.blue_scale??wp.b??1,
        gamma:gamma.gamma??gamma.value??1,brightness:config.brightness?.factor??1,saturation:config.saturation?.factor??1
    }}});
}

async function applyColorCorrection() {
    if (!ccInitialConfig) return;
    const owner=currentLedModal;
    clearTimeout(ccPreviewDebounce);
    const config = buildCcConfigFromUI();

    try {
        // 先应用配置
        const request = writeColorCorrection(config);
        const result = await request;
        if (owner!==currentLedModal) return;
        if (result.code === 0) {
            if (ccWrite === request) ccPreviewActive = false;
            // 更新初始配置为当前配置
            ccInitialConfig = JSON.parse(JSON.stringify(config));
            showToast(t('ledPage.ccApplySuccess'), 'success');
        } else {
            reportFailure({ op: 'led.ccapply', result, write: true });
        }
    } catch (e) {
        if (owner===currentLedModal) reportFailure({ op: 'led.ccapply', error: e, write: true });
    }
}

// 重置色彩校正配置（恢复到进入模态框时的状态）
async function resetColorCorrection() {
    clearTimeout(ccPreviewDebounce);
    if (!ccInitialConfig) {
        showToast(t('promptRepair.noInitialColor'), 'error');
        return;
    }

    const owner = currentLedModal;
    try {
        // 恢复初始配置到 UI
        applyCcConfigToUI(ccInitialConfig);

        const request = writeColorCorrection({ preview: true });
        const result = await request;
        if (owner!==currentLedModal || ccWrite!==request) return;
        if (result.code === 0) {
            ccPreviewActive = false;
            showToast(t('ledPage.ccResetSuccess'), 'success');
        } else {
            reportFailure({ op: 'led.ccreset', result, write: true });
        }
    } catch (e) {
        if (owner===currentLedModal) reportFailure({ op: 'led.ccreset', error: e, write: true });
    }
}

// 导出色彩校正配置到 SD 卡
async function ccExport() {
    try {
        const result = await api.ledColorCorrectionExport();
        if (result.code === 0) {
            showToast(t('ledPage.ccExportSuccess'), 'success');
        } else {
            reportFailure({ op: 'ledpage.ccexportfailed', result, write: false });
        }
    } catch (e) {
        reportFailure({ op: 'ledpage.ccexportfailed', error: e, write: false });
    }
}

// 从 SD 卡导入色彩校正配置
async function ccImport() {
    const owner=currentLedModal;
    endLedPreviews();
    await ccWrite.catch(() => {});
    try {
        if (owner!==currentLedModal) return;
        const result = await api.ledColorCorrectionImport();
        if (owner!==currentLedModal) return;
        if (result.code === 0) {
            ccInitialConfig = null;
            Tianshan.lightEditor({cc:undefined});
            await loadColorCorrectionConfig();
            if (owner!==currentLedModal || !ccInitialConfig) return;
            showToast(t('ledPage.ccImportSuccess'), 'success');
        } else {
            if (owner===currentLedModal) reportFailure({ op: 'led.ccimport', result, write: true });
        }
    } catch (e) {
        if (owner===currentLedModal) reportFailure({ op: 'led.ccimport', error: e, write: true });
    }
}

function getDeviceDescription(name) {
    const keys = { 'touch': 'ledPage.deviceTouch', 'board': 'ledPage.deviceBoard', 'matrix': 'ledPage.deviceMatrix' };
    return t(keys[name.toLowerCase()] || 'ledPage.deviceDefault');
}

/** 动画名称首字母大写（用于更多动画弹窗展示） */
function filterDisplayName(name) {
    const keys = {"pulse": "ledPage.filterPulse", "breathing": "ledPage.filterBreathing", "blink": "ledPage.filterBlink", "wave": "ledPage.filterWave", "scanline": "ledPage.filterScanline", "glitch": "ledPage.filterGlitch", "rainbow": "ledPage.filterRainbow", "sparkle": "ledPage.filterSparkle", "plasma": "ledPage.filterPlasma", "sepia": "ledPage.filterSepia", "posterize": "ledPage.filterPosterize", "contrast": "ledPage.filterContrast", "invert": "ledPage.filterInvert", "grayscale": "ledPage.filterGrayscale"};
    return t(keys[name] || ({'fade-in':'promptRepair.filterFadeIn','fade-out':'promptRepair.filterFadeOut','color-shift':'promptRepair.filterColorShift'})[name] || 'promptRepair.unknownFilter');
}

function effectDisplayName(name) {
    if (!name) return '';
    return t('promptRepair.effect_' + (['rainbow','breathing','solid','sparkle','pulse','color_cycle','heartbeat','chase','comet','spin','breathe_wave','fire','rain','coderain','plasma','ripple'].includes(name) ? name : 'unknown'));
}

// 支持颜色参数的动画
const colorSupportedEffects = ['breathing', 'solid', 'rain'];

async function setBrightness(device, value) {
    try {
        if (!await writeLed(device,async () => requireApiSuccess(await api.ledBrightness(device,value),'led.brightness'),
            {brightness:value})) return;
        showToast(t('toast.ledBrightnessSet', { device:getDeviceDescription(device),value }), 'success');
    } catch (error) {
        reportFailure({op:'led.brightness',params:{device:getDeviceDescription(device)},error,write:true});
        return false;
    }
}

async function toggleLed(device, enabled) {
    const on = ledDevices.get(device)?.current?.on;
    if (on===undefined || on===enabled) return;
    const target = enabled ?? !on;
    try {
        if (await powerLed(device,target))
            showToast(t(target?'toast.ledTurnedOn':'toast.ledTurnedOff', {device:getDeviceDescription(device)}), 'success');
    } catch (error) {
        reportFailure({op:'led.toggle', error, write:true});
    }
}

async function saveLedConfig(device) {
    try {
        const response = requireApiSuccess(await api.call('led.save', {device}, 'POST'), 'led.save');
        const result = response.data || {};
        if (result.animation) {
            showToast(t('toast.ledConfigSavedWithAnim', { device: getDeviceDescription(device), animation: effectDisplayName(result.animation) }), 'success');
        } else {
            showToast(t('toast.ledConfigSaved', { device: getDeviceDescription(device) }), 'success');
        }
    } catch (e) {
        reportFailure({ op: 'led.saveconfig', error: e, write: true });
    }
}

const editorActions={
    openLedModal,closeLedModal,changePanel,openFilePickerFor,loadFontListForModal,
    effectDisplayName,filterDisplayName,colorSupportedEffects,defaultEffectColor,selectEffectInModal,toggleLedFromModal,
    updateEffectSliderValue,previewEffectFromModal,resetEffectFromModal,applyEffectFromModal,stopEffect,
    displayImageFromModal,generateQrCodeFromModal,displayTextFromModal,stopTextFromModal,
    selectFilterInModal,applyFilterFromModal,stopFilterFromModal,updateCcSliderValue,
    previewColorCorrection,applyColorCorrection,resetColorCorrection,ccExport,ccImport
};
export { editorActions,
    allLedsOff, applyCcConfigToUI, applyColorCorrection, applyEffectFromModal, applyFilterFromModal,
    buildCcConfigFromUI, ccExport, ccImport, ccInitialConfig, ccPreviewActive, ccPreviewDebounce,
    ccWrite, closeLedModal, colorSupportedEffects, currentLedModal, displayImageFromModal,
    displayTextFromModal, effectDisplayName, effectPreviewDebounce, endLedPreviews, filterDisplayName,
    lightModel, lightHooks, syncLedEditor, generateQrCodeFromModal, getDeviceDescription,
    hexToHs, hsvToHex,
    loadColorCorrectionConfig, loadFontListForModal, openLedModal,
    previewColorCorrection, previewEffectFromModal, quickFillColor, resetColorCorrection,
    resetEffectFromModal, rgbToHex, saveLedConfig, selectEffectInModal, selectFilterInModal,
    selectedModalFilter, setBrightness, stopEffect,
    stopFilterFromModal, stopTextFromModal, toggleLed,
    toggleLedFromModal,
    updateCcSliderValue, updateEffectSliderValue, writeColorCorrection
}
