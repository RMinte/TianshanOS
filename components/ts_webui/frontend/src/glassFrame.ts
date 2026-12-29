// A scroll lock changes inline styles, but never the theme. Only ignore the
// SDK's scroll properties, so even a concurrent palette change still repaints.
export function themeChanges(invalidate:()=>void){
 const scrollStyles=new Set(['overflow-x','overflow-y','scroll-behavior','scrollbar-gutter','--scrollbar-width'])
 const style=document.documentElement.style
 const paintStyle=()=>Array.from(style).filter(name=>!scrollStyles.has(name))
  .map(name=>name+':'+style.getPropertyValue(name)+'!'+style.getPropertyPriority(name)).join(';')
 let previous=paintStyle()
 return (records:MutationRecord[])=>{
  const next=paintStyle()
  if(next!==previous||records.some(record=>record.attributeName!=='style'))invalidate()
  previous=next
 }
}

// A new mirror has no previous image to compare. Its first thumbnail is
// needed only on the next update. Pack those reads together, without changing
// the full-resolution textures or the comparison used to start a fade.
export function firstReflections(){
 const sheet=document.createElement('canvas')
 sheet.width=512
 sheet.height=256
 const ctx=sheet.getContext('2d',{willReadFrequently:false})
 const pending:{x:number,y:number,w:number,h:number,pixels:Uint8ClampedArray}[]=[]
 let x=0,y=0,row=0,used=0
 function flush(){
  if(!pending.length)return
  let data:Uint8ClampedArray
  try{
   data=ctx!.getImageData(0,0,used,y+row).data
  }catch{
   // A failed thumbnail read must not stall the engine. Reset the bitmap
   // (clearRect alone cannot clear a canvas's origin-clean flag).
   sheet.width=512
   pending.length=x=y=row=used=0
   return
  }
  for(const tile of pending){
   for(let i=0;i<tile.h;i++){
    const start=((tile.y+i)*used+tile.x)*4
    tile.pixels.set(data.subarray(start,start+tile.w*4),i*tile.w*4)
   }
  }
  ctx!.clearRect(0,0,used,y+row)
  pending.length=x=y=row=used=0
 }
 function capture(from:HTMLCanvasElement,scale:number,read:(c:HTMLCanvasElement)=>Uint8ClampedArray|null){
  const w=Math.max(1,Math.round(from.width*scale))
  const h=Math.max(1,Math.round(from.height*scale))
  if(!ctx||w>sheet.width||h>sheet.height)return read(from)
  if(x+w>sheet.width){y+=row;x=row=0}
  if(y+h>sheet.height)flush()
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(from,0,0,from.width,from.height,x,y,w,h)
  const pixels=new Uint8ClampedArray(w*h*4)
  pending.push({x,y,w,h,pixels})
  x+=w
  row=Math.max(row,h)
  used=Math.max(used,x)
  return pixels
 }
 // With no engine frame due, read the last batch on its own. Reading it
 // synchronously stalls the frame that just painted the dialog.
 function finish(){
  if(pending.length)requestAnimationFrame(flush)
 }
 return {capture,flush,finish}
}
