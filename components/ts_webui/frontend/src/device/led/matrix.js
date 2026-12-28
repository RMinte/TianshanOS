import { setFieldText } from "../../fieldText"
import { capturePageValidity } from "../config/store.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"

// =========================================================================
//                     Matrix 专属功能
// =========================================================================

// Keep the picker last in the modal stack for both pointer events and Escape.
function openFilePicker(opener, onSelect, startPath = '/sdcard/images') {
    router.navigation.onDispose(closeFilePicker);
    return Tianshan.pickImage(opener,onSelect,startPath);
}

function openFilePickerFor(inputId, startPath, opener) {
    return openFilePicker(opener, path => setFieldText(document.getElementById(inputId), path), startPath);
}

// 文件选择器弹窗外观：面包屑 + 目录列表；单击文件即选中并关闭，单击目录进入
async function readImages(path) {
    try {
        const result = await api.storageList(path);
        if (result.error && /not found|Directory/.test(result.error)) return {missing:true};
        if (result.error) throw new ApiOperationError(result,'storage.list');
        const isDirectory=file=>file.type==='dir'||file.type==='directory';
        const entries=(result.data?.entries||[]).filter(file=>isDirectory(file)||/\.(png|jpe?g|gif|bmp)$/i.test(file.name));
        entries.sort((a,b)=>Number(isDirectory(b))-Number(isDirectory(a))||a.name.localeCompare(b.name));
        return {entries};
    } catch(error){
        return {error:failureText({op:'file.list',error,write:false})};
    }
}
async function createAndOpenDir(path){
    const current=capturePageValidity();
    try{
        requireApiSuccess(await api.storageMkdir(path),'storageMkdir');
        if(current())await Tianshan.browse(path);
    }catch(error){if(current())reportFailure({op:'file.createdir',error,write:true})}
}
function closeFilePicker(){Tianshan.closePicker()}

// 加载字体列表
// 滤镜配置：每个滤镜的参数列表和默认值
const filterConfig = {
    'pulse': { params: ['speed'], defaults: { speed: 50 } },
    'breathing': { params: ['speed'], defaults: { speed: 30 } },
    'blink': { params: ['speed'], defaults: { speed: 50 } },
    'wave': { params: ['speed', 'wavelength', 'amplitude', 'angle'], defaults: { speed: 40, wavelength: 8, amplitude: 128, angle: 0 } },
    'scanline': { params: ['speed', 'width', 'angle', 'intensity'], defaults: { speed: 60, width: 3, angle: 0, intensity: 150 } },
    'glitch': { params: ['intensity', 'frequency'], defaults: { intensity: 70, frequency: 30 } },
    'rainbow': { params: ['speed', 'saturation'], defaults: { speed: 50, saturation: 100 } },
    'sparkle': { params: ['speed', 'density', 'decay'], defaults: { speed: 5, density: 50, decay: 150 } },
    'plasma': { params: ['speed', 'scale'], defaults: { speed: 50, scale: 20 } },
    'posterize': { params: ['levels'], defaults: { levels: 4 } },
    'contrast': { params: ['amount'], defaults: { amount: 50 } },
    'fade-in': { params: ['speed'], defaults: { speed: 30 } },
    'fade-out': { params: ['speed'], defaults: { speed: 30 } },
    'color-shift': { params: ['speed'], defaults: { speed: 20 } },
    'invert': { params: [], defaults: {} },
    'grayscale': { params: [], defaults: {} },
    'sepia': { params: [], defaults: {} }
};

// 参数标签和范围定义（label 为中文兜底，显示时用 getParamLabel 做 i18n）
const paramLabels = {
    'speed': { get label() { return t('ledPage.speed'); }, min: 1, max: 100, unit: '', get help() { return t('ledPage.paramSpeedHelp'); } },
    'intensity': { get label() { return t('ledPage.paramIntensity'); }, min: 0, max: 255, unit: '', get help() { return t('ledPage.paramIntensityHelp'); } },
    'wavelength': { get label() { return t('ledPage.paramWavelength'); }, min: 1, max: 32, unit: 'px' },
    'amplitude': { get label() { return t('ledPage.paramAmplitude'); }, min: 0, max: 255, unit: '', get help() { return t('ledPage.paramAmplitudeHelp'); } },
    'direction': { get label() { return t('ledPage.paramDirection'); }, min: 0, max: 3, unit: '', get labels() { return ['horizontal','vertical','diagonalRight','diagonalLeft'].map(k => t('promptRepair.' + k)); } },
    'angle': { get label() { return t('ledPage.paramAngle'); }, min: 0, max: 360, unit: '°', get help() { return t('ledPage.paramAngleHelp'); } },
    'width': { get label() { return t('ledPage.paramWidth'); }, min: 1, max: 16, unit: 'px', get help() { return t('ledPage.paramWidthHelp'); } },
    'frequency': { get label() { return t('ledPage.paramFrequency'); }, min: 0, max: 100, unit: '%' },
    'saturation': { get label() { return t('ledPage.paramSaturation'); }, min: 0, max: 100, unit: '%' },
    'density': { get label() { return t('ledPage.paramDensity'); }, min: 0, max: 255, unit: '', get help() { return t('ledPage.paramDensityHelp'); } },
    'decay': { get label() { return t('ledPage.paramDecay'); }, min: 0, max: 255, unit: '', get help() { return t('ledPage.paramDecayHelp'); } },
    'scale': { get label() { return t('ledPage.paramScale'); }, min: 1, max: 100, unit: '' },
    'levels': { get label() { return t('ledPage.paramLevels'); }, min: 2, max: 16, unit: '' },
    'amount': { get label() { return t('ledPage.paramAmount'); }, min: 0, max: 100, unit: '%' }
};

function getParamLabel(paramKey) {
    const keyMap = { speed: 'ledPage.paramSpeed', intensity: 'ledPage.paramIntensity', wavelength: 'ledPage.paramWavelength', amplitude: 'ledPage.paramAmplitude', direction: 'ledPage.paramDirection', angle: 'ledPage.paramAngle', width: 'ledPage.paramWidth', frequency: 'ledPage.paramFrequency', saturation: 'ledPage.paramSaturation', density: 'ledPage.paramDensity', decay: 'ledPage.paramDecay', scale: 'ledPage.paramScale', levels: 'ledPage.paramLevels', amount: 'ledPage.paramAmount' };
    const key = keyMap[paramKey];
    return (typeof t === 'function' && key) ? t(key) : (paramLabels[paramKey]?.label || paramKey);
}

export {
    closeFilePicker, createAndOpenDir, filterConfig, getParamLabel, openFilePicker,
    openFilePickerFor, paramLabels, readImages
}
