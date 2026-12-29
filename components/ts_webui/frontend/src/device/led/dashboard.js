import { capturePageValidity } from "../config/store.js"
import { lightHooks, lightModel, currentLedModal, rgbToHex } from "./editor.js"

// The list and confirmed writes share a record. The open editor owns its draft.
const ledDevices = new Map();
let ledRead = 0;
window.addEventListener('authChanged', () => {
    ++ledRead;
    ledDevices.clear();
});

function syncLedPower(record) {
    if (currentLedModal.device === record.name && Tianshan.readLightEditor().enabled !== record.current?.on)
        Tianshan.lightEditor({enabled:record.current?.on});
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
            const record = ledDevices.get(name) || {name,revision:0,pending:0};
            if (!record.pending && record.revision === (writes.get(name) ?? 0)) {
                record.brightness = dev.brightness;
                if (current) {
                    const {animation,speed,color} = current;
                    record.current = {...current,color:color && rgbToHex(color)};
                    // A white fill is reported as "solid", even when the card just woke the device.
                    if (animation && (animation !== 'solid' || (!record.restore && !record.revision)))
                        record.restore = {effect:animation,speed,color:record.current.color};
                    else if (!animation && current.on) record.restore = null;
                }
            }
            record.effects = dev.effects;
            record.layout = dev.layout;
            ledDevices.set(name,record);
            syncLedPower(record);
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
async function writeLed(name, send, patch) {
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
        if (record.revision !== revision || ledDevices.get(name) !== record) return false;
        patch(record);
        Tianshan.patchLight(name,lightModel(record));
        syncLedPower(record);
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
