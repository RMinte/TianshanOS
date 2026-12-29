// Bundle the same TSX as the device with Vite. SSR is used for the DOM-free
// contract tests, while layout tests mount the real React components.
const path=require('node:path')
const {createRequire}=require('node:module')
const {pathToFileURL}=require('node:url')
const root=path.resolve(__dirname,'../../components/ts_webui/frontend')
const fromRoot=createRequire(path.join(root,'package.json'))
module.exports=async function buildWidgets(browser=false){
 const {build}=await import(pathToFileURL(fromRoot.resolve('vite')))
 const bundles=await build({root,configFile:false,publicDir:false,logLevel:'error',
  resolve:{alias:{'@':path.join(root,'src')}},
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false,target:'es2022',minify:false,
   lib:{entry:path.join(root,browser?'lab/widgets.tsx':'src/pages/Widgets.tsx'),name:'Views',formats:[browser?'iife':'cjs']},
   rolldownOptions:{external:browser?[]:['react','react-dom','react/jsx-runtime']}}})
 const code=[bundles].flat()[0].output.find(file=>file.type==='chunk').code
 if(browser)return code
 const mod={exports:{}}
 new Function('module','exports','require',code)(mod,mod.exports,fromRoot)
 const {createElement}=fromRoot('react')
 const {renderToStaticMarkup}=fromRoot('react-dom/server')
 return w=>renderToStaticMarkup(createElement(mod.exports.WidgetTile,{w}))
}
