import type {ComponentProps,ReactNode} from 'react'
import {GlassDialogTitle,GlassDialogFooter,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import './dialogs.css'

export function DialogHeading({children}:{children:ReactNode}){
 return <div className="dialog-heading">
  <GlassDialogTitle className="st">{children}</GlassDialogTitle>
  <GlassDialogClose className="xbtn" aria-label={t('common.close')}><svg className="i" aria-hidden="true"><use href="#ri-close-line"/></svg></GlassDialogClose>
 </div>
}
export function DialogActions({className='',...props}:ComponentProps<typeof GlassDialogFooter>){
 return <GlassDialogFooter className={'dialog-actions '+className} {...props}/>
}
export function DialogClose({variant='quiet',className='',...props}:ComponentProps<typeof GlassDialogClose>){
 return <GlassDialogClose variant={variant} className={'dialog-choice '+variant+' '+className} {...props}/>
}
