import { visibleInterval } from "../shared/visibleInterval.js"
import { capturePageValidity } from "../config/store.js"
import { reportFailure, showToast } from "../shared/feedback.js"

// ==================== 数据监控面板 - 动态可视化组件系统 ====================

/**
 * 可用的组件类型定义
 */
const WIDGET_TYPES = {
    ring: {
        get name() { return t('dataWidget.typeRing'); },
        icon: '<i class="ri-progress-6-line"></i>',
        get description() { return t('dataWidget.typeRingDesc'); },
        defaultConfig: { min: 0, max: 100, unit: '%', color: '#4dabf7', decimals: 0 }
    },
    gauge: {
        get name() { return t('dataWidget.typeGauge'); },
        icon: '<i class="ri-focus-line"></i>',
        get description() { return t('dataWidget.typeGaugeDesc'); },
        defaultConfig: { min: 0, max: 100, unit: '', color: '#69db7c', decimals: 1 }
    },
    temp: {
        get name() { return t('dataWidget.typeTemp'); },
        icon: '<i class="ri-temp-hot-line"></i>',
        get description() { return t('dataWidget.typeTempDesc'); },
        defaultConfig: { min: 0, max: 100, unit: '°C', color: '#ff8787', decimals: 0 }
    },
    number: {
        get name() { return t('dataWidget.typeNumber'); },
        icon: '<i class="ri-numbers-line"></i>',
        get description() { return t('dataWidget.typeNumberDesc'); },
        defaultConfig: { unit: 'W', color: '#74c0fc', icon: '<i class="ri-thunderstorms-line"></i>', decimals: 1 }
    },
    bar: {
        get name() { return t('dataWidget.typeBar'); },
        icon: '<i class="ri-bar-chart-line"></i>',
        get description() { return t('dataWidget.typeBarDesc'); },
        defaultConfig: { min: 0, max: 100, unit: '%', color: '#ffd43b', decimals: 1 }
    },
    text: {
        get name() { return t('led.text'); },
        icon: '<i class="ri-file-text-line"></i>',
        get description() { return t('dataWidget.typeTextDesc'); },
        defaultConfig: { unit: '', color: '#9ca3af' }
    },
    status: {
        get name() { return t('dataWidget.typeStatus'); },
        icon: '<i class="ri-record-circle-fill"></i>',
        get description() { return t('dataWidget.typeStatusDesc'); },
        defaultConfig: { thresholds: [0, 50, 80], colors: ['#40c057', '#fab005', '#fa5252'] }
    },
    icon: {
        get name() { return t('dataWidget.typeIcon'); },
        icon: '<i class="ri-emotion-line"></i>',
        get description() { return t('dataWidget.typeIconDesc'); },
        defaultConfig: { icons: { '0': '<i class="ri-close-line"></i>', '1': '<i class="ri-check-line"></i>', 'default': '<i class="ri-question-line"></i>' } }
    },
    dual: {
        get name() { return t('dataWidget.typeDual'); },
        icon: '<i class="ri-line-chart-line"></i>',
        get description() { return t('dataWidget.typeDualDesc'); },
        defaultConfig: { unit: '', color: '#74c0fc', decimals: 1 }
    },
    percent: {
        get name() { return t('dataWidget.typePercent'); },
        icon: '<i class="ri-percent-line"></i>',
        get description() { return t('dataWidget.typePercentDesc'); },
        defaultConfig: { min: 0, max: 100, color: '#4dabf7', decimals: 0 }
    },
    log: {
        get name() { return t('dataWidget.typeLog'); },
        icon: '<i class="ri-file-list-line"></i>',
        get description() { return t('dataWidget.typeLogDesc'); },
        defaultConfig: { maxLines: 15, color: '#495057', fullWidth: true }
    }
};

/**
 * 预设组件模板
 */
const WIDGET_PRESETS = [
    { id: 'cpu', label: 'CPU', type: 'ring', icon: '<i class="ri-cpu-line"></i>', color: '#4dabf7', unit: '%' },
    { id: 'mem', get label() { return t('system.memory'); }, type: 'ring', icon: '<i class="ri-brain-line"></i>', color: '#69db7c', unit: '%' },
    { id: 'disk', get label() { return t('dataWidget.presetDisk'); }, type: 'ring', icon: '<i class="ri-hard-drive-line"></i>', color: '#ffd43b', unit: '%' },
    { id: 'temp', get label() { return t('fan.temperature'); }, type: 'temp', icon: '<i class="ri-temp-hot-line"></i>', color: '#ff8787', unit: '°C' },
    { id: 'gpu', label: 'GPU', type: 'ring', icon: '<i class="ri-gamepad-line"></i>', color: '#da77f2', unit: '%' },
    { id: 'power', get label() { return t('dataWidget.presetPower'); }, type: 'number', icon: '<i class="ri-thunderstorms-line"></i>', color: '#74c0fc', unit: 'W' },
    { id: 'voltage', get label() { return t('system.voltage'); }, type: 'number', icon: '<i class="ri-plug-line"></i>', color: '#ffa94d', unit: 'V' },
    { id: 'current', get label() { return t('system.current'); }, type: 'number', icon: '<i class="ri-lightbulb-line"></i>', color: '#ff6b6b', unit: 'A' },
    { id: 'network', get label() { return t('dataWidget.presetNetwork'); }, type: 'bar', icon: '<i class="ri-global-line"></i>', color: '#38d9a9', unit: 'Mbps' },
    { id: 'status', get label() { return t('common.status'); }, type: 'status', icon: '<i class="ri-record-circle-fill"></i>', color: '#40c057', unit: '' },
    { id: 'uptime', get label() { return t('system.uptime'); }, type: 'text', icon: '<i class="ri-timer-line"></i>', color: '#9ca3af', unit: '' },
    { id: 'log', get label() { return t('dataWidget.typeLog'); }, type: 'log', icon: '<i class="ri-file-list-line"></i>', color: '#495057', maxLines: 15, layout: 'full' },
];

// 当前配置的组件列表
let dataWidgets = [];

// 数据刷新间隔配置（毫秒）
let dataWidgetsRefreshInterval = 5000;
let stopWidgetRefresh = null;

// Serialize actual saves so a later edit is never dropped while one is pending.
let dataWidgetsSaveTail = Promise.resolve();
let dataWidgetsLoaded = false;
let dataWidgetsLoadError = null;
let dataWidgetsRevision = 0;
let dataWidgetsSavedRevision = 0;

// 标记是否正在刷新（防止重叠刷新）
let dataWidgetsRefreshing = false;

/**
 * 加载数据组件配置
 * 优先级：后端 API (SD卡/NVS) > localStorage (兼容旧版)
 */
async function loadDataWidgets() {
    const pageCurrent = capturePageValidity();
    // A read must not overtake a queued save or discard an unsaved edit.
    let pending;
    do {
        pending = dataWidgetsSaveTail;
        await pending;
    } while (pending !== dataWidgetsSaveTail);
    if (!pageCurrent()) return;
    if (dataWidgetsLoaded && dataWidgetsRevision !== dataWidgetsSavedRevision) return true;
    const revision = dataWidgetsRevision;
    try {
        // 1. 尝试从后端加载
        const response = requireApiSuccess(await api.call('ui.widgets.get', null, 'GET'), 'ui.widgets.get');
        if (!pageCurrent()) return;
        if (revision !== dataWidgetsRevision) return dataWidgetsLoaded;
        // API 响应格式: {code: 0, data: {widgets: [...], refresh_interval: 5000, source: "sdcard"}}
        if (response.data && Array.isArray(response.data.widgets)) {
            const result = response.data;
            for (const id of Object.keys(logWidgetTimers)) stopLogReading(id);
            dataWidgets = result.widgets;
            dataWidgetsRefreshInterval = result.refresh_interval ?? 5000;
            dataWidgetsLoaded = true;
            dataWidgetsLoadError = null;
            console.log(`已从后端加载数据组件配置 (来源: ${result.source}, ${dataWidgets.length} 个组件)`);

            // 如果后端是默认空配置，检查 localStorage 是否有旧数据需要迁移
            if (result.source === 'default' && dataWidgets.length === 0) {
                loadDataWidgetsRefreshInterval();
                const localData = loadDataWidgetsFromLocalStorage();
                if (localData && localData.length > 0) {
                    dataWidgets = localData;
                    console.log(`从 localStorage 迁移 ${localData.length} 个组件到后端`);
                    // 保存到后端
                    await saveDataWidgets();
                    if (!pageCurrent()) return;
                }
            }
            // Reading is a live page action, never a persisted preference.
            for (const widget of dataWidgets) if (widget.type === 'log') widget._isReading = false;
            // 修复已损坏的图标数据
            _repairCorruptedWidgetIcons();
            return true;
        }
        throw new ApiOperationError({}, 'ui.widgets.get', {kind: 'format'});
    } catch (e) {
        if (!pageCurrent()) return;
        if (revision !== dataWidgetsRevision) return dataWidgetsLoaded;
        console.warn('从后端加载数据组件配置失败:', e);
        dataWidgetsLoaded = false;
        dataWidgetsLoadError = e;
        reportFailure({op: 'widgets.load', error: e, endpoint: 'ui.widgets.get', write: false});
        return false;
    }
}

/**
 * 修复损坏的组件图标数据
 * 旧版编辑面板未对 icon 值进行 HTML 转义，导致 <i class="..."></i> 中的引号
 * 截断了 input value 属性，保存后 icon 变成 '<i class=' 等残缺值
 */
function _repairCorruptedWidgetIcons() {
    let repaired = false;
    dataWidgets.forEach(w => {
        if (w.icon && typeof w.icon === 'string') {
            const trimmed = w.icon.trim();
            // 检测损坏：以 <i 开始但不以 </i> 结束
            if (trimmed.startsWith('<i') && !trimmed.endsWith('</i>')) {
                console.warn(`修复损坏的图标 (组件 "${w.label}"):`, JSON.stringify(w.icon), '→ 恢复为类型默认图标');
                w.icon = WIDGET_TYPES[w.type]?.icon || '';
                repaired = true;
            }
        }
    });
    if (repaired) {
        // 异步保存修复后的数据
        saveDataWidgets();
    }
}

/**
 * 从 localStorage 加载（兼容旧版）
 */
function loadDataWidgetsFromLocalStorage() {
    try {
        let saved = localStorage.getItem('data_widgets_v2');

        // 兼容旧版数据：从 data_widgets 迁移
        if (!saved) {
            const oldSaved = localStorage.getItem('data_widgets');
            if (oldSaved) {
                const oldWidgets = JSON.parse(oldSaved);
                // 迁移旧数据：variable -> expression
                return oldWidgets.map(w => ({
                    ...w,
                    expression: w.variable ? `\${${w.variable}}` : null,
                    decimals: w.decimals ?? 1
                }));
            }
        }

        if (saved) {
            return JSON.parse(saved);
        }
    } catch (e) {
        console.warn('从 localStorage 加载失败:', e);
    }
    return null;
}

/**
 * 保存数据组件配置
 * 后端保存到系统 NVS；浏览器保留现有本地显示设置。
 */
function saveDataWidgets() {
    const revision = ++dataWidgetsRevision;
    const save = dataWidgetsSaveTail.then(async () => {
        if (!dataWidgetsLoaded) throw new ApiOperationError({}, 'ui.widgets.get', {kind: 'format'});
        let sent = false;
        try {
            const widgets = JSON.parse(JSON.stringify(dataWidgets));
            const interval = dataWidgetsRefreshInterval;
            localStorage.setItem('data_widgets_v2', JSON.stringify(widgets));
            localStorage.setItem('data_widgets_refresh_interval', interval.toString());
            sent = true;
            const response = requireApiSuccess(await api.call('ui.widgets.set', {
                widgets, refresh_interval: interval
            }, 'POST'), 'ui.widgets.set');
            if (response.data?.nvs_saved === false)
                throw new ApiOperationError({code: 1, error: 'widgets_save_failed'}, 'ui.widgets.set');
            if (response.data?.nvs_saved !== true)
                throw new ApiOperationError({}, 'ui.widgets.set', {kind: 'format', uncertain: true});
            dataWidgetsSavedRevision = revision;
            return true;
        } catch (error) {
            reportFailure({op: 'widgets.save', error, endpoint: 'ui.widgets.set', write: sent});
            return false;
        }
    }).catch(error => {
        reportFailure({op: 'widgets.load', error, endpoint: 'ui.widgets.get', write: false});
        return false;
    });
    dataWidgetsSaveTail = save.then(() => undefined);
    return save;
}

// Only migrate the browser interval when the device has no configuration.
function loadDataWidgetsRefreshInterval() {
    try {
        const saved = localStorage.getItem('data_widgets_refresh_interval');
        if (saved !== null) {
            const interval = Number(saved);
            if (Number.isFinite(interval) && interval >= 0) dataWidgetsRefreshInterval = interval;
        }
    } catch (e) {
        dataWidgetsRefreshInterval = 5000;
    }
}

/**
 * 启动自动刷新
 */
function startDataWidgetsAutoRefresh() {
    stopWidgetRefresh?.();
    stopWidgetRefresh = dataWidgetsRefreshInterval > 0
        ? visibleInterval(refreshDataWidgets, dataWidgetsRefreshInterval) : null;
    if (stopWidgetRefresh) router.navigation?.onDispose(stopDataWidgetsAutoRefresh);
}

// 编辑器也能先于面板初始化发起读取。每个入口登记同一个清理函数，路由按页去重。
function stopDataWidgetsAutoRefresh() {
    stopWidgetRefresh?.();
    stopWidgetRefresh = null;
    dataWidgetsRefreshing = false;
    for (const id of Object.keys(logWidgetTimers)) stopLogReading(id);
}

/**
 * 生成唯一 ID
 */
function generateWidgetId() {
    return 'w_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// Formula names resolve only through these local tables, never through input data.
const widgetExpressionFunctions = Object.freeze({
    ...Object.fromEntries(('abs acos acosh asin asinh atan atan2 atanh cbrt ceil clz32 cos cosh exp expm1 floor fround hypot imul log log10 log1p log2 max min pow random round sign sin sinh sqrt tan tanh trunc')
        .split(' ').map(name => ['Math.' + name, Math[name]])),
    Number, String, Boolean, parseFloat, parseInt, isNaN, isFinite
});
const widgetExpressionConstants = Object.freeze({
    true: true, false: false, null: null, NaN, Infinity,
    ...Object.fromEntries('E LN10 LN2 LOG10E LOG2E PI SQRT1_2 SQRT2'.split(' ').map(name => ['Math.' + name, Math[name]]))
});
const widgetExpressionFormats = Object.freeze({
    toFixed: Number.prototype.toFixed,
    toPrecision: Number.prototype.toPrecision,
    toExponential: Number.prototype.toExponential
});
const widgetExpressionPrecedence = Object.freeze({
    '??': 1, '||': 2, '&&': 3, '|': 4, '^': 5, '&': 6,
    '==': 7, '!=': 7, '===': 7, '!==': 7,
    '<': 8, '<=': 8, '>': 8, '>=': 8, '<<': 9, '>>': 9, '>>>': 9,
    '+': 10, '-': 10, '*': 11, '/': 11, '%': 11, '**': 12
});

/**
 * 计算表达式值
 * 支持: ${var}, 数学运算, 文本拼接
 * @param {string} expression - 表达式，如 "${var} * 100" 或 "${var1} + ${var2}"
 * @param {object} variables - 变量名到值的映射
 * @returns {any} - 计算后的值
 */
function evaluateExpression(expression, variables) {
    if (!expression) return null;
    const own = (object, name) => Object.prototype.hasOwnProperty.call(object, name);
    const direct = expression.match(/^\$\{([^}]+)\}$/);
    if (direct) return own(variables, direct[1].trim()) ? variables[direct[1].trim()] : undefined;

    try {
        let position = 0, token, missing = false;
        const invalid = () => { throw new SyntaxError('Unsupported formula'); };
        const variable = () => {
            const end = expression.indexOf('}', position + 2);
            if (end <= position + 2) return null;
            const name = expression.slice(position + 2, end).trim();
            position = end + 1;
            const value = own(variables, name) ? variables[name] : undefined;
            if (value === undefined || value === null) missing = true;
            return {kind: 'value', value};
        };
        const string = () => {
            const quote = expression[position++], parts = [];
            let text = '';
            while (position < expression.length) {
                const char = expression[position++];
                if (char === quote) {
                    parts.push({kind: 'value', value: text});
                    return {kind: 'string', parts};
                }
                if (char === '$' && expression[position] === '{') {
                    --position;
                    const binding = variable();
                    if (binding) {
                        parts.push({kind: 'value', value: text}, binding);
                        text = '';
                        continue;
                    }
                    ++position;
                }
                if (char === '\\') {
                    if (position >= expression.length) invalid();
                    const escaped = expression[position++];
                    const simple = {b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '0': '\0'};
                    if (own(simple, escaped)) {
                        if (escaped === '0' && /[0-9]/.test(expression[position] || '')) invalid();
                        text += simple[escaped];
                    } else if (escaped === 'x' || escaped === 'u') {
                        let digits;
                        if (escaped === 'u' && expression[position] === '{') {
                            const end = expression.indexOf('}', ++position);
                            if (end < 0) invalid();
                            digits = expression.slice(position, end);
                            if (!/^[0-9a-fA-F]{1,6}$/.test(digits)) invalid();
                            position = end + 1;
                        } else {
                            const count = escaped === 'x' ? 2 : 4;
                            digits = expression.slice(position, position + count);
                            if (digits.length !== count || !/^[0-9a-fA-F]+$/.test(digits)) invalid();
                            position += count;
                        }
                        text += String.fromCodePoint(parseInt(digits, 16));
                    } else if (escaped === '\n' || escaped === '\r') {
                        if (escaped === '\r' && expression[position] === '\n') ++position;
                    } else {
                        if (/[1-9]/.test(escaped)) invalid();
                        text += escaped;
                    }
                } else {
                    if (quote !== '`' && (char === '\n' || char === '\r')) invalid();
                    if (quote === '`' && char === '\r') {
                        if (expression[position] === '\n') ++position;
                        text += '\n';
                    } else text += char;
                }
            }
            invalid();
        };
        const next = () => {
            while (/\s/.test(expression[position] || '') && position < expression.length) ++position;
            if (position === expression.length) return token = {kind: 'end'};
            const char = expression[position];
            if (char === '$' && expression[position + 1] === '{') {
                token = variable();
                if (!token) invalid();
                return token;
            }
            if (char === '"' || char === "'" || char === '`') return token = string();
            const rest = expression.slice(position);
            const number = rest.match(/^(?:0[xX][\da-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)/);
            if (number) {
                position += number[0].length;
                return token = {kind: 'value', value: Number(number[0])};
            }
            const name = rest.match(/^[a-zA-Z_$][\w$]*/);
            if (name) {
                position += name[0].length;
                return token = {kind: 'name', name: name[0]};
            }
            const operator = rest.match(/^(?:===|!==|>>>|\+\+|--|\*\*|\?\?|\|\||&&|==|!=|<=|>=|<<|>>|[+\-*/%<>&|^!~?:(),.])/);
            if (!operator) invalid();
            position += operator[0].length;
            return token = {kind: 'operator', op: operator[0]};
        };
        const is = op => token.kind === 'operator' && token.op === op;
        const take = op => { if (!is(op)) invalid(); next(); };
        const argumentsList = () => {
            take('(');
            const args = [];
            if (!is(')')) {
                for (;;) {
                    args.push(parse(0));
                    if (!is(',')) break;
                    next();
                    if (is(')')) break;
                }
            }
            take(')');
            return args;
        };
        const primary = () => {
            let node;
            if (token.kind === 'value' || token.kind === 'string') {
                node = token; next();
            } else if (is('(')) {
                next(); node = {kind: 'group', value: parse(0)}; take(')');
            } else if (token.kind === 'name') {
                let name = token.name; next();
                if (name === 'Math') {
                    take('.');
                    if (token.kind !== 'name') invalid();
                    name += '.' + token.name; next();
                }
                if (own(widgetExpressionConstants, name)) node = {kind: 'value', value: widgetExpressionConstants[name]};
                else if (own(widgetExpressionFunctions, name)) node = {kind: 'call', fn: widgetExpressionFunctions[name], args: argumentsList()};
                else invalid();
            } else invalid();
            while (is('.')) {
                next();
                if (token.kind !== 'name' || !own(widgetExpressionFormats, token.name)) invalid();
                const fn = widgetExpressionFormats[token.name]; next();
                node = {kind: 'format', fn, value: node, args: argumentsList()};
            }
            return node;
        };
        const parse = minimum => {
            let left;
            if (token.kind === 'operator' && ['+', '-', '!', '~'].includes(token.op)) {
                const op = token.op; next();
                left = {kind: 'unary', op, value: parse(13)};
            } else left = primary();
            while (token.kind === 'operator' && own(widgetExpressionPrecedence, token.op) && widgetExpressionPrecedence[token.op] >= minimum) {
                const op = token.op, precedence = widgetExpressionPrecedence[op]; next();
                const right = parse(precedence + (op === '**' ? 0 : 1));
                if (op === '**' && left.kind === 'unary') invalid();
                const logical = node => node.kind === 'binary' && ['&&', '||'].includes(node.op);
                const coalesce = node => node.kind === 'binary' && node.op === '??';
                if ((op === '??' && (logical(left) || logical(right))) ||
                    (['&&', '||'].includes(op) && (coalesce(left) || coalesce(right)))) invalid();
                left = {kind: 'binary', op, left, right};
            }
            if (minimum === 0 && is('?')) {
                next(); const yes = parse(0); take(':');
                left = {kind: 'conditional', condition: left, yes, no: parse(0)};
            }
            return left;
        };
        next();
        const tree = parse(0);
        if (token.kind !== 'end') invalid();
        if (missing) return null;
        // Parsing validates every branch before any allowed native function runs.
        const calculate = node => {
            switch (node.kind) {
                case 'value': return node.value;
                case 'string': return node.parts.map(part => String(calculate(part))).join('');
                case 'group': return calculate(node.value);
                case 'call': return node.fn(...node.args.map(calculate));
                case 'format': {
                    const value = calculate(node.value);
                    if (typeof value !== 'number') invalid();
                    return node.fn.apply(value, node.args.map(calculate));
                }
                case 'conditional': return calculate(node.condition) ? calculate(node.yes) : calculate(node.no);
                case 'unary': {
                    const value = calculate(node.value);
                    switch (node.op) {
                        case '+': return +value;
                        case '-': return -value;
                        case '!': return !value;
                        case '~': return ~value;
                    }
                    break;
                }
                case 'binary': {
                    const left = calculate(node.left);
                    if (node.op === '&&') return left && calculate(node.right);
                    if (node.op === '||') return left || calculate(node.right);
                    if (node.op === '??') return left ?? calculate(node.right);
                    const right = calculate(node.right);
                    switch (node.op) {
                        case '+': return left + right;
                        case '-': return left - right;
                        case '*': return left * right;
                        case '/': return left / right;
                        case '%': return left % right;
                        case '**': return left ** right;
                        case '|': return left | right;
                        case '^': return left ^ right;
                        case '&': return left & right;
                        case '==': return left == right;
                        case '!=': return left != right;
                        case '===': return left === right;
                        case '!==': return left !== right;
                        case '<': return left < right;
                        case '<=': return left <= right;
                        case '>': return left > right;
                        case '>=': return left >= right;
                        case '<<': return left << right;
                        case '>>': return left >> right;
                        case '>>>': return left >>> right;
                    }
                }
            }
            invalid();
        };
        return calculate(tree);
    } catch (error) {
        console.warn('表达式计算失败:', expression, error);
        return null;
    }
}

function renderDataWidgets() {
    Tianshan.widgets(dataWidgets);
}

/**
 * 初始化数据组件面板
 */
async function initDataWidgets() {
    const pageCurrent = capturePageValidity();
    const loaded = await loadDataWidgets();
    if (!pageCurrent()) return;  // 异步加载（优先后端 API）
    if (!loaded) {
        Tianshan.widgets(null,describeFailure({op:'widgets.load',error:dataWidgetsLoadError,endpoint:'ui.widgets.get',write:false}));
        return;
    }
    renderDataWidgets();
    await refreshDataWidgets();
    if (!pageCurrent()) return;
    startDataWidgetsAutoRefresh();
}

/**
 * 刷新所有组件的数据
 * 一次读取组件所需的变量，仍按完整名称匹配结果
 */
async function refreshDataWidgets() {
    const pageCurrent = capturePageValidity();
    if (dataWidgetsRefreshing) return;
    dataWidgetsRefreshing = true;
    router.navigation?.onDispose(stopDataWidgetsAutoRefresh);

    try {
        // 先收集所有需要的变量名
        const varNames = new Set();
        dataWidgets.forEach(w => {
            if (w.type !== 'log' && w.expression) {
                const matches = w.expression.match(/\$\{([^}]+)\}/g);
                if (matches) {
                    matches.forEach(m => varNames.add(m.slice(2, -1).trim()));
                }
            }
            if (w.expression2) {
                const matches = w.expression2.match(/\$\{([^}]+)\}/g);
                if (matches) {
                    matches.forEach(m => varNames.add(m.slice(2, -1).trim()));
                }
            }
        });

        // 只用各表达式共有的安全前缀缩小列表。没有共同前缀时仍一次读全表。
        // 限制长度并避开截断 Unicode 字符，变量名上限见 TS_AUTO_NAME_MAX_LEN。
        const variables = Object.create(null);
        if (varNames.size > 0) {
            try {
                let prefix = varNames.values().next().value.match(/^[A-Za-z0-9_.-]{0,63}/)[0];
                for (const name of varNames) {
                    while (!name.startsWith(prefix)) prefix = prefix.slice(0, -1);
                    if (!prefix) break;
                }
                // JSON 保留布尔类型，GET 查询串中的 "false" 不会关闭元数据。
                const resp = await api.call('automation.variables.list', { include_meta: false, prefix }, 'POST');
                if (!pageCurrent()) return;
                if (resp.code === 0 && resp.data?.variables) {
                    for (const v of resp.data.variables) {
                        if (varNames.has(v.name) && v.value !== undefined) {
                            variables[v.name] = v.value;
                        }
                    }
                }
            } catch (e) {
                if (!pageCurrent()) return;
                console.warn('获取变量列表失败:', e);
            }
        }

        Tianshan.readings(dataWidgets.filter(w=>w.type!=='log').map(w=>({
            id:w.id,value:w.expression?evaluateExpression(w.expression,variables):null,
            subValue:w.type==='dual'&&w.expression2?evaluateExpression(w.expression2,variables):undefined
        })));
    } finally {
        if (pageCurrent()) dataWidgetsRefreshing = false;
    }
}

/**
 * 日志组件读取状态和定时器
 */
const logWidgetTimers = Object.create(null);

/**
 * 切换日志组件折叠状态
 */
function toggleLogCollapse(widgetId) {
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget) return;

    widget._isCollapsed = widget._isCollapsed===false;
    Tianshan.readings([{id:widgetId,_isCollapsed:widget._isCollapsed}]);

    // 保存状态
    saveDataWidgets();
}

/**
 * 切换日志读取状态
 */
function toggleLogReading(widgetId) {
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget) return;

    if (widget._isReading) {
        // 停止读取
        stopLogReading(widgetId);
    } else {
        // 开始读取
        startLogReading(widgetId);
    }
}

/**
 * 开始读取日志
 */
function startLogReading(widgetId) {
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget || !widget.expression) {
        showToast(t('dataWidget.configLogVariableFirst'), 'warning');
        return;
    }

    logWidgetTimers[widgetId]?.();
    widget._isReading = true;

    // 开始读取时自动展开
    widget._isCollapsed=false;
    Tianshan.readings([{id:widgetId,_isReading:true,_isCollapsed:false}]);
    refreshLogOnce(widgetId);

    // 设置定时器
    const interval = widget.refreshInterval || 2000;
    logWidgetTimers[widgetId] = visibleInterval(() => refreshLogOnce(widgetId), interval);
    router.navigation?.onDispose(stopDataWidgetsAutoRefresh);
}

/**
 * 停止读取日志
 */
function stopLogReading(widgetId) {
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (widget) {
        widget._isReading = false;
    }

    logWidgetTimers[widgetId]?.();
    delete logWidgetTimers[widgetId];

    Tianshan.readings([{id:widgetId,_isReading:false}]);
}

async function refreshLogOnce(widgetId) {
    const pageCurrent = capturePageValidity();
    const widget = dataWidgets.find(w => w.id === widgetId);
    if (!widget) return;

    const container = document.getElementById(`dw-${widget.id}-log`);
    if (!container) return;
    const update=log=>{if(container.isConnected)Tianshan.readings([{id:widgetId,log}]);};

    if (!widget.expression) {
        update({empty:t('fanPage.noLogVariable')});
        return;
    }

    try {
        // 从表达式中提取变量名
        const varMatch = widget.expression.match(/\$\{([^}]+)\}/);
        if (!varMatch) {
            update({error:t('fanPage.invalidExpression')});
            return;
        }

        const varName = varMatch[1].trim();
        const result = await api.call('automation.variables.get', { name: varName }, 'GET');
        if (!pageCurrent()) return;

        if (result.code !== 0 || result.data?.value === undefined) {
            update({error:t('fanPage.variableNoData')});
            return;
        }

        const logText = String(result.data.value);
        if(container.isConnected)Tianshan.logLines(widget.id,logText,widget.maxLines||15);

    } catch (e) {
        if (!pageCurrent()) return;
        console.warn('获取日志变量失败:', e);
        const failure=describeFailure({op:'fanpage.readlog',error:e,write:false});
        update({error:failure.message,details:failure.details});
    }
}

/**
 * 追加日志到组件（去重、限制行数）
 */
function clearLogWidget(widgetId) {
    Tianshan.readings([{id:widgetId,log:{empty:t('fanPage.cleared')}}]);
}

function setDataWidgetsRefreshIntervalState(next){ dataWidgetsRefreshInterval=next; return next; }

export {
    WIDGET_PRESETS, WIDGET_TYPES, _repairCorruptedWidgetIcons, clearLogWidget, dataWidgets,
    dataWidgetsLoadError, dataWidgetsLoaded, dataWidgetsRefreshInterval,
    dataWidgetsRefreshing, dataWidgetsRevision, dataWidgetsSaveTail, dataWidgetsSavedRevision,
    evaluateExpression, generateWidgetId, initDataWidgets, loadDataWidgets,
    loadDataWidgetsFromLocalStorage, loadDataWidgetsRefreshInterval, logWidgetTimers,
    refreshDataWidgets, refreshLogOnce, renderDataWidgets, saveDataWidgets,
    setDataWidgetsRefreshIntervalState, startDataWidgetsAutoRefresh,
    startLogReading, stopDataWidgetsAutoRefresh, stopLogReading, toggleLogCollapse, toggleLogReading,
    widgetExpressionConstants, widgetExpressionFormats, widgetExpressionFunctions,
    widgetExpressionPrecedence
}
