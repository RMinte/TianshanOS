// Select through the same glass popup a user sees. The hidden field gives us
// the exact localized text, including names supplied by the simulated device.
const assert=require('node:assert/strict')
async function choose(field,wanted){
 const page=field.page()
 const expected=typeof wanted==='object'?wanted:{value:String(wanted)}
 // Lists such as SSH commands arrive after the host selection.
 await field.evaluate((el,wanted)=>new Promise((resolve,reject)=>{
  const deadline=performance.now()+4000
  const check=()=>{
   const ready=Array.from(el.options).some(o=>wanted.label!==undefined?o.label===wanted.label:o.value===wanted.value)
   if(ready)resolve()
   else if(performance.now()>deadline||!el.isConnected)reject(Error('Choice unavailable '+JSON.stringify(wanted)+' in '+el.outerHTML.slice(0,500)))
   else requestAnimationFrame(check)
  }
  check()
 }),expected)
 const option=await field.evaluate((el,expected)=>{
  const item=Array.from(el.options).find(o=>expected.label!==undefined?o.label===expected.label:o.value===expected.value)
  if(!item)throw Error('Missing '+JSON.stringify(expected)+' in '+el.outerHTML.slice(0,500))
  return {label:item.label,value:item.value,disabled:item.disabled}
 },expected)
 assert.equal(option.disabled,false)
 const trigger=field.locator('..').locator('button[aria-expanded]').first()
 await trigger.click()
 const target=page.getByRole('option',{name:option.label,exact:true})
 await target.waitFor({state:'visible',timeout:4000})
 assert.equal(await target.isDisabled(),false)
 await target.click()
 // An exiting list can still contain a second option with the same label.
 await target.waitFor({state:'hidden',timeout:4000})
}
module.exports={choose}
