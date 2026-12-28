import { setFieldText } from "../../fieldText"
import {
    bindConfigurationEditor, capturePageValidity, configText, configurationEditorRead,
    configurationEditorSave, configurationRead, configurationResult, configurationVersion,
    deleteConfiguration, recordConfigurationList, refreshConfigurationViews
} from "../config/store.js"
import { hsvToHex, hexToHs } from "../led/editor.js"
import { filterConfig, paramLabels, getParamLabel } from "../led/matrix.js"
import { clearFieldErrors, fieldError, readNumericInput } from "../network/settings.js"
import { formatFileSize } from "../files/preview.js"
import { reportFailure, showFailureToast, showToast } from "../shared/feedback.js"
import { actionNames, sourceNames } from "./rules.js"
import { closeModal } from "../session/automation.js"

/**
 * 刷新动作模板列表
 */
async function refreshActions() {
    const pageCurrent = configurationRead('actions');
    Tianshan.actionListFailure(null);

    try {
        const result = await api.call('automation.actions.list', {}, 'GET');
        if (!pageCurrent()) return;
        if (result.code !== 0) {
            Tianshan.actionListFailure(describeFailure({op:'action.list', result,endpoint:'automation.actions.list'}));
            return;
        }
        const actions = result.data?.templates || [];
        recordConfigurationList('actions', result.data, actions);
        actionNames.clear();
        for (const a of actions) actionNames.set(a.id, a.name || a.id);
    } catch (error) {
        if (!pageCurrent()) return;
            Tianshan.actionListFailure(describeFailure({op:'action.list', error,endpoint:'automation.actions.list'}));
    }
}

/**
 * 获取动作类型标签
 */
/**
 * 显示添加动作模板对话框
 */
function showAddActionModal(activeVersion,template){
    Tianshan.startAction(template,templateActions);
    bindConfigurationEditor(document.getElementById('action-modal'),'actions',activeVersion);
}
function updateActionTypeFields(){
    const type=document.querySelector('input[name="action-type"]:checked')?.value||'cli';
    Tianshan.actionFields({type,device:'',mode:'',filter:'',preview:undefined,commands:[],devices:[],fonts:undefined});
    if(type==='ssh_cmd_ref')return loadSshCommandsForAction();
    if(type==='led')return loadLedDevicesForAction();
}

async function submitAction(originalId = null) {
    clearFieldErrors();
    const id = document.getElementById('action-id').value.trim();
    const name = document.getElementById('action-name').value.trim();
    const checked = document.querySelector('input[name="action-type"]:checked');
    const type = checked ? checked.value : '';
    const description = document.getElementById('action-description').value.trim();
    const delay = parseInt(document.getElementById('action-delay').value) || 0;
    const async = document.getElementById('action-async')?.checked || false;

    if (!id) {
        fieldError('action-id', t('toast.fillActionId'));
        return;
    }
    if (!type) {
        showToast(t('automation.pleaseSelectActionType'), 'warning');
        return;
    }

    if (originalId && id !== originalId) {
        fieldError('action-id', t('inputRepair.immutableId'));
        return;
    }
    const data = { id, name: name || id, type, description, delay_ms: delay, async,
        enabled: document.getElementById('action-enabled').checked };

    // 根据类型收集特定字段
    try { switch (type) {
        case 'cli':
            const cliCmd = document.getElementById('action-cli-command')?.value?.trim();
            if (!cliCmd) {
                fieldError('action-cli-command', t('toast.fillCommand'));
                return;
            }
            data.cli = {
                command: cliCmd,
                var_name: document.getElementById('action-cli-var')?.value?.trim() || '',
                timeout_ms: parseInt(document.getElementById('action-cli-timeout')?.value) || 5000
            };
            break;
        case 'ssh_cmd_ref':
            const cmdId = document.getElementById('action-ssh-cmd-id')?.value;
            if (!cmdId) {
                fieldError('action-ssh-cmd-id', t('toast.selectSshCommand'));
                return;
            }
            data.ssh_ref = { cmd_id: cmdId };
            break;
        case 'led':
            const ledDevice = document.getElementById('action-led-device')?.value;
            if (!ledDevice) {
                fieldError('action-led-device', t('toast.selectLedDevice'));
                return;
            }
            const isMatrix = ledDevice === 'matrix';
            const ledTypeSelect = isMatrix
                ? document.getElementById('action-led-matrix-type')
                : document.getElementById('action-led-type');
            const ledCtrlType = ledTypeSelect?.value || 'fill';

            data.led = {
                device: ledDevice,
                ctrl_type: ledCtrlType
            };

            // 根据控制类型收集参数
            switch (ledCtrlType) {
                case 'fill':
                    data.led.color = document.getElementById('action-led-color')?.value || '#FF0000';
                    data.led.brightness = readNumericInput('action-led-brightness', true);
                    data.led.index = readNumericInput('action-led-index', true);
                    break;
                case 'effect':
                    data.led.effect = document.getElementById('action-led-effect')?.value;
                    data.led.speed = readNumericInput('action-led-speed', true);
                    data.led.color = document.getElementById('action-led-color')?.value || '#FF0000';
                    if (!data.led.effect) {
                        fieldError('action-led-effect', t('toast.selectAnimation'));
                        return;
                    }
                    break;
                case 'brightness':
                    data.led.brightness = readNumericInput('action-led-brightness', true);
                    break;
                case 'off':
                    // 无需额外参数
                    break;
                case 'text':
                    data.led.text = document.getElementById('action-led-text')?.value?.trim();
                    if (!data.led.text) {
                        fieldError('action-led-text', t('toast.enterText'));
                        return;
                    }
                    data.led.font = document.getElementById('action-led-font')?.value || '';
                    data.led.color = document.getElementById('action-led-color')?.value || '#00FF00';
                    data.led.align = document.getElementById('action-led-align')?.value || 'center';
                    data.led.scroll = document.getElementById('action-led-scroll')?.value || 'none';
                    data.led.speed = readNumericInput('action-led-speed', true);
                    data.led.loop = document.getElementById('action-led-loop')?.checked || false;
                    data.led.x = readNumericInput('action-led-x', true);
                    data.led.y = readNumericInput('action-led-y', true);
                    data.led.auto_pos = document.getElementById('action-led-auto-pos')?.checked || false;
                    break;
                case 'image':
                    data.led.image_path = document.getElementById('action-led-image-path')?.value?.trim();
                    if (!data.led.image_path) {
                        fieldError('action-led-image-path', t('toast.enterImagePath'));
                        return;
                    }
                    data.led.center = document.getElementById('action-led-center')?.checked || false;
                    break;
                case 'qrcode':
                    data.led.qr_text = document.getElementById('action-led-qr-text')?.value?.trim();
                    if (!data.led.qr_text) {
                        fieldError('action-led-qr-text', t('toast.enterQrContent'));
                        return;
                    }
                    data.led.qr_ecc = document.getElementById('action-led-qr-ecc')?.value || 'M';
                    data.led.color = document.getElementById('action-led-qr-fg')?.value || '#FFFFFF';
                    data.led.qr_color_set = true;
                    data.led.image_path = document.getElementById('action-led-qr-bg')?.value || '';
                    break;
                case 'filter':
                    data.led.filter = document.getElementById('action-led-filter')?.value;
                    if (!data.led.filter) {
                        fieldError('action-led-filter', t('toast.selectFilter'));
                        return;
                    }
                    // 根据滤镜类型收集对应参数
                    const fConfig = filterConfig[data.led.filter];
                    const {template,edits}=Tianshan.actionDraft();
                    const sameFilter=originalId && template?.led?.ctrl_type==='filter' && template.led.filter===data.led.filter;
                    if (fConfig && fConfig.params) {
                        const params = sameFilter ? { ...template.led.filter_params } : {};
                        const changed = edits.get(data.led.filter);
                        fConfig.params.forEach(param => {
                            const el = document.getElementById(`action-filter-${param}`);
                            if (el && (!sameFilter || changed?.has(param))) {
                                params[param] = readNumericInput(`action-filter-${param}`, true);
                            }
                        });
                        if (!sameFilter || template.led.filter_params !== undefined || Object.keys(params).length) {
                            data.led.filter_params = params;
                        }
                    }
                    break;
            }
            break;
        case 'log':
            const logMsg = document.getElementById('action-log-message')?.value?.trim();
            if (!logMsg) {
                fieldError('action-log-message', t('toast.fillLogMessage'));
                return;
            }
            data.log = {
                level: parseInt(document.getElementById('action-log-level').value),
                message: logMsg
            };
            break;
        case 'set_var':
            const varName = document.getElementById('action-var-name')?.value?.trim();
            const varValue = document.getElementById('action-var-value')?.value?.trim();
            if (!varName || !varValue) {
                // point at the one that is empty
                if (!varName) fieldError('action-var-name', t('toast.fillVarName'));
                else fieldError('action-var-value', t('toast.fillVarValue'));
                return;
            }
            data.set_var = {
                variable: varName,
                value: varValue
            };
            break;
        case 'webhook':
            const webhookUrl = document.getElementById('action-webhook-url')?.value?.trim();
            if (!webhookUrl) {
                fieldError('action-webhook-url', t('toast.fillWebhookUrl'));
                return;
            }
            data.webhook = {
                url: webhookUrl,
                method: document.getElementById('action-webhook-method').value,
                body_template: document.getElementById('action-webhook-body')?.value || ''
            };
            break;
    }

    } catch (_) { return; }

    const endpoint = originalId ? 'automation.actions.update' : 'automation.actions.add';
    const params = { name: data.name };
    try {
        const result = await configurationEditorSave('action-modal', endpoint, data);
        if (!result) return;
        if (result.code === 0) {
            showToast(t('failure.ops.action.save.done', params), 'success');
            closeModal('action-modal');

        } else {
            reportFailure({ op: 'action.save', params, result, endpoint });
        }
    } catch (error) {
        reportFailure({ op: 'action.save', params, error, endpoint, write: true });
    }
}

/**
 * CLI 命令快捷填充
 */
function setCliPreset(cmd) {
    const input = document.getElementById('action-cli-command');
    if (input) {
        setFieldText(input, cmd);
        input.focus();
    }
}

/**
 * 加载 SSH 指令列表 (用于动作模板) - 保留用于兼容
 */
async function loadSshCommandsForAction() {
    const accept = configurationEditorRead('action-modal');
    try {
        const select = document.getElementById('action-ssh-cmd-id');
        if (!select) return;

        const result = await api.call('ssh.commands.list', {}, 'GET');
        if (!await accept(result.data)) return;
        if(select.isConnected)Tianshan.actionFields({commands:result.code===0?result.data?.commands||[]:[]});
    } catch (e) {
        console.error('加载 SSH 指令列表失败:', e);
    }
}

/**
 * 更新 SSH 指令预览
 */
async function updateSshCmdRefPreview() {
    const accept = configurationEditorRead('action-modal');
    const select = document.getElementById('action-ssh-cmd-id');
    if(!select)return;
    const id=select.value;
    Tianshan.actionFields({preview:undefined});
    if(!id)return;
    try{
        const result=await api.call('ssh.commands.get',{id},'GET');
        if(select.isConnected&&select.value===id&&await accept(result.data)&&select.isConnected&&select.value===id)
            Tianshan.actionFields({preview:result.code===0?result.data:undefined});
    }catch(e){console.error('获取 SSH 指令详情失败:',e);}
}

async function loadLedDevicesForAction(){
    const select=document.getElementById('action-led-device');
    if(!select)return;
    try{
        const result=await api.ledList();
        if(select.isConnected)Tianshan.actionFields({devices:result.data?.devices||[]});
    }catch(e){console.error('加载 LED 设备列表失败:',e);}
}
function updateActionLedOptions(){
    const device=document.getElementById('action-led-device')?.value||'';
    Tianshan.actionFields({device,mode:''});
    if(device)updateActionLedTypeFields();
}
function updateActionLedTypeFields(){
    const device=document.getElementById('action-led-device')?.value||'';
    const mode=document.getElementById(device==='matrix'?'action-led-matrix-type':'action-led-type')?.value;
    Tianshan.actionFields({mode,device,fonts:undefined,filter:''});
    if(mode==='filter')updateActionFilterParams();
    if(mode==='text')loadActionLedFonts();
}
async function loadActionLedFonts(){
    const select=document.getElementById('action-led-font');
    if(!select)return;
    try{
        const result=await api.storageList('/sdcard/fonts');
        if(!select.isConnected)return;
        const fonts=(result.data?.entries||[]).filter(f=>!['dir','directory'].includes(f.type)&&/\.(fnt|bdf|pcf)$/i.test(f.name))
            .map(f=>({label:f.name,value:f.name.slice(0,f.name.lastIndexOf('.'))}));
        const selected=select.value;
        if(selected&&!fonts.some(f=>f.value===selected))fonts.push({label:configText('fontUnavailable',{name:selected}),value:selected});
        Tianshan.actionFields({fonts});
    }catch(e){console.error('加载字体列表失败:',e);}
}

async function showImageSelectModal(title, onSelect) {
    const owner={title,onSelect,close:()=>closeModal('image-select-modal')};
    Tianshan.actionImages({owner,files:undefined,failure:undefined});
    router.navigation?.onDispose(()=>{if(Tianshan.imageOwner()===owner)Tianshan.actionImages(null)});
    // 加载图像列表
    try {
        const result = await api.storageList('/sdcard/images');
        if (result.code !== 0) throw new ApiOperationError(result, 'storage.list');   // not an empty folder: the folder could not be read
        const files = result.data?.entries || [];
        const imageExts = ['.png', '.jpg', '.jpeg', '.bmp', '.gif'];
        const images = files.filter(f => {
            if (f.type === 'dir' || f.type === 'directory') return false;
            const ext = f.name.toLowerCase().substring(f.name.lastIndexOf('.'));
            return imageExts.includes(ext);
        });

        if(Tianshan.imageOwner()!==owner)return;
        images.sort((a,b)=>a.name.localeCompare(b.name));
        Tianshan.actionImages({files:images.map(img=>({name:img.name,size:formatFileSize(img.size)}))});
    }catch(error){
        if(Tianshan.imageOwner()===owner)Tianshan.actionImages({failure:describeFailure({op:'image.list',error,endpoint:'storage.list',write:false})});
    }
}

async function browseActionImages() {
    showImageSelectModal(t('dataSource.selectImageFile'), (path) => {
        setFieldText(document.getElementById('action-led-image-path'), path);
    });
}

/**
 * 浏览 QR 背景图 (动作模板用)
 */
async function browseActionQrBg() {
    showImageSelectModal(t('dataSource.selectBgImage'), (path) => {
        document.getElementById('action-led-qr-bg').value = path;
    });
}

async function chooseVariable(title, choose, expression = false) {
    router.navigation?.onDispose(() => Tianshan.closeVariables());
    await Tianshan.pickVariable({title,choose,expression,
        hint:expression ? t('automationPage.configSourceFirst') : ''}, async () => {
        const result = await api.call('automation.variables.list', {
            include_value:false, include_meta:false
        }, 'GET');
        if (result.code !== 0) throw new ApiOperationError(result,'automation.variables.list');
        return result.data?.variables || [];
    });
}

async function showVariableSelectModal(targetInputId, mode = 'insert') {
    const input = document.getElementById(targetInputId);
    await chooseVariable(t('automation.selectVariableTitle'), name => {
        if (!input?.isConnected) return;
        const text = '$' + '{' + name + '}';
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        if (mode === 'replace') setFieldText(input, text);
        else setFieldText(input, text, {start, end});
        input.focus();
    }, true);
}

/**
 * 更新滤镜参数控件 (动作模板用)
 */
function updateActionFilterParams(){
    const filter=document.getElementById('action-led-filter')?.value;
    const config=filterConfig[filter];
    const {template,edits}=Tianshan.actionDraft();
    const saved=template?.led;
    const same=saved?.ctrl_type==='filter'&&saved.filter===filter;
    const changed=edits.get(filter);
    const params=(config?.params||[]).map(key=>{
        const stored=same&&Object.hasOwn(saved.filter_params||{},key);
        const value=changed?.get(key)??(stored?saved.filter_params[key]:config.defaults[key]??50);
        return {...paramLabels[key],key,label:getParamLabel(key),value:Number(value),useDefault:same&&!stored&&!changed?.has(key)};
    });
    Tianshan.actionFields({filter,params});
}

async function testAction(id) {
    const params = { name: actionNames.get(id) || id };
    const endpoint = 'automation.actions.execute';
    try {
        showToast(t('failure.ops.action.test.wait', params), 'info');
        const result = await api.call(endpoint, { id, active_version: configurationVersion('actions') });
        console.log('Action execute result:', result);

        if (result.code === 0) {
            const queued=result.data?.async===true||result.data?.status==='queued';
            let msg = queued?configText('actionQueued',params):t('failure.ops.action.test.done', params);
            if (result.data?.output) {
                showFailureToast(msg, t('promptRepair.commandOutput') + '\n' + result.data.output,
                    {type: queued ? 'info' : 'success'});
            } else showToast(msg, queued ? 'info' : 'success');
        } else {
            reportFailure({ op: 'action.test', params, result, endpoint });
        }
    } catch (error) {
        console.error('Action execute error:', error);
        reportFailure({ op: 'action.test', params, error, endpoint, write: true });
    }
}

/**
 * 编辑动作
 */
async function editAction(id) {
    const current = configurationRead('editAction');
    const params = { name: actionNames.get(id) || id };
    try {
        const result = await api.call('automation.actions.get', { id }, 'GET');
        if (!current()) return;
        if (result.code !== 0) {
            reportFailure({ op: 'action.load', params, result, endpoint: 'automation.actions.get' });
            return;
        }

        const tpl = result.data;

        showAddActionModal(tpl.active_version,tpl);
        const context=document.getElementById('action-modal')._configuration;
        if(tpl.type==='ssh_cmd_ref'){
            await loadSshCommandsForAction();
            if(context.current())updateSshCmdRefPreview();
        }else if(tpl.type==='led'){
            await loadLedDevicesForAction();
            if(context.current())updateActionLedTypeFields();
        }
    } catch (error) {
        reportFailure({ op: 'action.load', params, error, endpoint: 'automation.actions.get' });
    }
}

/**
 * 更新动作模板
 */
async function updateAction(originalId) {
    await submitAction(originalId);
}

/**
 * 删除动作
 */
async function deleteAction(id) {
    return deleteConfiguration('actions', id, actionNames.get(id) || id);
}

/**
 * 切换数据源启用状态
 */
async function toggleSource(id, enable) {
    const op = enable ? 'source.enable' : 'source.disable';
    const endpoint = enable ? 'automation.sources.enable' : 'automation.sources.disable';
    const params = { name: sourceNames.get(id) || id };
    const current = capturePageValidity();
    try {
        // The source is checked against the displayed complete configuration.
        const result = await api.call(endpoint, {id, active_version: configurationVersion('sources')});
        if (!current()) return;
        await configurationResult(result);
        if (result.code === 0) {
            showToast(t(`failure.ops.${op}.done`, params), 'success');

        } else {
            const failure = reportFailure({ op, params, result, endpoint });
            // the switch the user flipped is stale: show the real state
            if (['configuration_changed', 'not_found', 'save_outcome_unknown'].includes(failure.token)) await refreshConfigurationViews();
        }
    } catch (error) {
        if (!current()) return;
        reportFailure({ op, params, error, endpoint, write: true });
    }
}

/**
 * 删除数据源
 */
async function deleteSource(id) {
    return deleteConfiguration('sources', id, sourceNames.get(id) || id);
}

const templateActions={closeModal,updateActionTypeFields,updateActionLedOptions,updateActionLedTypeFields,
    updateActionFilterParams,updateSshCmdRefPreview,setCliPreset,browseActionImages,browseActionQrBg,
    showVariableSelectModal,updateAction,submitAction,hsvToHex,hexToHs};
export { templateActions,
    browseActionImages, browseActionQrBg, chooseVariable, deleteAction, deleteSource, editAction,
    loadActionLedFonts, loadLedDevicesForAction, loadSshCommandsForAction, refreshActions,
    setCliPreset, showAddActionModal, showImageSelectModal, showVariableSelectModal,
    submitAction, testAction, toggleSource, updateAction, updateActionFilterParams,
    updateActionLedOptions, updateActionLedTypeFields, updateActionTypeFields, updateSshCmdRefPreview
}
