import './network.css'
import {GlassReveal,GLASS_REVEAL,followGlass} from '@/components/liquid-glass/glass-layer'
import {GlassTabs,LensIcon} from '../ThemeControls'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {Access} from './Access'
import {NatSwitch,WifiMode,NetworkBadge,NatLink,DhcpInterfaces} from './NetworkControls'
import {NetworkDialogs} from './NetworkDialogs'
import {useState} from 'react'
import {GlassActionButton} from '@/components/liquid-glass'
import type {SyntheticEvent} from 'react'
export function NetworkPage({actions}: {
  actions: Record<'showWifiScan'|'disconnectWifi'|'showApConfig'|'showApStations'|'showDhcpClients'|'saveNatConfig'|'showNetworkLpmuAccessResult'|'startNetworkLpmuAccess', (event: SyntheticEvent)=>void> & {setHostname:()=>Promise<boolean|undefined>,setWifiMode:(mode:string)=>Promise<void>, setNatEnabled:(enabled:boolean)=>Promise<void>}
}) {
  const [savingHost,setSavingHost]=useState(false)
  const [tab,setTab]=useState<'eth'|'wifi'>('eth')
  return (
<div className="page page-network">

            <div className="net-tiles">
                <div className="tile" id="net-iface-eth">
                    <span className="tile-i"><svg className="i"><use href="#ri-network-line"/></svg></span>
                    <div className="tile-m"><div className="t-section">{t('network.ethernet')}</div><div><span className="state" id="eth-quick-status">-</span></div></div>
                    <span className="num t-value" id="eth-quick-ip">-</span>
                </div>
                <div className="tile" id="net-iface-wifi">
                    <span className="tile-i"><svg className="i"><use href="#ri-signal-wifi-3-line"/></svg></span>
                    <div className="tile-m"><div className="t-section">{t('network.wifiSta')}</div><div><span className="state" id="wifi-quick-status">-</span></div></div>
                    <span className="num t-value" id="wifi-quick-ip">-</span>
                </div>
                <div className="tile" id="net-iface-ap">
                    <span className="tile-i"><svg className="i"><use href="#ri-broadcast-line"/></svg></span>
                    <div className="tile-m"><div className="t-section">{t('network.wifiAp')}</div><div><span className="state" id="ap-quick-status">-</span></div></div>
                    <span className="num t-value" id="ap-quick-clients">-</span>
                </div>
            </div>


            <div className="net-grid">

                <div>
                    <div className="sec-h">
                        <span className="t-section sec-t" id="net-interface-title">{t('network.interfaceConfig')}</span>
                    </div>
                    <div className="card net-interface">
                        <GlassTabs aria-label={t('network.interfaceConfig')} value={tab} onValueChange={setTab}
                          options={[
                            {value:'eth',label:t('network.ethernet'),icon:<LensIcon name="network"/>},
                            {value:'wifi',label:t('network.wifi'),icon:<LensIcon name="wifi"/>}
                          ]}/>


                        <div id="net-tab-eth" hidden={tab!=="eth"}>
                            <div className="kv"><span>{t('network.linkStatus')}</span><span><span className="state" id="net-eth-link">-</span></span></div>
                            <div className="kv"><span>{t('network.ipAddress')}</span><span id={'net-eth-ip'}>-</span></div>
                            <div className="kv"><span>{t('network.subnetMask')}</span><span id={'net-eth-netmask'}>-</span></div>
                            <div className="kv"><span>{t('network.gateway')}</span><span id={'net-eth-gw'}>-</span></div>
                            <div className="kv"><span>{t('network.dns')}</span><span id={'net-eth-dns'}>-</span></div>
                            <div className="kv"><span>{t('network.mac')}</span><span><span className="mono" id="net-eth-mac">-</span></span></div>
                        </div>


                        <div className="net-wifi" hidden={tab!=="wifi"} id="net-tab-wifi">
                            <div className="between">
                                <WifiMode change={actions.setWifiMode}/>
                            </div>


                            <div id="wifi-sta-section">
                                <div className="t-label net-sub">{t('network.stationConnect')}</div>
                                <div className="kv"><span>{t('common.status')}</span><span><span className="state" id="net-wifi-sta-status">-</span></span></div>
                                <div className="kv"><span>{t('network.ssid')}</span><span id={'net-wifi-sta-ssid'}>-</span></div>
                                <div className="kv"><span>{'IP'}</span><span id={'net-wifi-sta-ip'}>-</span></div>
                                <div className="kv"><span>{t('network.signal')}</span><span id={'net-wifi-sta-rssi'}>-</span></div>
                                <div className="acts end">
                                    <Control className="btn sm" id="wifi-scan-btn" onClick={actions.showWifiScan}><svg className="i"><use href="#ri-scan-line"/></svg>{t('network.scan')}</Control>
                                    <Control className="btn sm hidden" id="wifi-disconnect-btn" onClick={actions.disconnectWifi}><svg className="i" aria-hidden="true"><use href="#ri-wifi-off-line"/></svg>{t('network.disconnect')}</Control>
                                </div>
                            </div>
                            <hr className="sep"/>

                            <div id="wifi-ap-section">
                                <div className="between">
                                    <span className="t-label">{t('network.hotspot')}</span>
                                    <div className="acts">
                                        <Control className="btn sm" id="ap-config-btn" onClick={actions.showApConfig}><svg className="i" aria-hidden="true"><use href="#ri-sliders-line"/></svg>{t('network.config')}</Control>
                                        <Control className="btn sm" id="ap-stations-btn" onClick={actions.showApStations}><svg className="i" aria-hidden="true"><use href="#ri-devices-line"/></svg>{t('network.devices')}</Control>
                                    </div>
                                </div>
                                <div className="kv"><span>{t('common.status')}</span><span><span className="state" id="net-wifi-ap-status">-</span></span></div>
                                <div className="kv"><span>{t('network.ssid')}</span><span id={'net-wifi-ap-ssid'}>-</span></div>
                                <div className="kv"><span>{'IP'}</span><span id={'net-wifi-ap-ip'}>-</span></div>
                                <div className="kv"><span>{t('network.clientCount')}</span><span id={'net-wifi-ap-sta-count'}>-</span></div>
                            </div>
                        </div>
                    </div>
                </div>


                <div>
                    <div className="sec-h">
                        <span className="t-section sec-t">{t('network.networkServices')}</span>
                        <div className="acts"></div>
                    </div>
                    <div className="card svc">

                        <div className="svc-sec">
                            <div className="between" style={{"marginBottom": "8px"}}><span className="t-section">{t('network.hostname')}</span><span className="t-note" id="net-hostname">-</span></div>
                            <div className="acts">
                                <TextField type="text" id="hostname-input" disabled={savingHost} className="field sm" style={{"flex": "1"}} placeholder={t('network.newHostname')} aria-label={t('network.newHostname')}/>
                                <GlassActionButton id="hostname-set-btn" size="sm" resetAfter={1200}
                                 className={'transition-[padding] '+GLASS_REVEAL}
                                 style={{paddingRight:'var(--action-end)'}}
                                 aria-label={t('network.set')} title={t('network.set')}
                                 onTransitionRun={e=>{if(e.propertyName==='padding-right')followGlass(e.currentTarget)}}
                                 pendingLabel={t('network.set')} successLabel={t('network.set')}
                                 icon={<svg className="i" aria-hidden="true"><use href="#ri-check-circle-line"/></svg>}
                                 onAction={async()=>{
                                  const saved=actions.setHostname()
                                  setSavingHost(true)
                                  try{if(!await saved)throw new Error('Hostname was not saved')}
                                  finally{setSavingHost(false)}
                                 }}>
                                  <GlassReveal word={t('network.set')} shown={false} keep/>
                                </GlassActionButton>
                            </div>
                        </div>
                        <hr className="sep"/>

                        <div className="svc-sec">
                            <div className="between"><span className="t-section">{t('network.dhcpServer')}</span><NetworkBadge kind="dhcp"/></div>
                            <div className="between" style={{"marginTop": "10px"}}>
                                <DhcpInterfaces/>
                                <Control className="btn sm" onClick={actions.showDhcpClients}><svg className="i" aria-hidden="true"><use href="#ri-devices-line"/></svg>{t('network.clients')}</Control>
                            </div>
                        </div>
                        <hr className="sep"/>

                        <div className="svc-sec">
                            <div className="between"><span className="t-section">{t('networkPage.natGateway')}</span><NetworkBadge kind="nat"/></div>
                            <div className="nat-row">
                                <span className="t-label">{t('system.wifi')} <NatLink wifi/></span>
                                <span className="t-label">{t('system.ethernet')} <NatLink/></span>
                                <NatSwitch change={actions.setNatEnabled}/>
                                <Control className="btn sm" onClick={actions.saveNatConfig}><svg className="i" aria-hidden="true"><use href="#ri-check-circle-line"/></svg>{t('common.save')}</Control>
                            </div>
                        </div>
                    </div>
                </div>
            </div>


            <Access/>
            <NetworkDialogs/>
        </div>
  )
}
