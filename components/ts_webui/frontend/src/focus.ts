// A pointer-opened dialog can move focus programmatically, and even a
// mouse-focused text field matches :focus-visible. Track navigation, not
// whether a user has a particular accessibility setting.
const root=document.documentElement
function keyboard(active:boolean){
 if(root.hasAttribute('data-keyboard-nav')!==active)root.toggleAttribute('data-keyboard-nav',active)
}
document.addEventListener('pointerdown',()=>keyboard(false),true)
document.addEventListener('keydown',event=>{
 if(event.isComposing||event.metaKey||event.altKey||event.ctrlKey)return
 if(event.key==='Tab')return keyboard(true)
 if(event.target instanceof HTMLElement && (event.target.isContentEditable ||
   event.target.matches('textarea,input:not([type=range],[type=radio],[type=checkbox],[type=button],[type=submit])')))return
 if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','Enter',' '].includes(event.key))keyboard(true)
},true)
export {}
