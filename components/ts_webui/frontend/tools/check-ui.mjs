import {parseAst} from 'rolldown/parseAst'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

// Native buttons here are individual rows, inline affordances or the content
// of another glass control. Any change to that list needs an explicit review.
const allowed={
 FilePicker:[2,'路径段和可选择文件行'],Memory:[1,'可排序表头'],
 Notifications:[3,'原版通知内展开、复制、重试'],PasswordField:[1,'所有密码框共用的显示密码按钮'],Preferences:[1,'主题缩略图选项'],
 Variables:[2,'变量分组展开和选项行'],ActionEditor:[1,'图片列表项'],CommandList:[2,'主机选择卡和代码区复制'],
 Commands:[1,'图标选择网格单元'],FanEditor:[1,'温度说明行内提示'],Fans:[3,'清除模拟温度、帮助和许可链接'],
 FileDialogs:[1,'面包屑路径段'],FileDirectory:[1,'可进入或预览的文件名'],FileTools:[1,'侧栏目录项'],
 HostDialogs:[1,'内联详情展开'],RuleEditor:[3,'两个变量选择入口和图标网格'],
 Rules:[3,'玻璃规则卡整卡编辑热区和行内复制、删除'],SourceEditor:[1,'展开原始数据'],System:[2,'内存详情入口、共用的网络状态指示灯'],
 Trust:[1,'序列号行内复制'],WidgetEditor:[1,'组件类型列表行']
}
// The inline bootstrap may insert the theme sheet or a language script.
// All visible controls, including a failed first load, belong to React.
const startup=readFileSync('index.html','utf8')
assert.deepEqual(Array.from(startup.matchAll(/document[.]createElement[(]['"]([^'"]+)/g),m=>m[1]),['style','script'])
assert(!/\b(?:innerHTML|outerHTML|insertAdjacentHTML|translateDOM|replaceChildren|cloneNode)\b|[.]onclick\s*=/.test(startup),'startup must not construct visible UI')
const count={},components={},controls=[],effects=[]
for(const file of readdirSync('src',{recursive:true}).sort()){
 if(file.startsWith('components/')||!/[.](tsx|ts|js)$/.test(file))continue
 const s=readFileSync('src/'+file,'utf8'),base=file.split('/').at(-1).split('.')[0]
 assert(!/data-i18n(?:-|=)|\b(?:innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|MutationObserver)\b|\.onclick\s*=/.test(s),file+' imperatively renders markup or installs click handlers')
 for(const match of s.matchAll(/document\.createElement\(['"]([^'"]+)/g)){
  assert(['a','script','canvas','textarea','input'].includes(match[1]),file+' creates '+match[1])
  effects.push([file,match[1],s.slice(0,match.index).split('\n').length])
 }
 if(!file.endsWith('.tsx'))continue
 const ast=parseAst(s,{lang:'tsx'},file)
 JSON.stringify(ast,(key,n)=>{
  if(n?.type!=='JSXOpeningElement')return n
  let name=n.name.name
  const tag=s.slice(n.start,n.end),line=s.slice(0,n.start).split('\n').length
  const prop=k=>n.attributes.find(a=>a.name?.name===k)
  if(name==='GlassButton'&&prop('icon')){
   assert(prop('iconPosition'),file+':'+line+' set the button icon order explicitly')
  }
  if(name==='GlassButtonGroupItem'){
   const classes=prop('className')?.value
   assert(!classes||!/(?:^|[\s"'])btn(?:[\s"']|$)/.test(s.slice(classes.start,classes.end)),file+':'+line+' legacy button fill on a glass toolbar')
  }
  if(name==='button')count[base]=(count[base]||0)+1
  if(name==='PasswordToggle')assert(['Login','PasswordField','NetworkDialogs'].includes(base)&&prop('target')&&prop('label'),file+':'+line+' identify the password field and its toggle')
  if(name==='select')assert(base==='ChoiceField'&&prop('hidden'),file+':'+line+' unreviewed select')
  if(name==='input'){
   const type=prop('type')?.value?.value
   const custom=base==='RuleEditor'&&tag.includes("?'number':f.kind")
   assert(['number','file','hidden','radio','color'].includes(type)||custom||
    (type==='checkbox'&&(prop('hidden')||prop('id')?.value?.value==='select-all-cb')),file+':'+line+' unreviewed input')
   name+='-'+(type||'number/color')
  }
  if(['button','select','textarea'].includes(name)||name?.startsWith('input-'))controls.push([file,line,name,prop('id')?.value?.value||'',name==='button'?allowed[base]?.[1]:''])
  if(/^(Glass|Control$|TextField|ChoiceField|BooleanField|Switch$|Checkbox$|RangeSlider|LightRange|Toggle$)/.test(name)){
   const size=prop('size')?.value?.value
   if(size)assert(['sm','md','lg','xl'].includes(size),file+':'+line+' invalid size')
   ;(components[name]??=[]).push([file,line,size||'default/prop'])
  }
  return n
 })
}
assert.deepEqual(count,Object.fromEntries(Object.entries(allowed).map(([key,[n]])=>[key,n])))
const css=readFileSync('src/glass.css','utf8')
for(const [name,value]of Object.entries({'control-compact':32,'control-regular':40,'control-large':48})){
 assert(css.includes('--'+name+':'+value+'px'),name+' token drift')
}
const productStyles=readdirSync('src',{recursive:true}).filter(file=>!file.startsWith('components/')&&file.endsWith('.css'))
for(const file of ['index.html','../web/css/style.css',...productStyles.map(file=>'src/'+file)]){
 const style=readFileSync(file,'utf8')
 assert(!/\.choice-field[^{}]*:first-child[^{}]*\{[^}]*clip-path/.test(style),file+' label rule may clip the popup canvas')
 assert(!/[^}\s>]@layer\s/.test(style),file+' malformed layer inside selector')
 assert(!/\.btn[^{}]*:(?:hover|active)[^{}]*\{[^}]*transform:\s*(?:translateY|scale)\(/.test(style),file+' legacy press transform')
 assert(!/--spectrum-height|\.light-range\.sl[^{}]*\{[^}]*(?:padding-bottom|background-position:\s*center bottom)/.test(style),file+' second spectrum track')
}
console.log('Reviewed',controls.length,'native fields and row actions,',Object.keys(components).length,'glass controls and adapters,',effects.length,'platform elements')
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({controls,components,effects},null,2)+'\n')
