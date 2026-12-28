import {clientActions} from '../actions'
import {InfoTip} from '../InfoTip'
import {GlassReveal,whenSettled} from '@/components/liquid-glass/glass-layer'
import {model} from '../model'
import {CardToolbar,Control} from '../Control'
import {Lights,LightTools} from './Lights'
import {QuickActions} from './Actions'
import {WidgetGrid} from './Widgets'
import {Fans} from './Fans'
import {Cpu,PowerButton,Services} from './Resources'
import {UpdateBadge} from '../UpdateBadge'
import {useEffect,type SyntheticEvent} from 'react'
import {GlassButtonGroup,GlassButtonGroupItem,GlassButtonGroupSeparator} from '@/components/liquid-glass'
const boot=model({label:''})
export function bootTime(value:{label:string}|null){
 if((value?.label??'')!==boot.read().label)boot.publish(value)
}
function BootTime(){
 const {label}=boot.useValue()
 if(!label)return null
 return <InfoTip label={label} id="sys-compile" hover><span id="sys-compile-pop">{label}</span></InfoTip>
}
function NetworkLink({id,name,onClick}:{id:string,name:string,onClick:(event:SyntheticEvent)=>void}){
 return <button type="button" className="net-link-lamp" id={id} onClick={onClick} aria-label={name}>
  <GlassReveal keep shown={false} word={<span className="net-link-st"><span>-</span></span>}>
   <span className="net-link-nm">{name}</span>
  </GlassReveal>
 </button>
}
export function SystemPage({actions,data}: {
  actions: Record<'runs'|'widgets'|'showMemoryDetailModal'|'toggleUsbMux'|'showShutdownSettingsModal'|'confirmReboot'|'showTimezoneModal'|'navigate'|'navigate7'|'navigate8'|'toggleAgxPower'|'toggleLpmuPower'|'refreshFans'|'showFanSettingsModal'|'refreshSystemLeds'|'openLedModal'|'allLedsOff', (event: SyntheticEvent)=>void>
  data: { usbMuxDisplayName9: string, root: boolean }
}) {
  useEffect(()=>{
    // A switch can change the ink before the glass has replaced its picture
    // of the card. Refresh that picture once, keeping the buttons mounted.
    const version=document.getElementById('sys-version-wrap')!
    const observer=new ResizeObserver(()=>clientActions.syncMarquee(version))
    observer.observe(version)
    let timer=0
    const refresh=()=>{
      clearTimeout(timer)
      whenSettled(id=>{timer=id},()=>{
        document.querySelectorAll('.page-system [data-glass-host], .header [data-glass-host]')
          .forEach(host=>host.dispatchEvent(new Event('glass-measure')))
      })
    }
    window.addEventListener('themeChanged',refresh)
    return ()=>{observer.disconnect();clearTimeout(timer);window.removeEventListener('themeChanged',refresh)}
  },[])
  return (<>
<div className="page page-system">
            <div className="sys-top">

                <div className="card sys-res-card">
                    <div className="card-h">
                        <span className="t-section">{t('system.resourceMonitorOob')}</span>
                        <Services/>
                    </div>
                    <div className="cols g20">
                        <div className="sys-res-col">
                            <div className="between sys-res-head"><span className="t-label" title={t('system.cpuUsage')}>{t('system.cpuUsage')}</span></div>
                            <Cpu/>

                        </div>
                        <hr className="sep v"/>
                        <div className="sys-res-col">
                            <div className="between sys-res-head">
                                <button type="button" className="t-label sys-res-link" id="memory-details" aria-haspopup="dialog"
                                    aria-label={t('system.memoryDetail')} title={t('system.memoryDetail')} onClick={actions.showMemoryDetailModal}>
                                    {t('system.memory')}
                                    <svg className="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
                                </button>
                            </div>
                            <div className="mblock first"><div className="kv"><span>DRAM</span><span id="heap-pct">-</span></div><div className="bar"><i id="heap-progress"></i></div><div className="t-note num" id="heap-text">-</div></div>
                            <div className="mblock"><div className="kv"><span>PSRAM</span><span id="psram-pct">-</span></div><div className="bar"><i id="psram-progress"></i></div><div className="t-note num" id="psram-text">-</div></div>
                        </div>
                    </div>
                </div>


                <div className="card">
                    <div className="card-h paired-actions">
                        <span className="t-section">{t('system.title')}</span>
                        <div className="acts">
                            <Control type="button" className="btn sm hidden" id="usb-mux-esp-blocked" disabled>{data.usbMuxDisplayName9}</Control>
                            <Control id="usb-mux-btn" className="btn sm" onClick={actions.toggleUsbMux} title="USB"><svg className="i"><use href="#ri-usb-line"/></svg><span id="usb-mux-target">-</span></Control>
                            <div className="power-actions">
                              <Control reveal={t('system.shutdownSettings')} type="button" className="btn sm icon reveal" onClick={actions.showShutdownSettingsModal} aria-label={t('system.shutdownSettings')}><svg className="i" aria-hidden="true"><use href="#ri-shut-down-line"/></svg></Control>
                              <Control reveal={t('system.reboot')} type="button" className="btn sm icon reveal dg" onClick={actions.confirmReboot} aria-label={t('system.reboot')}><svg className="i" aria-hidden="true"><use href="#ri-restart-line"/></svg></Control>
                            </div>
                        </div>
                    </div>
                    <div className="cols">
                        <div>
                            <div className="kv"><span>{t('system.chip')}</span><span id={'sys-chip'}>-</span></div>
                            <div className="kv"><span>{t('system.firmware')}</span><span className="sys-ver-wrap" id="sys-version-wrap" tabIndex={0}><span id="sys-version" className="sys-ver-txt">-</span></span></div>
                            <div className="kv"><span>{'ESP-IDF'}</span><span id={'sys-idf'}>-</span></div>
                            <div className="kv"><span className="sys-kv-lbl">{t('system.uptime')}<BootTime/></span><span id="sys-uptime">-</span></div>
                        </div>
                        <hr className="sep v"/>
                        <div>
                            <div className="kv"><span>{t('system.inputVoltage')}</span><span id={'voltage'}>-</span></div>
                            <div className="kv"><span>{t('system.internalVoltage')}</span><span id={'internal-voltage'}>-</span></div>
                            <div className="kv"><span>{t('system.current')}</span><span id={'current'}>-</span></div>
                            <div className="kv"><span>{t('system.wattage')}</span><span id={'power-watts'}>-</span></div>
                        </div>
                    </div>
                </div>


                <div className="card sys-net-card">
                    <div className="card-h">
                        <span className="t-section">{t('system.networkTime')}</span>
                        <div className="acts">
                            <Control reveal={t('system.clockSync')} type="button" className="btn sm icon reveal" onClick={actions.showTimezoneModal} aria-label={t('system.timeSettingsTitle')}><svg className="i" aria-hidden="true"><use href="#ri-time-line"/></svg></Control>
                            <span className="lg-badge-anchor"><Control reveal={t('nav.ota')} id="sys-ota-btn" type="button" className="btn sm icon reveal" onClick={actions.navigate} aria-label={t('nav.ota')}><svg className="i" aria-hidden="true"><use href="#ri-upload-line"/></svg></Control><UpdateBadge/></span>
                        </div>
                    </div>
                    <div className="cols sys-net-cols">
                        <div>
                            <div className="kv"><span>{t('system.networkLinks')}</span><span className="inl sys-net-links"><NetworkLink id="eth-status" name={t('system.ethernet')} onClick={actions.navigate7}/><NetworkLink id="wifi-status" name={t('system.wifi')} onClick={actions.navigate8}/></span></div>
                            <div className="kv"><span>{t('system.ipAddress')}</span><span id={'ip-addr'}>-</span></div>
                        </div>
                        <hr className="sep v"/>
                        <div>
                            <div className="kv"><span>{t('system.currentTime')}</span><span className="sys-time-val"><span id="sys-datetime">-</span><span className="sys-tz-sep"> · </span><span id="sys-timezone">-</span></span></div>
                            <div className="kv"><span>{t('system.timeStatus')}</span><span><span id="sys-time-status">-</span><span id="sys-time-src"> · <span id="sys-time-source">-</span></span></span></div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="sys-mid">

                <div className="card device-panel">
                    <div className="card-h">
                        <span className="t-section">{t('system.devicePanel')}</span>
                        <div className="acts">
                            <span className="pw-slot"><GlassButtonGroup className="pw-group" size="sm" aria-label={t('system.devicePanel')}>
                                <PowerButton device="agx" activate={actions.toggleAgxPower}/>
                                <GlassButtonGroupSeparator/>
                                <PowerButton device="lpmu" activate={actions.toggleLpmuPower}/>
                            </GlassButtonGroup></span>
                            <CardToolbar className="device-tools" label={t('system.devicePanel')}>
                              {data.root&&<GlassButtonGroupItem aria-label={t('serviceRuns.title')} reveal={t('serviceRuns.title')} onClick={actions.runs}>
                                <svg className="i"><use href="#ri-server-line"/></svg>
                              </GlassButtonGroupItem>}
                              <GlassButtonGroupItem aria-label={t('system.widgetManager')} onClick={actions.widgets}>
                                <svg className="i"><use href="#ri-apps-line"/></svg>{t('system.widgetManager')}
                              </GlassButtonGroupItem>
                            </CardToolbar>
                        </div>
                    </div>
                    <QuickActions/>
                    <hr className="sep" style={{"margin": "16px 0"}}/>
                    <WidgetGrid/>

                </div>


                <div className="card fan-panel">
                    <div className="card-h">
                        <span className="t-section">{t('fan.title')}</span>
                        <div className="acts">
                            <CardToolbar label={t('fanPage.settings')}>
                                <GlassButtonGroupItem type="button" className="fan-refresh-btn" onClick={actions.refreshFans} reveal={t('common.refresh')}><svg className="i"><use href="#ri-refresh-line"/></svg></GlassButtonGroupItem>
                                <GlassButtonGroupItem type="button" className="fan-settings-btn" onClick={actions.showFanSettingsModal} reveal={t('fanPage.settings')}><svg className="i"><use href="#ri-settings-line"/></svg></GlassButtonGroupItem>
                            </CardToolbar>
                        </div>
                    </div>
                    <div className="fan-body">
                        <div className="fans-grid" id="fans-grid"><Fans/></div>
                    </div>
                </div>
            </div>


            <div className="card" style={{"flex": "none"}}>
                <div className="card-h paired-actions">
                    <span className="t-section">{t('led.title')}</span>
                    <div className="acts">
                        <LightTools refresh={actions.refreshSystemLeds} configure={actions.openLedModal}/>
                        <Control id="all-leds-off" className="btn sm dg" onClick={actions.allLedsOff}><svg className="i" aria-hidden="true"><use href="#ri-cut-line"/></svg>{t('led.allOff')}</Control>
                    </div>
                </div>
                <Lights/>
            </div>
        </div>

  </>)
}
