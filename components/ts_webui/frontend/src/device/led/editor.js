import { animateSheetHeight } from "../shared/controls.js"
import { filterConfig, getParamLabel, paramLabels, openFilePickerFor } from "./matrix.js"
import { showOperationSummary } from "../files/directory.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

// =========================================================================
//                         LED 页面
// =========================================================================

// 存储设备信息
let ledDevices = {};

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
// 每台设备上次松手时的色相：白光（饱和度 0）读回后没有色相信息，刷新卡片时用它保持滑块位置
const ledHueMemory = {};
function lightModel(dev){
    const name=dev.name,current=dev.current||{};
    const description=t({board:'ledPage.descBoard',touch:'ledPage.descTouch',matrix:'ledPage.descMatrix'}[name.toLowerCase()]||'ledPage.deviceDefault');
    const {h,s}=hexToHs(rgbToHex(current.color||{r:255,g:255,b:255}));
    return {name,description,brightness:dev.brightness??0,h:s===0?(ledHueMemory[name]??h):h,s,
        matrix:name==='matrix'||dev.layout==='matrix',...lightStatus(!!current.on,current.animation)};
}
function lightStatus(on,effect){
    return {on,status:!on?t('ledPage.statusOff'):effect?effectDisplayName(effect):t('ledPage.statusOn')};
}
const lightHooks={open:openLedModal,stop:stopEffect,save:saveLedConfig,toggle:toggleLed,brightness:setBrightness,hex:hsvToHex,
    color(device,h,s){
        ledHueMemory[device]=h;
        return quickFillColor(device,hsvToHex(h,s));
    }
};

function rgbToHex(color) {
    const r = (color.r || 0).toString(16).padStart(2, '0');
    const g = (color.g || 0).toString(16).padStart(2, '0');
    const b = (color.b || 0).toString(16).padStart(2, '0');
    return '#' + r + g + b;
}

async function quickFillColor(device, color) {
    try {
        requireApiSuccess(await api.ledFill(device, color), 'ledFill');
        ledStates[device] = true;
        updateLedCardState(device, true, null);
        showToast(typeof t === 'function' ? t('toast.ledFilled', { device: getDeviceDescription(device), color }) : `${device} → ${color}`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.fill', error: e, write: true });
    }
}

async function allLedsOff() {
    const devices = window.ledDevicesCache || [];
    let success = 0; const failures = [];
    for (const dev of devices) {
        try {
            requireApiSuccess(await api.call('led.clear', {device: dev.name, off: true}, 'POST'), 'ledClear');
            success++;
            ledStates[dev.name] = false;
            updateLedCardState(dev.name, false);
        } catch (e) {
            failures.push({path: dev.name, message: failureText({ op: 'led.clear', error: e, endpoint: 'led.clear', write: true })});
        }
    }
    showOperationSummary('promptRepair.ledSummary', success, failures);
}

function updateLedCardState(device,isOn,effect){
    Tianshan.patchLight(device,lightStatus(!!isOn,effect));
}

// LED 模态框存储
let currentLedModal = { device: null, type: null };
let selectedModalFilter = null;

// 打开 LED 模态框（矩阵屏有 5 个标签，其它设备只有程序动画）
function openLedModal(device, type) {
    endLedPreviews();
    const prevDevice = currentLedModal.device;
    currentLedModal = { device, type };
    selectedModalFilter = null;

    const deviceName = device.charAt(0).toUpperCase() + device.slice(1);
    const deviceData = window.ledDevicesCache?.find(d => d.name === device);
    const isMatrix = device === 'matrix' || deviceData?.layout === 'matrix';
    const titleText = `${t('led.settingsTitle')} · ${type === 'colorcorrection' ? t('ledPage.colorCorrectionTitle') : deviceName}`;
    const modal = document.getElementById('led-modal');
    const sheetEl = modal.querySelector(':scope > .sheet');
    if (!prevDevice) router.navigation.onDispose(closeLedModal);
    const current=deviceData?.current||{};
    const render=()=>Tianshan.lightEditor({
        device,type,title:titleText,matrix:isMatrix,actions:editorActions,
        effects:deviceData?.effects||[],effect:current.animation||selectedEffects[device]||'',
        speed:current.speed||50,color:rgbToHex(current.color||{r:255,g:0,b:0}),enabled:!!ledStates[device],
        filter:'',params:[],fonts:undefined,qr:false,cc:undefined
    });
    if(current.animation)selectedEffects[device]=current.animation;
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
    currentLedModal = { device: null, type: null };
    selectedModalFilter = null;
}

function changePanel(patch){
    animateSheetHeight(document.querySelector('#led-modal > .sheet'),()=>Tianshan.lightEditor(patch));
}
function selectEffectInModal(device,effect){
    selectedEffects[device]=effect;
    changePanel({effect});
    previewEffectFromModal(device);
}

async function toggleLedFromModal(device,enabled){
    const owner=currentLedModal;
    if(enabled && selectedEffects[device])await applyEffectFromModal(device);
    else if(!!ledStates[device]!==enabled)await toggleLed(device);
    if(owner===currentLedModal)Tianshan.lightEditor({enabled:!!ledStates[device]});
}

// 更新特效滑块值并预览
function updateEffectSliderValue(device, value) {
    Tianshan.lightEditor({speed:Number(value)});
    // 实时预览
    previewEffectFromModal(device);
}

// 特效预览防抖
let effectPreviewDebounce = null;

// 实时预览特效
function previewEffectFromModal(device) {
    if (effectPreviewDebounce) clearTimeout(effectPreviewDebounce);
    effectPreviewDebounce = setTimeout(async () => {
        const effect = selectedEffects[device];
        if (!effect || !ledStates[device]) return;

        const speed = parseInt(document.getElementById(`modal-effect-speed-${device}`)?.value || '50');
        const color = document.getElementById(`modal-effect-color-${device}`)?.value || '#ff0000';

        try {
            const params = { speed };
            if (colorSupportedEffects.includes(effect)) {
                params.color = color;
            }
            // 预览使用 start 接口，但不显示成功 toast 以免干扰
            requireApiSuccess(await api.ledEffectStart(device, effect, params), 'ledEffectStart');

            // 更新卡片状态（静默更新）
            updateLedCardState(device, true, effect);
        } catch (e) {
            console.warn('Effect preview failed:', e);
        }
    }, 200);
}

// 重置特效设置
function resetEffectFromModal(device) {
    Tianshan.lightEditor({speed:50,color:'#ff0000'});
    showToast(t('ledPage.ccResetSuccess'), 'success');
    previewEffectFromModal(device);
}

// 模态框内应用动画
async function applyEffectFromModal(device) {
    clearTimeout(effectPreviewDebounce);
    const effect = selectedEffects[device];
    if (!effect) {
        showToast((typeof t === 'function' ? t('toast.selectAnimation') : '请先选择一个动画'), 'warning');
        return;
    }

    const speed = parseInt(document.getElementById(`modal-effect-speed-${device}`)?.value || '50');
    const color = document.getElementById(`modal-effect-color-${device}`)?.value || '#ff0000';

    try {
        const params = { speed };
        if (colorSupportedEffects.includes(effect)) {
            params.color = color;
        }
        requireApiSuccess(await api.ledEffectStart(device, effect, params), 'ledEffectStart');

        ledStates[device] = true;
        updateLedCardState(device, true, effect);

        showToast(typeof t === 'function' ? t('toast.ledEffectStarted', { device: getDeviceDescription(device), effect }) : `${device}: ${effect} 已启动`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.starteffect', error: e, write: true });
    }
}

// 模态框内停止动画
async function stopEffectFromModal(device) {
    clearTimeout(effectPreviewDebounce);
    try {
        requireApiSuccess(await api.ledEffectStop(device), 'ledEffectStop');
        delete selectedEffects[device];
        updateLedCardState(device, ledStates[device], null);
        showToast(typeof t === 'function' ? t('toast.ledEffectStopped', { device: getDeviceDescription(device) }) : `${device} 动画已停止`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.stopeffect', error: e, write: true });
    }
}

// 模态框内显示图像
async function displayImageFromModal() {
    const path = document.getElementById('modal-image-path')?.value;
    const center = document.getElementById('modal-image-center')?.checked;

    if (!path) {
        showToast((typeof t === 'function' ? t('toast.enterImagePath') : '请输入图像路径'), 'warning');
        return;
    }

    try {
        requireApiSuccess(await api.call('led.image', { device: 'matrix', path, center }, 'POST'), 'call');
        showToast((typeof t === 'function' ? t('toast.imageDisplayed') : '图像已显示'), 'success');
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
        showToast((typeof t === 'function' ? t('toast.enterTextToEncode') : '请输入要编码的文本'), 'warning');
        return;
    }

    try {
        requireApiSuccess(await api.call('led.qrcode', { device: 'matrix', text, ecc, color: fg, bg_image: bgImage || undefined }, 'POST'), 'call');
        showToast((typeof t === 'function' ? t('toast.qrGenerated') : 'QR 码已生成'), 'success');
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
        const fonts=(result.data?.entries||[]).filter(f=>!['dir','directory'].includes(f.type)&&/\.(fnt|bdf|pcf)$/i.test(f.name)).map(f=>f.name);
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
        showToast((typeof t === 'function' ? t('toast.enterTextToDisplay') : '请输入要显示的文本'), 'warning');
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
        requireApiSuccess(await api.call('led.text', params, 'POST'), 'call');
        showToast((typeof t === 'function' ? t('toast.textDisplayed') : '文本已显示'), 'success');
    } catch (e) {
        reportFailure({ op: 'led.text', error: e, write: true });
    }
}

// 模态框内停止文本
async function stopTextFromModal() {
    try {
        requireApiSuccess(await api.call('led.text.stop', { device: 'matrix' }, 'POST'), 'call');
        showToast((typeof t === 'function' ? t('toast.textScrollStopped') : '文本滚动已停止'), 'success');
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
        showToast(typeof t === 'function' ? t('toast.selectFilter') : '请先选择一个滤镜', 'warning');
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
        showToast(typeof t === 'function' ? t('toast.filterApplied', { filter: filterDisplayName(selectedModalFilter) }) : `滤镜 ${selectedModalFilter} 已应用`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.filterapply', error: e, write: true });
    }
}

// 模态框内停止滤镜
async function stopFilterFromModal() {
    try {
        requireApiSuccess(await api.call('led.filter.stop', { device: 'matrix' }, 'POST'), 'call');
        showToast((typeof t === 'function' ? t('toast.filterStopped') : '滤镜已停止'), 'success');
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
        const result = await api.ledColorCorrectionGet();
        if(owner!==currentLedModal)return;
        if (result.code === 0 && result.data) {
            const config = result.data;

            // 保存初始配置（用于重置）
            ccInitialConfig = JSON.parse(JSON.stringify(config));

            // 更新 UI
            applyCcConfigToUI(config);
        }
    } catch (e) {
        console.error('Failed to load color correction config:', e);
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
    clearTimeout(ccPreviewDebounce);
    const config = buildCcConfigFromUI();

    try {
        // 先应用配置
        const request = writeColorCorrection(config);
        const result = await request;
        if (result.code === 0) {
            if (ccWrite === request) ccPreviewActive = false;
            // 更新初始配置为当前配置
            ccInitialConfig = JSON.parse(JSON.stringify(config));
            showToast(t('ledPage.ccApplySuccess'), 'success');
        } else {
            reportFailure({ op: 'led.ccapply', result, write: true });
        }
    } catch (e) {
        reportFailure({ op: 'led.ccapply', error: e, write: true });
    }
}

// 重置色彩校正配置（恢复到进入模态框时的状态）
async function resetColorCorrection() {
    clearTimeout(ccPreviewDebounce);
    if (!ccInitialConfig) {
        showToast(t('promptRepair.noInitialColor'), 'error');
        return;
    }

    try {
        // 恢复初始配置到 UI
        applyCcConfigToUI(ccInitialConfig);

        ccPreviewActive = false;
        const result = await writeColorCorrection({ preview: true });
        if (result.code === 0) {
            showToast(t('ledPage.ccResetSuccess'), 'success');
        } else {
            reportFailure({ op: 'led.ccreset', result, write: true });
        }
    } catch (e) {
        reportFailure({ op: 'led.ccreset', error: e, write: true });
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
    endLedPreviews();
    await ccWrite.catch(() => {});
    try {
        const result = await api.ledColorCorrectionImport();
        if (result.code === 0) {
            // 重新加载配置到 UI
            await loadColorCorrectionConfig();
            showToast(t('ledPage.ccImportSuccess'), 'success');
        } else {
            reportFailure({ op: 'led.ccimport', result, write: true });
        }
    } catch (e) {
        reportFailure({ op: 'led.ccimport', error: e, write: true });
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

// 当前选中的动画
const selectedEffects = {};

// 支持颜色参数的动画
const colorSupportedEffects = ['breathing', 'solid', 'rain'];

async function setBrightness(device, value) {
    try {
        requireApiSuccess(await api.ledBrightness(device, parseInt(value)), 'ledBrightness');
        showToast(typeof t === 'function' ? t('toast.ledBrightnessSet', { device: getDeviceDescription(device), value }) : `${device} 亮度: ${value}`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.brightness', params: { device: getDeviceDescription(device) }, error: e, write: true });
    }
}

// LED 开关状态记录
const ledStates = {};

async function toggleLed(device) {
    const isOn = ledStates[device] || false;

    try {
        if (isOn) {
            // 当前是开启状态，关闭它
            requireApiSuccess(await api.call('led.clear', {device, off: true}, 'POST'), 'ledClear');
            ledStates[device] = false;
            updateLedCardState(device, false);
            showToast(typeof t === 'function' ? t('toast.ledTurnedOff', { device: getDeviceDescription(device) }) : `${device} 已关闭`, 'success');
        } else {
            // 当前是关闭状态，开启它（白光）
            requireApiSuccess(await api.ledFill(device, '#ffffff'), 'ledFill');
            ledStates[device] = true;
            updateLedCardState(device, true, null);
            showToast(typeof t === 'function' ? t('toast.ledTurnedOn', { device: getDeviceDescription(device) }) : `${device} 已开启`, 'success');
        }
    } catch (e) {
        reportFailure({ op: 'led.toggle', error: e, write: true });
    }
}

async function stopEffect(device) {
    try {
        requireApiSuccess(await api.ledEffectStop(device), 'ledEffectStop');
        // 隐藏配置面板
        const controlsEl = document.getElementById(`effect-controls-${device}`);
        if (controlsEl) {
            controlsEl.style.display = 'none';
        }
        // 清除选中状态
        delete selectedEffects[device];
        showToast(typeof t === 'function' ? t('toast.ledEffectStopped', { device: getDeviceDescription(device) }) : `${device} 动画已停止`, 'success');
    } catch (e) {
        reportFailure({ op: 'led.stopeffect', error: e, write: true });
    }
}

async function saveLedConfig(device) {
    try {
        const response = requireApiSuccess(await api.call('led.save', {device}, 'POST'), 'led.save');
        const result = response.data || {};
        if (result.animation) {
            showToast(typeof t === 'function' ? t('toast.ledConfigSavedWithAnim', { device: getDeviceDescription(device), animation: effectDisplayName(result.animation) }) : `${device} 配置已保存: ${result.animation}`, 'success');
        } else {
            showToast(typeof t === 'function' ? t('toast.ledConfigSaved', { device: getDeviceDescription(device) }) : `${device} 配置已保存`, 'success');
        }
    } catch (e) {
        reportFailure({ op: 'led.saveconfig', error: e, write: true });
    }
}

const editorActions={
    openLedModal,closeLedModal,changePanel,openFilePickerFor,loadFontListForModal,
    effectDisplayName,filterDisplayName,colorSupportedEffects,selectEffectInModal,toggleLedFromModal,
    updateEffectSliderValue,previewEffectFromModal,resetEffectFromModal,applyEffectFromModal,stopEffectFromModal,
    displayImageFromModal,generateQrCodeFromModal,displayTextFromModal,stopTextFromModal,
    selectFilterInModal,applyFilterFromModal,stopFilterFromModal,updateCcSliderValue,
    previewColorCorrection,applyColorCorrection,resetColorCorrection,ccExport,ccImport
};
export { editorActions,
    allLedsOff, applyCcConfigToUI, applyColorCorrection, applyEffectFromModal, applyFilterFromModal,
    buildCcConfigFromUI, ccExport, ccImport, ccInitialConfig, ccPreviewActive, ccPreviewDebounce,
    ccWrite, closeLedModal, colorSupportedEffects, currentLedModal, displayImageFromModal,
    displayTextFromModal, effectDisplayName, effectPreviewDebounce, endLedPreviews, filterDisplayName,
    lightModel, lightHooks, generateQrCodeFromModal, getDeviceDescription,
    hexToHs, hsvToHex, ledDevices, ledHueMemory,
    ledStates, loadColorCorrectionConfig, loadFontListForModal, openLedModal,
    previewColorCorrection, previewEffectFromModal, quickFillColor, resetColorCorrection,
    resetEffectFromModal, rgbToHex, saveLedConfig, selectEffectInModal, selectFilterInModal,
    selectedEffects, selectedModalFilter, setBrightness, stopEffect, stopEffectFromModal,
    stopFilterFromModal, stopTextFromModal, toggleLed,
    toggleLedFromModal,
    updateCcSliderValue, updateEffectSliderValue, updateLedCardState, writeColorCorrection
}
