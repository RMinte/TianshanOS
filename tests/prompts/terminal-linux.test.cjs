const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const src = fs.readFileSync('components/ts_webui/web/js/terminal.js','utf8');
const min = execFileSync('python3',['-B','-c','from tools.minify_web import minify_js;import sys;sys.stdout.write(minify_js(sys.stdin.read()))'],{input:src,encoding:'utf8'});
execFileSync('node',['--check','-'],{input:min});
function fixture(code) {
    const calls=[], output=[], events={}, classes=new Set();
    const context = {window:{addEventListener:(name,fn)=>events[name]=fn,removeEventListener(){}},
        ConnectionRetry:class {cancel(){}}, WebSocket:{OPEN:1}, clearTimeout, api:{token:'test'},t:k=>k};
    vm.runInNewContext(code+'\nthis.Term=WebTerminal',context);
    const term=new context.Term('terminal-container');
    term.terminal={write:v=>output.push(v),writeln:v=>output.push(v),clear(){},dispose(){},cols:56,
        element:{closest:()=>({classList:classes})},onData:fn=>term.input=fn};
    classes.remove=classes.delete;
    term.setupInputHandler();
    term.connected=true;
    term.ws={readyState:1,send:s=>calls.push(JSON.parse(s)),close(){}};
    return {term,calls,output,classes,events,window:context.window};
}
for (const [variant,code] of [['source',src],['minified',min]]) {
    test(variant+' sends only supported UI languages with local commands',()=>{
        const {term,calls,window}=fixture(code);
        for(const lang of ['zh-CN','en-US','other',null]) {
            window.i18n={getLanguage:()=>lang};
            term.sendCommand('help');
            assert.deepEqual(calls.pop(),{type:'terminal_input',data:'help',
                ...(['zh-CN','en-US'].includes(lang)?{lang}:{})});
        }
    });
    test(variant+' 13 SSH routes and explicit credentials',()=>{
        const cases=[
            ['ssh u@h',{}], ['ssh u@h "uname -a"'], ['ssh -L 8080:h:80 u@h'], ['ssh-keygen'], ['ssh-copy-id u@h'],
            ['ssh --host h --user u --port 2222 --shell',{port:2222}],
            ['ssh --host h --user u --keyid x --shell',{keyid:'x'}],
            ['ssh --host h --user u --key my.pem --shell',{keypath:'my.pem'}],
            ['ssh --host h --user u --shell --port 2222',{port:2222}],
            ['ssh --shell --host h --user u',{}],
            ['ssh --host h --user u --exec "echo --shell"'], ['ssh --host h --user u --shellish'],
            ['ssh --host h --user u --password "a b" --port 2222 --shell',{password:'a b',port:2222}],
            ['ssh -l u -i /k h',{keypath:'/k'}],['ssh -p 65535 -i id u@h',{keyid:'id',port:65535}],
            ['ssh -l u h',{}], ['ssh h -l u',{}], ['ssh h -l u uptime'],
            ['ssh h -l u --timeout 25 -i id',{keyid:'id',timeout_ms:25000}],
            ['ssh --timeout=1 u@h',{timeout_ms:1000}], ['ssh u@h --timeout 300',{timeout_ms:300000}], ['ssh u@h uptime'], ['scp a u@h:b'], ['ssh u@h --test'],
            ['ssh --keygen'], ['ssh --copyid'], ['ssh --revoke'], ['ssh -h'], ['ssh --help'], ['ssh --forward L1:x:2 u@h'],
            ['ssh u@h --password "a\\"b"',{password:'a"b'}]
        ];
        for(const [line,expected] of cases) {
            const {term,calls}=fixture(code);
            term.input(line+'\r');
            if(!expected) assert.deepEqual(calls,[{type:'terminal_input',data:line}],line);
            else {
                if(!expected.keyid&&!expected.keypath&&!expected.password) {
                    assert(!term.sshConnecting&&term.pendingSshParams,line);
                    term.input('pass\r');expected.password='pass';
                }
                assert.deepEqual(calls,[{type:'ssh_connect',host:'h',port:22,user:'u',token:'test',...expected}],line);
                if(line.includes('--password'))assert.equal(term.history.length,0);
            }
        }
        for(const timeout of ['0','-1','1.5','301','x']) {
            const {term,calls,output}=fixture(code);term.input('ssh --timeout '+timeout+' u@h\r');
            assert(!calls.length&&!term.pendingSshParams&&output.some(v=>v.includes('sshInvalidTimeout')));
        }
        for(const port of ['0','65536','2.5','x']) {
            const {term,calls,output}=fixture(code);term.input('ssh -p '+port+' u@h\r');
            assert(!calls.length&&!term.pendingSshParams&&output.some(v=>v.includes('sshInvalidPort')));
        }
    });
    test(variant+' never takes password from the same paste as the command',()=>{
        for(const eol of ['\n','\r','\r\n']) for(const tail of ['uname -a','uname -a'+eol+'more']) {
            const {term,output,calls}=fixture(code);
            term.input('ssh u@h'+eol+tail);
            assert(term.pendingSshParams&&!term.sshConnecting&&!term.secretBuffer&&!calls.length);
            assert(!output.join('').includes('uname'));
            term.input(' first '+eol+'next'+eol);
            assert.equal(calls.length,1);assert.equal(calls[0].password,' first ');
            assert.deepEqual([...term.history],['ssh u@h']);
        }
        for(const [message,key] of [['Failed to open shell','sshOpenFailed'],['Failed to create SSH session','sshCreateFailed']]){
            const {term,output}=fixture(code);
            term.sshConnecting=true;term.handleMessage({type:'ssh_status',status:'error',message});
            assert(output.at(-2).includes('terminal.'+key));
        }
    });
    test(variant+' secret input isolation, cancel, lifecycle, notifications, failure reasons',()=>{
        const {term,output,calls,classes}=fixture(code);
        term.input('ssh u@h\r\n');
        term.input('  秘密x\x7f\x1b[A\x1b[D\t\x0c');
        term.handlePowerEvent({event:'low_voltage',voltage:10});
        assert.equal(term.secretBuffer,'  秘密');assert(classes.has('is-secret-input'));
        assert.equal(term.inputBuffer,'');assert(!output.join('').includes('秘密'));
        assert.equal(output.at(-1),"u@h's password: ");
        term.input('  \rtrailing\r');
        assert.equal(calls.length,1);assert.equal(calls[0].password,'  秘密  ');
        assert(!term.pendingSshParams&&!term.secretBuffer&&!classes.size);
        assert.deepEqual([...term.history],['ssh u@h']);
        for(const [reason,key] of Object.entries({host_unknown:'sshHostUnknown',host_changed:'sshHostChanged',auth_failed:'sshAuthFailed',timeout:'sshTimeout',connect_failed:'sshConnectFailed'})){
            term.sshConnecting=true;term.handleMessage({type:'ssh_status',status:'error',reason,message:'legacy'});
            assert(output.at(-2).includes('terminal.'+key));
        }
        for(const action of ['cancel','session_closed','suspend','disconnect','destroy','authChanged']) {
            const {term,events,calls,output,classes}=fixture(code);
            term.input('ssh u@h\r');term.input('secret');output.length=0;
            if(action==='cancel')term.input('\x03');
            else if(action==='session_closed')term.handleMessage({type:'session_closed'});
            else if(action==='authChanged'){term.connect=()=>{};events.authChanged();}
            else term[action]();
            assert(!classes.size&&!term.secretBuffer&&!term.pendingSshParams);
            assert(!calls.some(m=>['ssh_connect','terminal_interrupt'].includes(m.type)));
            if(action==='cancel')assert.equal(output.filter(v=>v==='tianshan> ').length,1);
        }
    });
    test(variant+' SSH send failure releases the prompt without retrying or exposing input',()=>{
        const {term,output,calls,classes}=fixture(code);
        term.input('ssh u@h\r');
        let attempts=0;
        term.ws.send=()=>{ attempts++; throw new Error('secret-from-transport'); };
        output.length=0;
        term.input('fixture-secret\rignored\r');
        assert.equal(attempts,1);
        assert(!term.sshConnecting&&!term.sshMode&&!term.pendingSshParams&&!term.secretBuffer&&!classes.size);
        assert(!output.join('').includes('secret')&&!term.history.join('').includes('secret'));
        assert.equal(output.filter(v=>v==='tianshan> ').length,1);
        term.ws={readyState:1,send:s=>calls.push(JSON.parse(s))};
        term.input('help\r');
        assert.deepEqual(calls,[{type:'terminal_input',data:'help'}]);
    });
    test(variant+' Tab completes the full catalog, options and remote input',()=>{
        for(const [input,result] of [['ssh-k','ssh-keygen '],['help ifc','help ifconfig '],['ssh --ke','ssh --key'],['scp -P','scp -P '],['sftp --ge','sftp --get '],['ls --lo','ls --long '],['fan --sp','fan --speed '],['service --lis','service --list '],['net --if','net --iface '],['system --up','system --uptime ']]){
            const {term}=fixture(code);term.input(input+'\t');assert.equal(term.inputBuffer,result);
        }
        for(const [input,result] of [
            ['ssh -p 22 -i','ssh -p 22 -i '],['ssh u@h --te','ssh u@h --test '],
            ['fan --set --id 0 --sp','fan --set --id 0 --speed '],
            ['service --restart --na','service --restart --name '],
            ['sftp --host device --re','sftp --host device --remote '],
            ['sftp --host "a b" --lo','sftp --host "a b" --local '],
            ['sftp --po','sftp --port '],['sftp --pr','sftp --progress ']
        ]){
            const {term}=fixture(code);term.input(input+'\t');assert.equal(term.inputBuffer,result);
        }
        for(const input of ['ssh u@h echo --te','ssh --host h --user u uname --te','ssh u@h --exec --te',
            'ssh --password --te','ssh u@h "cmd --te','sftp -p','sftp --remote --lo','help ssh --te',
            'fan --set --id 0 ','service --name --re','scp -i --he']){
            const {term}=fixture(code);term.input(input+'\t');assert.equal(term.inputBuffer,input);
        }
        const {term,calls,output}=fixture(code);term.input('\t');
        const words=output.slice(1,-2).join(' ').trim().split(/\s+/);
        const catalog=fs.readFileSync('components/ts_console/src/ts_console_builtin.c','utf8');
        const names=Array.from(catalog.matchAll(/^    \{"([\w-]+)",/gm),m=>m[1]);
        assert.equal(new Set(words).size,50);
        assert.deepEqual(words.slice().sort(),names.sort());
        assert(output.slice(1,-2).every(line=>line.length<=term.terminal.cols));
        term.sshMode=true;term.input('\t');assert.deepEqual(calls,[{type:'ssh_input',data:'\t'}]);
    });
}
