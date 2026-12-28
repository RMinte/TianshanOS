const {before,after}=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {root}=require('./harness.cjs')
const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
const {capture,primary}=require('./glass-pixels.cjs')
let server,browser
before(async()=>{server=await startFixture(root);browser=await chromium.launch({channel:'chrome'})})
after(async()=>{await browser?.close();await server?.stop()})
async function open(route='/',width=1280,mode='light',lang=width<720?'en-US':'zh-CN',setup){
 const mobile=width<720
 const p=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,colorScheme:mode})
 p.setDefaultTimeout(6500)
 await p.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort())
 if(setup)await setup(p)
 await p.goto(pageUrl(server.origin,route,{role:'root',lang}))
 await p.locator('.page').first().waitFor()
 await p.waitForTimeout(500)
 return p
}
function urlFor(route,lang){return pageUrl(server.origin,route,{role:'root',lang})}
module.exports={open,primary,capture,urlFor}
