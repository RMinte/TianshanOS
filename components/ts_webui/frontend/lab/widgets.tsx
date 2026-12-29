import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {WidgetGrid,WidgetScope,type WidgetActions} from '../src/pages/Widgets'
export {widgets,readings,logLines} from '../src/pages/Widgets'

export function mount(element:HTMLElement,actions:WidgetActions){
 const root=createRoot(element)
 flushSync(()=>root.render(<WidgetScope value={actions}><WidgetGrid/></WidgetScope>))
}
