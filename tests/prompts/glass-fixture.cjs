const {before,after}=require('node:test')
const {chromium}=require('playwright')
const {root}=require('./harness.cjs')
const {startFixture,pageUrl}=require('../macos27-r2/lib.cjs')
const {capture,primary,chroma}=require('./glass-pixels.cjs')
let server,browser
before(async()=>{server=await startFixture(root);browser=await chromium.launch({channel:'chrome'})})
after(async()=>{await browser?.close();await server?.stop()})
function isLocal(url){return url.origin===server.origin}
function urlFor(route,lang,role='root'){return pageUrl(server.origin,route,{role,lang})}
async function newPage(options){
 const p=await browser.newPage(options)
 await p.route('**/*',r=>isLocal(new URL(r.request().url()))?r.continue():r.abort())
 return p
}
async function open(route='/',width=1280,mode='light',lang=width<720?'en-US':'zh-CN',setup){
 const mobile=width<720
 const p=await newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,colorScheme:mode})
 p.setDefaultTimeout(6500)
 if(setup)await setup(p)
 await p.goto(urlFor(route,lang))
 await p.locator('.page').first().waitFor()
 await p.waitForTimeout(500)
 return p
}
module.exports={open,primary,capture,chroma,urlFor,isLocal,newPage}
