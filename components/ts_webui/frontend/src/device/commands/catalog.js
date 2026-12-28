import { setFieldText } from "../../fieldText"
import {
    automationLists, bindConfigurationEditor, capturePageValidity, configText, configurationEditorSave,
    configurationRead, deleteConfiguration, fillCommandHost, recordConfigurationList, runtimeText
} from "../config/store.js"
import { refreshInterval, subscriptionManager } from "../session/connection.js"
import { isEnglish } from "../shared/controls.js"
import { computerDisplayName } from "../system/dashboard.js"
import {
    refreshServiceStates, renderServiceLamps, serviceLamp, startServiceStatusRefresh,
    stopServiceStatusRefresh
} from "../services/dashboard.js"
import { openFilePicker } from "../led/matrix.js"
import { fieldError } from "../network/settings.js"
import {
    cancelExecution, clearExecResult, nohupCheckProcess, nohupStopProcess, nohupTailLog, nohupViewLog,
    releaseExecDisplay, restoreExecResult
} from "./execution.js"
import { maintenanceLocked, setMaintenanceLockedState } from "../security/account.js"
import { failureText, reportFailure, showToast } from "../shared/feedback.js"
import {
    copyTechnicalId, formatVariableUpdateTime, newAutomationId, shortcutText, updateAutomationLock,
    validBytes
} from "../automation/rules.js"
import { RULE_ICON_LIST, _EMOJI_TO_RI, getRuleIconRi, ruleIconLabel } from "../automation/editor.js"

// =========================================================================
//                         指令页面
// =========================================================================

// Saved commands are grouped by their stable host reference, never by a display label.
let sshCommands = Object.create(null);

async function loadSshCommands() {
    const pageCurrent = configurationRead('commands');
    try {
        const result = await api.call('ssh.commands.list', {}, 'GET');
        if (!pageCurrent()) return;
        if (result && result.data && result.data.commands) {
            if (typeof result.data.maintenance_locked==='boolean') setMaintenanceLockedState(result.data.maintenance_locked);
            recordConfigurationList('commands', result.data, result.data.commands);
            sshCommands = Object.create(null);
            for (const cmd of result.data.commands) {
                const group = cmd.orphan ? '__orphan__' : cmd.host_id;
                (sshCommands[group] ||= []).push({
                    ...cmd, originalHostId:cmd.host_id, runtimeInstance:cmd.runtime_instance || '',
                    enabled:cmd.enabled !== false,
                    expectPattern:cmd.expect_pattern ?? cmd.expectPattern,
                    failPattern:cmd.fail_pattern ?? cmd.failPattern,
                    extractPattern:cmd.extract_pattern ?? cmd.extractPattern,
                    varName:cmd.var_name ?? cmd.varName, timeout:cmd.timeout_sec ?? cmd.timeout ?? 30,
                    stopOnMatch:cmd.stop_on_match ?? cmd.stopOnMatch,
                    serviceMode:cmd.service_mode ?? cmd.serviceMode,
                    readyPattern:cmd.ready_pattern ?? cmd.readyPattern,
                    serviceFailPattern:cmd.service_fail_pattern ?? cmd.serviceFailPattern,
                    readyTimeout:cmd.ready_timeout_sec ?? cmd.readyTimeout,
                    readyInterval:cmd.ready_check_interval_ms ?? cmd.readyInterval
                });
            }
        } else throw new ApiOperationError(result, 'ssh.commands.list');
    } catch (e) {
        if (!pageCurrent()) return;
        sshCommands = Object.create(null);
        automationLists.delete('commands');
        reportFailure({error:e,endpoint:'ssh.commands.list',write:false});
    }
}

function renderQuickActionNotice(container, state, reason) {
    const loading = state === 'loading', unavailable = state === 'unavailable';
    const isRoot = api.isRoot();
    const title = unavailable ? configText('notLoaded') : t(loading ? 'quickActionNotice.quickLoadingTitle' : 'automationPage.noQuickActions');
    const body = unavailable ? describeFailure({op:'home.quicklist',token:reason,write:false}) :
        {message:loading?runtimeText('configLoading'):t(isRoot?'automationPage.quickActionsHint':'quickActionNotice.quickEmptyNeedRoot')};
    const detail = loading ? (isRoot ? t('quickActionNotice.loadingDetails') : t('quickActionNotice.quickLoadingNeedRoot')) :
        unavailable && !isRoot ? t('quickActionNotice.quickLoadingNeedRoot') : '';
    Tianshan.quickState({items:[],notice:{...body,title,hint:detail,root:isRoot}});
}

async function loadCommandsPage() {
    const pageCurrent = capturePageValidity();
    clearInterval(refreshInterval);
    stopServiceStatusRefresh();


    // Leave remote execution untouched when replacing the page.
    releaseExecDisplay();

    // 加载已保存的指令（从后端）
    await loadSshCommands();
    if (!pageCurrent()) return;

    const content = document.getElementById('page-content');
    Tianshan.automationState(true,false,false);
    Tianshan.commandList(null);
    Tianshan.commandDisplay(null);
    Tianshan.renderCommands({
        actions: {
            clearExecResult: event => { clearExecResult() },
            cancelExecution: event => { cancelExecution() },
            nohupViewLog: event => { nohupViewLog() },
            nohupTailLog: event => { nohupTailLog() },
            nohupCheckProcess: event => { nohupCheckProcess() },
            nohupStopProcess: event => { nohupStopProcess() },
            preventDefault: event => { event.preventDefault() },
            closeCommandModal: event => { closeCommandModal() },
            browseCmdIconImage: event => { browseCmdIconImage(event.currentTarget) },
            clearCmdIconImage: event => { clearCmdIconImage() },
            saveCommand: event => { saveCommand() }
        },
        data: {
            english:isEnglish(), icons:RULE_ICON_LIST.map(value=>({value,label:ruleIconLabel(value)}))
        }
    });


    if (typeof subscriptionManager!=='undefined' && subscriptionManager && router.navigation) {
        const manager=subscriptionManager;
        const sync=async()=>{
            await loadSshCommands();
            if (!pageCurrent()) return;
            updateAutomationLock();
            refreshCommandsList();
            renderServiceLamps();
        };
        manager.subscribe('security.lock',sync);
        router.navigation.onDispose(()=>manager.unsubscribe('security.lock',sync));
    }
    // 加载主机列表
    await loadHostSelector();
    if (!pageCurrent()) return;
    updateAutomationLock();
    restoreExecResult();


}

// 当前选中的主机
let selectedHostId = null;

function automationHostName(id, host = '') {
    const key = String(id).toLowerCase();
    const address = host || key.split('@')[1]?.split(':')[0];
    if (address === '10.10.99.98') return computerDisplayName('agx');
    if (address === '10.10.99.99') return computerDisplayName('lpmu');
    if (['jetson','agx','agx0'].includes(key)) return computerDisplayName('agx');
    if (['lpmu','lpmu0','n305'].includes(key)) return computerDisplayName('lpmu');
    return id;
}

async function loadHostSelector() {
    const pageCurrent = configurationRead('command-hosts');
    window._cmdHostsList = [];
    try {
        const result = await api.call('ssh.hosts.list', {}, 'GET');
        if (!pageCurrent()) return;
        if (result.code !== 0) {
            Tianshan.commandList({failure:describeFailure({op:'host.list',result,endpoint:'ssh.hosts.list',write:false})});
            return;
        }
        const hosts = result.data?.hosts || [];
        recordConfigurationList('hosts', result.data, hosts);

        window._cmdHostsList = hosts;
        const orphanCount = sshCommands['__orphan__']?.length || 0;
        if (!hosts.some(host => host.id === selectedHostId) && !(selectedHostId === '__orphan__' && orphanCount)) selectedHostId = hosts[0]?.id ?? (orphanCount ? '__orphan__' : null);
        updateAutomationLock();
        const groups=hosts.map(h=>({id:h.id,title:automationHostName(h.id,h.host),detail:`${h.username}@${h.host}:${h.port}`,online:h.online}));
        if(orphanCount)groups.push({id:'__orphan__',title:t('sshPage.orphanCommands'),detail:configText('chooseHostToRun')});
        for(const host of groups){
            const count=sshCommands[host.id]?.length||0;
            host.count=shortcutText(count===1?'commandCountOne':'commandCount',{count});
        }
        Tianshan.commandList({hosts:groups,failure:undefined});
        refreshCommandsList();
    }catch(error){
        if(pageCurrent())Tianshan.commandList({failure:describeFailure({op:'host.list',error,endpoint:'ssh.hosts.list',write:false})});
    }
}

function selectHost(hostId){
    selectedHostId=hostId;
    refreshCommandsList();
}

async function loadFileIcon(image, path, onFailure) {
    const token = api.token;
    try {
        const blob = await api.fileDownload(path);
        if (!image.isConnected || api.token !== token) return;
        const url = URL.createObjectURL(blob);
        const release = () => URL.revokeObjectURL(url);
        image.onload = () => {
            release();
            if (api.token !== token) image.removeAttribute('src');
        };
        image.onerror = () => { release(); if (image.isConnected && api.token === token) onFailure(); };
        image.src = url;
    } catch (error) {
        if (image.isConnected && api.token === token) onFailure();
    }
}

function updateFileIconPreview(id, path) {
    Tianshan.previewIcon(id,path);
}

function refreshCommandsList(){
    const commands=(sshCommands[selectedHostId]||[]).map(cmd=>{
        const tags=[];
        if(cmd.nohup)tags.push(shortcutText('backgroundCommand'));
        else if(cmd.expectPattern||cmd.failPattern||cmd.extractPattern)tags.push(shortcutText('matchCheck'));
        if(cmd.varName)tags.push(shortcutText('variablePrefix'));
        const raw=cmd.icon||'ri-rocket-line';
        const image=raw.startsWith('/sdcard/')?raw:undefined;
        const glyph=raw.startsWith('ri-')||Object.hasOwn(_EMOJI_TO_RI,raw)?getRuleIconRi(raw):undefined;
        const warning=cmd.orphan?(cmd.originalHostId?t('promptRepair.orphanHost',{id:cmd.originalHostId}):configText('chooseHostToRun')):undefined;
        return {id:cmd.id,name:cmd.name,command:String(cmd.command||''),desc:cmd.desc,enabled:cmd.enabled!==false,
            orphan:cmd.orphan,warning,nohup:cmd.nohup,serviceMode:cmd.serviceMode,varName:cmd.varName,
            image,glyph,emoji:raw,tags};
    });
    Tianshan.commandList({selected:selectedHostId,commands,locked:maintenanceLocked});
    if(commands.some(c=>c.nohup&&c.serviceMode)){
        Tianshan.commandLamps(maintenanceLocked,serviceLamp);
        void refreshServiceStates();
        startServiceStatusRefresh();
    }
}

function showAddCommandModal() {
    if (maintenanceLocked) return;
    if (!selectedHostId || !window._cmdHostsList?.length) {
        showToast((typeof t === 'function' ? t('ssh.selectHostFirst') : '请先选择一个主机'), 'warning');
        return;
    }

    document.getElementById('command-modal-title').textContent = (typeof t === 'function' ? t('ssh.newCommand') : '新建指令');

    document.getElementById('cmd-edit-id').value = newAutomationId('cmd');
    Tianshan.commandDisplay({id:undefined});
    setFieldText(document.getElementById('cmd-service-fail-pattern'), '');
    document.querySelectorAll('#command-modal details').forEach(d=>d.open=false);

    setFieldText(document.getElementById('cmd-name'), '');
    document.getElementById('cmd-command').value = '';
    setFieldText(document.getElementById('cmd-desc'), '');
    document.getElementById('cmd-icon').value = 'ri-rocket-line';
    document.getElementById('cmd-icon-type').value = 'emoji';
    document.getElementById('cmd-icon-path').value = '';

    // 重置图标选择 UI
    switchCmdIconType('emoji');
    updateCmdIconPreview(null);

    // 重置高级选项
    setFieldText(document.getElementById('cmd-expect-pattern'), '');
    setFieldText(document.getElementById('cmd-fail-pattern'), '');
    setFieldText(document.getElementById('cmd-extract-pattern'), '');
    setFieldText(document.getElementById('cmd-var-name'), '');
    document.getElementById('cmd-timeout').value = 30;
    setFieldText(document.getElementById('cmd-service-fail-pattern'), '');
    setFieldText(document.getElementById('cmd-ready-pattern'), '');
    document.getElementById('cmd-ready-timeout').value = 120;
    document.getElementById('cmd-ready-interval').value = 5000;

    // 折叠高级选项面板
    const advDetails = document.querySelector('#command-modal .advanced-options');
    if (advDetails) advDetails.open = false;

    // 重置图标选中状态
    selectCmdIcon('ri-rocket-line');

    Tianshan.setSheetOpen('command-modal',true);
    bindConfigurationEditor(document.getElementById('command-modal'), 'commands');
    fillCommandHost(selectedHostId);
    document.getElementById('cmd-name').focus({preventScroll:true});

    // 更新超时输入框状态
    updateTimeoutState();
    // 更新 nohup 状态
    updateNohupState();
}

function closeCommandModal() {
    Tianshan.setSheetOpen('command-modal',false);
}

/**
 * 显示指令变量
 * @param {string} varName - 变量名前缀（不含 cmd.）
 */
let variableSheetTicket=0;
async function viewVariables(name,command) {
    const ticket=++variableSheetTicket;
    const current=()=>ticket===variableSheetTicket;
    Tianshan.variableSheet(null);
    Tianshan.variableSheet({title:t('ui.variablesTitle',{name:command?name+'.*':name})});
    router.navigation?.onDispose(()=>{if(current())closeSourceVariablesModal()});
    const endpoint='automation.variables.list';
    const query=command?{prefix:name+'.'}:{source_id:name};
    try {
        const result=await api.call(endpoint,{...query,include_meta:true},'GET');
        if(!current())return;
        if(result.code!==0||!result.data?.variables){
            Tianshan.variableSheet({error:true,message:failureText({op:'variable.list',result,endpoint,write:false})});
            return;
        }
        const rows=result.data.variables.filter(v=>v.source_id===name||(command&&v.name.startsWith(name+'.')))
            .map(v=>({...v,updated:formatVariableUpdateTime(v)}));
        Tianshan.variableSheet(rows.length?{rows}:{message:t(command?'sshPage.noVariableData':'automationPage.sourceNoData')});
    }catch(error){
        if(current())Tianshan.variableSheet({error:true,message:failureText({op:'variable.list',error,endpoint,write:false})});
    }
}
function showCommandVariables(name){return viewVariables(name,true);}
function showSourceVariables(name){return viewVariables(name,false);}
function closeSourceVariablesModal(){
    ++variableSheetTicket;
    Tianshan.variableSheet(null);
}

/* 更新超时输入框的启用状态 */
function updateTimeoutState() {
    const expectPattern = document.getElementById('cmd-expect-pattern')?.value?.trim();
    const failPattern = document.getElementById('cmd-fail-pattern')?.value?.trim();
    const stopOnMatch = Tianshan.commandOptions().stopOnMatch;

    const timeoutGroup = document.getElementById('cmd-timeout-group');
    const timeoutInput = document.getElementById('cmd-timeout');
    const timeoutHint = document.getElementById('cmd-timeout-hint');

    /* 超时在以下情况有效：设定了成功/失败条件，或勾选了匹配后停止 */
    const isTimeoutEffective = !!(stopOnMatch || expectPattern || failPattern);

    if (timeoutGroup) {
        timeoutGroup.style.opacity = isTimeoutEffective ? '1' : '0.5';
    }
    if (timeoutInput) {
        timeoutInput.disabled = !isTimeoutEffective;
    }
    if (timeoutHint) {
        timeoutHint.textContent = t(isTimeoutEffective ? 'ssh.matchTimeoutHint' : 'ssh.timeoutConditionHint');
        timeoutHint.style.color = isTimeoutEffective ? '' : 'var(--ink-3)';
    }
}

/* 更新 nohup 选项的状态（显示/隐藏服务模式选项，禁用模式匹配选项） */
function updateNohupState() {
    const nohup = Tianshan.commandOptions().nohup;
    const patternOptions = document.getElementById('cmd-pattern-options');
    const serviceModeOptions = document.getElementById('cmd-service-mode-options');
    // 显示/隐藏服务模式选项（仅 nohup 启用时显示）
    if (serviceModeOptions) {
        serviceModeOptions.classList.toggle('hidden', !nohup);
    }

    // nohup 模式下隐藏模式匹配选项
    if (patternOptions) {
        patternOptions.classList.toggle('hidden', nohup);
    }

    document.getElementById('cmd-timeout-hint').hidden = nohup || !isEnglish();
    document.getElementById('cmd-timeout-group').hidden = nohup;
    updateServiceModeState();
}

/* 更新服务模式选项的状态（显示/隐藏配置字段） */
function updateServiceModeState() {
    const background = Tianshan.commandOptions().nohup;
    const serviceMode = background && Tianshan.commandOptions().serviceMode;
    const serviceModeFields = document.getElementById('cmd-service-mode-fields');
    const varNameInput = document.getElementById('cmd-var-name');

    if (serviceModeFields) {
        serviceModeFields.classList.toggle('hidden', !serviceMode);
    }

    Tianshan.commandDisplay({background});
    if(serviceMode)document.getElementById('cmd-var-name-hint').closest('details').open=true;

    // 如果启用服务模式，变量名字段变为必填并提示
    if (varNameInput) {
        if (serviceMode) {
            varNameInput.placeholder = typeof t === 'function' ? t('sshPage.varNameRequiredPlaceholder') : '必填，例如：vllm（用于状态变量）';
            varNameInput.style.borderColor = varNameInput.value ? '' : 'var(--warn-dot)';
        } else {
            varNameInput.placeholder = typeof t === 'function' ? t('ssh.cmdVarNamePlaceholder') : '例如：ping_test';
            varNameInput.style.borderColor = '';
        }
    }
}

/**
 * 切换图标类型（Emoji / 图片）
 */
function switchCmdIconType(type) {
    const iconTypeInput = document.getElementById('cmd-icon-type');
    iconTypeInput.value = type;

    // 更新分段控件状态
    Tianshan.iconTab({command:type});

    // 切换面板显示
    document.getElementById('icon-emoji-picker').classList.toggle('hidden', type !== 'emoji');
    document.getElementById('icon-image-picker').classList.toggle('hidden', type !== 'image');

    // 如果切换到图标且当前是图片，恢复默认
    if (type === 'emoji') {
        const currentIcon = document.getElementById('cmd-icon').value;
        if (currentIcon.startsWith('/sdcard/')) {
            document.getElementById('cmd-icon').value = 'ri-rocket-line';
            selectCmdIcon('ri-rocket-line');
        }
    }
}

/**
 * 浏览 SD 卡图像
 */
function browseCmdIconImage(opener) {
    return openFilePicker(opener, path => {
        document.getElementById('cmd-icon').value = path;
        document.getElementById('cmd-icon-path').value = path;
        updateCmdIconPreview(path);
    });
}

/**
 * 更新图标图片预览
 */
function updateCmdIconPreview(path) {
    updateFileIconPreview('cmd-icon-preview', path);
}

/**
 * 清除图标图片
 */
function clearCmdIconImage() {
    document.getElementById('cmd-icon-path').value = '';
    updateCmdIconPreview(null);
    selectCmdIcon('ri-rocket-line');
    switchCmdIconType('emoji');
}

function selectCmdIcon(icon) {
    document.getElementById('cmd-icon').value = icon;
    document.getElementById('cmd-icon-type').value = 'emoji';
    document.querySelectorAll('#command-modal .icon-btn').forEach(btn => {
        btn.classList.toggle('selected', btn.getAttribute('data-icon') === icon);
    });
}

async function saveCommand() {
    const modal = document.getElementById('command-modal');
    const {command: original, initial} = modal._configuration;
    const field = key => document.getElementById('cmd-' + key);
    const changed = key => !original || field(key).value !== initial['cmd-' + key];
    const {enabled,nohup,serviceMode,host,stopOnMatch}=Tianshan.commandOptions();
    const service=nohup&&serviceMode;
    const startingService = service && !(original?.nohup && original.serviceMode);
    if (enabled && !host) {fieldError(document.querySelector('#cmd-host-id button'), t('ui.alertSelectSshHost'));return;}

    // commands.update replaces the definition. Project only writable fields, including dormant ones.
    const data = {
        id: field('edit-id').value,
        host_id: !original || host!==modal._configuration.initialHost ? host : original.host_id,
        enabled, nohup,
        service_mode: nohup || original?.nohup ? service : original?.serviceMode,
        name: original?.name, command: original?.command, desc: original?.desc,
        icon: original?.icon ?? '', // Omitting an empty icon would install the API default.
        var_name: original?.varName, timeout_sec: original?.timeout,
        expect_pattern: original?.expectPattern, fail_pattern: original?.failPattern,
        extract_pattern: original?.extractPattern,
        stop_on_match: nohup ? original?.stopOnMatch : stopOnMatch,
        ready_pattern: original?.readyPattern, service_fail_pattern: original?.serviceFailPattern,
        ready_timeout_sec: original?.readyTimeout, ready_check_interval_ms: original?.readyInterval
    };
    const limits = {name:63,command:1023,desc:127,icon:63,'var-name':31};
    if (service) Object.assign(limits, {'ready-pattern':127,'service-fail-pattern':127});
    if (!nohup) Object.assign(limits, {'expect-pattern':127,'fail-pattern':127,'extract-pattern':127});
    for (const [key,max] of Object.entries(limits)) {
        if (!changed(key)) continue;
        const input = field(key);
        if (!validBytes(input,max)) return;
        data[key.replaceAll('-', '_')] = key.endsWith('-pattern') ? input.value : input.value.trim();
    }
    const times = service ? {'ready-timeout':'ready_timeout_sec','ready-interval':'ready_check_interval_ms'} :
        nohup ? {} : {timeout:'timeout_sec'};
    for (const [key,name] of Object.entries(times)) {
        const input = field(key);
        if (input.disabled || (!startingService && !changed(key))) continue;
        if (!input.value || !input.validity.valid) {fieldError(input,configText('intervalInvalid'));return;}
        data[name] = input.valueAsNumber;
    }
    if (!data.name && (enabled || changed('name'))) {
        fieldError('cmd-name', t('toast.fillCommandName'));
        return;
    }
    if (!data.command && (enabled || changed('command'))) {
        fieldError('cmd-command', t('toast.fillCommandText'));
        return;
    }

    /* nohup 模式下自动检测并剥离用户多余的 nohup 包装。
     * 后端会在 nohup=true 时自动添加 nohup/重定向/PID 追踪，
     * 如果用户的命令里已经包含这些，会导致双重包装，日志只能读到 PID。 */
    if (nohup && changed('command')) {
        let cleaned = data.command;
        // 去掉开头的 nohup（后端会自己加）
        cleaned = cleaned.replace(/^\s*nohup\s+/, '');
        // 去掉尾部的 > /tmp/... 2>&1 & echo $! > /tmp/... 等 nohup 尾巴
        cleaned = cleaned.replace(/\s*>\s*\/tmp\/ts_nohup_\S+\.log\s+2>&1\s*&\s*echo\s+\$!\s*>\s*\/tmp\/ts_nohup_\S+\.pid\s*$/, '');
        // 更宽泛：去掉尾部的 > 任意路径.log 2>&1 & echo $! > 任意路径.pid
        cleaned = cleaned.replace(/\s*>\s*\S+\.log\s+2>&1\s*&\s*echo\s+\$!\s*>\s*\S+\.pid\s*$/, '');
        if (cleaned !== data.command) {
            field('command').value = data.command = cleaned;
            showToast((typeof t === 'function' ? t('toast.nohupStripped') : '已自动去除命令中多余的 nohup 包装（后端会自动添加）'), 'info');
        }
    }

    if (!data.id || new TextEncoder().encode(data.id).length > 31) {
        showToast(t('toast.commandIdInvalid'),'error');
        return;
    }

    if (service && (startingService || changed('ready-pattern')) && !data.ready_pattern?.trim()) {
        fieldError('cmd-ready-pattern', t('toast.serviceModeRequiresPattern'));
        return;
    }
    if (service && (startingService || changed('var-name')) && !data.var_name) {
        fieldError('cmd-var-name', t('toast.serviceModeRequiresVar'));
        return;
    }

    const endpoint = original ? 'ssh.commands.update' : 'ssh.commands.add';
    const params = {name:data.name};
    try {
        const result = await configurationEditorSave(modal.id, endpoint, data);
        if (!result) return;
        if (result.code !== 0 || !result.data?.id) throw new ApiOperationError(result, endpoint);
        showToast(t('failure.ops.command.save.done', params), 'success');
        closeCommandModal();
    } catch (error) {
        reportFailure({op:'command.save', params, error, endpoint, write:true});
    }
}

function editCommand(idx) {
    if (maintenanceLocked) return;
    const cmd = sshCommands[selectedHostId]?.[idx];
    if (!cmd) return;

    document.getElementById('command-modal-title').textContent = typeof t === 'function' ? t('ssh.editCommand') : '编辑指令';

    document.getElementById('cmd-edit-id').value = cmd.id;
    Tianshan.commandDisplay({id:cmd.id,copy:copyTechnicalId});
    document.querySelectorAll('#command-modal details').forEach(d=>d.open=false);

    setFieldText(document.getElementById('cmd-name'), cmd.name ?? '');
    document.getElementById('cmd-command').value = cmd.command ?? '';
    setFieldText(document.getElementById('cmd-desc'), cmd.desc || '');

    // 处理图标：判断是 RemixIcon/Emoji 还是图片路径
    const icon = cmd.icon || 'ri-rocket-line';
    document.getElementById('cmd-icon').value = icon;

    if (icon.startsWith('/sdcard/')) {
        // 图片路径
        document.getElementById('cmd-icon-type').value = 'image';
        document.getElementById('cmd-icon-path').value = icon;
        switchCmdIconType('image');
        updateCmdIconPreview(icon);
    } else {
        // 图标（RemixIcon）或旧版 Emoji
        document.getElementById('cmd-icon-type').value = 'emoji';
        document.getElementById('cmd-icon-path').value = '';
        switchCmdIconType('emoji');
        updateCmdIconPreview(null);
    }

    // nohup 选项
    // 高级选项
    setFieldText(document.getElementById('cmd-expect-pattern'), cmd.expectPattern || '');
    setFieldText(document.getElementById('cmd-fail-pattern'), cmd.failPattern || '');
    setFieldText(document.getElementById('cmd-extract-pattern'), cmd.extractPattern || '');
    setFieldText(document.getElementById('cmd-var-name'), cmd.varName || '');
    document.getElementById('cmd-timeout').value = cmd.timeout;
    setFieldText(document.getElementById('cmd-ready-pattern'), cmd.readyPattern || '');
    setFieldText(document.getElementById('cmd-service-fail-pattern'), cmd.serviceFailPattern || '');
    const monitoring = cmd.nohup && cmd.serviceMode;
    document.getElementById('cmd-ready-timeout').value = cmd.readyTimeout ?? (monitoring ? 60 : 120);
    document.getElementById('cmd-ready-interval').value = cmd.readyInterval ?? (monitoring ? 3000 : 5000);

    // 如果有高级选项，展开面板
    const advDetails = document.querySelector('#command-modal .advanced-options');
    if (advDetails && (cmd.nohup || cmd.expectPattern || cmd.failPattern || cmd.extractPattern || cmd.varName || cmd.timeout !== 30 || cmd.stopOnMatch || cmd.serviceMode)) {
        advDetails.open = true;
    }

    // 更新图标选中状态
    const currentIconVal = cmd.icon || 'ri-rocket-line';
    document.querySelectorAll('#command-modal .icon-btn').forEach(btn => {
        btn.classList.toggle('selected', btn.getAttribute('data-icon') === currentIconVal);
    });

    Tianshan.setSheetOpen('command-modal',true);
    const modal = document.getElementById('command-modal');
    const context = bindConfigurationEditor(modal, 'commands');
    context.command = cmd;
    fillCommandHost(cmd.orphan ? '' : selectedHostId,cmd);
    context.initialHost=Tianshan.commandOptions().host;
    // Compare against what the controls actually displayed (e.g. normalized line endings).
    context.initial = Object.fromEntries([...modal.querySelectorAll('input[id],textarea[id],select[id]')]
        .map(input => [input.id, input.value]));

    // 更新超时输入框状态
    updateTimeoutState();
    // 更新 nohup 状态（显示/隐藏服务模式选项）
    updateNohupState();
}

async function deleteCommand(idx) {
    const command = sshCommands[selectedHostId]?.[idx];
    if (command) return deleteConfiguration('commands', command.id, command.name || command.id);
}

export {
    automationHostName, browseCmdIconImage, clearCmdIconImage, closeCommandModal,
    closeSourceVariablesModal, deleteCommand, editCommand, loadCommandsPage, loadFileIcon,
    loadHostSelector, loadSshCommands, refreshCommandsList, renderQuickActionNotice, saveCommand,
    selectCmdIcon, selectHost, selectedHostId, showAddCommandModal, showCommandVariables,
    showSourceVariables, sshCommands, switchCmdIconType, updateCmdIconPreview, updateFileIconPreview,
    updateNohupState, updateServiceModeState, updateTimeoutState, variableSheetTicket, viewVariables
}
