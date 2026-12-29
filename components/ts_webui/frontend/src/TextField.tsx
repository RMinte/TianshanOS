import type {ComponentProps,CSSProperties} from 'react'
import {GlassInput} from '@/components/liquid-glass/glass-input'

type Props=Omit<ComponentProps<typeof GlassInput>,'style'|'size'|'className'>&{className?:string,style?:CSSProperties,size?:'sm'|'md'}
export function TextField({className='',style,size='sm',...props}:Props){
 const tokens=className.split(' ')
 const layout=tokens.filter(c=>['flex-1','w-full','col-span-full'].includes(c)).join(' ')
 const input=tokens.filter(c=>!['field','sm','flex-1','w-full','col-span-full'].includes(c)).join(' ')
 return <span className={'text-field '+layout} style={style}>
  <GlassInput size={size} clearLabel={t('common.clear')} className="!w-full min-w-0" inputClassName={input} {...props}/>
 </span>
}
