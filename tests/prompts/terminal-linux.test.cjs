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
    return {term,calls,output,classes,events};
}
for (const [variant,code] of [['source',src],['minified',min]]) {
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
            ['ssh -l u h',{}], ['ssh u@h uptime'], ['scp a u@h:b'], ['ssh u@h --test'],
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
        for(const port of ['0','65536','2.5','x']) {
            const {term,calls,output}=fixture(code);term.input('ssh -p '+port+' u@h\r');
            assert(!calls.length&&!term.pendingSshParams&&output.some(v=>v.includes('sshInvalidPort')));
        }
    });
    test(variant+' secret input isolation, cancel, lifecycle, notifications, failure reasons',()=>{
        const {term,output,calls,classes}=fixture(code);
        term.input('ssh u@h\r\n  秘密x\x7f\x1b[A\x1b[D\t\x0c');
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
            term.input('ssh u@h\rsecret');output.length=0;
            if(action==='cancel')term.input('\x03');
            else if(action==='session_closed')term.handleMessage({type:'session_closed'});
            else if(action==='authChanged'){term.connect=()=>{};events.authChanged();}
            else term[action]();
            assert(!classes.size&&!term.secretBuffer&&!term.pendingSshParams);
            assert(!calls.some(m=>['ssh_connect','terminal_interrupt'].includes(m.type)));
            if(action==='cancel')assert.equal(output.filter(v=>v==='tianshan> ').length,1);
        }
    });
    test(variant+' Tab completes the full catalog, options and remote input',()=>{
        for(const [input,result] of [['ssh-k','ssh-keygen '],['help ifc','help ifconfig '],['ssh --ke','ssh --key'],['scp -P','scp -P '],['sftp --ge','sftp --get '],['ls --lo','ls --long '],['fan --sp','fan --speed '],['service --lis','service --list '],['net --if','net --iface '],['system --up','system --uptime ']]){
            const {term}=fixture(code);term.input(input+'\t');assert.equal(term.inputBuffer,result);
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
