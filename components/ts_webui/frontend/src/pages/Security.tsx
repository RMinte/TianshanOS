import {SheetLayer} from '../SheetLayer'
import {Control} from '../Control'
import {Identity,Keys,Hosts,Fingerprints} from './Trust'
import {Protection} from './Protection'
import {createPortal} from 'react-dom'
import type {SyntheticEvent} from 'react'
import {Accounts,GenerateKey,HostKey,ImportLicense} from './SecurityForms'
export function SecurityPage({actions,data}: {
  actions: Record<'closeConnections'|'showGenerateKeyModal'|'hideLicenseImportModal'|'preventDefault'|'handleLicenseFileDrop', (event: SyntheticEvent)=>void>
  data: { root:boolean, secText4: string, secText9: string, secText10: string, secText13: string, secText14: string, secText18: string, secText19: string }
}) {
  return (
<div className="page page-security">
            <Identity/>
            <Protection/>
            {data.root&&<Accounts/>}
            {createPortal(<SheetLayer cancel=".xbtn" persistent id="sec-ssh-trust" onClick={e=>{if(e.currentTarget===e.target)actions.closeConnections(e)}} aria-labelledby="remote-dialog-title">
              <div className="sheet m-float" style={{"width": "920px"}}>
                <div className="sh"><span className="st" id="remote-dialog-title">{data.secText4}</span>
                  <Control className="btn sm icon round xbtn" aria-label={t('common.close')} data-remote-close onClick={actions.closeConnections}><svg className="i"><use href="#ri-close-line"/></svg></Control>
                </div>
                <div className="sb">
                <div className="sec-group-body">
                    <div>
                        <div className="sec-h">
                            <span className="t-section sec-t">{t('security.keyManagement')}</span>
                            <div className="acts"><Control className="btn sm" onClick={actions.showGenerateKeyModal}><svg className="i"><use href="#ri-add-line"/></svg>{t('securityPage.generateNewKey')}</Control></div>
                        </div>
                        <div className="card data-table cols-keys" style={{"padding": "0"}}>
                            <div className="tr th cols-keys"><div>{data.secText9}</div><div>{data.secText10}</div><div className="ta-r">{t('securityPage.keysTableActions')}</div></div>
                            <Keys/>
                        </div>
                    </div>
                    <div>
                        <div className="sec-h">
                            <span className="t-section sec-t">{t('securityPage.deployedHosts')}</span>
                        </div>
                        <div className="card data-table cols-hosts" style={{"padding": "0"}}>
                            <div className="tr th cols-hosts"><div>{data.secText13}</div><div>{data.secText14}</div><div className="ta-r">{t('securityPage.keysTableActions')}</div></div>
                            <Hosts/>
                        </div>
                    </div>
                    <div>
                        <div className="sec-h"><span className="t-section sec-t" title={t('securityPage.fingerprintHint')}>{t('securityPage.knownHostFingerprints')}</span><div className="acts"></div></div>
                        <div className="card data-table cols-known" style={{"padding": "0"}}>
                            <div className="tr th cols-known"><div>{data.secText18}</div><div>{data.secText19}</div><div className="ta-r">{t('securityPage.keysTableActions')}</div></div>
                            <Fingerprints/>
                        </div>
                    </div>
                </div>
                </div>
              </div>
            </SheetLayer>, document.body)}

            {createPortal(<SheetLayer cancel="#keygen-close" aria-label={t('securityPage.generateNewKey')} persistent id="keygen-modal"><GenerateKey/></SheetLayer>, document.body)}


            {createPortal(<SheetLayer cancel=".sf button:not(.primary)" aria-label={t('securityPage.deployKeyBrief')} persistent id="deploy-key-modal"><HostKey/></SheetLayer>, document.body)}


            {createPortal(<SheetLayer cancel=".sf button:not(.primary)" aria-label={t('securityPage.revokeKeyTitle')} persistent id="revoke-key-modal"><HostKey revoke/></SheetLayer>, document.body)}

            {createPortal(<SheetLayer cancel=".xbtn" aria-label={t('securityPage.dlModalTitle')} persistent id="license-import-modal" onClick={e=>{if(e.target===e.currentTarget)actions.hideLicenseImportModal(e)}} onDragOver={actions.preventDefault} onDrop={actions.handleLicenseFileDrop}><ImportLicense/></SheetLayer>, document.body)}
        </div>
  )
}
