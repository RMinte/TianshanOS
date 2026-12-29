import { setFieldText } from "../../fieldText"
import {
    bindConfigurationEditor, commitAutomationToggle, configText, configurationEditorRead,
    configurationEditorSave, configurationVersion, deleteConfiguration
} from "../config/store.js"
import { animateSheetHeight } from "../shared/controls.js"
import { fieldError } from "../network/settings.js"
import { automationHostName } from "../commands/catalog.js"
import { maintenanceLocked } from "../security/account.js"
import { validRestAuth } from "../security/trust.js"
import { failureText, reportFailure, shortUrl, showToast } from "../shared/feedback.js"
import { newAutomationId, shortcutText, sourceNames, validBytes } from "./rules.js"
import { closeModal } from "../session/automation.js"

/**
 * 显示添加数据源模态框
 */
function sourceTypeLabel(type) {
    const labels = { http: 'HTTP', rest: 'REST API', websocket: 'WebSocket', socketio: 'Socket.IO', variable: t('automation.variableTab') };
    return labels[type] || type || t('common.unknown');
}

function readSourceMappings(parent) {
    const mappings = [];
    for (const line of parent.querySelectorAll('.sc-mapping')) {
        const [path, variable] = line.querySelectorAll('input');
        for (const input of [path, variable]) {
            if (!input.value.trim()) {fieldError(input,configText('requiredField'));return null;}
            if (!validBytes(input,input === path ? 95 : 63)) return null;
        }
        mappings.push({path:path.value.trim(),var:variable.value.trim(),transform:line.dataset.transform || ''});
    }
    return mappings;
}

function showAddSourceModal() {
    if (maintenanceLocked) return;
    Tianshan.sourceEditor({id:newAutomationId('src')});
    const modal=document.getElementById('add-source-modal');
    const restPanel = modal.querySelector('#rest-test-result');
    const invalidate = () => {if (restPanel.style.display !== 'none') resetRestTest(modal);};
    for (const field of modal.querySelectorAll('#source-rest-url, #source-rest-method, #source-rest-auth'))
        field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', invalidate);
    bindConfigurationEditor(modal, 'sources');
}



function sourceTestRequest(modal, type) {
    const requests = modal._sourceTestRequests ||= {};
    const sequence = requests[type] = (requests[type] || 0) + 1;
    return () => modal.isConnected && modal.dataset.configurationClosed !== 'true' &&
        document.getElementById('add-source-modal') === modal && requests[type] === sequence;
}

function resetRestTest(modal) {
    Tianshan.sourceSample('rest');
    return sourceTestRequest(modal,'rest');
}

function sampleFields(kind,payload) {
    try {
        const data=typeof payload==='string'?JSON.parse(payload):payload;
        const items=[];
        flattenJson(data,'',items);
        return {items,raw:JSON.stringify(data,null,2),hint:items.length?'':t('ui.noSelectableFields')};
    } catch {
        return {raw:String(payload),hint:t({rest:'dataSource.responseNotJson',ws:'dataSource.messageNotJson',sio:'automationPage.eventDataNotJson'}[kind])};
    }
}
async function requestSourceSample(modal,kind,endpoint,params,url,status,current) {
    Tianshan.sourceSample(kind,{busy:t(kind==='rest'?'ui.testing':'network.connecting'),tone:'warn',message:status});
    const spec={op:{rest:'source.testRest',ws:'source.testWs',sio:'source.testSio'}[kind],params:{url:shortUrl(url)},endpoint,write:false};
    try {
        const result=await api.call(endpoint,params,'POST');
        if(!current())return;
        const data=result.data;
        if(result.code!==0||!data){
            const failure=describeFailure({...spec,result});
            const expanded=kind==='sio'&&!!data?.error;
            Tianshan.sourceSample(kind,{tone:'bad',...failure,expanded,raw:expanded?failure.message:'',
                hint:kind==='sio'?t('automationPage.hintAutoDiscoverEvent'):''});
            return;
        }
        const message=kind==='ws'?t('automationPage.testConnected'):t('ssh.connectionSuccess')+
            (kind==='rest'?' ('+(data.status||200)+')':'');
        const payload=kind==='rest'?data.body:kind==='ws'?data.message:data.data;
        const event=kind==='sio'?data.event:undefined;
        if(event){
            const input=modal.querySelector('#source-sio-event');
            if(!input.value)setSourceInput(input,event);
        }
        Tianshan.sourceSample(kind,{tone:'ok',message,event,sid:kind==='sio'?data.sid:undefined,...sampleFields(kind,payload)});
    }catch(error){
        if(current())Tianshan.sourceSample(kind,{tone:'bad',...describeFailure({...spec,error})});
    }
}
async function testRestConnection(){
    const modal=document.getElementById('add-source-modal');
    const current=resetRestTest(modal);
    const url=modal.querySelector('#source-rest-url').value.trim();
    if(!url){fieldError('source-rest-url',t('ui.alertEnterApiAddress'));return;}
    const method=modal.querySelector('#source-rest-method').value;
    const input=modal.querySelector('#source-rest-auth'),auth=input.value.trim();
    if(!validRestAuth(input,auth))return;
    return requestSourceSample(modal,'rest','automation.proxy.fetch',{url,method,headers:auth?{Authorization:auth}:{}},url,t('automationPage.testRequesting'),current);
}
async function testWsConnection(){
    const modal=document.getElementById('add-source-modal');
    const uri=modal.querySelector('#source-ws-uri').value.trim();
    if(!uri){fieldError('source-ws-uri',t('ui.alertEnterWsAddress'));return;}
    return requestSourceSample(modal,'ws','automation.proxy.websocket_test',{uri,timeout_ms:5000},uri,t('toast.connecting'),sourceTestRequest(modal,'ws'));
}
async function testSioConnection(){
    const modal=document.getElementById('add-source-modal');
    const url=modal.querySelector('#source-sio-url').value.trim();
    const event=modal.querySelector('#source-sio-event').value.trim();
    const timeout=modal.querySelector('#source-sio-timeout');
    if(!timeout.value||!timeout.validity.valid){fieldError(timeout,configText('intervalInvalid'));return;}
    if(!url){fieldError('source-sio-url',t('ui.alertEnterSioAddress'));return;}
    const params={url,timeout_ms:timeout.valueAsNumber};
    if(event)params.event=event;
    const status=event?t('promptRepair.waitEvent',{event}):t('sshPage.connectingAutoDiscover');
    return requestSourceSample(modal,'sio','automation.proxy.socketio_test',params,url,status,sourceTestRequest(modal,'sio'));
}
function toggleSioJsonPreview(){Tianshan.expandSample('sio');}
function toggleJsonPreview(){Tianshan.expandSample('rest');}
function toggleWsJsonPreview(){Tianshan.expandSample('ws');}

function flattenJson(obj, prefix, result, maxDepth = 5) {
    if (maxDepth <= 0) return;

    if (obj === null || obj === undefined) {
        result.push({ path: prefix || '(root)', type: 'null', preview: 'null' });
        return;
    }

    const type = typeof obj;

    if (Array.isArray(obj)) {
        if (obj.length === 0) {
            result.push({ path: prefix || '(root)', type: 'array', preview: '[]' });
        } else {
            // 显示数组本身
            result.push({
                path: prefix || '(root)',
                type: `array[${obj.length}]`,
                preview: `[${obj.length} items]`
            });
            // 展开第一个元素作为示例
            if (typeof obj[0] === 'object' && obj[0] !== null) {
                flattenJson(obj[0], prefix ? `${prefix}[0]` : '[0]', result, maxDepth - 1);
            }
        }
    } else if (type === 'object') {
        const keys = Object.keys(obj);
        if (keys.length === 0) {
            result.push({ path: prefix || '(root)', type: 'object', preview: '{}' });
        } else {
            for (const key of keys) {
                const newPath = prefix ? `${prefix}.${key}` : key;
                const value = obj[key];
                const valueType = typeof value;

                if (value === null) {
                    result.push({ path: newPath, type: 'null', preview: 'null' });
                } else if (Array.isArray(value)) {
                    flattenJson(value, newPath, result, maxDepth - 1);
                } else if (valueType === 'object') {
                    flattenJson(value, newPath, result, maxDepth - 1);
                } else {
                    // 叶子节点
                    let preview = String(value);
                    if (preview.length > 30) preview = preview.substring(0, 27) + '...';
                    result.push({ path: newPath, type: valueType, preview });
                }
            }
        }
    } else {
        // 基本类型
        let preview = String(obj);
        if (preview.length > 30) preview = preview.substring(0, 27) + '...';
        result.push({ path: prefix || '(root)', type, preview });
    }
}

/**
 * 选择变量路径
 */
function setSourceInput(input,value){
    setFieldText(input, value, {bubbles:true});
}
function selectVarPath(inputId,path){
    const input=document.getElementById(inputId);
    if(input){setSourceInput(input,path);input.focus();}
}

function switchSourceType(type) {
    const sheet=document.querySelector('#add-source-modal > .sheet');
    animateSheetHeight(sheet,()=>Tianshan.sourceProtocol(type),{resetScroll:true});
    if(type==='variable')loadSshHostsForSource();
}

// updateBuiltinFields 函数已移除 - 内置数据源由系统自动注册，无需手动配置

/**
 * 加载 SSH 主机列表（用于数据源配置）
 */
function sourceOptions(label,choices=[]){return [{value:'',label},...choices];}
async function loadSshHostsForSource(){
    const modal=document.getElementById('add-source-modal');
    if(!modal)return;
    const accept=configurationEditorRead(modal.id),current=sourceTestRequest(modal,'hosts');
    sourceTestRequest(modal,'commands');
    modal._sourceCommands=[];
    Tianshan.sourceDirectory({hostError:undefined,commandError:undefined,hosts:sourceOptions('-- '+t('common.loading')+' --'),commands:sourceOptions(t('automation.selectHostFirst')),preview:undefined,message:undefined});
    const endpoint='ssh.hosts.list';
    try{
        const result=await api.call(endpoint,null,'GET');
        if(!current())return;
        // A rejected read has no configuration snapshot. Report the error
        // without treating its missing version as a new list.
        const hosts=result.data?.hosts;
        if(result.code!==0||!Array.isArray(hosts)){
            Tianshan.sourceDirectory({hosts:sourceOptions(t('automationPage.selectHostPrompt')),hostError:failureText({op:'host.list',result,endpoint,write:false})});
            return;
        }
        if(!await accept(result.data)||!current())return;
        Tianshan.sourceDirectory({hosts:sourceOptions(t(hosts.length?'automationPage.selectHostPrompt':'promptRepair.noHosts'),
            hosts.map(h=>({value:h.id,label:`${automationHostName(h.id,h.host)} (${h.username}@${h.host}:${h.port||22})` })))});
    }catch(error){
        if(current())Tianshan.sourceDirectory({hosts:sourceOptions(t('automationPage.selectHostPrompt')),hostError:failureText({op:'host.list',error,endpoint,write:false})});
    }
}
async function onSshHostChangeForSource(){
    const modal=document.getElementById('add-source-modal');
    const hostId=modal.querySelector('#source-ssh-host').value;
    const current=sourceTestRequest(modal,'commands'),accept=configurationEditorRead(modal.id);
    modal._sourceCommands=[];
    Tianshan.sourceDirectory({commandError:undefined,commands:sourceOptions(t(hostId?'common.loading':'automation.selectHostFirst')),preview:undefined,message:undefined});
    if(!hostId)return;
    try{
        const result=requireApiSuccess(await api.call('ssh.commands.list',{host_id:hostId},'GET'),'ssh.commands.list');
        if(!current()||!await accept(result.data)||!current()||modal.querySelector('#source-ssh-host').value!==hostId)return;
        const commands=modal._sourceCommands=(result.data.commands||[]).filter(cmd=>(cmd.var_name||cmd.varName)?.trim()&&cmd.enabled!==false&&!cmd.orphan);
        Tianshan.sourceDirectory({commands:sourceOptions(commands.length?t('promptRepair.chooseCommand'):shortcutText('needPrefix'),
            commands.map((c,index)=>({value:String(index),label:c.name||c.id})))});
    }catch(error){if(current())Tianshan.sourceDirectory({commands:sourceOptions(t('promptRepair.chooseCommand')),commandError:failureText({error,write:false})});}
}
function onSshCmdChange(){
    const modal=document.getElementById('add-source-modal');
    const idx=modal.querySelector('#source-ssh-cmd').value;
    const cmd=modal._sourceCommands?.[idx];
    if(!cmd){
        Tianshan.sourceDirectory({preview:undefined,message:t(idx===''?'ui.selectCmdFirst':'ui.cmdNotExist')});
        return;
    }
    const name=cmd.var_name||cmd.varName;
    Tianshan.sourceDirectory({preview:{name,command:cmd.command,desc:cmd.desc||t('ui.noDescription'),timeout:cmd.timeout||30}});
    const label=modal.querySelector('#source-label');
    if(!label.value)setSourceInput(label,cmd.name||name);
}

async function submitAddSource() {
    const id = document.getElementById('source-id').value.trim();
    const label = document.getElementById('source-label').value.trim();
    const type = document.getElementById('source-type').value;
    const enabled = document.querySelector('#source-enabled [role=switch]').getAttribute('aria-checked')==='true';

    if (!label) {fieldError('source-label',configText('requiredField'));return;}
    if (!validBytes(document.getElementById('source-label'),47)) return;
    for (const input of document.querySelectorAll('#source-'+type+'-config input[type=number]')) {
        if (!input.value || !input.validity.valid || (input.id==='source-ws-reconnect' && Number(input.value)>65535)) {
            fieldError(input,configText('intervalInvalid'));return;
        }
    }
    if (!id) {
        fieldError('source-id', t('ui.alertEnterSourceId'));
        return;
    }

    const params = { id, label, type, poll_interval_ms: 0, enabled };

    // 根据类型添加额外参数
    if (type === 'websocket') {
        params.uri = document.getElementById('source-ws-uri').value.trim();
        params.json_path = document.getElementById('source-ws-path').value.trim();
        params.reconnect_ms = document.getElementById('source-ws-reconnect').valueAsNumber;

        if (!params.uri) {
            fieldError('source-ws-uri', t('ui.alertEnterWsUri'));
            return;
        }
    } else if (type === 'rest') {
        params.poll_interval_ms = document.getElementById('source-interval').valueAsNumber;
        params.url = document.getElementById('source-rest-url').value.trim();
        params.method = document.getElementById('source-rest-method').value;
        params.json_path = document.getElementById('source-rest-path').value.trim();
        params.auth_header = document.getElementById('source-rest-auth').value.trim();

        if (!params.url) {
            fieldError('source-rest-url', t('ui.alertEnterRestUrl'));
            return;
        }
    } else if (type === 'socketio') {
        // Socket.IO 数据源配置
        params.url = document.getElementById('source-sio-url').value.trim();
        params.event = document.getElementById('source-sio-event').value.trim();
        params.json_path = document.getElementById('source-sio-path').value.trim();
        // The timeout belongs to the connection test, not the stored Socket.IO source.

        // 自动发现开关
        const autoDiscoverEl = document.getElementById('source-sio-auto-discover');
        params.auto_discover = autoDiscoverEl ? autoDiscoverEl.querySelector('[role=switch]').getAttribute('aria-checked')==='true' : true;

        if (!params.url) {
            fieldError('source-sio-url', t('ui.alertEnterSioAddress'));
            return;
        }
        if (!params.event) {
            fieldError('source-sio-event', t('ui.alertEnterSioEvent'));
            return;
        }
    } else if (type === 'variable') {
        // 指令变量数据源配置 - 选择已创建的指令
        const hostId = document.getElementById('source-ssh-host').value;
        const cmdIdx = document.getElementById('source-ssh-cmd').value;

        if (!hostId) {
            fieldError('source-ssh-host', t('ui.alertSelectSshHost'));
            return;
        }
        if (cmdIdx === '') {
            fieldError('source-ssh-cmd', t('ui.alertSelectSshCmd'));
            return;
        }

        // 获取选中的命令配置
        const cmd = document.getElementById('add-source-modal')._sourceCommands?.[parseInt(cmdIdx)];
        if (!cmd) {
            fieldError('source-ssh-cmd', t('ui.alertCmdNotExist'));
            return;
        }

        params.ssh_host_id = hostId;
        params.var_prefix = (cmd.var_name || cmd.varName) + '.';
        params.var_watch_all = true;
        params.poll_interval_ms = document.getElementById('source-var-interval').valueAsNumber * 1000;
    }

    if (type !== 'variable') {
        const area = document.getElementById('source-'+type+'-config');
        for (const field of area.querySelectorAll('input:not([type=number]):not([type=hidden])')) {
            const max = field.id.endsWith('-event') ? 63 : field.id.endsWith('-path') ? 62-id.length : 95;
            const valid = field.id.endsWith('-auth') ? validRestAuth(field, params.auth_header) : validBytes(field,max);
            if (!valid) return;
        }
        const mappings = readSourceMappings(area);
        if (!mappings) return;
        if (mappings.length) params.mappings = mappings;
        if (params.json_path && mappings.length===4 && !mappings.some(m=>m.path===params.json_path)) {
            fieldError(area.querySelector('[id$="-path"]'),shortcutText('mapLimit'));return;
        }
    }
    const messageParams = { name: label };
    try {
        const result = await configurationEditorSave('add-source-modal', 'automation.sources.add', params);
        if (!result) return;
        if (result.code === 0) {
            showToast(t('failure.ops.source.add.done', messageParams), 'success');
            closeModal('add-source-modal');
        } else {
            reportFailure({ op: 'source.add', params: messageParams, result, endpoint: 'automation.sources.add' });
        }
    } catch (error) {
        reportFailure({ op: 'source.add', params: messageParams, error, endpoint: 'automation.sources.add', write: true });
    }
}

/**
 * 切换数据源启用状态
 */
async function toggleSource(id, enable) {
    const op = enable ? 'source.enable' : 'source.disable';
    const endpoint = enable ? 'automation.sources.enable' : 'automation.sources.disable';
    const params = { name: sourceNames.get(id) || id };
    return commitAutomationToggle(endpoint, () => api.call(endpoint,{id,active_version:configurationVersion('sources')}), op, params);
}

/**
 * 删除数据源
 */
async function deleteSource(id) {
    return deleteConfiguration('sources', id, sourceNames.get(id) || id);
}

export {
    deleteSource, toggleSource, flattenJson, loadSshHostsForSource, onSshCmdChange, onSshHostChangeForSource, readSourceMappings,
    requestSourceSample, resetRestTest, sampleFields, selectVarPath, setSourceInput, showAddSourceModal,
    sourceOptions, sourceTestRequest, sourceTypeLabel, submitAddSource, switchSourceType,
    testRestConnection, testSioConnection, testWsConnection, toggleJsonPreview, toggleSioJsonPreview,
    toggleWsJsonPreview
}
