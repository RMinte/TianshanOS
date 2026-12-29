import type {ClientActions} from '../actions'
import {
  addConditionRow,
  addInlineStep,
  browseRuleIconImage,
  clearRuleIconImage,
  getRuleIconRi,
  openActionConditionVarSelector,
  openConditionVarSelector,
  replaceInlineStep,
  selectRuleIcon,
  selectRuleIconFromInput,
  showAddRuleModal,
  submitAddRule,
  switchRuleIconType,
  toggleActionCondition,
  toggleManualOnly,
  toggleRepeatOptions,
  toggleRuleIconPanel
} from './automation/editor.js'
import {
  copyTechnicalId,
  duplicateRule,
  setAutomationEnabled,
  shortcutText,
  showExternalSources,
  switchAutomationView,
  toggleRule,
  triggerRule
} from './automation/rules.js'
import {
  onSshCmdChange,
  onSshHostChangeForSource,
  selectVarPath,
  sourceTypeLabel,
  submitAddSource,
  switchSourceType,
  testRestConnection,
  testSioConnection,
  testWsConnection,
  toggleJsonPreview,
  toggleSioJsonPreview,
  toggleWsJsonPreview,
  deleteSource,
  toggleSource
} from './automation/sources.js'
import {
  closeSourceVariablesModal,
  deleteCommand,
  editCommand,
  loadFileIcon,
  selectCmdIcon,
  switchCmdIconType,
  selectHost,
  showAddCommandModal,
  showCommandVariables,
  showSourceVariables,
  updateNohupState,
  updateServiceModeState,
  updateTimeoutState
} from './commands/catalog.js'
import {
  executeCommand
} from './commands/execution.js'
import {
  configText,
  runtimeText,
  showAutomationConfig
} from './config/store.js'
import {
  mountSdCard,
  refreshFilesPage,
  setFilesViewMode,
  unmountSdCard
} from './files/directory.js'
import {
  formatFileSize,
  navigateToPath
} from './files/preview.js'
import {
  showNewFolderDialog,
  showUploadDialog
} from './files/uploads.js'
import {
  createAndOpenDir,
  readImages
} from './led/matrix.js'
import {
  applyApConfig,
  closeNetworkLpmuPasswordModal,
  getNetworkLpmuAccessStageLabel,
  hideNetworkDialog,
  loadDhcpClients,
  readAccessLog,
  showNetworkLpmuAccessResult,
  showWifiScan,
  startNetworkLpmuAccess,
  submitNetworkLpmuAccess,
  submitWifiConnect
} from './network/settings.js'
import {
  confirmRollback,
  formatSize,
  startWwwOta,
  upgradeFromServer,
  validateOta
} from './ota/upgrade.js'
import {
  confirmDeviceLicense,
  copyDeviceBindingOnly,
  copyDeviceIdentityBlock,
  handleLicenseFileSelect,
  hideLicenseImportModal,
  licenseFeatureLabel,
  loadDeviceLicense,
  onLicenseInputChanged,
  resetAdminPasswordToDefault,
  showLicenseImportModal,
  submitAdminPasswordSet,
  submitRootPasswordSet
} from './security/account.js'
import {
  deleteKey,
  deployKey,
  editSource,
  editSshHost,
  exportKey,
  formatTimestamp,
  generateKey,
  hideDeployKeyModal,
  hideGenerateKeyModal,
  hideRevokeKeyModal,
  removeHostByIndex,
  removeKnownHost,
  restAuthHint,
  revokeKey,
  revokeKeyFromHost,
  saveSourceEdit,
  showDeployKeyModal,
  showFullFingerprint,
  showRevokeKeyModal,
  suggestKeyId,
  testSshHostByIndex
} from './security/trust.js'
import {
  quickActionStopProcess,
  refreshServiceStates,
  serviceRunText,
  showQuickActionLogs,
  showServiceRunLog,
  showServiceRuns,
  stopQuickAction,
  triggerQuickAction,
  verifyServiceState
} from './services/dashboard.js'
import {
  activateDevice,
  enterWorkbench,
  loginEffects,
  logout,
  showLoginModal
} from './session/auth.js'
import {
  closeModal
} from './session/automation.js'
import {
  copyTextToClipboard,
  failureText,
  reportCopyFailure,
  languageToast,
  setToastHovered,
  showToast,
  syncToastTimers
} from './shared/feedback.js'
import {
  syncMarquee
} from './system/dashboard.js'
import {
  servicePhaseLabel,
  userStateLabel
} from './system/memory.js'
import {
  deleteRule,
  editRule
} from './system/power.js'
import {
  clearModalLogs,
  debounceRenderModalLogs,
  escapeRegex,
  loadModalHistoryLogs,
  updateModalLogFilter
} from './terminal/logs.js'
import {
  serviceAction,
  showFanCurveModal
} from './thermal/settings.js'
import {
  clearTestTemp,
  commitFanNumber,
  editFanNumber,
  setFanManualSub,
  setFanSpeed,
  setFanUiMode,
  showFanModeHelpModal,
  updateFanSliderUI
} from './thermal/telemetry.js'
import {
  clearLogWidget,
  refreshLogOnce,
  toggleLogCollapse,
  toggleLogReading
} from './widgets/dashboard.js'
import {
  addWidgetFromPreset,
  createNewWidget,
  deleteDataWidget,
  moveWidget,
  saveWidgetEdit,
  selectVariableForWidget,
  showAddWidgetPanel,
  showWidgetEditPanel,
  showWidgetManager,
  updateRefreshInterval,
  widgetTypeName
} from './widgets/editor.js'

declare const Tianshan:Pick<typeof import('../actions'),'bindDevice'>
// Resolve live module bindings at use time, including after a session change.
const actions:ClientActions={
  // automation/editor
  get addConditionRow(){return addConditionRow},
  get addInlineStep(){return addInlineStep},
  get browseRuleIconImage(){return browseRuleIconImage},
  get clearRuleIconImage(){return clearRuleIconImage},
  get getRuleIconRi(){return getRuleIconRi},
  get openActionConditionVarSelector(){return openActionConditionVarSelector},
  get openConditionVarSelector(){return openConditionVarSelector},
  get replaceInlineStep(){return replaceInlineStep},
  get selectRuleIcon(){return selectRuleIcon},
  get selectRuleIconFromInput(){return selectRuleIconFromInput},
  get showAddRuleModal(){return showAddRuleModal},
  get submitAddRule(){return submitAddRule},
  get switchRuleIconType(){return switchRuleIconType},
  get toggleActionCondition(){return toggleActionCondition},
  get toggleManualOnly(){return toggleManualOnly},
  get toggleRepeatOptions(){return toggleRepeatOptions},
  get toggleRuleIconPanel(){return toggleRuleIconPanel},
  // automation/rules
  get copyTechnicalId(){return copyTechnicalId},
  get duplicateRule(){return duplicateRule},
  get setAutomationEnabled(){return setAutomationEnabled},
  get shortcutText(){return shortcutText},
  get showExternalSources(){return showExternalSources},
  get switchAutomationView(){return switchAutomationView},
  get toggleRule(){return toggleRule},
  get triggerRule(){return triggerRule},
  // automation/sources
  get onSshCmdChange(){return onSshCmdChange},
  get onSshHostChangeForSource(){return onSshHostChangeForSource},
  get selectVarPath(){return selectVarPath},
  get sourceTypeLabel(){return sourceTypeLabel},
  get submitAddSource(){return submitAddSource},
  get switchSourceType(){return switchSourceType},
  get testRestConnection(){return testRestConnection},
  get testSioConnection(){return testSioConnection},
  get testWsConnection(){return testWsConnection},
  get toggleJsonPreview(){return toggleJsonPreview},
  get toggleSioJsonPreview(){return toggleSioJsonPreview},
  get toggleWsJsonPreview(){return toggleWsJsonPreview},
  get deleteSource(){return deleteSource},
  get toggleSource(){return toggleSource},
  // commands/catalog
  get closeSourceVariablesModal(){return closeSourceVariablesModal},
  get deleteCommand(){return deleteCommand},
  get editCommand(){return editCommand},
  get loadFileIcon(){return loadFileIcon},
  get switchCmdIconType(){return switchCmdIconType},
  get selectCmdIcon(){return selectCmdIcon},
  get selectHost(){return selectHost},
  get showAddCommandModal(){return showAddCommandModal},
  get showCommandVariables(){return showCommandVariables},
  get showSourceVariables(){return showSourceVariables},
  get updateNohupState(){return updateNohupState},
  get updateServiceModeState(){return updateServiceModeState},
  get updateTimeoutState(){return updateTimeoutState},
  // commands/execution
  get executeCommand(){return executeCommand},
  // config/store
  get configText(){return configText},
  get runtimeText(){return runtimeText},
  get showAutomationConfig(){return showAutomationConfig},
  // files/directory
  get mountSdCard(){return mountSdCard},
  get refreshFilesPage(){return refreshFilesPage},
  get setFilesViewMode(){return setFilesViewMode},
  get unmountSdCard(){return unmountSdCard},
  // files/preview
  get formatFileSize(){return formatFileSize},
  get navigateToPath(){return navigateToPath},
  // files/uploads
  get showNewFolderDialog(){return showNewFolderDialog},
  get showUploadDialog(){return showUploadDialog},
  // led/matrix
  get createAndOpenDir(){return createAndOpenDir},
  get readImages(){return readImages},
  // network/settings
  get applyApConfig(){return applyApConfig},
  get closeNetworkLpmuPasswordModal(){return closeNetworkLpmuPasswordModal},
  get getNetworkLpmuAccessStageLabel(){return getNetworkLpmuAccessStageLabel},
  get hideNetworkDialog(){return hideNetworkDialog},
  get loadDhcpClients(){return loadDhcpClients},
  get readAccessLog(){return readAccessLog},
  get showNetworkLpmuAccessResult(){return showNetworkLpmuAccessResult},
  get showWifiScan(){return showWifiScan},
  get startNetworkLpmuAccess(){return startNetworkLpmuAccess},
  get submitNetworkLpmuAccess(){return submitNetworkLpmuAccess},
  get submitWifiConnect(){return submitWifiConnect},
  // ota/upgrade
  get confirmRollback(){return confirmRollback},
  get formatSize(){return formatSize},
  get startWwwOta(){return startWwwOta},
  get upgradeFromServer(){return upgradeFromServer},
  get validateOta(){return validateOta},
  // security/account
  get confirmDeviceLicense(){return confirmDeviceLicense},
  get copyDeviceBindingOnly(){return copyDeviceBindingOnly},
  get copyDeviceIdentityBlock(){return copyDeviceIdentityBlock},
  get handleLicenseFileSelect(){return handleLicenseFileSelect},
  get hideLicenseImportModal(){return hideLicenseImportModal},
  get licenseFeatureLabel(){return licenseFeatureLabel},
  get loadDeviceLicense(){return loadDeviceLicense},
  get onLicenseInputChanged(){return onLicenseInputChanged},
  get resetAdminPasswordToDefault(){return resetAdminPasswordToDefault},
  get showLicenseImportModal(){return showLicenseImportModal},
  get submitAdminPasswordSet(){return submitAdminPasswordSet},
  get submitRootPasswordSet(){return submitRootPasswordSet},
  // security/trust
  get deleteKey(){return deleteKey},
  get deployKey(){return deployKey},
  get editSource(){return editSource},
  get editSshHost(){return editSshHost},
  get exportKey(){return exportKey},
  get formatTimestamp(){return formatTimestamp},
  get generateKey(){return generateKey},
  get hideDeployKeyModal(){return hideDeployKeyModal},
  get hideGenerateKeyModal(){return hideGenerateKeyModal},
  get hideRevokeKeyModal(){return hideRevokeKeyModal},
  get removeHostByIndex(){return removeHostByIndex},
  get removeKnownHost(){return removeKnownHost},
  get restAuthHint(){return restAuthHint},
  get revokeKey(){return revokeKey},
  get revokeKeyFromHost(){return revokeKeyFromHost},
  get saveSourceEdit(){return saveSourceEdit},
  get showDeployKeyModal(){return showDeployKeyModal},
  get showFullFingerprint(){return showFullFingerprint},
  get showRevokeKeyModal(){return showRevokeKeyModal},
  get suggestKeyId(){return suggestKeyId},
  get testSshHostByIndex(){return testSshHostByIndex},
  // services/dashboard
  get quickActionStopProcess(){return quickActionStopProcess},
  get refreshServiceStates(){return refreshServiceStates},
  get serviceRunText(){return serviceRunText},
  get showQuickActionLogs(){return showQuickActionLogs},
  get showServiceRunLog(){return showServiceRunLog},
  get showServiceRuns(){return showServiceRuns},
  get stopQuickAction(){return stopQuickAction},
  get triggerQuickAction(){return triggerQuickAction},
  get verifyServiceState(){return verifyServiceState},
  // session/auth
  get activateDevice(){return activateDevice},
  get enterWorkbench(){return enterWorkbench},
  get loginEffects(){return loginEffects},
  get logout(){return logout},
  get showLoginModal(){return showLoginModal},
  // session/automation
  get closeModal(){return closeModal},
  // shared/feedback
  get copyTextToClipboard(){return copyTextToClipboard},
  get failureText(){return failureText},
  get reportCopyFailure(){return reportCopyFailure},
  get languageToast(){return languageToast},
  get setToastHovered(){return setToastHovered},
  get showToast(){return showToast},
  get syncToastTimers(){return syncToastTimers},
  // system/dashboard
  get syncMarquee(){return syncMarquee},
  // system/memory
  get servicePhaseLabel(){return servicePhaseLabel},
  get userStateLabel(){return userStateLabel},
  // system/power
  get deleteRule(){return deleteRule},
  get editRule(){return editRule},
  // terminal/logs
  get clearModalLogs(){return clearModalLogs},
  get debounceRenderModalLogs(){return debounceRenderModalLogs},
  get escapeRegex(){return escapeRegex},
  get loadModalHistoryLogs(){return loadModalHistoryLogs},
  get updateModalLogFilter(){return updateModalLogFilter},
  // thermal/settings
  get serviceAction(){return serviceAction},
  get showFanCurveModal(){return showFanCurveModal},
  // thermal/telemetry
  get clearTestTemp(){return clearTestTemp},
  get editFanNumber(){return editFanNumber},
  get commitFanNumber(){return commitFanNumber},
  get setFanManualSub(){return setFanManualSub},
  get setFanSpeed(){return setFanSpeed},
  get setFanUiMode(){return setFanUiMode},
  get showFanModeHelpModal(){return showFanModeHelpModal},
  get updateFanSliderUI(){return updateFanSliderUI},
  // widgets/dashboard
  get clearLogWidget(){return clearLogWidget},
  get refreshLogOnce(){return refreshLogOnce},
  get toggleLogCollapse(){return toggleLogCollapse},
  get toggleLogReading(){return toggleLogReading},
  // widgets/editor
  get addWidgetFromPreset(){return addWidgetFromPreset},
  get createNewWidget(){return createNewWidget},
  get deleteDataWidget(){return deleteDataWidget},
  get moveWidget(){return moveWidget},
  get saveWidgetEdit(){return saveWidgetEdit},
  get selectVariableForWidget(){return selectVariableForWidget},
  get showAddWidgetPanel(){return showAddWidgetPanel},
  get showWidgetEditPanel(){return showWidgetEditPanel},
  get showWidgetManager(){return showWidgetManager},
  get updateRefreshInterval(){return updateRefreshInterval},
  get widgetTypeName(){return widgetTypeName},
}
Tianshan.bindDevice(actions)
