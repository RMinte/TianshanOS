import {HomeDialog,HomeTitle,HomeBody,HomeClose,HomeFooter,HomeAction,HomeNumber} from '../HomeDialog'
import {GlassTabs,Switch,LensIcon} from '../ThemeControls'
import {CommitSwitch} from '../CommitSwitch'
import {TextField} from '../TextField'
import {ChoiceField} from '../ChoiceField'
import {useState,useRef,type ReactNode} from 'react'
import {model} from '../model'
import {GlassButton} from '@/components/liquid-glass'
import {LightRange} from './Lights'
import type {editorActions} from '../device/led/editor'

type Tab='effect'|'content'|'text'|'filter'|'colorcorrection'
type Range={key:string,label:string,min:number,max:number,value:number,unit:string}
type State={device:string,type:Tab,title:string,matrix:boolean,actions:typeof editorActions,
 effects:string[],effect:string,speed:number,color?:string,enabled?:boolean,filter:string,params:Range[],
 fonts?:string[],qr:boolean,cc?:{enabled:boolean,values:Record<string,number>}}
const editor=model<Partial<State>>({})
export const readLightEditor=editor.read
let revision=0
export function lightEditor(patch:Partial<State>|null){
 if(patch?.cc)revision++
 editor.update(patch)
}
const label=(key:string)=>t('ledPage.'+key)
const icon=(name:string)=><svg className="i" aria-hidden="true"><use href={'#ri-'+name+'-line'}/></svg>
export function Row({name,note,children,off}:{name:string,note?:string,children:ReactNode,off?:boolean}){
 return <div className={'row'+(off?' off':'')}><div className="rl">{name}{note&&<small>{note}</small>}</div><div className="rc">{children}</div></div>
}
export function Toggle({id,name,initial,change}:{id:string,name:string,initial:boolean,change?:(value:boolean)=>void}){
 const [on,set]=useState(initial)
 const input=useRef<HTMLInputElement>(null)
 return <Row name={name}><span className="rule-switch">
  <Switch checked={on} label={name} size="sm" onChange={value=>{
   if(input.current)input.current.checked=value
   set(value);change?.(value)
  }}/>
  <input hidden type="checkbox" readOnly checked={on} id={id} ref={input}/>
 </span></Row>
}
function Slider({id,name,initial,min,max,note,unit='',cc=false,change}:{id:string,name:string,initial:number,min:number,max:number,note?:string,unit?:string,cc?:boolean,change?:(n:number)=>void}){
 const [value,set]=useState(initial)
 return <Row name={name} note={note}>
  <LightRange id={id} label={name} value={value} min={min} max={max} onInput={n=>{set(n);change?.(n)}}/>
  <span id={id+'-val'} className="t-value num">{cc?(value/100).toFixed(2):value+unit}</span>
 </Row>
}
function Effects({device:d,actions:a,effects,enabled,effect,color,speed}:State){
 return <>
  <div className="grp"><Row name={label('deviceEnable')}>
   <CommitSwitch id={'modal-device-enabled-'+d} name={label('deviceEnable')} value={!!enabled} disabled={enabled===undefined}
     commit={on=>a.toggleLedFromModal(d,on)}/>
  </Row></div>
  <div className="gt">{label('animationGroup')}</div>
  <div className="effects-grid">{effects.length?effects.map(name=><GlassButton key={name} className={'effect-btn'+(effect===name?' on':'')} aria-pressed={name===effect}
   onClick={()=>a.selectEffectInModal(d,name)}>{a.effectDisplayName(name)}</GlassButton>):<span className="t-note">{label('noEffects')}</span>}</div>
  <div className="gw" id={'modal-effect-config-'+d} style={{display:effect?'block':'none'}}>
   <div className="gt">{label('settings')}</div>
   <div className="grp">
    <Row name={label('current')}><span className="t-value" id={'modal-effect-name-'+d}>{effect?a.effectDisplayName(effect):label('effectNotSelected')}</span></Row>
    <Row name={label('speed')}><LightRange id={'modal-effect-speed-'+d} label={label('speed')} min={1} max={100} value={speed} onInput={n=>a.updateEffectSliderValue(d,n)}/>
     <span className="t-value num" id={'modal-speed-val-'+d}>{speed}</span></Row>
    <div className="rows" id={'modal-color-row-'+d} style={{display:a.colorSupportedEffects.includes(effect)?'contents':'none'}}>
     <Row name={label('color')}><input aria-label={label('color')} className="swi" type="color" id={'modal-effect-color-'+d} value={color??a.defaultEffectColor(effect)}
      onChange={e=>{lightEditor({color:e.target.value});a.previewEffectFromModal(d)}}/></Row>
    </div>
   </div>
  </div>
  <div className="led-tools">
   <GlassButton size="md" onClick={()=>a.stopEffect(d)}>{icon('stop-circle')}{label('stop')}</GlassButton>
   <GlassButton size="md" onClick={()=>a.resetEffectFromModal(d)}>{icon('rollback')}{label('ccReset')}</GlassButton>
  </div>
 </>
}
function Content({actions:a,qr}:State){
 const bg=useRef<HTMLInputElement>(null)
 const pick=(id:string,el:HTMLElement)=>a.openFilePickerFor(id,'/sdcard/images',el)
 const browse=(id:string)=><GlassButton size="md" onClick={e=>pick(id,e.currentTarget)}>{icon('folder')}{label('browse')}</GlassButton>
 return <div className="grp">
  <Row name={t('common.type')}><GlassTabs size="md" aria-label={t('common.type')} value={qr?'qr':'image'} onValueChange={v=>a.changePanel({qr:v==='qr'})}
   options={[{value:'image',label:label('imageTab')},{value:'qr',label:<span data-action="modal-tab-qr">{label('qrTabSp')}</span>}]}/></Row>
  <div className="rows" id="modal-tab-image" style={{display:qr?'none':undefined}}>
   <Row name={t('automationPage.imagePath')}><TextField size="md" id="modal-image-path" className="field sm mono" defaultValue="/sdcard/images/" placeholder="/sdcard/images/..." aria-label={t('automationPage.imagePath')}/>{browse('modal-image-path')}</Row>
   <Toggle id="modal-image-center" initial name={label('centerDisplay')}/>
  </div>
  <div className="rows" id="modal-tab-qr" style={{display:qr?undefined:'none'}}>
   <Row name={label('contentGroup')}><TextField size="md" className="field" type="text" id="modal-qr-text" placeholder={label('enterTextOrUrl')} aria-label={label('enterTextOrUrl')}/></Row>
   <Row name={label('errorCorrection')}><ChoiceField className="field" id="modal-qr-ecc" defaultValue="M" aria-label={label('errorCorrection')}>
    {['L','M','Q','H'].map((v,i)=><option key={v} value={v}>{v} · {[7,15,25,30][i]}%</option>)}</ChoiceField></Row>
   <Row name={label('foregroundColor')}><input type="color" className="swi" id="modal-qr-fg" defaultValue="#ffffff" aria-label={label('foregroundColor')}/></Row>
   <Row name={label('backgroundImage')}><TextField size="md" className="field sm" ref={bg} id="modal-qr-bg-image" placeholder={label('noBackgroundImage')} aria-label={label('noBackgroundImage')} readOnly onClick={e=>pick(e.currentTarget.id,e.currentTarget)}/>
    {browse('modal-qr-bg-image')}<GlassButton size="md" aria-label={label('clear')} onClick={()=>{if(bg.current)bg.current.value=''}}>{icon('close')}</GlassButton></Row>
  </div>
 </div>
}
function TextPanel({actions:a,fonts}:State){
 const [auto,setAuto]=useState(true)
 const [align,setAlign]=useState('center')
 return <>
  <div className="gt">{label('textGroup')}</div>
  <TextField size="md" className="field w-full" type="text" id="modal-text-content" placeholder={label('enterTextToDisplay')} aria-label={label('enterTextToDisplay')}/>
  <div className="gt">{label('fontAndStyle')}</div>
  <div className="grp">
   <Row name={label('font')}><ChoiceField className="field sm" id="modal-text-font" aria-label={label('font')}>
    {!fonts?<option value="default">{t('common.default')}</option>:fonts.length?fonts.map(f=><option key={f} value={f.slice(0,f.lastIndexOf('.'))}>{f}</option>):<option value="">{t('filePage.noFonts')}</option>}</ChoiceField>
    <GlassButton size="lg" aria-label={label('refreshFonts')} onClick={()=>a.loadFontListForModal()}>{icon('refresh')}</GlassButton></Row>
   <Row name={label('alignment')}><GlassTabs size="md" aria-label={label('alignment')} value={align} onValueChange={setAlign}
    options={['left','center','right'].map(value=>({value,label:<span aria-label={label('align'+value[0].toUpperCase()+value.slice(1))}><LensIcon name={'align-'+value}/></span>}))}/>
    <input type="hidden" id="modal-text-align" value={align}/></Row>
   <Row name={label('color')}><input type="color" className="swi" id="modal-text-color" aria-label={label('color')} defaultValue="#00ff00"/></Row>
  </div>
  <div className="gt">{label('position')}</div>
  <div className="grp">
   <Toggle name={label('autoPosition')} id="modal-text-auto-pos" initial change={setAuto}/>
   {['x','y'].map(axis=><Row key={axis} name={axis.toUpperCase()} off={auto} note={auto&&axis==='x'?label('autoPosNote'):undefined}>
    <HomeNumber width={96} id={'modal-text-'+axis} min={0} max={255} defaultValue={0} disabled={auto} aria-label={axis.toUpperCase()}/></Row>)}
  </div>
  <div className="gt">{label('scroll')}</div>
  <div className="grp">
   <Row name={label('paramDirection')}><ChoiceField className="field" id="modal-text-scroll" defaultValue="left" aria-label={label('paramDirection')}>
    {['none','left','right','up','down'].map((v,i)=><option key={v} value={v}>{label('scroll'+['DirNone','Left','Right','Up','Down'][i])}</option>)}</ChoiceField></Row>
   <Row name={label('paramSpeed')}><HomeNumber width={96} id="modal-text-speed" min={1} max={100} defaultValue={50} aria-label={label('paramSpeed')}/></Row>
   <Toggle id="modal-text-loop" name={label('loopScroll')} initial/>
  </div>
 </>
}
export const filters=['pulse','breathing','blink','wave','scanline','glitch','rainbow','sparkle','plasma','sepia','posterize','contrast','invert','grayscale']
function Filters({actions:a,filter,params}:State){
 return <>
  <div className="gt">{label('filterGroup')}</div>
  <div className="filters-grid">{filters.map(key=><GlassButton key={key} className={'filter-btn'+(filter===key?' on':'')} data-filter={key} aria-pressed={filter===key}
   onClick={()=>a.selectFilterInModal(key)}>{label('filter'+key[0].toUpperCase()+key.slice(1))}</GlassButton>)}</div>
  <div className="gt">{label('settings')}</div>
  <div className="grp">
   <Row name={label('current')}><span id="modal-filter-name" className="t-value">{filter?a.filterDisplayName(filter):label('effectNotSelected')}</span></Row>
   <div className="rows" id="modal-filter-params">{params.length?params.map(p=><Slider key={filter+p.key} name={p.label} id={'modal-filter-'+p.key} min={p.min} max={p.max} initial={p.value} unit={p.unit}/>):<Row name={label('paramsRow')}><span className="t-note">{label('paramsVary')}</span></Row>}</div>
  </div>
 </>
}
function Correction({actions:a,cc}:State){
 const control=(key:string,name:string,note?:string)=><Slider id={'cc-'+key} name={name} min={key==='gamma'?10:0} max={key==='gamma'?400:200}
  note={note} cc initial={Math.round((cc?.values[key]??1)*100)} change={n=>a.updateCcSliderValue('cc-'+key+'-val',n/100)}/>
 return <div className="contents" inert={!cc}>
  <div className="grp"><Toggle name={label('ccEnable')} id="cc-enabled" initial={!!cc?.enabled} change={()=>a.previewColorCorrection()}/></div>
  <div className="gt">{label('ccWhiteBalanceTitle')}</div>
  <div className="grp cc-section">{control('wp-r',label('ccRed'))}{control('wp-g',label('ccGreen'))}{control('wp-b',label('ccBlue'))}</div>
  <div className="gt">{label('ccAdjust')}</div>
  <div className="grp cc-section">{control('gamma','Gamma',label('ccGammaNote'))}{control('brightness',label('ccBrightness'),label('ccBrightnessNote'))}{control('saturation',label('ccSaturation'),label('ccSaturationNote'))}</div>
  <div className="gt">{label('ccBackup')}</div>
  <div className="grp"><Row name={label('ccConfigFile')}>
   <GlassButton size="md" data-action="ccExport" title={label('ccExportTip')} onClick={()=>a.ccExport()}>{icon('sd-upload')}{label('ccExportSd')}</GlassButton>
   <GlassButton size="md" title={label('ccImportTip')} onClick={()=>a.ccImport()}>{icon('sd-download')}{label('ccImportSd')}</GlassButton>
  </Row></div>
 </div>
}
function applyPanel({type,actions:a,device,qr,filter}:State){
 switch(type){
 case 'effect':return a.applyEffectFromModal(device)
 case 'filter':if(filter)return a.applyFilterFromModal();return
 case 'content':return qr?a.generateQrCodeFromModal():a.displayImageFromModal()
 case 'text':return a.displayTextFromModal()
 case 'colorcorrection':return a.applyColorCorrection()
 }
}
function Footer({type,actions:a,qr,filter,cc}:State){
 const stop=(fn:()=>void)=><HomeAction onClick={fn}>{icon('stop-circle')}{label('stop')}</HomeAction>
 const reset=(fn:()=>void)=><HomeAction disabled={!cc} onClick={fn}>{icon('rollback')}{label('ccReset')}</HomeAction>
 switch(type){
 case 'effect':return <HomeClose type="submit" form="led-editor-form" className="primary" variant="solid">{icon('check-circle')}{label('ccApply')}</HomeClose>
 case 'filter':return <>{stop(()=>a.stopFilterFromModal())}<HomeClose type="submit" form="led-editor-form" className="primary" variant="solid" id="modal-apply-filter-btn" disabled={!filter}>{label('apply')}</HomeClose></>
 case 'content':return <HomeClose type="submit" form="led-editor-form" className="primary" variant="solid" id={qr?'led-foot-qr':'led-foot-image'}>
   {icon(qr?'qr-code':'image')}{label(qr?'generateQrCode':'displayImage')}
  </HomeClose>
 case 'text':return <>{stop(()=>a.stopTextFromModal())}<HomeClose type="submit" form="led-editor-form" className="primary" variant="solid">{label('display')}</HomeClose></>
 case 'colorcorrection':return <>{reset(()=>a.resetColorCorrection())}<HomeClose type="submit" form="led-editor-form" className="primary" variant="solid" data-action="applyColorCorrection" disabled={!cc}>{icon('check-circle')}{label('ccApply')}</HomeClose></>
 }
}
const panels={effect:Effects,content:Content,text:TextPanel,filter:Filters,colorcorrection:Correction}
const tabs={effect:'play',content:'qr-code',text:'text',filter:'color-filter',colorcorrection:'contrast'}
const tabName=(value:Tab)=>label((value==='colorcorrection'?'colorCorrection':value)+'Title')
function MatrixTabs({state:s}:{state:State}){
 return <div id="led-modal-tabs">
  <GlassTabs size="md" className="matrix-options" aria-label={s.title} value={s.type}
   onValueChange={value=>s.actions.openLedModal(s.device,value)}
   options={(Object.keys(tabs) as Tab[]).map(value=>{
    const text=tabName(value)
    return {value,'aria-label':text,label:<span title={text}><LensIcon name={tabs[value]}/><span>{text}</span></span>}
   })}/>
  {s.type!=='colorcorrection'&&<div className="matrix-selection t-note" aria-hidden="true">{tabName(s.type)}</div>}
 </div>
}
export function LightEditor(){
 const state=editor.useValue()
 if(!state.actions)return <div className="modal hidden" id="led-modal"/>
 const s=state as State
 const Panel=panels[s.type]
 return <HomeDialog id="led-modal" title={s.title} initialFocus="content" onDismiss={s.actions.closeLedModal}>
  <div className="sheet">
   <div className="sh"><HomeTitle>{s.title}</HomeTitle></div>
   <HomeBody id="led-editor-form" save={()=>applyPanel(s)}>
    {s.matrix&&<MatrixTabs state={s}/>}
    <div id="led-modal-pane"><Panel key={s.device+s.type+revision} {...s}/></div>
   </HomeBody>
   <HomeFooter className="sf"><Footer {...s}/></HomeFooter>
  </div>
 </HomeDialog>
}
