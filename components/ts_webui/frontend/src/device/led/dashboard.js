import { capturePageValidity } from "../config/store.js"
import { lightHooks, lightModel, syncLedEditor, rgbToHex } from "./editor.js"

// The list and confirmed writes share a record. The open editor owns its draft.
const ledDevices = new Map();
let ledRead = 0;
window.addEventListener('authChanged', () => {
    ++ledRead;
    ledDevices.clear();
});

// Only the power button's white fill can temporarily hide a previous effect.
function setContent(record, content, wake = false) {
    if (wake && record.current?.animation) record.beforeFill ??= record.current;
    if (!wake) record.beforeFill = undefined;
    record.current = {on:record.current?.on, ...content};
}

async function refreshSystemLeds() {
    if (!document.getElementById('system-led-devices-grid')) return;
    const page = capturePageValidity(), read = ++ledRead;
    const writes = new Map(Array.from(ledDevices, ([key,dev]) => [key,dev.pending ? -1 : dev.revision]));
    try {
        const result = requireApiSuccess(await api.ledList(), 'led.list');
        if (!page() || read !== ledRead) return;
        const names = new Set();
        const rows = result.data.devices.map(dev => {
            const {name,current} = dev;
            names.add(name);
            const record = ledDevices.get(name) || {name,revision:0,pending:0,contentRev:0,powerRev:0,brightnessRev:0};
            if (!record.pending && record.revision === (writes.get(name) ?? 0)) {
                record.brightness = dev.brightness;
                if (current) {
                    const color = current.color && rgbToHex(current.color);
                    const echo = record.beforeFill && current.animation==='solid' && current.speed===50 && color==='#ffffff';
                    setContent(record, {...current,color}, echo);
                }
            }
            record.effects = dev.effects;
            record.layout = dev.layout;
            ledDevices.set(name,record);
            syncLedEditor(record);
            return lightModel(record);
        });
        for (const name of ledDevices.keys()) if (!names.has(name)) ledDevices.delete(name);
        Tianshan.lightState({rows,hooks:lightHooks,error:undefined});
    } catch (error) {
        if (page() && read === ledRead) Tianshan.lightState({error:describeFailure({op:'led.list',error,endpoint:'led.list',write:false})});
    }
}

// Never queue a stop or power-off behind a preview. When writes actually overlap,
// read once after both settle: browser response order need not be device order.
async function writeLed(name, send, {content, wake, on, brightness, hue}) {
    const record = ledDevices.get(name);
    // A named command is valid even before the dashboard has loaded its list.
    if (!record) {
        await send();
        return true;
    }
    const revision = ++record.revision;
    if (record.pending) record.overlap = true;
    record.pending++;
    try {
        await send();
        if (ledDevices.get(name) !== record) return false;
        // A superseded content command cannot turn the device back on. A later
        // off, however, leaves the confirmed base content available for resume.
        if (content) {
            if (revision < record.contentRev) return false;
            record.contentRev = revision;
            setContent(record, content, wake);
            if (hue !== undefined) record.hue = hue;
        }
        if (on !== undefined && revision > record.powerRev) {
            record.powerRev = revision;
            record.current = {...record.current,on};
        } else if (!content && on !== undefined) return false;
        if (brightness !== undefined) {
            if (revision < record.brightnessRev) return false;
            record.brightnessRev = revision;
            record.brightness = brightness;
        }
        Tianshan.patchLight(name,lightModel(record));
        syncLedEditor(record);
        return true;
    } finally {
        record.pending--;
        if (!record.pending && record.overlap && ledDevices.get(name) === record) {
            record.overlap = false;
            void refreshSystemLeds();
        }
    }
}

export { ledDevices, refreshSystemLeds, writeLed }
