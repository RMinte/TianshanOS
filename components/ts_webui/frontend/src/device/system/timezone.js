import { refreshSystemPage } from "./dashboard.js"
import { syncTimeFromBrowser } from "../services/dashboard.js"
import { reportFailure, showToast } from "../shared/feedback.js"

function showTimezoneModal(){
    Tianshan.timezonePanel(null);
    Tianshan.timezonePanel({actions:{zone:document.getElementById('sys-timezone')?.textContent.trim()||'',
        apply:applyTimezone,sync:syncTimeFromBrowser,cancel:hideTimezoneModal}});
    const modal=document.getElementById('timezone-modal');
    router.navigation?.onDispose(()=>{if(modal.isConnected)hideTimezoneModal()});
}
function hideTimezoneModal(){Tianshan.timezonePanel(null);}
async function applyTimezone(timezone){
    const modal=document.getElementById('timezone-modal');
    let result;
    try {
        result = await api.timeSetTimezone(timezone);
    } catch (error) {
        if (modal?.isConnected) reportFailure({op:'system.timezone',error,write:true});
        throw error;
    }
    if (!modal?.isConnected) return;
    if (!result.data?.success) {
        const failure = reportFailure({op:'system.timezone',result,endpoint:'time.set_timezone',write:true});
        throw new Error(failure.message);
    }
    showToast(t('common.timezoneSetSuccess', { timezone, localTime: result.data.local_time }), 'success');
    // Resolving the dialog action starts its exit. The dashboard refresh runs independently.
    void refreshSystemPage().catch(error=>reportFailure({error,write:false}));
}

export { applyTimezone, hideTimezoneModal, showTimezoneModal }
