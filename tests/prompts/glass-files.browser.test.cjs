const {test}=require('node:test')
const assert=require('node:assert/strict')
const {open,capture,primary}=require('./glass-fixture.cjs')

function brightness(img){
 const samples=[]
 for(let y=3;y<img.height-3;y++)for(let x=3;x<img.width-3;x++){
  const [r,g,b]=img.rgb(x,y)
  samples.push(.213*r+.715*g+.072*b)
 }
 return Math.round(samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)])
}
async function centered(el){
 await el.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
}
async function checkedState(p,expected){
 const state=await p.evaluate(()=>{
  const all=document.querySelector('#select-all-cb')
  return [all.checked,all.indeterminate,...[...document.querySelectorAll('.file-row [role=checkbox]')].map(e=>e.getAttribute('aria-checked')==='true')]
 })
 assert.deepEqual(state,expected)
}
async function selectedView(p,idx){
 const group=p.locator('.files-view-group')
 await centered(group)
 await p.mouse.move(0,0)
 await p.waitForTimeout(550)
 const active=group.locator('button[aria-pressed=true]')
 assert.equal(await active.count(),1)
 assert(await active.evaluate((el,i)=>el.parentElement.querySelectorAll('button')[i]===el,idx))
 const img=await capture(p,active)
 let pixels=0
 for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
  const [r,g,b]=img.rgb(x,y)
  if(b-r>48&&b-g>15)pixels++
 }
 assert(pixels>16,'selected view lacks blue icon '+pixels)
}
for(const [width,mode,language]of [[320,'dark','en-US'],[390,'light','zh-CN'],[768,'light','en-US'],[1440,'light','zh-CN']]){
 test('File browser selection, independent actions and aligned columns '+width,async()=>{
  const p=await open('/files',width,mode,language)
  try{
   const act=async el=>width<720?el.tap():el.click()
   const eject=p.locator('#storage-controls [data-storage]')
   await centered(eject)
   const surface=brightness(await capture(p,eject))
   assert(mode==='dark'?surface<120:surface>180,'storage menu lightness '+surface)
   const writes=p.locator('.files-write-group button')
   await centered(writes.first())
   const [upload,create]=await writes.evaluateAll(list=>list.map(el=>{
    const b=el.getBoundingClientRect()
    return [b.left,b.right,b.y,el.hasAttribute('data-glass-host')]
   }))
   assert(upload[3]&&create[3]&&create[0]-upload[1]>=9&&create[2]===upload[2]&&create[1]<=width)
   const between=await writes.first().evaluate(e=>{
    const r=e.getBoundingClientRect()
    return document.elementFromPoint(r.right+5,r.y+r.height/2)?.closest('button')?.id??null
   })
   assert.equal(between,null)
   for(const [i,expected]of [[0,'#upload-modal'],[1,'#newfolder-modal']]){
    await act(writes.nth(i))
    await p.locator(expected).waitFor()
    assert.equal(await p.locator('[data-files-body-modal]:visible').count(),1)
    await p.keyboard.press('Escape')
    await p.locator(expected).waitFor({state:'hidden'})
   }
   await selectedView(p,0)
   const all=p.locator('#select-all-cb')
   const rows=p.locator('#file-list .file-row [role=checkbox]')
   await centered(rows.first())
   await p.waitForTimeout(360)
   const boxes=[await all.boundingBox(),await rows.first().boundingBox(),await rows.last().boundingBox()]
   for(const box of boxes)assert(box.x===boxes[0].x&&box.width===18&&box.height===18,JSON.stringify(boxes))
   const centers=await p.locator('#file-list .file-row').evaluateAll(list=>list.map(row=>{
    const c=row.querySelector('[role=checkbox]').getBoundingClientRect()
    const icon=row.querySelector('.file-ico').getBoundingClientRect()
    const size=row.querySelector('.file-size-col').getBoundingClientRect()
    const a=row.querySelector('.act').getBoundingClientRect()
    const tr=row.getBoundingClientRect()
    const y=b=>b.y+b.height/2
    return [icon.left-c.right,Math.abs(y(c)-y(tr)),Math.abs(y(size)-y(tr)),Math.abs(y(a)-y(tr)),tr.right-a.right]
   }))
   for(const [gap,row,size,action,edge] of centers)assert(gap>=8&&row<=1&&size<=1&&action<=1&&edge>=6,JSON.stringify(centers))
   const levels=[]
   for(const box of [all,rows.first(),rows.last()])levels.push(brightness(await capture(p,box)))
   assert(Math.max(...levels)-Math.min(...levels)<=4,JSON.stringify(levels))
   assert(mode==='dark'?levels[0]<70:levels[0]>241,JSON.stringify(levels))
   await act(rows.first())
   await p.waitForTimeout(440)
   await checkedState(p,[false,true,true,false])
   // A translucent selected row must not invert the panel sampled by
   // the optical toolbar. Inspect actual pixels while the row is hovered.
   const tools=p.locator('#file-list .file-row .act [role=toolbar]').first()
   await tools.hover()
   await p.waitForTimeout(450)
   const toolbar=brightness(await capture(p,tools))
   assert(mode==='dark'?toolbar<140:toolbar>168,'selected row tools lightness '+toolbar)
   await p.mouse.move(1,1)
   const middle=await capture(p,all)
   const [xr,xg,xb]=middle.rgb(9,9),[br,bg,bb]=middle.rgb(9,4)
   assert(xr>210&&xg>210&&xb>210&&bb-br>70,JSON.stringify({xr,xg,xb,br,bg,bb}))
   await all.focus()
   await p.keyboard.press('Space')
   await p.waitForTimeout(370)
   await checkedState(p,[true,false,true,true])
   const bar=p.locator('#batch-toolbar')
   await centered(bar)
   assert.deepEqual(await bar.locator('button').evaluateAll(list=>list.map(el=>{
    const r=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   })),[true,true,true])
   await act(bar.locator('button').last())
   await bar.waitFor({state:'hidden'})
   await checkedState(p,[false,false,false,false])
   await act(p.locator('.files-view-group button').last())
   await selectedView(p,1)
   await centered(all)
   await act(all)
   await p.waitForTimeout(370)
   await checkedState(p,[true,false,true,true])
   assert.equal(await p.locator('#file-list .data-table').evaluate(el=>el.scrollWidth-el.clientWidth),0)
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
  }finally{await p.close()}
 })
}
for(const [width,mode] of [[390,'light'],[320,'dark']]){
 test('SD acknowledgement matches empty and checked row caps and only enables the submit button '+width,async()=>{
  const p=await open('/files',width,mode)
  let writes=0
  try{
   await p.route('**/api/v1/storage/sd/inspect*',r=>r.fulfill({json:{code:0,data:{
    card_id:'TEST-001',capacity_bytes:32000000000,used_bytes:1234,free_bytes:31000000000,
    media_state:'mounted',mounted:true,actions:{format:true,fill:true},maintenance_locked:false,filesystem:'FAT32',missing_count:1,
    manifest:[{path:'backups',type:'dir',status:'missing'}]
   }}}))
   await p.route('**/api/v1/storage/sd/prepare*',r=>{writes++;return r.abort()})
   const menu=p.locator('#sd-manage-btn')
   await centered(menu)
   await menu.tap()
   await p.locator('[data-sd-action=format]').tap()
   const check=p.locator('#sd-format-ack [role=checkbox]')
   await check.waitFor()
   await centered(check)
   await p.waitForTimeout(580)
   const b=await check.boundingBox()
   assert.equal(b.width,18)
   const value=brightness(await capture(p,check))
   assert(mode==='dark'?value<70:value>241,JSON.stringify({mode,value}))
   const submit=p.locator('#sd-fmt-submit')
   assert(await submit.isDisabled())
   await check.tap()
   await p.waitForTimeout(520)
   assert(await check.isChecked())
   assert(await submit.isEnabled())
   await primary(p,check)
   await p.keyboard.press('Escape')
   await p.locator('#sd-format-dialog').waitFor({state:'hidden'})
   assert.equal(writes,0)
  }finally{await p.close()}
 })
}

for(const [width,mode] of [[320,'dark'],[1440,'light']]){
 test('Image picker corners, separators and keyboard focus follow the list '+width,async()=>{
  const p=await open('/',width,mode)
  try{
   let entries=[{name:'images',type:'dir'}]
   await p.route('**/api/v1/storage/list**',r=>r.fulfill({json:{code:0,data:{entries}}}))
   for(const total of [1,3]){
    await p.evaluate(()=>{openFilePickerFor('x','/sdcard/images')})
    const list=p.locator('#file-picker-list'),rows=list.locator('button.tr')
    await rows.nth(total-1).waitFor()
    await p.waitForTimeout(500)
    assert.equal(await rows.count(),total)
    const bounds=await list.boundingBox()
    for(let i=0;i<total;i++){
     const row=rows.nth(i)
     await row.hover()
     const style=await row.evaluate(el=>{
      const c=getComputedStyle(el)
      return [c.borderTopLeftRadius,c.borderTopRightRadius,c.borderBottomLeftRadius,c.borderBottomRightRadius,c.borderTopWidth].map(parseFloat)
     })
     const first=i===0,last=i===total-1
     assert.deepEqual(style.map(v=>v>0),[first,first,last,last,!first])
     const r=await row.boundingBox()
     assert(r.x>=bounds.x&&r.x+r.width<=bounds.x+bounds.width&&r.x+r.width<=width)
     await p.mouse.move(1,1)
     await p.keyboard.press('Tab')
     await row.focus()
     await p.waitForTimeout(200)
     assert(await row.evaluate(el=>el.matches(':focus-visible')))
     const frame=await capture(p,row)
     const blue=(x,y)=>{
      const [r,g,b]=frame.rgb(x,y)
      return b-r>60&&b>150&&b-g>14
     }
     const w=frame.width,h=frame.height
     for(const positions of [[2,h/2],[w-3,h/2],[w/2,2],[w/2,h-3]]){
      const [x,y]=positions
      assert([0,-1,1].some(d=>blue(x+d,y+d)),JSON.stringify({width,i,positions}))
     }
     if(first)assert(!blue(2,2)&&!blue(w-3,2))
     if(last)assert(!blue(2,h-3)&&!blue(w-3,h-3))
    }
    await p.keyboard.press('Escape')
    await p.locator('#file-picker-modal').waitFor({state:'detached'})
    entries=entries.concat([{name:'01.png',type:'file',size:12345},{name:'02.jpg',type:'file',size:24576}])
   }
  }finally{await p.close()}
 })
}
