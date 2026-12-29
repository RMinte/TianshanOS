const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = process.env.TS_TEST_WEB_ROOT ? path.resolve(process.env.TS_TEST_WEB_ROOT) : path.resolve(__dirname, '../../components/ts_webui/frontend/dist');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
class Element {
    constructor(tag, doc) { this.tagName=tag.toUpperCase();this.doc=doc;this.children=[];this.style={};this.dataset={};this.attributes={};this.className='';this.textContent='';this.value='';this.disabled=false;this.hidden=false;
        this.classList={add:(...ns)=>{this.className=[...new Set([...this.className.split(' '),...ns])].join(' ').trim();},remove:(...ns)=>{this.className=this.className.split(' ').filter(n=>!ns.includes(n)).join(' ');},contains:n=>this.className.split(' ').includes(n),toggle:(n,on)=>on?this.classList.add(n):this.classList.remove(n)};
    }
    set id(v){this._id=v;this.doc.elements.set(v,this);} get id(){return this._id;}
    setAttribute(k,v){this.attributes[k]=v;if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v;}
    getAttribute(k){return this.attributes[k];} hasAttribute(k){return k in this.attributes;}
    appendChild(n){n.parent=this;this.children.push(n);return n;} append(...ns){ns.forEach(n=>this.appendChild(n));}
    replaceChildren(...ns){this.children=[];this.append(...ns);this.textContent='';}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);if(this.id)this.doc.elements.delete(this.id);}
    removeChild(n){n.remove();} querySelectorAll(s){return this.children.filter(n=>s==='*'||s.startsWith('.')&&n.classList.contains(s.slice(1)));}
    querySelector(s){return this.querySelectorAll(s)[0]||null;}
    closest(s){for(let e=this;e;e=e.parent)if(s.startsWith('.')&&e.classList.contains(s.slice(1)))return e;return null;}
    setRangeText(text,start,end,mode){
        if(mode!=='end')throw Error('Unsupported range selection mode: '+mode);
        this.value=this.value.slice(0,start)+text+this.value.slice(end);
        this.selectionStart=this.selectionEnd=start+text.length;
    }
    dispatchEvent(event){this['on'+event.type]?.(event);return !event.defaultPrevented;}
    click(){this.onclick?.();} focus(){} scrollIntoView(){}
}
function harness(language='zh-CN') {
    const listeners={}, elements=new Map(), timers=new Map();let now=0,id=0;
    const doc={elements,visibilityState:'visible',addEventListener(){},removeEventListener(){},
        createElement:tag=>new Element(tag,doc),getElementById:id=>elements.get(id)||null,
        querySelectorAll:()=>[],querySelector:s=>s==='main'?doc.main:null};
    doc.documentElement=new Element('html',doc);
    doc.body=new Element('body',doc);doc.head=new Element('head',doc);doc.main=new Element('main',doc);
    const el=(id,tag='div')=>{let n=elements.get(id);if(!n){n=doc.createElement(tag);n.id=id;doc.body.appendChild(n);}return n;};
    ['app','lang-name','lang-menu','ws-status','page-content'].forEach(id=>el(id));
    const storage=new Map([['ts_language',language]]);
    const logs=[];
    const context={document:doc,navigator:{language},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
        console:{log(){},debug(){},warn:(...x)=>logs.push(x),error:(...x)=>logs.push(x)},
        setTimeout:(fn,ms=0)=>{timers.set(++id,{fn,at:now+ms});return id;},clearTimeout:n=>timers.delete(n),
        setInterval:(fn,ms)=>{timers.set(++id,{fn,at:now+ms,repeat:ms});return id;},clearInterval:n=>timers.delete(n),
        Event,Date:class extends Date{static now(){return now;}},CustomEvent:class{constructor(type,init={}){this.type=type;this.detail=init.detail;}},
        JSON,AbortController,URL,URLSearchParams,Blob,TextDecoder,TextEncoder,Map,Set,Promise,Error,SyntaxError,
        location:{host:'127.0.0.1',protocol:'http:',hash:''},CSS:{escape:s=>s},
        addEventListener:(k,f)=>(listeners[k]??=[]).push(f),removeEventListener(){},
        dispatchEvent:event=>(listeners[event.type]||[]).forEach(f=>f(event)),
        confirm:()=>true,prompt:()=>null,WebSocket:class{static OPEN=1;static CONNECTING=0;},
        fetch:async()=>{throw new Error('Network must be explicitly mocked');}};
    // This VM has no rendering engine. Observe the presentation requests from the
    // actual controllers. Browser tests exercise React, the timer UI and WebGL.
    const notices=new Map();
    context.Tianshan={
        setSheetOpen(id,open){el(id).classList.toggle('hidden',!open)},
        operationSummary(patch){
            if(!patch)return;
            const panel=el('operation-summary'),text=doc.createElement('div');
            panel.dataset.summarySeq=String(patch.seq);
            text.textContent=patch.text;
            panel.replaceChildren(text,doc.createElement('button'));
        },
        appendSummary(seq,line){
            const panel=el('operation-summary');
            if(panel.dataset.summarySeq===String(seq))panel.children[0].textContent+='\n'+line;
        },
        uploadState(patch){
            if(!patch?.items)return;
            const list=el('upload-list');
            list.replaceChildren(...patch.items.map(item=>{
                const row=doc.createElement('div');
                row.dataset.itemId=String(item.id);
                const name=doc.createElement('span'),status=doc.createElement('span');
                name.textContent=item.name;status.textContent=item.status;
                row.append(name,status,doc.createElement('button'));
                return row;
            }));
        },
        formIssue(issue){if(issue)issue.target.setAttribute('aria-invalid','true');},
        editorNotice(){},previewIcon(){},
        configureChoice(select,patch){Object.assign(select,patch);},
        setChecked(input,value){input.checked=value;},
        selectAllState({total,count}){
            const field=el('select-all-cb');
            field.disabled=!total;
            field.checked=total>0&&total===count;
            field.indeterminate=count>0&&!field.checked;
        },
        bindDevice(actions){context.deviceActions=actions;},
        keyOperation({running}){el('keygen-close').textContent=context.t(running?'keyGeneration.closeRunning':'common.cancel');},
        keyOutput(id,output){const box=el(id);box.textContent=output?.message||'';box.classList.remove('error','success','warning');if(output?.tone)box.classList.add(output.tone);},
        commandDisplay(patch){if(patch&&'cancelVisible' in patch)el('cancel-exec-btn').style.display=patch.cancelVisible?'':'none';},
        resources:{
            power(patch){for(const [device,state] of Object.entries(patch))el(device+'-power-btn').title=state.title;},
        },
        languageStatus(notice){context.languageNotice=notice;},
        connectionStatus({connected,text}){
            const state=el('ws-status');
            state.classList.toggle('connected',connected);
            state.title=state.textContent=text;
            state.setAttribute('aria-label',text);
        },
        disposeQuestions(){},
        otaPatch(){},
        otaProgress(patch){
            for(const [key,id] of Object.entries({title:'state-text',message:'message',size:'progress-size',percent:'progress-percent'}))
                if(typeof patch[key]==='string' && doc.getElementById('ota-'+id)) el('ota-'+id).textContent=patch[key];
            if('visible' in patch && doc.getElementById('ota-progress-section')) el('ota-progress-section').style.display=patch.visible?'block':'none';
            if('retry' in patch) el('ota-retry-web').hidden=!patch.retry;
            if('readable' in patch) el('ota-read-status').hidden=!patch.readable;
        },
        otaChoice(key){return el(key==='backup'?'ota-save-backup':'ota-'+key+'-include-www').checked??true;},
        gate:{}, updateVersion(version){context.updateVersion=version;},
        notify(item){
            const n=el('toast');
            notices.set(item.key,n);
            n.dataset.key=item.key;
            n.className='toast-'+item.type+' show';
            n.textContent=item.text;
            n.hidden=false;
            item.onPresented?.();
        },
        dismiss(key){
            const n=notices.get(key);
            if(n?.dataset.key===key){n.classList.remove('show');n.hidden=true;}
            notices.delete(key);
        }
    };
    context.window=context;const ctx=vm.createContext(context);
    const run=code=>vm.runInContext(code,ctx);
    const html=read('index.html');
    for(const tag of ['<script id="theme-init">','<script id="theme-pack-init">','<script>']) {
        run(html.split(tag)[1].split('</script>')[0]);
    }
    for(const l of ['zh-CN','en-US'])run(read(`js/lang/${l}.js`));
    const script=doc.head.children.at(-1);script.onload();
    const ready=async()=>{await ctx.languageReady;};
    const advance=async(ms)=>{const end=now+ms;for(;;){let next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;let[n,t]=next;now=t.at;if(t.repeat)t.at+=t.repeat;else timers.delete(n);await t.fn();await Promise.resolve();}now=end;};
    const load=()=>{run(read('js/api.js'));run(read('js/terminal.js'));run(read('js/controllers.js'));};
    return {ctx,doc,el,run,load,ready,advance,timers,logs,read};
}
module.exports={harness,read,root};
