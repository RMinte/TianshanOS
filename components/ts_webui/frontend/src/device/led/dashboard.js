import { capturePageValidity } from "../config/store.js"
import { lightHooks, lightModel, ledDevices, ledStates, selectedEffects } from "./editor.js"


// LED 控制（系统页面内嵌版）
async function refreshSystemLeds() {
    const pageCurrent = capturePageValidity();
    const container = document.getElementById('system-led-devices-grid');
    if (!container) return;

    try {
        const result = await api.ledList();
        if (!pageCurrent()) return;

        if (result.data && result.data.devices && result.data.devices.length > 0) {
            // 存储设备信息
            result.data.devices.forEach(dev => {
                ledDevices[dev.name] = dev;
                if (dev.current && dev.current.animation) {
                    selectedEffects[dev.name] = dev.current.animation;
                }
                // 初始化 LED 状态
                if (dev.current) {
                    ledStates[dev.name] = dev.current.on || false;
                }
            });

            window.ledDevicesCache = result.data.devices;

            // 渲染设备卡片
            Tianshan.lightState({rows:result.data.devices.map(lightModel),hooks:lightHooks,error:undefined});
        } else {
            Tianshan.lightState({rows:[],error:undefined});
        }
    }catch(error){
        if(pageCurrent())Tianshan.lightState({error:describeFailure({op:'led.list',error,endpoint:'led.list',write:false})});
    }
}

export { refreshSystemLeds }
