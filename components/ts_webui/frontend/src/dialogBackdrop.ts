// The pane itself still refracts the dashboard. Its controls see the form,
// without copying each other's optical buffers back into their own texture.
export function dialogBackdrop(anchor:Element|null){
 return anchor?.parentElement?.closest('.home-dialog > *, .network-dialog > *') ?? document.body
}
export function skipGlass(el:Element){
 return el.hasAttribute('data-glass-skip') ||
  ((el.hasAttribute('data-glass-host')||el.localName==='canvas')&&!!el.closest('.home-dialog, .network-dialog'))
}
