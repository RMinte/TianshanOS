import type {ChangeEvent} from 'react'
import type {LanguageProblem} from './Startup'
import type {FileEntry} from './FilePicker'
import type {Info,LogPage} from './pages/Access'

// Screen callbacks are bound once before the first route. This is a type-only
// dependency on view models, never a second copy of a device controller.
export interface ClientActions {
  // automation/editor
  addConditionRow():void
  addInlineStep(type:string):void
  browseRuleIconImage(opener:HTMLElement):Promise<void>
  clearRuleIconImage():void
  getRuleIconRi(icon?:string):string
  openActionConditionVarSelector(id:number):void
  openConditionVarSelector(id:number):void
  replaceInlineStep(id:number,type:string):void
  selectRuleIcon(name:string):void
  selectRuleIconFromInput():void
  showAddRuleModal():void
  submitAddRule(id?:string):Promise<void>
  switchRuleIconType(type:string):void
  toggleActionCondition(id:number,changed?:boolean):void
  toggleManualOnly():void
  toggleRepeatOptions(id:number):void
  toggleRuleIconPanel():void
  // automation/rules
  copyTechnicalId(button:HTMLElement):Promise<void>
  duplicateRule(id:string):Promise<void>
  setAutomationEnabled(version:string,enabled:boolean):Promise<void>
  shortcutText(key:string):string
  showExternalSources():void
  switchAutomationView(view:'commands'|'rules'):void
  toggleRule(id:string,on:boolean):Promise<void>
  triggerRule(id:string):Promise<void>
  // automation/sources
  onSshCmdChange():void
  onSshHostChangeForSource():Promise<void>
  selectVarPath(id:string,path:string):void
  sourceTypeLabel(type:string):string
  submitAddSource():Promise<void>
  switchSourceType(type:'rest'|'websocket'|'socketio'|'variable'):void
  testRestConnection():Promise<void>
  testSioConnection():Promise<void>
  testWsConnection():Promise<void>
  toggleJsonPreview():void
  toggleSioJsonPreview():void
  toggleWsJsonPreview():void
  deleteSource(id:string):Promise<void>
  toggleSource(id:string,value:boolean):Promise<void>
  // commands/catalog
  closeSourceVariablesModal():void
  deleteCommand(index:number):Promise<void>
  editCommand(index:number):void
  loadFileIcon(image:HTMLImageElement,path:string,fail:()=>void):Promise<void>
  switchCmdIconType(type:string):void
  selectCmdIcon(icon:string):void
  selectHost(id:string):void
  showAddCommandModal():void
  showCommandVariables(name:string):Promise<void>
  showSourceVariables(id:string):Promise<void>
  updateNohupState():void
  updateServiceModeState():void
  updateTimeoutState():void
  // commands/execution
  executeCommand(index:number):Promise<void>
  // config/store
  configText(key:string,args?:{name:string}):string
  runtimeText(key:string):string
  showAutomationConfig():Promise<void>
  // files/directory
  mountSdCard():Promise<void>
  refreshFilesPage():Promise<{stale:boolean}|{refreshed:boolean}|{error:unknown}|undefined>
  setFilesViewMode(view:'grid'|'list'):void
  unmountSdCard():Promise<void>
  // files/preview
  formatFileSize(size:number):string
  navigateToPath(path:string):void
  // files/uploads
  showNewFolderDialog():void
  showUploadDialog():void
  // led/matrix
  createAndOpenDir(path:string):Promise<void>
  readImages(path:string):Promise<{entries?:FileEntry[],error?:string,missing?:boolean}>
  // network/settings
  applyApConfig(ssid:string,password:string,channel:number,hidden:boolean):Promise<void>
  closeNetworkLpmuPasswordModal():void
  getNetworkLpmuAccessStageLabel(stage:string):string
  hideNetworkDialog():void
  loadDhcpClients(iface:string):Promise<void>
  readAccessLog(id:number,offset:number):Promise<LogPage>
  showNetworkLpmuAccessResult(info:Info):void
  showWifiScan():Promise<void>
  startNetworkLpmuAccess():Promise<void>
  submitNetworkLpmuAccess():Promise<void>
  submitWifiConnect(ssid:string,password:string):void
  // ota/upgrade
  confirmRollback():Promise<void>
  formatSize(bytes:number):string
  startWwwOta():Promise<void>
  upgradeFromServer():Promise<void>
  validateOta():Promise<void>
  // security/account
  confirmDeviceLicense():Promise<void>
  copyDeviceBindingOnly():void
  copyDeviceIdentityBlock():void
  handleLicenseFileSelect(event:ChangeEvent<HTMLInputElement>):void
  hideLicenseImportModal():void
  licenseFeatureLabel(feature:{id:string,min_os_version?:string}):string
  loadDeviceLicense():Promise<void>
  onLicenseInputChanged():void
  resetAdminPasswordToDefault():Promise<void>
  showLicenseImportModal():void
  submitAdminPasswordSet():Promise<void>
  submitRootPasswordSet():Promise<void>
  // security/trust
  deleteKey(id:string):Promise<void>
  deployKey():Promise<void>
  editSource(id:string):void
  editSshHost(id:string):void
  exportKey(id:string):Promise<void>
  formatTimestamp(date:number):string
  generateKey():Promise<void>
  hideDeployKeyModal():void
  hideGenerateKeyModal():void
  hideRevokeKeyModal():void
  removeHostByIndex(index:number):Promise<void>
  removeKnownHost(index:number):Promise<void>
  restAuthHint():string
  revokeKey():Promise<void>
  revokeKeyFromHost(index:number):void
  saveSourceEdit():Promise<void>
  showDeployKeyModal(id:string):void
  showFullFingerprint(index:number):void
  showRevokeKeyModal(id:string):void
  suggestKeyId():void
  testSshHostByIndex(index:number):Promise<void>
  // services/dashboard
  quickActionStopProcess(id:string,automatic:boolean):Promise<void>
  refreshServiceStates():Promise<boolean>
  serviceRunText(key:string):string
  showQuickActionLogs(id:string,ids:string[]):Promise<void>
  showServiceRunLog(id:string):Promise<void>
  showServiceRuns():Promise<void>
  stopQuickAction(id:string,ids:string[]):Promise<void>
  triggerQuickAction(id:string):Promise<void>
  verifyServiceState(id:string):Promise<void>
  // session/auth
  activateDevice():void
  enterWorkbench(fresh:boolean,reminder:boolean):void
  loginEffects(shell:HTMLElement):{start():void,stop(success:boolean):void,wave(name:string):void}
  logout():Promise<void>
  showLoginModal(options?:{expired?:boolean}):void
  // session/automation
  closeModal(id:string):void
  // shared/feedback
  copyTextToClipboard(value:string):Promise<void>
  failureText(context:Record<string,unknown>):string
  reportCopyFailure(e:unknown):void
  setToastHovered(inside:boolean):void
  languageToast(notice:LanguageProblem|null):void
  showToast(text:string,type?:string,duration?:number):void
  syncToastTimers(nextFocus?:EventTarget|null):void
  // system/dashboard
  syncMarquee(node:HTMLElement|null):void
  // system/memory
  servicePhaseLabel(phase:string):string
  userStateLabel(state:string):string
  // system/power
  deleteRule(id:string):Promise<void>
  editRule(id:string):Promise<void>
  // terminal/logs
  clearModalLogs():void
  debounceRenderModalLogs():void
  escapeRegex(value:string):string
  loadModalHistoryLogs():void
  updateModalLogFilter():void
  // thermal/settings
  serviceAction(name:string,action:string):Promise<void>
  showFanCurveModal(id:number):void
  // thermal/telemetry
  clearTestTemp():void
  editFanNumber(id:number,text:string):void
  commitFanNumber(id:number,input:HTMLInputElement):void
  setFanManualSub(id:number,mode:string):void
  setFanSpeed(id:number,value:number):Promise<boolean|undefined>
  setFanUiMode(id:number,mode:'manual'|'smart'|'tti'):Promise<void>
  showFanModeHelpModal(mode:'manual'|'smart'|'tti'):void
  updateFanSliderUI(id:number,value:number):void
  // widgets/dashboard
  clearLogWidget(id:string):void
  refreshLogOnce(id:string):Promise<void>
  toggleLogCollapse(id:string):void
  toggleLogReading(id:string):void
  // widgets/editor
  addWidgetFromPreset(id:string):void
  createNewWidget(type:string):void
  deleteDataWidget(id:string):Promise<void>
  moveWidget(id:string,by:number):void
  saveWidgetEdit(id:string):Promise<void>
  selectVariableForWidget():Promise<void>
  showAddWidgetPanel():void
  showWidgetEditPanel(id:string):void
  showWidgetManager(id:string):void
  updateRefreshInterval():Promise<void>
  widgetTypeName(type:string):string
}
export let clientActions:ClientActions
export function bindDevice(actions:ClientActions){clientActions=actions}
