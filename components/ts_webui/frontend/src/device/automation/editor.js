import { setFieldText } from "../../fieldText"
import {
    bindConfigurationEditor, configText, configurationEditorRead, configurationEditorSave, runtimeText
} from "../config/store.js"
import { isEnglish } from "../shared/controls.js"
import { effectDisplayName, filterDisplayName, rgbToHex } from "../led/editor.js"
import { filterConfig, openFilePicker, paramLabels } from "../led/matrix.js"
import { fieldError } from "../network/settings.js"
import { automationHostName, updateFileIconPreview } from "../commands/catalog.js"
import { maintenanceLocked } from "../security/account.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"
import { newAutomationId, shortcutText, validBytes } from "./rules.js"
import { chooseVariable } from "./templates.js"
import { closeModal } from "../session/automation.js"

// 规则与快捷指令共用的 24 枚（6×4）Solar Broken 图标面板；保留历史 ri-* 精灵与 emoji 映射以零迁移兼容
const RULE_ICON_DEFS = [
    ['ri-thunderstorms-line', '触发', 'Trigger'], ['ri-rocket-line', '执行', 'Launch'], ['ri-lightbulb-line', '灯光', 'Lighting'],
    ['ri-plug-line', '电源', 'Power'], ['ri-temp-hot-line', '温度', 'Temperature'], ['ri-timer-line', '定时', 'Timer'],
    ['ri-cpu-line', '算力', 'Compute'], ['ri-tornado-line', '散热', 'Cooling'], ['ri-terminal-line', '终端', 'Terminal'],
    ['ri-prism-line', '校色', 'Color Calibration'], ['ri-moon-line', '夜间', 'Night'], ['ri-sd-card-line', '存储卡', 'SD Card'],
    ['ri-bar-chart-line', '数据', 'Metrics'], ['ri-focus-line', '仪表', 'Gauge'], ['ri-computer-line', '主机', 'Host'],
    ['ri-global-line', '网络', 'Network'], ['ri-settings-line', '设置', 'Settings'], ['ri-tools-line', '工具', 'Tools'],
    ['ri-notification-line', '通知', 'Alert'], ['ri-lock-line', '安全', 'Lock'], ['ri-shield-line', '保护', 'Shield'],
    ['ri-file-text-line', '日志', 'Log'], ['ri-play-line', '运行', 'Run'], ['ri-restart-line', '重启', 'Restart']
];
const RULE_ICON_LIST = RULE_ICON_DEFS.map(([id]) => id);
const _RULE_ICON_LABELS = new Map(RULE_ICON_DEFS.map(([id, zh, en]) => [id, [zh, en]]));
function ruleIconLabel(icon) {
    return _RULE_ICON_LABELS.get(icon)[isEnglish() ? 1 : 0];
}
// 旧版 emoji → ri 映射（向后兼容历史数据）
const _EMOJI_TO_RI = {
    '⚡': 'ri-thunderstorms-line', '🔔': 'ri-notification-line', '💡': 'ri-lightbulb-line',
    '🔌': 'ri-plug-line', '🌡️': 'ri-temp-hot-line', '⏰': 'ri-timer-line',
    '📊': 'ri-bar-chart-line', '🎯': 'ri-focus-line', '🚀': 'ri-rocket-line',
    '⚙️': 'ri-settings-line', '🔧': 'ri-tools-line', '🎵': 'ri-music-line',
    '📱': 'ri-smartphone-line', '🖥️': 'ri-computer-line', '🌐': 'ri-global-line',
    '🔒': 'ri-lock-line', '🛡️': 'ri-shield-line', '📝': 'ri-file-text-line',
    '🎬': 'ri-movie-line', '🔄': 'ri-refresh-line'
};
function getRuleIconRi(icon) {
    if (!icon) return 'ri-thunderstorms-line';
    // 已经是 ri-xxx 格式，直接返回
    if (icon.startsWith('ri-')) return icon;
    // 旧版 emoji → ri 映射
    return _EMOJI_TO_RI[icon] || 'ri-thunderstorms-line';
}

/**
 * 显示添加/编辑规则模态框
 * @param {object} ruleData - 编辑时传入现有规则数据，添加时为 null
 */
function showAddRuleModal(ruleData = null, duplicate = false) {
    if (maintenanceLocked) return;
    const isEdit = !!ruleData && !duplicate;
    const ruleId = isEdit ? ruleData.id : newAutomationId('rule');

    conditionRowCount = 0;
    actionRowCount = 0;
    Tianshan.iconTab({rule:'emoji'});
    Tianshan.previewIcon('rule-icon-preview','');
    Tianshan.ruleEditor.show({id:ruleId,edit:isEdit,
        icons:RULE_ICON_LIST.map(name=>({name,label:ruleIconLabel(name)})),
        kinds:inlineKinds.map((kind,i)=>({kind,icon:stepIcons[i]}))});
    const modal=document.getElementById('add-rule-modal');
    document.getElementById('rule-icon').value='ri-thunderstorms-line';
    document.getElementById('rule-icon-type').value='emoji';
    const context = bindConfigurationEditor(modal, 'rules', ruleData?.active_version);
    modal.querySelector('#rule-name').focus({preventScroll:true});
    setTimeout(() => modal.classList.add('show'), 10);

    // 如果是编辑模式，填充现有数据
    if (ruleData) {
        modal._originalRule = ruleData;
        Tianshan.setChecked(document.getElementById('rule-show-dashboard'),!duplicate && (ruleData.show_on_dashboard ?? ruleData.manual_trigger) === true);
        document.getElementById('rule-show-dashboard').dataset.present = String(Object.hasOwn(ruleData, 'show_on_dashboard'));
        Tianshan.setChecked(document.getElementById('rule-allow-manual'),(ruleData.allow_manual_trigger ?? ruleData.manual_trigger) === true);
        document.getElementById('rule-allow-manual').dataset.present = String(Object.hasOwn(ruleData, 'allow_manual_trigger'));
        setFieldText(document.getElementById('rule-name'), duplicate ? shortcutText('copyName',{name:ruleData.name}) : ruleData.name || '');
        Tianshan.configureChoice(document.getElementById('rule-logic'),{value:ruleData.conditions?.logic||ruleData.logic||'and'});
        document.getElementById('rule-cooldown').value = ruleData.cooldown_ms || 0;
        document.getElementById('rule-boot-delay').value = ruleData.boot_delay_s ?? 0;
        Tianshan.setChecked(document.getElementById('rule-enabled'),!duplicate && ruleData.enabled !== false);

        // 填充图标（兼容旧 emoji 和新 ri-xxx）
        const icon = ruleData.icon || 'ri-thunderstorms-line';
        if (icon.startsWith('/sdcard/')) {
            document.getElementById('rule-icon').value = icon;
            document.getElementById('rule-icon-type').value = 'image';
            document.getElementById('rule-icon-path').value = icon;
            switchRuleIconType('image');
            updateRuleIconPreview(icon);
        } else {
            // selectRuleIcon 内部会自动将旧 emoji 转换为 ri-xxx
            document.getElementById('rule-icon-type').value = 'emoji';
            selectRuleIcon(icon);
        }

        const conditions = ruleData.conditions?.items ?? ruleData.conditions ?? [];
        conditions.forEach(cond => addConditionRow(cond));
        Tianshan.setChecked(document.getElementById('rule-manual-only'),!!ruleData.manual_trigger);
        const actions = ruleData.actions || [];
        modal.dataset.loading = 'true';
        const palette = modal.querySelectorAll('[data-add-step]');
        palette.forEach(b => b.disabled = true);
        (async () => {
            try {
                if (actions.some(a=>a.template_id)) {
                    const failure = await loadActionTemplatesForRule();
                    if (failure && context.current() && !context.stale) reportFailure(failure);
                }
                if (!context.current()) return;
                for (const act of actions) addInlineStep(act.type,act);
            } finally {
                modal.dataset.loading = 'false';
                palette.forEach(b => b.disabled = false);
            }
        })();
    }
    if (!ruleData) addInlineStep('led');
    toggleManualOnly();
}

/**
 * 切换仅手动触发模式
 */
function toggleManualOnly() {
    const checked = document.getElementById('rule-manual-only').checked;
    document.getElementById('add-condition-btn').disabled = checked;
    const container = document.getElementById('conditions-container');
    container.querySelectorAll('input, select, button').forEach(el => { el.disabled = checked; });
    const note = document.getElementById('rule-preserved-conditions');
    container.hidden = checked;
    document.getElementById('add-condition-btn').closest('.sec-h').hidden = checked;
    note.hidden = !checked || !container.querySelector('.condition-row');
    note.textContent = checked ? runtimeText('conditionsPreserved') : '';
}


// ==================== 规则图标选择 ====================

function switchRuleIconType(type) {
    const emojiPicker = document.getElementById('rule-icon-emoji-picker');
    const imagePicker = document.getElementById('rule-icon-image-picker');
    Tianshan.iconTab({rule:type});
    if (type === 'image') {
        emojiPicker.classList.add('hidden');
        imagePicker.classList.remove('hidden');
        document.getElementById('rule-icon-type').value = 'image';
        document.getElementById('rule-icon-panel').hidden = false;
    } else {
        emojiPicker.classList.remove('hidden');
        imagePicker.classList.add('hidden');
        document.getElementById('rule-icon-type').value = 'emoji';
    }
    refreshRuleIconToggle();
}

// 规则图标行右侧的按钮显示当前图标，点击展开/收起选择面板
function toggleRuleIconPanel() {
    const panel = document.getElementById('rule-icon-panel');
    if (panel) panel.hidden = !panel.hidden;
}

function refreshRuleIconToggle() {
    const icon = document.getElementById('rule-icon')?.value || 'ri-thunderstorms-line';
    Tianshan.ruleEditor.icon(icon.startsWith('/sdcard/')?'ri-image-line':icon);
}

function selectRuleIcon(icon) {
    // icon 可以是 ri-xxx 或旧版 emoji，统一转为 ri-xxx
    const riIcon = getRuleIconRi(icon);
    document.getElementById('rule-icon').value = riIcon;
    document.getElementById('rule-icon-type').value = 'emoji';
    // 预览输入框显示图标类名
    const input = document.getElementById('rule-emoji-input');
    if (input) setFieldText(input, riIcon);
    document.querySelectorAll('#add-rule-modal .icon-btn').forEach(btn => {
        btn.classList.toggle('selected', btn.getAttribute('data-icon') === riIcon);
    });
    refreshRuleIconToggle();
}

function selectRuleIconFromInput() {
    const input = document.getElementById('rule-emoji-input');
    const icon = input.value.trim();
    if (icon) {
        // 如果用户输入了 ri-xxx 类名则直接使用，否则通过映射转换
        const riIcon = icon.startsWith('ri-') ? icon : getRuleIconRi(icon);
        document.getElementById('rule-icon').value = riIcon;
        document.getElementById('rule-icon-type').value = 'emoji';
        // 更新按钮选中状态
        document.querySelectorAll('#add-rule-modal .icon-btn').forEach(btn => {
            btn.classList.toggle('selected', btn.getAttribute('data-icon') === riIcon);
        });
        refreshRuleIconToggle();
    }
}

function browseRuleIconImage(opener) {
    return openFilePicker(opener, path => {
        document.getElementById('rule-icon').value = path;
        document.getElementById('rule-icon-path').value = path;
        updateRuleIconPreview(path);
        refreshRuleIconToggle();
    });
}

function updateRuleIconPreview(path) {
    updateFileIconPreview('rule-icon-preview', path);
}

function clearRuleIconImage() {
    document.getElementById('rule-icon').value = 'ri-thunderstorms-line';
    document.getElementById('rule-icon-path').value = '';
    document.getElementById('rule-icon-type').value = 'emoji';
    updateRuleIconPreview(null);
    switchRuleIconType('emoji');
}

// 条件行计数器
let conditionRowCount = 0;

// Matches the operators and scalar types supported by ts_rule_codec.c.
const CONDITION_OPERATORS = ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'contains'];
function conditionEditorFields(row, kind) {
    const prefix = kind === 'trigger' ? 'cond' : 'action-condition';
    return {
        variable: row.querySelector('.' + prefix + '-variable'),
        variableButton: row.querySelector(kind === 'trigger' ? '.cond-variable-btn' : '.action-condition-var-btn'),
        operator: row.querySelector('.' + prefix + '-operator'),
        value: row.querySelector('.' + prefix + '-value')
    };
}
function fillConditionEditor(row, kind, condition = null) {
    const fields = conditionEditorFields(row, kind);
    row._originalCondition = condition ? structuredClone(condition) : null;
    const labels = {eq: '==', ne: '!=', lt: '<', le: '<=', gt: '>', ge: '>=', contains: t('automation.operatorContains')};
    const operator=condition?.operator??'eq';
    const options=CONDITION_OPERATORS.map(value=>({value,label:labels[value]}));
    if(!CONDITION_OPERATORS.includes(operator))options.push({value:operator,label:t('conditionEditor.unsupportedOperator',{operator})});
    Tianshan.configureChoice(fields.operator,{options,value:operator});
    fields.variable.value = condition?.variable ?? '';
    fields.variableButton.textContent = fields.variable.value || t('automation.selectVariable');
    fields.value.defaultValue = condition ? JSON.stringify(condition.value ?? null) : '';
    fields.value.dispatchEvent(new Event('input'));
    for (const key of ['variableButton', 'operator', 'value']) fields[key].id = row.id + '-' + key;
}
function readConditionEditor(row, kind) {
    const fields = conditionEditorFields(row, kind);
    const fail = (field, key, params) => { fieldError(fields[field].id, t('conditionEditor.' + key, params)); return null; };
    const original = row._originalCondition;
    const condition = structuredClone(original ?? {});
    const variable = fields.variable.value;
    if (variable !== original?.variable) {
        if (!variable.trim()) return fail('variableButton', 'variableRequired');
        if (variable.includes('\0') || new TextEncoder().encode(variable).length >= 64)
            return fail('variableButton', 'variableInvalid');
        condition.variable = variable;
    }
    const operator = fields.operator.value;
    if (!CONDITION_OPERATORS.includes(operator)) return fail('operator', 'unsupportedOperator', {operator});
    if (!original || operator !== (original.operator ?? 'eq')) condition.operator = operator;
    if (original && fields.value.value === fields.value.defaultValue) return condition;
    const raw = fields.value.value.trim();
    let value;
    try { value = JSON.parse(raw); } catch (_) { value = raw; }
    let valueType;
    if (value === null) valueType = 0;
    else if (typeof value === 'boolean') valueType = 1;
    else if (typeof value === 'number') {
        if (!Number.isFinite(value)) return fail('value', 'numberInvalid');
        valueType = Number.isInteger(value) && value >= -2147483648 && value <= 2147483647 ? 2 : 3;
    } else if (typeof value === 'string') {
        if (value.includes('\0')) return fail('value', 'stringNul');
        if (new TextEncoder().encode(value).length >= 64) return fail('value', 'stringTooLong');
        valueType = 4;
    } else return fail('value', 'scalarRequired');
    if (original && Object.is(value, original.value) && original.value_type !== undefined) {
        if (original.value_type !== valueType && !(original.value_type === 3 && typeof value === 'number'))
            return fail('value', 'typeInvalid');
        valueType = original.value_type;
    }
    return {...condition, value, value_type:valueType};
}

/** 添加条件行；接收完整条件 {variable, operator, value, value_type}。 */
function addConditionRow(condition = null) {
    const manualOnly = document.getElementById('rule-manual-only');
    if (manualOnly?.checked) { Tianshan.setChecked(manualOnly,false); toggleManualOnly(); }
    const row = Tianshan.ruleEditor.addCondition(conditionRowCount++);
    fillConditionEditor(row,'trigger',condition);
}

// 用于存储当前正在配置的条件行 ID
let currentConditionVarRowId = null;

/**
 * 打开触发条件变量选择器
 */
async function openConditionVarSelector(rowId) {
    currentConditionVarRowId = rowId;
    await chooseVariable(t('automation.selectTriggerVarTitle'), handleConditionVarSelect);
}

/**
 * 处理触发条件变量选择
 */
function handleConditionVarSelect(varName) {
    if (currentConditionVarRowId === null) return;

    const row = document.getElementById(`condition-row-${currentConditionVarRowId}`);
    if (!row) return;

    const varBtn = row.querySelector('.cond-variable-btn');
    const varInput = row.querySelector('.cond-variable');

    if (varBtn) varBtn.textContent = varName;
    if (varInput) varInput.value = varName;

    // 关闭模态框


    currentConditionVarRowId = null;
}

// 动作行计数器
let actionRowCount = 0;


/**
 * 加载动作模板列表
 */
// Returns null when the list was read, otherwise what describeFailure needs to explain why not.
async function loadActionTemplatesForRule() {
    const modal = document.getElementById('add-rule-modal');
    const accept = configurationEditorRead('add-rule-modal');
    try {
        const result = await api.call('automation.actions.list', {}, 'GET');
        if (!await accept(result.data)) return {token: 'configuration_changed', write: false};
        if (result.code === 0 && result.data?.templates) {
            modal._actionTemplates = result.data.templates;
            return null;
        }
        if (modal?._configuration?.current()) modal._actionTemplates = [];
        return { op: 'action.list', result, endpoint: 'automation.actions.list' };
    } catch (e) {
        console.error('加载动作模板失败:', e);
        if (modal?._configuration?.current()) modal._actionTemplates = [];
        return { op: 'action.list', error: e, endpoint: 'automation.actions.list' };
    }
}
const inlineKinds = ['led','ssh_cmd_ref','cli','set_var','log','webhook'];
const stepIcons = ['lightbulb','rocket','terminal','bar-chart','file-text','global'];
const ledModes = ['fill','effect','brightness','turnOff','text','image','qrcode','filter','filter_stop','text_stop'];
const ledEffects = {
    matrix: ['fire','rain','coderain','plasma','ripple'],
    board: ['chase','comet','spin','breathe_wave'],
    touch: ['pulse','color_cycle','heartbeat']
};
function stepLabel(key,params){return shortcutText(key,params)}
const webhookMethods = ['POST','GET','PUT'];
function stepField(key, value, options = {}) {
    return {key,value,label:stepLabel(key),...options};
}

function modesForDevice(device) {
    return device === 'matrix' ? [5,1,4,0,6,7,8,9,2,3] : [0,1,2,3];
}
const ledScrollDirections = ['none','left','right','up','down'];
const ledAlignments = ['','left','center','right'];
const ledQrLevels = ['L','M','Q','H'].map(v => [v.charCodeAt(0),v]);
function effectsForDevice(device) {
    return ['rainbow','breathing','solid','sparkle',...ledEffects[device]];
}

// Product defaults apply only to new steps and deliberate mode changes.
function defaultLedForMode(device, ctrl_type) {
    const led = {type:'led', device, ctrl_type};
    switch (ctrl_type) {
        case 0: return {...led, color:'#000000', index:255};
        case 1: return {...led, effect:'rainbow'};
        case 2: return {...led, brightness:160};
        case 4: return {...led, text:'', font:'', color:'#000000', scroll:'none', loop:false,
            speed:50, align:'', auto_pos:true, x:0, y:0};
        case 5: return {...led, image_path:'', center:true};
        case 6: return {...led, qr_text:'', qr_ecc:77, qr_color_set:false, color:'#000000', image_path:''};
        case 7: return {...led, filter:'pulse'};
        default: return led;
    }
}

// ts_action_parse_color ignores leading whitespace. Named and bare colors require an exact match.
const ledNamedColors = {
    red:'ff0000', green:'00ff00', blue:'0000ff', white:'ffffff', black:'000000',
    yellow:'ffff00', cyan:'00ffff', magenta:'ff00ff', orange:'ffa500', purple:'800080', pink:'ffc0cb'
};
function ledColorHex(value) {
    if (typeof value !== 'string') return null;
    const color = value.trimStart().toLowerCase();
    if (Object.hasOwn(ledNamedColors, color)) return '#' + ledNamedColors[color];
    if (/^[0-9a-f]{6}$/.test(color)) return '#' + color;
    const hex = /^#([0-9a-f]{1,6})\s*$/.exec(color);
    if (hex) return '#' + hex[1].padStart(6,'0');
    const rgb = /^rgb\(\s*([+-]?\d+),\s*([+-]?\d+),\s*([+-]?\d+)\)\s*$/.exec(color);
    if (!rgb) return null;
    const channels = rgb.slice(1).map(Number);
    if (channels.some(n => n < 0 || n > 255)) return null;
    const [r,g,b] = channels;
    return rgbToHex({r,g,b});
}

// A null result keeps the original step in the read-only editor. Only fields
// the controls can represent may take part in a read/edit/write round trip.
function normalizeInlineLedAction(action) {
    if (typeof action.device !== 'string') return null;
    const device = action.device.replace(/^led_/, '');
    let mode = action.ctrl_type ?? 0;
    if (!Object.hasOwn(ledEffects, device) || !modesForDevice(device).includes(mode)) return null;
    if (mode === 0 && action.effect) mode = 1;
    const led = {type:'led', device, ctrl_type:mode};
    if ([0,4,6].includes(mode)) {
        const input = mode === 6 ? action.qr_fg ?? action.color : action.color;
        led.color = input === undefined ? rgbToHex(action) : ledColorHex(input);
        if (!led.color) return null;
    }
    switch (mode) {
        case 0: return {...led, index:action.index ?? 0};
        case 1:
            if (!effectsForDevice(device).includes(action.effect)) return null;
            return {...led, effect:action.effect};
        case 2: return {...led, brightness:action.brightness ?? 0};
        case 4: {
            const scroll = action.scroll || 'none', align = action.align ?? '', speed = action.speed ?? 0;
            if (!ledScrollDirections.includes(scroll) || !ledAlignments.includes(align) || speed > 100) return null;
            return {...led, text:action.text, font:action.font, scroll, loop:action.loop, speed, align,
                auto_pos:action.auto_pos !== false, x:action.x ?? 0, y:action.y ?? 0};
        }
        case 5: return {...led, image_path:action.image_path, center:action.center ?? true};
        case 6: {
            const ecc = action.qr_ecc ?? 0;
            if (ecc && !ledQrLevels.some(([code]) => code === ecc)) return null;
            // The executor uses nonzero RGB even when the explicit flag is false.
            const explicit = typeof action.qr_fg === 'string' || action.qr_color_set === true;
            return {...led, qr_text:action.qr_text, qr_ecc:ecc, image_path:action.qr_bg_image ?? action.image_path ?? '',
                qr_color_set:explicit || led.color !== '#000000'};
        }
        case 7: {
            const {filter, filter_params} = action;
            if (!Object.hasOwn(filterConfig, filter)) return null;
            if (Object.keys(filter_params ?? {}).some(key => !filterConfig[filter].params.includes(key))) return null;
            return {...led, filter, filter_params};
        }
        default: return led;
    }
}

function ledStepFields(a) {
    const {device, ctrl_type:mode, color} = a;
    const f = stepField, check = {kind:'check'};
    const fields = [f('device',device,{choices:Object.keys(ledEffects).map(k=>[k,stepLabel(k)])}),
                f('ctrl_type',mode,{choices:modesForDevice(device).map(n=>[n,stepLabel(ledModes[n])])})];
    switch (mode) {
        case 0:
            fields.push(f('color',color,{kind:'color'}),
                f('index',a.index,{min:0,max:255,required:true}));
            break;
        case 1:
            fields.push(f('effect',a.effect,{required:true,choices:effectsForDevice(device).map(k=>[k,effectDisplayName(k)])}));
            break;
        case 2: fields.push(f('brightness',a.brightness,{min:0,max:255,required:true})); break;
        case 4:
            fields.push(f('text',a.text,{bytes:127,required:true}),
                f('font',a.font,{bytes:31,placeholder:'pixel9x9'}),
                f('color',color,{kind:'color'}),
                f('scroll',a.scroll,{choices:ledScrollDirections.map(k=>[k,stepLabel(k)])}),
                f('loop',a.loop,check),
                f('speed',a.speed,{min:0,max:100,required:true}),
                f('align',a.align,{choices:ledAlignments.map(k=>[k,stepLabel(k || 'unset')])}),
                f('auto_pos',a.auto_pos,check),
                f('x',a.x,{min:-32768,max:32767}),
                f('y',a.y,{min:-32768,max:32767}));
            break;
        case 5: fields.push(f('image_path',a.image_path,{required:true,bytes:127,placeholder:'/sdcard/images/…'}),
                f('center',a.center,check)); break;
        case 6:
            fields.push(f('qr_text',a.qr_text,{bytes:255,required:true}),
                f('qr_ecc',a.qr_ecc,{choices:[[0,stepLabel('unset')],...ledQrLevels]}),
                f('qr_color_set',a.qr_color_set,check),
                f('color',color,{kind:'color'}),
                f('image_path',a.image_path,{bytes:127,label:stepLabel('backgroundImage')}));
            break;
        case 7: {
            const filters = Object.keys(filterConfig).filter(k => !k.includes('-') || k === a.filter);
            fields.push(f('filter',a.filter,{choices:filters.map(k=>[k,filterDisplayName(k)])}));
            for (const k of filterConfig[a.filter].params) {
                const {min,max,label} = paramLabels[k];
                fields.push(f('param-'+k,a.filter_params?.[k],{min,max,label,placeholder:stepLabel('unset')+` (${min}–${max})`}));
            }
            break;
        }
    }
    return fields;
}

async function loadStepChoices(row, action) {
    const modal = row.closest('.modal');
    const ssh = action.type === 'ssh_cmd_ref';
    const select = row.querySelector('select[data-step]');
    const note = row.querySelector('.sc-preview');
    const endpoint = ssh ? 'ssh.commands.list' : 'automation.variables.list';
    const accept = configurationEditorRead(modal.id);
    try {
        const choices = modal._choices ||= new Map();
        if (!choices.has(endpoint)) choices.set(endpoint,api.call(endpoint, ssh ? {} : {include_value:false}, 'GET'));
        const result = requireApiSuccess(await choices.get(endpoint),endpoint);
        if (!row.isConnected || !modal._configuration.current() || (ssh && !await accept(result.data))) return;
        const items = ssh ? result.data.commands.filter(c=>c.enabled !== false && !c.orphan) :
            result.data.variables.filter(v=>!v.readonly);
        const initial = ssh ? action.cmd_id : action.variable;
        const options=[{value:'',label:t(ssh?'promptRepair.chooseCommand':'automation.selectVariable')},
            ...items.map(item=>({value:ssh?item.id:item.name,label:ssh?item.name+' · '+automationHostName(item.host_id):item.name}))];
        if(initial&&!options.some(opt=>opt.value===initial))options.push({value:initial,label:runtimeText('referenceUnresolved')});
        Tianshan.configureChoice(select,{options,value:initial||''});
        select.onchange = () => {
            row._selection = items.find(item => (ssh ? item.id : item.name) === select.value);
            note.textContent = row._selection ? (ssh ? row._selection.command : row._selection.type) :
                select.value ? runtimeText('referenceUnresolved') : '';
        };
        select.onchange();
    } catch(error) {
        if (row.isConnected) note.textContent = failureText({error,endpoint,write:false});
    }
}

function stepFields(a) {
    const f = stepField;
    if (a.type === 'led') return ledStepFields(a);
    if (a.type === 'cli') return [
        f('command',a.command,{required:true,kind:'area',bytes:95}),
        {key:'presets',kind:'presets'}, f('var_name',a.var_name,{bytes:53}),
        f('timeout_ms',a.timeout_ms,{min:0,max:4294967295}),
        {key:'note',kind:'note',label:stepLabel('cliHint')}];
    if (a.type === 'ssh_cmd_ref' || a.type === 'set_var') {
        const ssh = a.type === 'ssh_cmd_ref';
        return [f(ssh ? 'cmd_id' : 'variable','',{choices:[['',t('common.loading')]],required:true}),
            ...(ssh?[]:[f('value',typeof a.value === 'string' ? a.value : JSON.stringify(a.value),{required:true})]),
            {key:'preview',kind:'preview'}];
    }
    if (a.type === 'log') return [f('level',[1,2,3,4].includes(a.level) ? a.level : 3,{choices:[[1,'ERROR'],[2,'WARN'],[3,'INFO'],[4,'DEBUG']]}),
        f('message',a.message,{kind:'area',bytes:47,required:true})];
    return [f('url',a.url,{required:true,bytes:95,kind:'url'}),f('method',a.method.toUpperCase(),{choices:webhookMethods}),
        f('body_template',a.body_template,{kind:'area',bytes:63})];
}

function wireStepFields(row, a, initial = false) {
    const panel = row.querySelector('.sc-fields');
    const id=Number(row.id.slice('action-row-'.length));
    if (!initial) Tianshan.ruleEditor.fields(id,stepFields(a));
    if (['ssh_cmd_ref','set_var'].includes(a.type)) loadStepChoices(row,a);
    if (a.type !== 'led') return;

    const control = key => panel.querySelector(`[data-step="${key}"]`);
    const device = control('device'), mode = control('ctrl_type'), effect = control('effect');
    const matrixOnly = a.ctrl_type > 3;
    const empty = matrixOnly && !row._originalAction ? defaultLedForMode('matrix', a.ctrl_type) : null;
    const content = [...panel.querySelectorAll('[data-step]')].filter(el => el !== device && el !== mode);
    function updateControls() {
        if (control('auto_pos')) for (const k of ['x','y']) control(k).disabled = control('auto_pos').checked;
        if (control('qr_color_set')) control('color').disabled = !control('qr_color_set').checked;
        if (!matrixOnly) return;
        // An empty new Matrix form can still be used to create a board/touch step.
        const blank = empty && content.every(el => {
            const value = empty[el.dataset.step];
            return el.type === 'checkbox' ? el.checked === value : el.value === String(value ?? '');
        });
        Tianshan.ruleEditor.lock(id,!blank);
    }
    function changeDevice() {
        const target = device.value;
        const modes=modesForDevice(target).map(n=>({value:String(n),label:stepLabel(ledModes[n])}));
        Tianshan.configureChoice(mode,{options:modes,value:String(a.ctrl_type)});
        if(!effect)return;
        const current=effect.value||effect.selectedOptions[0]?.dataset.effect;
        const choices=effectsForDevice(target);
        const options=choices.map(name=>({value:name,label:effectDisplayName(name)}));
        const supported=choices.includes(current);
        if(!supported)options.unshift({label:effectDisplayName(current)+' · '+t('protection.unsupported'),value:'',disabled:true,effect:current});
        Tianshan.configureChoice(effect,{options,value:supported?current:''});
        effect.setCustomValidity(supported ? '' : t('failure.reasons.led_effect_not_found.hint'));
        effect.dataset.dirty = 'true';
        effect.dispatchEvent(new Event('change'));
    }
    updateControls();
    panel.oninput = updateControls;
    panel.onchange = event => {
        const key = event.target.dataset.step;
        if (key === 'device' && !matrixOnly) { changeDevice(); return; }
        if (key === 'effect') effect.setCustomValidity('');
        if (key === 'qr_color_set') control('color').dataset.dirty = 'true';
        if (!['device','ctrl_type','filter'].includes(key)) { updateControls(); return; }
        const next = key === 'filter'
            ? {type:'led',device:device.value,ctrl_type:7,filter:event.target.value}
            : defaultLedForMode(device.value, key === 'device' ? 0 : Number(mode.value));
        if (key === 'ctrl_type') row._newMode = true;
        wireStepFields(row, next);
        const target = control(key);
        target.dataset.dirty = 'true';
        requestAnimationFrame(() => {
            if (document.activeElement === document.body) (key==='device'?panel.querySelector('[data-device-field] button'):target)?.focus();
        });
    };
}

function assignmentValueType(value) {
    if (typeof value === 'string') return 4;
    if (typeof value === 'boolean') return 1;
    if (!Number.isFinite(value)) return 0;
    return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647 ? 2 : 3;
}

function readAssignment(row, action, variable) {
    const input = row.querySelector('[data-step="value"]');
    const original = row._originalAction;
    const edited = !original || (input.dataset.dirty && input.value !== input.defaultValue);
    if (!edited && (!variable.dataset.dirty || variable.value === original.variable)) return true;

    const target = row._selection;
    if (!target) { fieldError(variable,stepLabel('valueHint')); return false; }
    const type = {bool:1,int:2,float:3,string:4}[target.type];
    action.variable = target.name;
    // Retarget from the saved value so an untouched single-line input cannot strip line breaks.
    if (!edited) {
        const originalType = original.value_type ?? assignmentValueType(original.value);
        if (originalType === type) return true;
    }

    const text = edited ? input.value : String(original.value ?? '');
    if (!text.trim()) { fieldError(input,configText('requiredField')); return false; }
    let value = text;
    if (type !== 4) {
        try { value = JSON.parse(text); } catch { /* Keep literal text for an untyped target. */ }
    }
    const inferred = assignmentValueType(value);
    if (!inferred || (type && type !== inferred && !(type === 3 && inferred === 2)) ||
        (inferred === 4 && (value.includes('\0') || new TextEncoder().encode(value).length > 63))) {
        fieldError(input,stepLabel('valueHint')); return false;
    }
    action.value = value;
    action.value_type = type ?? inferred;
    return true;
}

function readStepFields(row, action, newMode) {
    const variable = row.querySelector('[data-step="variable"]');
    if (variable && !readAssignment(row, action, variable)) return false;
    const fields = !row._originalAction || newMode ? '[data-step]' : '[data-step][data-dirty]';
    const options = row._originalAction ? '[data-option][data-dirty]' : '[data-option]';
    for (const el of row.querySelectorAll(variable ? options : fields + ',' + options)) {
        if (el.disabled) continue;
        const key = el.dataset.step || el.dataset.option;
        if (el.dataset.option && el.type === 'number' && (!el.value || !el.validity.valid)) {
            fieldError(el,configText('intervalInvalid')); return false;
        }
        if (!el.validity.valid || (el.required && !el.value.trim())) {
            fieldError(el, el.validationMessage || configText('requiredField')); return false;
        }
        if (el.dataset.bytes && !validBytes(el, Number(el.dataset.bytes))) return false;
        if (key === 'cmd_id' && !row._selection) {
            fieldError(el,runtimeText('referenceUnresolved')); return false;
        }
        if (key === 'url' && !/^https?:\/\//i.test(el.value)) {
            fieldError(el,stepLabel('urlHint')); return false;
        }
        // A changed LED field owns its aliases. Unrelated fields keep their original representation.
        if (key === 'filter') delete action.filter_params;
        if (key === 'image_path') delete action.qr_bg_image;
        if (key === 'qr_color_set' && !el.checked) {
            for (const k of ['qr_fg','color','r','g','b']) delete action[k];
        }
        if (key === 'color') {
            delete action.color;
            delete action.qr_fg;
            if (action.ctrl_type === 6) action.qr_color_set = true;
            ['r','g','b'].forEach((k,i) => action[k] = parseInt(el.value.slice(i*2+1,i*2+3),16));
        } else if (key.startsWith('param-')) {
            if (el.value !== '') (action.filter_params ||= {})[key.slice(6)] = Number(el.value);
            else delete action.filter_params?.[key.slice(6)];
        } else {
            action[key] = el.type === 'checkbox' ? el.checked :
                el.type === 'number' || ['ctrl_type','level','qr_ecc'].includes(key) ? Number(el.value) : el.value;
        }
    }
    return true;
}

function newInlineStep(type) {
    if (type === 'led') return defaultLedForMode('matrix',5);
    if (type === 'cli') return {type,timeout_ms:5000};
    if (type === 'log') return {type,level:3};
    if (type === 'webhook') return {type,method:'POST'};
    return {type};
}

function addInlineStep(type, original = null, options = {}) {
    const modal = document.getElementById('add-rule-modal');
    const a = original || {...newInlineStep(type), ...options};
    const template = a.template_id && modal._actionTemplates?.find(item => item.id === a.template_id);
    const fields = type === 'led' && original && !a.template_id ? normalizeInlineLedAction(a) : a;
    const legacy = !!a.template_id || !inlineKinds.includes(type) || !fields ||
        (type === 'webhook' && !webhookMethods.includes(a.method?.toUpperCase()));
    const rowId = actionRowCount++;
    const label = legacy ? template?.name || (a.template_id ? runtimeText('referenceUnresolved') : getActionTypeLabel(type)) : stepLabel(type);
    const row=Tianshan.ruleEditor.add({id:rowId,type,label,action:a,legacy,template,
        templates:(modal._actionTemplates||[]).map(item=>({...item,label:getActionTypeLabel(item.type)})),
        fields:legacy?[]:stepFields(fields)});
    row._originalAction = original;
    row.oninput = row.onchange = ({target}) => {
        if (target.dataset.step || target.dataset.option) target.dataset.dirty = 'true';
    };
    fillConditionEditor(row,'action',a.condition);
    if (!legacy) wireStepFields(row,fields,true);
    toggleRepeatOptions(rowId);
    toggleActionCondition(rowId);
    return row;
}

function replaceInlineStep(id,type) {
    const previous=readRuleStep(document.getElementById('action-row-'+id));
    if(!previous)return;
    const replacement=addInlineStep(type,null,stepTiming(previous));
    Tianshan.ruleEditor.replace(id,Number(replacement.id.slice('action-row-'.length)));
    replacement.querySelector('.sc-fields input:not([type=hidden]), .sc-fields select, .sc-fields textarea, .sc-fields button')?.focus();
}

function stepTiming(action) {
    const timing = {};
    for (const key of ['delay_ms','repeat_mode','repeat_count','repeat_interval_ms','condition'])
        if (Object.hasOwn(action,key)) timing[key] = action[key];
    return timing;
}

function readRuleStep(row) {
    const original = row._originalAction;
    const newMode = original && row._newMode;
    const a = newMode ? {type:'led', ...stepTiming(original)} :
        structuredClone(original ?? {type:row.dataset.kind});
    if (newMode && Object.hasOwn(original,'async')) a.async = original.async;
    const ref = row.querySelector('.action-template-id');
    if (ref && !ref.disabled && ref.value !== a.template_id) a.template_id = ref.value;
    if (!readStepFields(row,a,newMode)) return null;
    if (!original && a.type === 'ssh_cmd_ref') a.async = true;
    if (row.querySelector('.action-has-condition').checked) {
        a.condition = readConditionEditor(row,'action');
        if (!a.condition) return null;
    } else if (original?.condition) delete a.condition;
    if (a.repeat_mode === 'while_true' && !a.condition) {
        fieldError(row.querySelector('.action-repeat-mode'),stepLabel('loopHint')); return null;
    }
    return a;
}



/**
 * 获取动作类型标签
 */
function getActionTypeLabel(type) {
    const labels = {
        'cli': 'CLI',
        'ssh_cmd': 'SSH',
        'ssh': 'SSH',
        'ssh_cmd_ref': 'SSH',
        'led': 'LED',
        'log': t('common.log'),
        'set_var': t('common.variable'),
        'webhook': 'Webhook',
        'gpio': 'GPIO',
        'device_ctrl': t('common.devices')
    };
    return labels[type] || type;
}

/**
 * 切换重复执行选项的显示
 */
function toggleRepeatOptions(rowId) {
    const row = document.getElementById(`action-row-${rowId}`);
    if (!row) return;

    const mode = row.querySelector('.action-repeat-mode').value;
    const options = row.querySelector('.repeat-options');
    options.style.display = mode === 'once' ? 'none' : 'flex';
    options.querySelector('.repeat-count-label').style.display = mode === 'count' ? 'flex' : 'none';
    options.querySelector('.action-repeat-count').disabled = mode !== 'count';
    options.querySelector('.action-repeat-interval').disabled = mode === 'once';
}

/**
 * 切换动作条件配置的显示
 */
function toggleActionCondition(rowId, changed = false) {
    const row = document.getElementById(`action-row-${rowId}`);
    if (!row) return;

    const checkbox = row.querySelector('.action-has-condition');
    const conditionFields = document.getElementById(`action-condition-${rowId}`);

    if (!checkbox || !conditionFields) return;

    const mode = row.querySelector('.action-repeat-mode');
    const disabled=!checkbox.checked||!row.querySelector('.action-condition-variable').value;
    const reset=changed&&!checkbox.checked&&mode.value==='while_true';
    const options=Array.from(mode.options,opt=>({value:opt.value,label:opt.textContent,disabled:opt.value==='while_true'&&disabled}));
    Tianshan.configureChoice(mode,{options,value:reset?'once':mode.value});
    if(reset){
        mode.dataset.dirty = 'true';
        toggleRepeatOptions(rowId);
    }
    conditionFields.style.display = checkbox.checked ? 'flex' : 'none';
}

// 用于存储当前正在配置条件的动作行 ID
let currentConditionRowId = null;

/**
 * 打开动作条件变量选择器
 */
async function openActionConditionVarSelector(rowId) {
    currentConditionRowId = rowId;

    await showVariableSelectModalForCondition();
}

/**
 * 为动作条件显示变量选择模态框
 */
async function showVariableSelectModalForCondition() {
    await chooseVariable(t('automation.selectConditionVar'), handleActionConditionVarSelect);
}

/**
 * 处理动作条件变量选择
 */
function handleActionConditionVarSelect(varName) {
    if (currentConditionRowId === null) return;

    const row = document.getElementById(`action-row-${currentConditionRowId}`);
    if (!row) return;

    const varBtn = row.querySelector('.action-condition-var-btn');
    const varInput = row.querySelector('.action-condition-variable');

    if (varBtn) varBtn.textContent = varName;
    if (varInput) varInput.value = varName;
    toggleActionCondition(currentConditionRowId);

    // 关闭模态框


    currentConditionRowId = null;

}

/**
 * 提交添加/更新规则
 * @param {string} originalId - 编辑模式时传入原规则 ID
 */
async function submitAddRule(originalId = null) {
    const modal = document.getElementById('add-rule-modal');
    if (maintenanceLocked || !modal) return;
    if (modal?.dataset.saving === 'true' || modal?.dataset.loading === 'true') return;
    const isEdit = !!originalId;
    const id = document.getElementById('rule-id').value;
    const name = document.getElementById('rule-name').value.trim();
    const icon = document.getElementById('rule-icon').value || 'ri-thunderstorms-line';
    const logic = document.getElementById('rule-logic').value;
    const cooldown = document.getElementById('rule-cooldown');
    const bootDelay = document.getElementById('rule-boot-delay');
    if (!bootDelay.reportValidity()) return;
    const enabled = document.getElementById('rule-enabled').checked;
    const manualTrigger = document.getElementById('rule-manual-only')?.checked || false;

    if (!id) {
        fieldError('rule-id', t('automation.pleaseEnterRuleId'));
        return;
    }
    if (!name) {
        fieldError('rule-name', t('automation.pleaseEnterRuleName'));
        return;
    }

    if (!validBytes(document.getElementById('rule-name'),47) || !validBytes(document.getElementById('rule-icon'),63)) return;
    if (!cooldown.reportValidity()) return;
    const allowManual = document.getElementById('rule-allow-manual');
    if (manualTrigger && !allowManual.checked) {fieldError(allowManual,stepLabel('manualHint'));return;}
    // Dormant trigger conditions are preserved when manual-only is selected.
    const conditions = [];
    for (const row of document.querySelectorAll('#add-rule-modal .condition-row')) {
        const condition = readConditionEditor(row, 'trigger');
        if (!condition) return;
        conditions.push(condition);
    }

    const actions = [];
    const selectedTemplateNames = new Map((modal._actionTemplates || []).map(a=>[a.id,a.name]));
    for (const row of modal.querySelectorAll('.action-row')) {
        const action = readRuleStep(row);
        if (!action) return;
        actions.push(action);
    }
    if (actions.length > 255 || conditions.length > 255) {fieldError('actions-container',stepLabel('tooMany'));return;}

    if (actions.length === 0 && enabled) {
        fieldError('actions-container', t('ui.alertSelectAction'));
        return;
    }

    const params = {
        id,
        name,
        icon,
        logic,
        cooldown_ms: cooldown.valueAsNumber,
        boot_delay_s: bootDelay.valueAsNumber,
        enabled,
        manual_trigger: manualTrigger,
        show_on_dashboard: document.getElementById('rule-show-dashboard').checked,
        allow_manual_trigger: document.getElementById('rule-allow-manual').checked,
        expected_revision: isEdit ? (modal._originalRule.revision ?? 0) : 0,
        conditions,
        actions
    };

    const oldIcon = modal._originalRule?.icon;
    if (oldIcon && !oldIcon.startsWith('/sdcard/') && icon === getRuleIconRi(oldIcon)) params.icon = oldIcon;
    if (isEdit) {
        for (const [element, field] of [['rule-show-dashboard', 'show_on_dashboard'], ['rule-allow-manual', 'allow_manual_trigger']]) {
            const input = document.getElementById(element);
            if (input.dataset.present === 'false' && input.dataset.dirty !== 'true') delete params[field];
        }
    }
    modal.dataset.saving = 'true';
    const endpoint = isEdit ? 'automation.rules.update' : 'automation.rules.add';
    const messageParams = { name: name || id };
    try {
        const result = await configurationEditorSave('add-rule-modal', endpoint, params);
        if (!result) return;
        if (result.code === 0) {
            showToast(t('failure.ops.rule.save.done', messageParams), 'success');
            closeModal('add-rule-modal');

        } else {
            const missingId = result.data?.error_code === 'action_missing' ? result.data.missing_template_id : undefined;
            const missingTemplate = missingId ? (selectedTemplateNames.get(missingId) || missingId) : undefined;
            reportFailure({ op: 'rule.save', params: { ...messageParams, template: missingTemplate }, result, endpoint,
                token: result.data?.error_code === 'action_missing' && !missingTemplate ? 'action_missing_unnamed' : undefined });
        }
    } catch (error) {
        reportFailure({ op: 'rule.save', params: messageParams, error, endpoint, write: true });

    } finally { modal.dataset.saving = 'false'; }
}

export {
    CONDITION_OPERATORS, RULE_ICON_DEFS, RULE_ICON_LIST, _EMOJI_TO_RI, _RULE_ICON_LABELS,
    actionRowCount, addConditionRow, addInlineStep, assignmentValueType, browseRuleIconImage,
    clearRuleIconImage, conditionEditorFields, conditionRowCount, currentConditionRowId,
    currentConditionVarRowId, defaultLedForMode, effectsForDevice, fillConditionEditor,
    getActionTypeLabel, getRuleIconRi, handleActionConditionVarSelect, handleConditionVarSelect,
    inlineKinds, ledAlignments, ledColorHex, ledEffects, ledModes, ledNamedColors, ledQrLevels,
    ledScrollDirections, ledStepFields, loadActionTemplatesForRule, loadStepChoices, modesForDevice,
    newInlineStep, normalizeInlineLedAction, openActionConditionVarSelector, openConditionVarSelector,
    readAssignment, readConditionEditor, readRuleStep, readStepFields, refreshRuleIconToggle,
    replaceInlineStep, ruleIconLabel, selectRuleIcon, selectRuleIconFromInput, showAddRuleModal,
    showVariableSelectModalForCondition, stepField, stepFields, stepIcons, stepLabel, stepTiming,
    submitAddRule, switchRuleIconType, toggleActionCondition, toggleManualOnly, toggleRepeatOptions,
    toggleRuleIconPanel, updateRuleIconPreview, webhookMethods, wireStepFields
}
