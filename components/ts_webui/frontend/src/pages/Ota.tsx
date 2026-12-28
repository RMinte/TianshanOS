import './ota.css'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {UpgradeProgress,Partitions,ReleaseCheck,UpgradeOption} from './OtaControls'
import {GlassAccordion,GlassAccordionItem,GlassAccordionTrigger,GlassAccordionContent} from '@/components/liquid-glass/glass-accordion'
import {useState} from 'react'
import {GlassActionButton,GlassButton} from '@/components/liquid-glass'
import type {SyntheticEvent} from 'react'
export function OtaPage({actions}: {
  actions: Record<'navigate'|'abortOta'|'readOtaOutcome'|'resetOtaCheckResult'|'saveOtaServer'|'otaFromUrl'|'otaFromFile', (event: SyntheticEvent)=>void> & {checkForUpdates:()=>Promise<boolean>}
}) {
  const [revision,reset]=useState(0)
  return (
<div className="page page-ota">
          <div className="ota-col">
            <div className="ota-head">
                <h1 className="t-title">{t('ota.firmwareUpgrade')}</h1>
                <Control type="button" className="btn sm" onClick={actions.navigate}><svg className="i" aria-hidden="true"><use href="#ri-arrow-left-line"/></svg>{t('nav.system')}</Control>
            </div>


            <UpgradeProgress abort={actions.abortOta} read={actions.readOtaOutcome}/>
            <div className="card">
                <div className="ota-ver">
                    <span className="t-label">{t('ota.currentVersion')}</span>
                    <span className="t-value ota-vnum" id="ota-current-version">-</span>
                </div>
                <div className="t-note" style={{"marginTop": "4px"}} id="ota-version-meta">{t('common.loading')}</div>
                <hr className="sep" style={{"margin": "16px 0"}}/>
                <UpgradeOption option="backup"/>
                <div className="ota-server">
                    <span className="t-label">{t('ota.serverUrl')}</span>
                    <TextField type="text" id="ota-server-input" className="field" style={{"flex": "1"}} placeholder="http://192.168.1.100:57807" aria-label={t('ota.serverUrl')} onInput={event=>{reset(n=>n+1);actions.resetOtaCheckResult(event)}}/>
                    <GlassButton onClick={actions.saveOtaServer} title={t('ota.saveToDevice')}>{t('ota.saveServer')}</GlassButton>
                    <GlassActionButton material="tinted" className="primary" id="ota-check-btn" resetKey={revision} resetAfter={1800}
                      pendingLabel={t('otaPage.checking')} icon={<svg className="i" aria-hidden="true"><use href="#ri-cloud-download-line"/></svg>}
                      onAction={async()=>{if(!await actions.checkForUpdates())throw new Error('OTA check did not complete')}}>
                      {t('ota.checkUpdate')}
                    </GlassActionButton>
                </div>

                <ReleaseCheck/>
            </div>


            <GlassAccordion className="ota-folds" variant="tiles" multiple defaultValue={['partitions']}>
             <GlassAccordionItem className="ota-section" value="partitions">
               <GlassAccordionTrigger>{t('ota.partitionManage')}</GlassAccordionTrigger>
               <GlassAccordionContent keepMounted>
                <div className="ota-partitions" id="ota-partitions"><Partitions/></div>
               </GlassAccordionContent>
             </GlassAccordionItem>
             <GlassAccordionItem className="ota-section" value="manual" id="ota-manual">
               <GlassAccordionTrigger>{t('ota.manualUpgrade')}</GlassAccordionTrigger>
               <GlassAccordionContent keepMounted>
                <div className="ota-manual-body">
                    <div className="fl">
                        <label>{t('ota.fromUrl')}</label>
                        <div className="acts">
                            <TextField type="text" id="ota-url-input" className="field" style={{"flex": "1"}} placeholder="http://example.com/firmware.bin" aria-label={t('ota.fromUrl')}/>
                            <GlassButton material="tinted" className="primary" id="ota-url-start" onClick={actions.otaFromUrl}><svg className="i"><use href="#ri-upload-line"/></svg>{t('ota.upgrade')}</GlassButton>
                        </div>
                        <UpgradeOption option="url"/>
                    </div>
                    <hr className="sep"/>
                    <div className="fl">
                        <label>{t('ota.fromFile')}</label>
                        <div className="acts">
                            <TextField type="text" id="ota-file-input" className="field" style={{"flex": "1"}} placeholder="/sdcard/firmware.bin" aria-label={t('ota.fromFile')}/>
                            <GlassButton material="tinted" className="primary" id="ota-file-start" onClick={actions.otaFromFile}><svg className="i"><use href="#ri-upload-line"/></svg>{t('ota.upgrade')}</GlassButton>
                        </div>
                        <UpgradeOption option="file"/>
                    </div>
                </div>
               </GlassAccordionContent>
             </GlassAccordionItem>
            </GlassAccordion>
          </div>
        </div>
  )
}
