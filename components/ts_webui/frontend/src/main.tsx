export {selectAllState} from './pages/FileSelection'
export {setSheetOpen} from './SheetLayer'
import {clientActions} from './actions'
import {FormFeedback} from './FormFeedback'
export {editorNotice,formIssue} from './FormFeedback'
export {previewIcon,iconTab} from './IconPreview'
import {Brand} from './Brand'
import {ConnectionStatus,LanguageStatus,useStartupLabel} from './Startup'
export {connectionStatus,languageStatus} from './Startup'
export {setChecked} from './BooleanField'
import {Control} from './Control'
export {configureChoice} from './ChoiceField'
import {CardPreparation} from './pages/CardPreparation'
export {cardState} from './pages/CardPreparation'
export {blockDirectoryWrites,setDirectory,setFlash,thumbError} from './pages/FileDirectory'
export {operationSummary,appendSummary} from './OperationSummary'
import {FileDialogs} from './pages/FileDialogs'
export {fileDialogs,filePreview,uploadState,setCrumbs} from './pages/FileDialogs'
import {ActionEditor} from './pages/ActionEditor'
export {actionListFailure,actionFields,actionDraft,startAction,actionImages,imageOwner} from './pages/ActionEditor'
import {LightEditor} from './pages/LightEditor'
export {lightEditor,readLightEditor} from './pages/LightEditor'
export {bootTime} from './pages/System'
export {lightState,patchLight} from './pages/Lights'
export {bindDevice} from './actions'
import {HostDialogs} from './pages/HostDialogs'
export {hostPanel,offerHostRemoval,keyOutput} from './pages/HostDialogs'
export {commandDisplay} from './pages/Commands'
import {SystemDialogs,Footer} from './pages/SystemDialogs'
export {shutdownPanel,passwordPanel,timezonePanel} from './pages/SystemDialogs'
import {FanEditor,FanHelp} from './pages/FanEditor'
export {fanEditor,fanHelp} from './pages/FanEditor'
export {thermalChart,fanChartColors} from './pages/ThermalChart'
import {DeleteConfiguration} from './pages/DeleteConfiguration'
export {deletion} from './pages/DeleteConfiguration'
import {Configuration} from './pages/Configuration'
export {backupState,configuredVariables} from './pages/Configuration'
export {commandList,commandLamps} from './pages/CommandList'
import {SourceEditor} from './pages/SourceEditor'
export {sourceEditor,sourceProtocol,sourceDirectory,sourceSample,expandSample} from './pages/SourceEditor'
import {SourceVariables} from './pages/SourceVariables'
export {variableSheet} from './pages/SourceVariables'
export {sourceState} from './pages/Automation'
import {ServiceHistory,ServiceLog} from './pages/Actions'
export {serviceLog,serviceHistory,quickState,reorderQuick,applyQuickOrder,quickStarts,quickLamps} from './pages/Actions'
import {WidgetEditor} from './pages/WidgetEditor'
export {dismissHomeDialog} from './HomeDialog'
export {widgetPanel} from './pages/WidgetEditor'
export {widgets,readings,logLines} from './pages/Widgets'
import {Recovery} from './Recovery'
export {recovery} from './Recovery'
import {RuleEditor} from './pages/RuleEditor'
export {ruleEditor} from './pages/RuleEditor'
import {AccessDialog} from './pages/Access'
import {Account} from './pages/Resources'
export {resources} from './pages/Resources'
import {memory} from './Memory'
export {memory}
import {Variables} from './Variables'
export {pickVariable,closeVariables} from './Variables'
import {FilePicker} from './FilePicker'
export {browse,pickImage,closePicker,pickerActive} from './FilePicker'
import {Appearance,Language,UtilityButton,UtilityGroup} from './Preferences'
import {Notifications} from './Notifications'
export {notify,dismiss} from './Notifications'
import {Confirmations} from './Confirmation'
export {confirm,disposeQuestions} from './Confirmation'
import {Navigation} from './Navigation'
export {syncNavigation} from './Navigation'
import {PageOutlet} from './Pages'
export * from './Pages'
import './glass.css'
import './home-dialogs.css'
import './focus'
import {GlassDialog,GlassDialogContent,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {model} from './model'
import {useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {createPortal,flushSync} from 'react-dom'
import {LoginForm,gate} from './Login'
import {GlassStyles} from '@/components/liquid-glass'

export {gate}
const checkingAtBoot=document.documentElement.dataset.auth==='checking'
function AuthCrest(){
  return (
    <div className="auth-crest-row">
        <svg className="mark" viewBox="0 0 30 30" width="36" height="36" fill="none" aria-hidden="true">
            <path className="m-outer" d="M3 24 12 6l5 10 3-5 8 13H3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
            <path className="m-inner" d="m9 12 3 3 3-3M7 24l7-9 6 9" stroke="currentColor" strokeWidth="1.2"/>
        </svg>
        <svg className="wm" viewBox="0 -760 5636 900" height="26" aria-label="TianshanOS" fill="currentColor">
            <path d="M561 -700V-580H356V0H236V-580H30V-700H236H356H561ZM651 0V-500H771V0ZM651 -700H771V-580H651ZM1389 -501V0H1269V-250Q1269 -310 1227 -352Q1185 -394 1125 -394Q1096 -394 1069.5 -383Q1043 -372 1023 -352Q981 -310 981 -250Q981 -191 1023 -149Q1043 -128 1069.5 -117.5Q1096 -107 1125 -107Q1155 -107 1179 -117L1222 -10Q1176 13 1115 13Q1060 13 1013.5 -7.5Q967 -28 933 -64Q899 -100 880 -148Q861 -196 861 -250Q861 -305 880 -353Q899 -401 933 -437Q967 -473 1013.5 -493.5Q1060 -514 1115 -514Q1164 -514 1202 -499Q1240 -484 1269 -461V-501ZM1766 -514Q1815 -514 1855 -495.5Q1895 -477 1923.5 -444.5Q1952 -412 1967.5 -369Q1983 -326 1983 -277V0H1863V-277Q1863 -327 1828 -360Q1794 -394 1746 -394Q1697 -394 1663 -360Q1629 -326 1629 -277V0H1509V-500H1629V-462Q1656 -485 1690 -499.5Q1724 -514 1766 -514ZM2278 -310Q2290 -307 2318 -296Q2346 -285 2375.5 -265.5Q2405 -246 2427 -217Q2449 -188 2449 -148Q2449 -113 2437.5 -84Q2426 -55 2404 -33Q2382 -11 2350 1Q2318 13 2278 13Q2217 13 2164.5 -9Q2112 -31 2080 -63L2163 -146Q2189 -115 2218.5 -106Q2248 -97 2268 -97Q2299 -97 2314 -109Q2329 -121 2329 -138Q2329 -150 2319 -159Q2309 -168 2295.5 -174Q2282 -180 2268 -183.5Q2254 -187 2245 -190Q2233 -194 2204.5 -204Q2176 -214 2146.5 -233Q2117 -252 2095 -281Q2073 -310 2073 -351Q2073 -393 2087.5 -423.5Q2102 -454 2126 -474Q2150 -494 2181 -503.5Q2212 -513 2245 -513Q2296 -513 2331.5 -501Q2367 -489 2390 -475Q2416 -458 2434 -437L2350 -353Q2330 -379 2306 -391Q2282 -403 2255 -403Q2234 -403 2213.5 -393Q2193 -383 2193 -361Q2193 -349 2202 -340.5Q2211 -332 2224 -326.5Q2237 -321 2251.5 -317Q2266 -313 2278 -310ZM2806 -514Q2855 -514 2895 -495.5Q2935 -477 2963.5 -444.5Q2992 -412 3007.5 -369Q3023 -326 3023 -277V0H2903V-277Q2903 -301 2894 -322Q2885 -343 2868 -360Q2834 -394 2786 -394Q2737 -394 2703 -360Q2669 -326 2669 -277V0H2549V-700H2669V-460Q2696 -484 2730 -499Q2764 -514 2806 -514ZM3621 -501V0H3501V-250Q3501 -310 3459 -352Q3417 -394 3357 -394Q3328 -394 3301.5 -383Q3275 -372 3255 -352Q3213 -310 3213 -250Q3213 -191 3255 -149Q3275 -128 3301.5 -117.5Q3328 -107 3357 -107Q3387 -107 3411 -117L3454 -10Q3408 13 3347 13Q3292 13 3245.5 -7.5Q3199 -28 3165 -64Q3131 -100 3112 -148Q3093 -196 3093 -250Q3093 -305 3112 -353Q3131 -401 3165 -437Q3199 -473 3245.5 -493.5Q3292 -514 3347 -514Q3396 -514 3434 -499Q3472 -484 3501 -461V-501ZM3998 -514Q4047 -514 4087 -495.5Q4127 -477 4155.5 -444.5Q4184 -412 4199.5 -369Q4215 -326 4215 -277V0H4095V-277Q4095 -327 4060 -360Q4026 -394 3978 -394Q3929 -394 3895 -360Q3861 -326 3861 -277V0H3741V-500H3861V-462Q3888 -485 3922 -499.5Q3956 -514 3998 -514ZM4659 -595Q4610 -595 4566 -576.5Q4522 -558 4487 -523Q4452 -488 4433.5 -444Q4415 -400 4415 -351Q4415 -302 4433.5 -257.5Q4452 -213 4487 -178Q4522 -143 4566 -125Q4610 -107 4659 -107Q4708 -107 4752.5 -125Q4797 -143 4832 -178Q4867 -213 4885 -257.5Q4903 -302 4903 -351Q4903 -400 4885 -444Q4867 -488 4832 -523Q4797 -558 4752.5 -576.5Q4708 -595 4659 -595ZM4659 -715Q4734 -715 4800.5 -686.5Q4867 -658 4916.5 -608.5Q4966 -559 4994.5 -492.5Q5023 -426 5023 -351Q5023 -276 4994.5 -209.5Q4966 -143 4916.5 -93.5Q4867 -44 4800.5 -15.5Q4734 13 4659 13Q4584 13 4517.5 -15.5Q4451 -44 4401.5 -93.5Q4352 -143 4323.5 -209.5Q4295 -276 4295 -351Q4295 -426 4323.5 -492.5Q4352 -559 4401.5 -608.5Q4451 -658 4517.5 -686.5Q4584 -715 4659 -715ZM5596 -200Q5596 -151 5580 -111.5Q5564 -72 5534.5 -44.5Q5505 -17 5463 -2Q5421 13 5369 13Q5286 13 5221 -13.5Q5156 -40 5114 -74L5197 -157Q5230 -127 5271 -111Q5296 -101 5318 -98Q5340 -95 5354 -95Q5380 -95 5401.5 -101.5Q5423 -108 5439 -119Q5473 -144 5473 -185Q5473 -210 5455 -230Q5441 -246 5419 -256Q5401 -266 5381 -272Q5361 -278 5345 -283Q5340 -285 5336 -285.5Q5332 -286 5329 -288Q5327 -288 5323 -290Q5302 -296 5262.5 -311Q5223 -326 5184 -352Q5093 -413 5093 -502Q5093 -561 5113.5 -601.5Q5134 -642 5167 -667.5Q5200 -693 5240.5 -704Q5281 -715 5320 -715Q5392 -715 5441 -698Q5490 -681 5519 -664Q5534 -655 5544.5 -646.5Q5555 -638 5563 -631L5478 -545Q5451 -572 5423 -586Q5381 -606 5335 -606Q5315 -606 5295 -601Q5275 -596 5260 -588Q5216 -561 5216 -517Q5216 -490 5234 -471Q5247 -456 5270 -444Q5289 -434 5310 -428Q5331 -422 5349 -417L5361 -414Q5366 -412 5380 -408Q5394 -404 5413 -396Q5432 -388 5454.5 -377Q5477 -366 5499 -351Q5596 -287 5596 -200Z"/>
        </svg>
    </div>
  )
}
function ActivationBanner(){
  const label=useStartupLabel()
  return (
    <div id="act-banner-wrap" className="act-banner-wrap style-full" role="status" aria-live="polite" hidden>
        <div className="act-banner">
            <div className="act-banner-main">
                <span className="act-dot" aria-hidden="true"></span>
                <div className="act-copy">
                    <span className="act-title">{label('activation.title')}</span>
                    <span className="act-sep" aria-hidden="true">·</span>
                    <span className="act-desc">{label('activation.description')}</span>
                </div>
            </div>
            <Control type="button" className="btn sm act-cta" id="act-cta" onClick={()=>clientActions.activateDevice()}><svg className="i" aria-hidden="true"><use href="#ri-shield-check-line"/></svg><span>{label('activation.go')}</span></Control>
        </div>
    </div>
  )
}
const activation=model({open:false})
export function activationPrompt(open:boolean){activation.update({open})}
function ActivationDialog(){
 const label=useStartupLabel()
 const {open}=activation.useValue()
 const activate=useRef(false)
 return <GlassDialog open={open} onOpenChange={activationPrompt} onOpenChangeComplete={shown=>{
  if(!shown&&activate.current){activate.current=false;clientActions.activateDevice()}
 }}>
  <GlassDialogContent id="act-modal" className="home-dialog" initialFocus="#act-modal-later" aria-describedby="act-modal-body">
   <GlassDialogTitle id="act-modal-title"><span className="act-dot" aria-hidden="true"/>{label('activation.title')}</GlassDialogTitle>
   <p id="act-modal-body">{label('activation.body')}</p>
   <GlassDialogFooter>
    <GlassDialogClose id="act-modal-later">{label('activation.later')}</GlassDialogClose>
    <GlassDialogClose id="act-modal-go" variant="solid" onClick={()=>{activate.current=true}}>{label('activation.activate')}</GlassDialogClose>
   </GlassDialogFooter>
  </GlassDialogContent>
 </GlassDialog>
}
function Checking(){
  const label=useStartupLabel()
  return (
    <div id="auth-check" role="status">
        {checkingAtBoot&&<AuthCrest/>}
        <span>{label('login.connecting','正在连接设备…','Connecting to the device…')}</span>
    </div>
  )
}
function LoginThemeButton(){
  const label=useStartupLabel()
  return (
    <UtilityButton className="theme-btn" type="button" onClick={()=>toggleTheme()} title={label('common.switchTheme')} aria-label={label('common.switchTheme','切换外观 / Toggle Theme')}>
        <svg className="i icon-moon" aria-hidden="true"><use href="#ri-moon-line"/></svg>
        <svg className="i icon-sun" aria-hidden="true"><use href="#ri-sun-line"/></svg>
    </UtilityButton>
  )
}
function Workbench(){
  return <>
    <GlassStyles/>
    <FormFeedback/>
    <Confirmations/>
    <Recovery/>
    <Notifications/>
    <LanguageStatus/>
    <canvas id="dot-canvas" className="auth-dot-canvas" aria-hidden="true"></canvas>
    <div id="app">
        <header className="header">
            <Brand/>
            <Navigation/>
            <UtilityGroup className="user-menu header-glass">
                <ConnectionStatus/>
                <Appearance/>
                <div className="lang-switch" id="lang-switch"><Language/></div>
                <Account/>
            </UtilityGroup>
        </header>

        <main className="main">
            <ActivationBanner/>
            <PageOutlet/>
        </main>

        <Footer/>
    </div>

    <ActivationDialog/>

    <Checking/>

    <div id="login-modal" className={checkingAtBoot?'modal auth-gate hidden':'modal auth-gate'} role="main" aria-labelledby="auth-heading" inert>
        <UtilityGroup className="auth-tools g-ctl">
            <LoginThemeButton/>
            <Language login/>
        </UtilityGroup>

        <div className="auth-spacer" aria-hidden="true"></div>

        <section className="auth-stage" aria-labelledby="auth-heading">
            <h1 id="auth-heading" className="sr-only">TianshanOS</h1>

            <div className="auth-crest">
                <AuthCrest/>
            </div>

            <LoginForm/>
        </section>

        <Footer login/>
    </div>


    <LightEditor/>
    <ActionEditor/>
    <FileDialogs/>
    <CardPreparation/>


    <FilePicker/>
    <Variables/>
    <RuleEditor/>
    <WidgetEditor/>
    <ServiceHistory/>
    <ServiceLog/>
    <AccessDialog/>


    <memory.View/>


    <SourceVariables/>
    <SourceEditor/>
    <Configuration/>
    <FanEditor/>
    <FanHelp/>
    <DeleteConfiguration/>


    <SystemDialogs/>
    <HostDialogs/>

  </>
}
const root=createRoot(document.getElementById('ts-root')!)
flushSync(()=>root.render(createPortal(<Workbench/>,document.body)))
export {updateVersion} from './UpdateBadge'
export {publishNetwork} from './pages/NetworkControls'
export {networkDialog} from './pages/NetworkDialogs'
export {automationState} from './pages/AutomationBar'
export {commandOptions,configureCommand} from './pages/CommandFields'
export {setLogs,logLevel,resetTerminal,terminalState} from './pages/Terminal'
export {renderFans,patchFan,fanState} from './pages/Fans'
export {fileTools} from './pages/FileTools'

export {otaPatch,otaChoice,otaProgress} from './pages/OtaControls'

export {accessState} from './pages/Access'
export {rulesState} from './pages/Rules'
export {protect} from './pages/Protection'
export {licenseState,keyOperation} from './pages/SecurityForms'
export {trust} from './pages/Trust'
