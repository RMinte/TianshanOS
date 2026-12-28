import {
    WIDGET_PRESETS, WIDGET_TYPES, dataWidgets, dataWidgetsLoadError, dataWidgetsLoaded,
    dataWidgetsRefreshInterval, generateWidgetId, refreshDataWidgets, renderDataWidgets,
    saveDataWidgets, saveDataWidgetsRefreshInterval, setDataWidgetsRefreshIntervalState,
    startDataWidgetsAutoRefresh, startLogReading, stopLogReading
} from "./dashboard.js"
import { capturePageValidity } from "../config/store.js"
import { clearFieldErrors, fieldError, readNumericInput } from "../network/settings.js"
import { confirmAction, reportFailure, showToast } from "../shared/feedback.js"
import { showVariableSelectModal } from "../automation/templates.js"
import { closeModal } from "../session/automation.js"

/**
 * 显示组件管理器
 */
const WIDGET_TYPE_KEYS = { ring: 'Ring', gauge: 'Gauge', temp: 'Temp', number: 'Number', bar: 'Bar', text: 'Text', status: 'Status', icon: 'Icon', dual: 'Dual', percent: 'Percent', log: 'Log' };
const widgetTypeName = type => t('dataWidget.type' + (WIDGET_TYPE_KEYS[type] || type));

/** @param {string|null} [editWidgetId] */
function showWidgetManager(editWidgetId = null) {
    if (!dataWidgetsLoaded) {
        reportFailure({op: 'widgets.load', error: dataWidgetsLoadError, endpoint: 'ui.widgets.get', write: false});
        return;
    }
    Tianshan.widgetPanel({manager:dataWidgetsRefreshInterval});
    renderWidgetManagerList();

    // 如果指定了编辑的组件，直接打开编辑面板
    if (editWidgetId) {
        showWidgetEditPanel(editWidgetId);
    }
}

/**
 * 更新刷新间隔
 */
async function updateRefreshInterval() {
    const select = document.getElementById('dw-refresh-interval');
    if (select) {
        setDataWidgetsRefreshIntervalState(parseInt(select.value) || 0);
        const saved = saveDataWidgetsRefreshInterval();
        startDataWidgetsAutoRefresh();
        const _sec = typeof t === 'function' ? t('dataWidget.second') : '秒';
        const intervalText = dataWidgetsRefreshInterval > 0 ? (dataWidgetsRefreshInterval / 1000) + ' ' + _sec : (typeof t === 'function' ? t('dataWidget.disabled') : '禁用');
        if (await saved) showToast(typeof t === 'function' ? t('toast.refreshIntervalSet', { interval: intervalText }) : `刷新间隔已设置为 ${intervalText}`, 'success');
    }
}

/**
 * 渲染管理器中的组件列表
 */
function renderWidgetManagerList() {
    Tianshan.widgetPanel({list:dataWidgets.map(w=>({id:w.id,label:w.label+' · '+widgetTypeName(w.type)}))});
}

function moveWidget(widgetId, direction) {
    const idx = dataWidgets.findIndex(w => w.id === widgetId);
    if (idx === -1) return;

    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= dataWidgets.length) return;

    [dataWidgets[idx], dataWidgets[newIdx]] = [dataWidgets[newIdx], dataWidgets[idx]];
    saveDataWidgets();
    renderWidgetManagerList();
    renderDataWidgets();
}

/**
 * 显示添加组件面板
 */
function showAddWidgetPanel() {
    const presetLabelKeys = { cpu: 'presetCpu', mem: 'presetMem', disk: 'presetDisk', temp: 'presetTemp', gpu: 'presetGpu', power: 'presetPower', voltage: 'presetVoltage', current: 'presetCurrent', network: 'presetNetwork', status: 'presetStatus', uptime: 'presetUptime', log: 'presetLog' };
    const presets=WIDGET_PRESETS.map(p=>({id:p.id,icon:p.icon,label:t('dataWidget.'+(presetLabelKeys[p.id]||p.id))}));
    const types=Object.entries(WIDGET_TYPES).map(([id,cfg])=>({
        id,icon:cfg.icon,label:widgetTypeName(id),desc:t('dataWidget.type'+(WIDGET_TYPE_KEYS[id]||id)+'Desc')
    }));
    Tianshan.widgetPanel({add:{presets,types}});
}

function addWidgetFromPreset(presetId) {
    const preset = WIDGET_PRESETS.find(p => p.id === presetId);
    if (!preset) return;

    const widget = {
        id: generateWidgetId(),
        type: preset.type,
        label: preset.label,
        icon: preset.icon,
        color: preset.color,
        unit: preset.unit,
        min: 0,
        max: 100,
        decimals: WIDGET_TYPES[preset.type]?.defaultConfig?.decimals ?? 1,
        expression: null
    };

    dataWidgets.push(widget);
    const saved = saveDataWidgets();
    renderDataWidgets();
    renderWidgetManagerList();
    showWidgetEditPanel(widget.id);
    const _presetLabelKeys = { cpu: 'presetCpu', mem: 'presetMem', disk: 'presetDisk', temp: 'presetTemp', gpu: 'presetGpu', power: 'presetPower', voltage: 'presetVoltage', current: 'presetCurrent', network: 'presetNetwork', status: 'presetStatus', uptime: 'presetUptime', log: 'presetLog' };
    const addedName = typeof t === 'function' ? t('dataWidget.' + (_presetLabelKeys[preset.id] || preset.id)) : preset.label;
    saved.then(ok => { if (ok) showToast(typeof t === 'function' ? t('toast.widgetAdded', { name: addedName }) : `已添加 ${preset.label}`, 'success'); });
}

/**
 * 创建新的自定义组件
 */
function createNewWidget(type) {
    const typeConfig = WIDGET_TYPES[type];
    if (!typeConfig) return;

    const defaults = typeConfig.defaultConfig || {};

    const widget = {
        id: generateWidgetId(),
        type,
        label: typeof t === 'function' ? t('dataWidget.newWidget') : '新组件',
        icon: typeConfig.icon,
        color: defaults.color || '#4dabf7',
        unit: defaults.unit || '',
        min: defaults.min ?? 0,
        max: defaults.max ?? 100,
        decimals: defaults.decimals ?? 1,
        expression: null
    };

    if (type === 'status') {
        widget.thresholds = defaults.thresholds || [0, 50, 80];
        widget.colors = defaults.colors || ['#40c057', '#fab005', '#fa5252'];
    }
    if (type === 'icon') {
        widget.icons = defaults.icons || { '0': '<i class="ri-close-line"></i>', '1': '<i class="ri-check-line"></i>', 'default': '<i class="ri-question-line"></i>' };
    }
    if (type === 'log') {
        widget.maxLines = defaults.maxLines || 15;
        widget.refreshInterval = 2000;
        widget.layout = 'full';  // 日志组件默认独占一行
        widget.label = typeof t === 'function' ? t('dataWidget.presetLog') : '日志流';
    }

    dataWidgets.push(widget);
    saveDataWidgets();
    renderDataWidgets();
    renderWidgetManagerList();
    showWidgetEditPanel(widget.id);
}

/**
 * 显示组件编辑面板
 */
function showWidgetEditPanel(widgetId) {
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget) return;

    const add = document.getElementById('widget-add-modal');
    const edit = () => Tianshan.widgetPanel({edit:{...widget}});
    if (add) Tianshan.dismissHomeDialog(add,edit);
    else edit();
}

async function selectVariableForWidget() {
    await showVariableSelectModal('edit-expression');
}

/**
 * 保存组件编辑
 */
function widgetIconValue(input) {
    if (/^ri-[\w-]+$/.test(input)) return `<i class="${input}"></i>`;
    return input;
}
async function saveWidgetEdit(widgetId) {
    clearFieldErrors();
    const modal = document.getElementById('widget-edit-modal');
    const manager = document.getElementById('widget-manager-modal');
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget) return;

    const next = { ...widget };
    next.label = document.getElementById('edit-label')?.value?.trim() || widget.label;
    next.icon = widgetIconValue(document.getElementById('edit-icon')?.value?.trim() || '');
    next.color = document.getElementById('edit-color')?.value || '#4dabf7';
    next.layout = document.querySelector('input[name="edit-layout"]:checked')?.value || 'auto';
    try {
        if (widget.type !== 'log') {
            next.unit = document.getElementById('edit-unit')?.value?.trim() || '';
            next.decimals = readNumericInput('edit-decimals', true);
            if (document.getElementById('edit-min')) next.min = readNumericInput('edit-min');
            if (document.getElementById('edit-max')) next.max = readNumericInput('edit-max');
            if (['ring', 'gauge', 'bar'].includes(widget.type) && next.min >= next.max) {
                fieldError('edit-max', t('inputRepair.minMax'));
                return;
            }
        }
        if (widget.type === 'status') {
            next.thresholds = [1, 2, 3].map(n => readNumericInput('edit-threshold-' + n));
        }
        if (widget.type === 'log') {
            next.maxLines = readNumericInput('edit-max-lines', true);
            next.refreshInterval = readNumericInput('edit-refresh-interval', true);
        }
    } catch (_) { return; }
    next.expression = document.getElementById('edit-expression')?.value?.trim() || null;
    if (widget.type === 'dual') next.expression2 = document.getElementById('edit-expression2')?.value?.trim() || null;
    Object.assign(widget, next);
    const editorValues = modal && JSON.stringify([...modal.querySelectorAll('input,select,textarea')].map(input => [input.value, input.checked]));
    if (widget.type === 'log' && widget._isReading) {
        stopLogReading(widgetId);
        startLogReading(widgetId);
    }

    const saved = saveDataWidgets();
    renderDataWidgets();
    renderWidgetManagerList();
    refreshDataWidgets();
    if (!await saved) return;
    showToast(typeof t === 'function' ? t('toast.widgetSaved') : '组件已保存', 'success');

    // An earlier save must not close a later or newly edited panel.
    if (modal && document.getElementById('widget-edit-modal') === modal &&
        modal.dataset.configurationClosed !== 'true' &&
        editorValues === JSON.stringify([...modal.querySelectorAll('input,select,textarea')].map(input => [input.value, input.checked]))) {
        closeModal('widget-edit-modal');
        if (manager && document.getElementById('widget-manager-modal') === manager && manager.dataset.configurationClosed !== 'true')
            closeModal('widget-manager-modal');
    }
}

/**
 * 删除组件
 */
async function deleteDataWidget(widgetId) {
    const idx = dataWidgets.findIndex(w => w.id === widgetId);
    if (idx === -1) return;

    const widget = dataWidgets[idx];
    const current = capturePageValidity();

    if (!await confirmAction(typeof t === 'function' ? t('ui.confirmDeleteWidget', { label: widget.label }) : `确定要删除"${widget.label}"组件吗？`, { home:'alert',primary: t('dataWidget.delete'), tone: 'danger' })) return;
    const modal = document.getElementById('widget-edit-modal');
    if (!current() || dataWidgets[idx] !== widget) return;
    const reading = widget._isReading;
    if (reading) stopLogReading(widgetId);
    dataWidgets.splice(idx, 1);
    const saved = saveDataWidgets();
    renderDataWidgets();
    renderWidgetManagerList();
    if (!await saved) {
        if (dataWidgets.some(item => item.id === widget.id)) return;
        dataWidgets.splice(Math.min(idx, dataWidgets.length), 0, widget);
        if (!current()) return;
        renderDataWidgets();
        renderWidgetManagerList();
        if (reading) startLogReading(widgetId);
        return;
    }
    if (!current()) return;
    if (modal && document.getElementById('widget-edit-modal') === modal) closeModal('widget-edit-modal');

    showToast(typeof t === 'function' ? t('toast.widgetDeleted', { name: widget.label }) : `已删除 ${widget.label}`, 'info');
}

export {
    WIDGET_TYPE_KEYS, addWidgetFromPreset, createNewWidget, deleteDataWidget, moveWidget,
    renderWidgetManagerList, saveWidgetEdit, selectVariableForWidget, showAddWidgetPanel,
    showWidgetEditPanel, showWidgetManager, updateRefreshInterval, widgetIconValue, widgetTypeName
}
