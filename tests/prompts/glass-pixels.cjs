// Decode the composited page, including the SDK canvas and any overlapping
// layers. CSS background/color values alone do not describe those pixels.
const assert=require('node:assert/strict')
async function capture(page,locator){
 const rect=await locator.boundingBox()
 assert(rect&&rect.width>0&&rect.height>0,'missing painted area')
 const left=Math.floor(rect.x),top=Math.floor(rect.y)
 const clip={x:left,y:top,width:Math.ceil(rect.x+rect.width)-left,height:Math.ceil(rect.y+rect.height)-top}
 const png=await page.screenshot({clip,scale:'css',type:'png'})
 const {width,height,bytes}=await page.evaluate(async data=>{
  const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}))
  const {width,height}=image
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d')
  ctx.drawImage(image,0,0)
  image.close()
  const rgba=ctx.getImageData(0,0,width,height).data
  let binary=''
  for(let i=0;i<rgba.length;i+=16384)binary+=String.fromCharCode(...rgba.subarray(i,i+16384))
  return {width,height,bytes:btoa(binary)}
 },png.toString('base64'))
 const pixels=Buffer.from(bytes,'base64')
 const rgb=(x,y)=>{
  x=Math.floor(x);y=Math.floor(y)
  assert(x>=0&&x<width&&y>=0&&y<height,'sample outside '+width+'×'+height)
  const i=(y*width+x)*4
  return [pixels[i],pixels[i+1],pixels[i+2]]
 }
 return {width,height,rgb,left,top,png}
}
const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb)
async function primary(p,button){
 const img=await capture(p,button)
 let blue=0
 for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
  const [r,g,b]=img.rgb(x,y)
  if(b>135&&b-r>95&&b-g>42)blue++
 }
 assert(blue>img.width*img.height*.22,'missing primary fill '+blue+' / '+img.width*img.height)
}
module.exports={capture,chroma,primary}
