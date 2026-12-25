const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const src = fs.readFileSync('components/ts_webui/web/js/app.js','utf8');
const body = src.slice(src.indexOf('async function refreshDataWidgets()'),src.indexOf('const logWidgetTimers'));
async function test(names, expected, stale=false) {
    let requests=0, renders=0, current=true;
    const variables = ['x','x.y','x.y2','z','中文','__proto__'].map((name,value)=>({name,value}));
    const env = {
        capturePageValidity:()=>()=>current,
        dataWidgetsRefreshing:false,
        dataWidgets:[{type:'log',expression:'${unused}'},{type:'dual',
            expression:names.slice(0,2).map(n=>'${ '+n+' }').join('+'),
            expression2:names[2] && '${'+names[2]+'}'}],
        api:{call:async (endpoint,{prefix,include_meta},method)=>{
            requests++;
            assert.equal(endpoint,'automation.variables.list');
            assert.equal(method,'POST');
            assert.equal(prefix,expected);
            assert.equal(include_meta,false);
            if(stale)current=false;
            return {code:0,data:{variables:variables.filter(v=>v.name.startsWith(prefix))}};
        }},
        evaluateExpression:(_,values)=>{
            assert.equal(Object.getPrototypeOf(values),null);
            assert.deepEqual({...values},Object.fromEntries(variables.filter(v=>names.includes(v.name)).map(v=>[v.name,v.value])));
        },
        updateWidgetValue:()=>renders++,
        console:{warn:(_,e)=>{throw e}}
    };
    await vm.runInNewContext(body+'\nrefreshDataWidgets()',env);
    assert.equal(requests,Number(names.length>0));
    assert.equal(renders,Number(!stale));
}
(async()=>{
    await test([],null);
    await test(['x.y'],'x.y');
    await test(['x.y','x.y','x.y2'],'x.y');
    await test(['x.y','x.y2','z'],'');
    await test(['中文'],'');
    await test(['__proto__'],'__proto__');
    await test(['absent'],'absent');
    await test(['x'.repeat(999)],'x'.repeat(63));
    await test(['x'],'x',true);
    console.log('9 widget cases passed');
})();
