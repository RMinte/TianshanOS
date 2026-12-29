import {parseAst} from 'rolldown/parseAst'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

const files=readdirSync('src',{recursive:true}).map(p=>p.replaceAll('\\','/')).filter(p=>!p.startsWith('components/')).sort()
const components={},controls=[],effects=[]
const markup=new Set(['innerHTML','outerHTML','insertAdjacentHTML','dangerouslySetInnerHTML'])
function visit(node,check){
 if(!node?.type)return
 check(node)
 for(const child of Object.values(node)){
  if(Array.isArray(child))child.forEach(item=>visit(item,check))
  else if(child?.type)visit(child,check)
 }
}
function inspect(file,s,lang){
 const startup=file==='index.html'
 const base=file.split('/').at(-1).split('.')[0]
 const lineOf=n=>s.slice(0,n.start).split('\n').length
 const ast=parseAst(s,{lang},file)
 visit(ast,n=>{
  if(n.type==='MemberExpression'){
   const key=n.computed?n.property.value:n.property.name
   assert(!markup.has(key)&&!(startup&&['replaceChildren','cloneNode'].includes(key)),file+' imperatively renders markup')
  }
  if(startup&&n.type==='Identifier'&&n.name==='translateDOM')assert.fail('legacy startup translator')
  if(n.type==='AssignmentExpression'&&n.left.property?.name==='onclick')assert.fail(file+' installs a click handler')
  if(n.type==='NewExpression'&&n.callee.name==='MutationObserver')assert.fail(file+' observes rendered markup')
  if(n.type==='CallExpression'&&n.callee.object?.name==='document'&&n.callee.property?.name==='createElement'){
   const tag=n.arguments[0]?.value
   assert((startup?['style','script']:['a','script','canvas','textarea','input']).includes(tag),file+' creates '+tag)
   effects.push([file,tag,lineOf(n)])
  }
  if(n.type==='JSXAttribute')assert(!/^data-i18n(?:-|$)|^dangerouslySetInnerHTML$/.test(n.name.name),file+' uses legacy markup')
  if(n.type!=='JSXOpeningElement')return
  let name=n.name.name
  const line=lineOf(n)
  const prop=k=>n.attributes.find(a=>a.name?.name===k)
  if(name==='GlassButton'&&prop('icon')){
   assert(prop('iconPosition'),file+':'+line+' set the button icon order explicitly')
  }
  if(name==='GlassButtonGroupItem'){
   const classes=prop('className')?.value
   assert(!classes||!/(?:^|[\s"'])btn(?:[\s"']|$)/.test(s.slice(classes.start,classes.end)),file+':'+line+' legacy button fill on a glass toolbar')
  }
  if(name==='PasswordToggle')assert(['Login','PasswordField','NetworkDialogs'].includes(base)&&prop('target')&&prop('label'),file+':'+line+' identify the password field and its toggle')
  if(name==='select')assert(base==='ChoiceField'&&prop('hidden'),file+':'+line+' unreviewed select')
  if(name==='input'){
   const attribute=prop('type')?.value
   const type=attribute?.value,expr=attribute?.expression
   const custom=base==='RuleEditor'&&expr?.type==='ConditionalExpression'&&expr.consequent.value==='number'
   assert(['number','file','hidden','radio','color'].includes(type)||custom||
    (type==='checkbox'&&(prop('hidden')||prop('id')?.value?.value==='select-all-cb')),file+':'+line+' unreviewed input')
   name+='-'+(type||'number/color')
  }
  if(['button','select','textarea'].includes(name)||name?.startsWith('input-'))controls.push([file,line,name,prop('id')?.value?.value||''])
  if(/^(Glass|Control$|TextField|ChoiceField|BooleanField|Switch$|Checkbox$|RangeSlider|LightRange|Toggle$)/.test(name)){
   const size=prop('size')?.value?.value
   if(size)assert(['sm','md','lg','xl'].includes(size),file+':'+line+' invalid size')
   ;(components[name]??=[]).push([file,line,size||'default/prop'])
  }
 })
}

const html=readFileSync('index.html','utf8')
for(const [,script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(script.trim())inspect('index.html',script,'js')
for(const file of files)if(/\.(tsx?|js)$/.test(file))inspect(file,readFileSync('src/'+file,'utf8'),file.split('.').at(-1))

const css=readFileSync('src/glass.css','utf8')
for(const [name,value]of Object.entries({'control-compact':32,'control-regular':40,'control-large':48})){
 assert(new RegExp('--'+name+'\\s*:\\s*'+value+'px\\b').test(css),name+' token drift')
}
const productStyles=files.filter(file=>file.endsWith('.css'))
for(const file of ['index.html','../web/css/style.css',...productStyles.map(file=>'src/'+file)]){
 const style=readFileSync(file,'utf8').replace(/\/\*[\s\S]*?\*\//g,'')
 assert(!/\.choice-field[^{}]*:first-child[^{}]*\{[^}]*clip-path/.test(style),file+' label rule may clip the popup canvas')
 assert(!/[^}\s>]@layer\s/.test(style),file+' malformed layer inside selector')
 assert(!/\.btn[^{}]*:(?:hover|active)[^{}]*\{[^}]*transform:\s*(?:translateY|scale)\(/.test(style),file+' legacy press transform')
 assert(!/--spectrum-height|\.light-range\.sl[^{}]*\{[^}]*(?:padding-bottom|background-position:\s*center bottom)/.test(style),file+' second spectrum track')
}
console.log('Reviewed',controls.length,'native fields and row actions,',Object.keys(components).length,'glass controls and adapters,',effects.length,'platform elements')
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({controls,components,effects},null,2)+'\n')
