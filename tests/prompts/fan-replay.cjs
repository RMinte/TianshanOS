// Run the same fan view and chart as the product in the host replay's clock
// and locale. No browser, device or second renderer is needed for the VM.
const path=require('node:path')
const {createRequire}=require('node:module')
const {pathToFileURL}=require('node:url')
const root=path.resolve(__dirname,'../../components/ts_webui/frontend')
const client=createRequire(path.join(root,'package.json'))
const {harness}=require('./harness.cjs')
let bundle
async function compile(){
 const {build}=await import(pathToFileURL(client.resolve('vite')))
 const result=await build({root,configFile:false,publicDir:false,logLevel:'error',
  resolve:{alias:{'@':path.join(root,'src')}},
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false,minify:false,target:'es2022',lib:{entry:path.join(root,'lab/fans.ts'),formats:['cjs']},
   rolldownOptions:{output:{codeSplitting:false},external:['react','react-dom','react/jsx-runtime']}}})
 return [result].flat()[0].output.find(file=>file.type==='chunk').code
}
module.exports=async language=>{
 const h=harness(language)
 await h.ready()
 h.load()
 const mod={exports:{}}
 const code=await (bundle??=compile())
 new Function('module','exports','require','t','Date',code)(mod,mod.exports,client,h.ctx.t,h.ctx.Date)
 const view=mod.exports
 const {createElement}=client('react')
 const {renderToStaticMarkup}=client('react-dom/server')
 const grid=h.el('fans-grid')
 const paint=()=>{grid.innerHTML=renderToStaticMarkup(createElement(view.Fans))}
 Object.assign(h.ctx.Tianshan,view,{
  renderFans(next){view.renderFans(next);paint()},
  patchFan(id,patch){view.patchFan(id,patch);paint()}
 })
 return h
}
