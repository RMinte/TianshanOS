import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import './style.css'
import {GlassButton,GlassActionButton,GlassButtonGroup,GlassButtonGroupItem,GlassTabs,GlassSlideToConfirm,GlassBadge,GlassCard,GlassStyles} from '@/components/liquid-glass'
import {GlassTabBar} from '@/components/liquid-glass/glass-tab-bar'
import {GlassDropdownMenu,GlassDropdownMenuTrigger,GlassDropdownMenuItem,GlassDropdownMenuContent} from '@/components/liquid-glass/glass-dropdown-menu'
import {GlassPopover,GlassPopoverTrigger,GlassPopoverTitle,GlassPopoverClose,GlassPopoverContent} from '@/components/liquid-glass/glass-popover'
import {GlassMenu,GlassMenuTrigger,GlassMenuContent,GlassMenuCheckboxItem} from '@/components/liquid-glass/glass-menu'
import {GlassDialog,GlassDialogContent,GlassDialogTrigger,GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassAccordion,GlassAccordionList,GlassAccordionItem,GlassAccordionContent,GlassAccordionTrigger} from '@/components/liquid-glass/glass-accordion'
import {GlassSearch} from '@/components/liquid-glass/glass-search'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {GlassDateReel} from '@/components/liquid-glass/glass-date-reel'
import {GlassToaster,toast} from '@/components/liquid-glass/glass-toast'
import {sweepFrom,sweepPage} from '@/components/liquid-glass/glass-sweep'
import RangeSlider from '@/components/liquid-glass/controls/RangeSlider'
import Checkbox from '@/components/liquid-glass/controls/Checkbox'
import Switch from '@/components/liquid-glass/controls/Switch'

const kind=location.search.slice(1)
const options=['System','Files','Network'].map((label,i)=>({label,value:label,icon:<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r={6+i} fill="none" stroke="currentColor" strokeWidth="2"/></svg>}))
const work=()=>new Promise<void>(done=>setTimeout(done,650))
function Example(){
 const [value,set]=useState('System')
 const [changed,change]=useState(false)
 switch(kind){
 case 'button':return <GlassButton>Refresh</GlassButton>
 case 'action-button':return <GlassActionButton onAction={work} pendingLabel="Checking" successLabel="Checked">Check</GlassActionButton>
 case 'tabs':return <GlassTabs aria-label="Section" options={options} value={value} onValueChange={set}/>
 case 'tab-bar':return <GlassTabBar aria-label="Section" items={options} value={value} onValueChange={set}/>
 case 'badge':return <GlassBadge>New</GlassBadge>
 case 'slide-to-confirm':return <GlassSlideToConfirm onConfirm={work} pendingLabel="Waiting" successLabel="Done">Slide to confirm</GlassSlideToConfirm>
 case 'card':return <GlassCard className="w-64 p-6">Memory<br/>128 / 320 KB</GlassCard>
 case 'slider':return <RangeSlider label="Fan" value={40}/>
 case 'switch':return <Switch label="Enable"/>
 case 'checkbox':return <Checkbox label="Include WebUI"/>
 case 'select':return <GlassSelect label="Section" defaultValue="System" options={options}/>
 case 'button-group':return <GlassButtonGroup aria-label="Tools">{options.map(item=><GlassButtonGroupItem key={item.value} aria-label={item.label}>{item.icon}</GlassButtonGroupItem>)}</GlassButtonGroup>
 case 'dropdown-menu':return <GlassDropdownMenu><GlassDropdownMenuTrigger>Files</GlassDropdownMenuTrigger><GlassDropdownMenuContent><GlassDropdownMenuItem>Rename</GlassDropdownMenuItem><GlassDropdownMenuItem>Copy</GlassDropdownMenuItem></GlassDropdownMenuContent></GlassDropdownMenu>
 case 'popover':return <GlassPopover><GlassPopoverTrigger>Details</GlassPopoverTrigger><GlassPopoverContent><GlassPopoverTitle>Usage</GlassPopoverTitle><GlassPopoverClose>Close</GlassPopoverClose></GlassPopoverContent></GlassPopover>
 case 'menu':return <GlassMenu><GlassMenuTrigger>Options</GlassMenuTrigger><GlassMenuContent><GlassMenuCheckboxItem value="show">Show hidden files</GlassMenuCheckboxItem></GlassMenuContent></GlassMenu>
 case 'search':return <GlassSearch label="Search" placeholder="Search" layers={options.map(item=>({...item,items:options}))}/>
 case 'input':return <GlassInput aria-label="Name" placeholder="Name"/>
 case 'dialog':return <GlassDialog><GlassDialogTrigger>Review</GlassDialogTrigger><GlassDialogContent><GlassDialogTitle>Save changes?</GlassDialogTitle><GlassDialogFooter><GlassDialogClose>Cancel</GlassDialogClose><GlassDialogClose variant="solid">Save</GlassDialogClose></GlassDialogFooter></GlassDialogContent></GlassDialog>
 case 'accordion':return <GlassAccordion><GlassAccordionList>{options.map(item=><GlassAccordionItem value={item.value} key={item.value}><GlassAccordionTrigger>{item.label}</GlassAccordionTrigger><GlassAccordionContent>Sample device</GlassAccordionContent></GlassAccordionItem>)}</GlassAccordionList></GlassAccordion>
 case 'toast':return <><GlassToaster side="bottom" align="center" offset={64}/><button onClick={()=>toast.success('Saved')}>Save</button></>
 case 'date-reel':return <GlassDateReel aria-label="Time" mode="time" defaultValue="12:30"/>
 case 'sweep':return <button onClick={event=>{const done=()=>change(true);if(!sweepPage({...sweepFrom(event.currentTarget),work:work(),change:done}))done()}}>{changed?'Signed in':'Sign in'}</button>
 default:throw Error('Unknown case')
 }
}
createRoot(document.getElementById('test')!).render(<main><GlassStyles/><div id="subject"><Example/></div></main>)
