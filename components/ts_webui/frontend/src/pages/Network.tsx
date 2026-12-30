import './network.css'
import {GlassReveal,GLASS_REVEAL,followGlass} from '@/components/liquid-glass/glass-layer'
import {GlassTabs,LensIcon} from '../ThemeControls'
import {Control} from '../Control'
import {TextField} from '../TextField'
import {Access} from './Access'
import {NatSwitch,WifiControls,type WifiActions,NetworkBadge,NatLink,DhcpInterfaces} from './NetworkControls'
import {NetworkDialogs} from './NetworkDialogs'
import {useEffect,useRef,useState,type SyntheticEvent} from 'react'
import {GlassActionButton} from '@/components/liquid-glass'

// The SDK places the menu within the viewport. Account for the floating tab bar only while it's open.
function watchWifiMenu(panel:HTMLElement){
  let release:(()=>void)|undefined
  function open(event:ToggleEvent){
    const menu=event.target
    if(event.newState!=='open'||!(menu instanceof HTMLElement)||!menu.matches('[data-glass-popup][data-slot=select-content]'))return

    const reveal=(behavior:ScrollBehavior)=>{
      if(!menu.matches('[data-open][data-side=bottom]:not([data-ending-style])'))return
      const bar=document.querySelector('.mobile-sections')?.getBoundingClientRect()
      if(!bar?.height)return
      const overlap=menu.getBoundingClientRect().bottom-bar.top
      if(overlap>0)window.scrollBy({top:Math.ceil(overlap),behavior})
    }
    let frame=0
    const resize=()=>{
      frame ||= requestAnimationFrame(()=>{
        frame=0
        reveal('instant')
      })
    }
    const listeners=new AbortController()
    const options={signal:listeners.signal}
    release=()=>{
      listeners.abort()
      cancelAnimationFrame(frame)
      release=undefined
    }
    menu.addEventListener('beforetoggle',release,options)
    window.addEventListener('resize',resize,options)
    window.visualViewport?.addEventListener('resize',resize,options)
    reveal(matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth')
  }
  panel.addEventListener('toggle',open,true)
  return ()=>{
    panel.removeEventListener('toggle',open,true)
    release?.()
  }
}

export function NetworkPage({actions}: {
  actions: WifiActions & Record<'showDhcpClients'|'saveNatConfig'|'showNetworkLpmuAccessResult'|'startNetworkLpmuAccess', (event: SyntheticEvent)=>void> & {setHostname:()=>Promise<boolean|undefined>,setNatEnabled:(enabled:boolean)=>Promise<void>}
}) {
  const [savingHost,setSavingHost]=useState(false)
  const [tab,setTab]=useState<'eth'|'wifi'>('eth')
  const wifiPanel=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(tab==='wifi')return watchWifiMenu(wifiPanel.current!)
  },[tab])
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
                    <span className="num t-value" id="wifi-quick-ip"/>
                </div>
                <div className="tile" id="net-iface-ap">
                    <span className="tile-i"><svg className="i"><use href="#ri-broadcast-line"/></svg></span>
                    <div className="tile-m"><div className="t-section">{t('network.wifiAp')}</div><div><span className="state" id="ap-quick-status">-</span></div></div>
                    <span className="num t-value" id="ap-quick-clients"/>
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


                        <div className="net-wifi" hidden={tab!=="wifi"} id="net-tab-wifi" ref={wifiPanel}>
                            <WifiControls actions={actions}/>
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
