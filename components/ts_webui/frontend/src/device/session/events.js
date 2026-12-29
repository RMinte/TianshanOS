import {
    SubscriptionManager, setSubscriptionManagerState, setWsState, subscriptionManager, ws
} from "./connection.js"
import { loadSystemPage, refreshSystemPageOnce, resetCpuSmoother } from "../system/dashboard.js"
import { handleSshExecMessage } from "../commands/execution.js"
import { clearAllToasts, publishNotice, showToast, toastItems } from "../shared/feedback.js"
import { handleModalLogMessage, resetLogConnection, subscribeToModalLogs, updateModalWsStatus } from "../terminal/logs.js"

// =========================================================================
//                         WebSocket
// =========================================================================

let webSocketConnected = false;
function renderWsStatus(connected = webSocketConnected) {
    webSocketConnected = connected;
    Tianshan.connectionStatus({connected, text:t(connected ? 'network.connected' : 'network.disconnected')});
}
window.addEventListener('languageChanged', () => {
    renderWsStatus();
    clearAllToasts();
    if (lastPowerEvent) renderPowerNotice(lastPowerEvent);
    updateModalWsStatus();
});

let resumeWsAfterPageShow = false;
let resumeTerminalAfterPageShow = false;
window.addEventListener('pagehide', () => {
    resumeWsAfterPageShow = !!ws?.shouldReconnect;
    resumeTerminalAfterPageShow = typeof webTerminal !== 'undefined' && !!webTerminal && !webTerminal.destroyed && !!webTerminal.shouldReconnect;
    if (ws) ws.suspend();
    if (typeof webTerminal !== 'undefined' && webTerminal) webTerminal.suspend();
});
function resumeSuspendedConnections() {
    if (resumeWsAfterPageShow) {
        resumeWsAfterPageShow = false;
        if (ws && ws.shouldReconnect) ws.connect();
    } else if (ws && ws.shouldReconnect) {
        ws.probe();
    }
    if (resumeTerminalAfterPageShow) {
        resumeTerminalAfterPageShow = false;
        if (typeof webTerminal !== 'undefined' && webTerminal && !webTerminal.destroyed && webTerminal.shouldReconnect && (!webTerminal.ws || webTerminal.ws.readyState >= WebSocket.CLOSING)) {
            webTerminal.connect();
        }
    } else if (typeof webTerminal !== 'undefined' && webTerminal && !webTerminal.destroyed && webTerminal.shouldReconnect) {
        webTerminal.probe();
    }
}
window.addEventListener('pageshow', (event) => {
    if (!event.persisted || (!resumeWsAfterPageShow && !resumeTerminalAfterPageShow)) return;
    resumeSuspendedConnections();
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    resumeSuspendedConnections();
});

function setupWebSocket() {
    setWsState(new TianshanWS(
        (msg) => handleEvent(msg),
        () => {
            renderWsStatus(true);
            subscriptionManager?.restore();
            subscribeToModalLogs();
        },
        () => {
            resetCpuSmoother();
            renderWsStatus(false);
            resetLogConnection();
        }
    ));
    ws.disconnect();

    // 初始化订阅管理器
    setSubscriptionManagerState(new SubscriptionManager(ws));

    // 暴露给全局，供日志页面使用
    window.ws = ws;
    window.subscriptionManager = subscriptionManager;
}

function handleEvent(msg) {
    if (msg.type === 'connection_busy') {
        showToast(t('terminal.connectionBusy'), 'warning', 7000);
        return;
    }
    // console.log('Event:', msg);

    // 处理订阅管理器消息 (subscribed/unsubscribed/data)
    if (subscriptionManager && (msg.type === 'subscribed' || msg.type === 'unsubscribed' || msg.type === 'data')) {
        subscriptionManager.handleMessage(msg);
        return;
    }

    if (msg.type === 'auth_error') return resetLogConnection();
    if (msg.type === 'log' || msg.type === 'log_subscribed' || msg.type === 'log_history')
        return handleModalLogMessage(msg);

    if (msg.type === 'event') {
        // A broadcast is not a navigation. Keep the current page and its subscriptions.
        if (router.currentPage === loadSystemPage) void refreshSystemPageOnce();
        return;
    }

    // 处理电压保护事件
    if (msg.type === 'power_event') {
        handlePowerEvent(msg);
    }

    // 处理 SSH Exec 流式输出消息
    if (msg.type && msg.type.startsWith('ssh_exec_')) {
        handleSshExecMessage(msg);
    }
}

// 处理电压保护事件
let lastPowerEvent = null;
function renderPowerNotice(msg) {
    const stage = { LOW_VOLTAGE:'lowVoltage', SHUTDOWN:'shutdownStarted',
        PROTECTED:'protected', RECOVERY:'recovering', NORMAL:'restored' }[msg.state];
    const item = toastItems.find(x => x.customId === 'power');
    const restored = msg.state === 'NORMAL';
    if (!stage || (restored && !item)) return;
    const voltage = Number.isFinite(msg.voltage) ? msg.voltage.toFixed(2) : '—';
    const text = t('powerNotice.' + stage, {voltage, countdown: msg.countdown ?? '—'});
    const type = restored ? 'success' : msg.state === 'LOW_VOLTAGE' ? 'warning' : 'error';
    if (item?.text === text && item.stage === stage) return;
    publishNotice({customId:'power',stage,text,type,priority:restored?0:3,pinned:!restored,duration:restored?4000:0});

}

function handlePowerEvent(msg) {
    if (msg.state === 'NORMAL' && !lastPowerEvent) return;
    lastPowerEvent = msg.state === 'NORMAL' ? null : msg;
    renderPowerNotice(msg);
}

function setLastPowerEventState(next){ lastPowerEvent=next; return next; }

export {
    handleEvent, handlePowerEvent, lastPowerEvent, renderPowerNotice, renderWsStatus,
    resumeSuspendedConnections, resumeTerminalAfterPageShow, resumeWsAfterPageShow,
    setLastPowerEventState, setupWebSocket, webSocketConnected
}
