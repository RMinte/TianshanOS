const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {harness} = require('./harness.cjs');
const css = fs.readFileSync(path.join(__dirname, '../../components/ts_webui/web/css/style.css'), 'utf8');

let render
require('node:test').before(async()=>{
    const h=harness();await h.ready()
    global.t=h.ctx.t
    render=await require('./widget-build.cjs')()
})
for (const type of ['ring','gauge']) {
    test(type+': value uses an HTML overlay outside the SVG and retains update IDs',()=>{
        const widget={id:'sample',type,label:'GPU',unit:' MB',decimals:1}
        const html=render({...widget,value:123456789012.3})
        assert(!html.includes('<text'))
        const unit = type === 'ring' ? '<span class="dw-ring-unit"> MB</span>' : ' MB';
        assert(html.includes(`</svg><span class="dw-ring-value" id="dw-sample-value">123456789012.3${unit}</span>`))
        assert(html.includes('id="dw-sample-'+type+'"'))
        assert(html.includes('stroke-dasharray="'+(type==='ring'?'163.4 163.4':'88.0 87.96')+'"'))
        const empty=render({...widget,value:null})
        assert(empty.includes('id="dw-sample-value">-</span>'))
        assert(empty.includes('stroke-dasharray="'+(type==='ring'?'0.0 163.4':'0.0 87.96')+'"'))
    })
}
test('all widget types retain rendering, layout and edit hooks in the new UI',()=>{
    for (const type of ['ring','gauge','temp','number','bar','text','status','icon','dual','percent','log']){
        const html=render({id:'sample',type,label:'GPU',layout:'large',unit:' MB'})
        assert(html.includes('w-tile dw-card dw-layout-large'))
        assert(html.includes('data-type="'+type+'"'))
        assert(html.includes('data-widget-id="sample"')&&html.includes('tabindex="0"'))
        assert(html.includes(type==='log'?'id="dw-sample-log"':'id="dw-sample-value"'))
    }
    const dual=render({id:'sample',type:'dual',decimals:1,subValue:65536,value:32768.8})
    assert(dual.includes('id="dw-sample-value">32768.8</span>'))
    assert(dual.includes('id="dw-sample-sub">65536.0</span>'))
    const long='LongUnbrokenComponentValue'.repeat(12)
    assert(render({id:'sample',type:'text',value:long}).includes('id="dw-sample-value">'+long+'</div>'))
})

test('stylesheet retains migrated bounds, overlay, wrapping and responsive span contracts', () => {
    for (const rule of [
        '.dw-card{container-type:inline-size;min-width:0;overflow-wrap:anywhere}',
        '.dw-ring>svg,.dw-ring-value{grid-area:1/1}',
        '.dw-card .bigrow{flex-wrap:wrap;max-width:100%}',
        '.dw-card[data-type=dual] .bigrow{flex-direction:column;align-items:center}',
        '.dw-layout-large{grid-column:span var(--widget-large-span)}',
        '.dw-card[data-type=log][data-layout=auto],.dw-layout-medium{grid-column:span var(--widget-medium-span)}',
        '.dw-log-line{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.dw-log-tools>.btn,.dw-log-tools>.state{flex-shrink:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}',
        'grid-template-columns:repeat(1,minmax(0,1fr))',
        'grid-template-columns:repeat(2,minmax(0,1fr))',
        'grid-template-columns:repeat(3,minmax(0,1fr))',
        'grid-template-columns:repeat(4,minmax(0,1fr))'
    ]) assert(css.includes(rule), rule);
    assert(css.includes('.page-system{container:system-page / inline-size}'));
    assert(css.includes('.dw-ring-value{z-index:1;width:100%;'));
});
