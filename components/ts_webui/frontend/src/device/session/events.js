import {
    SubscriptionManager, setSubscriptionManagerState, setWsState, subscriptionManager, ws
} from "./connection.js"
import { resetCpuSmoother } from "../system/dashboard.js"
import { handleSshExecMessage } from "../commands/execution.js"
import { clearAllToasts, publishNotice, showToast, toastItems } from "../shared/feedback.js"
import { getLevelName, handleModalLogMessage, modalLogEntries, renderModalLogs, updateModalWsStatus } from "../terminal/logs.js"

// =========================================================================
//                         Footer 版本号更新
// =========================================================================

async function updateFooterVersion() {
    try {
        const versionData = await api.call('ota.version', null, 'GET');
        if (versionData?.data?.version) {
            const versionEl = document.getElementById('footer-version');
            if (versionEl) {
                versionEl.textContent = 'v' + versionData.data.version;
            }
        }
    } catch (error) {
        console.log('Failed to fetch version:', error);
    }
}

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
    updateModalWsStatus(webSocketConnected);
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
        () => { renderWsStatus(true); subscriptionManager?.restore(); },
        () => { resetCpuSmoother(); renderWsStatus(false); }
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

    // 处理日志消息
    if (msg.type === 'log') {
        // 日志页面处理
        if (typeof window.handleLogMessage === 'function') {
            window.handleLogMessage(msg);
        }

        // 模态框实时日志处理
        const modal = document.getElementById('terminal-logs-modal');
        if (modal && !modal.classList.contains('hidden')) {
            handleModalLogMessage(msg);
        }
        return;
    }

    // 处理日志订阅确认
    if (msg.type === 'log_subscribed') {
        if (typeof window.updateWsStatus === 'function') {
            window.updateWsStatus(true);
        }
        return;
    }

    // 处理历史日志响应
    if (msg.type === 'log_history') {
        const logs = msg.logs || [];

        // 日志页面
        if (typeof window.logEntries !== 'undefined') {
            window.logEntries = logs;
            if (typeof window.renderFilteredLogs === 'function') {
                window.renderFilteredLogs();
            }
            showToast(typeof t === 'function' ? t('toast.logsLoadedCount', { count: logs.length }) : `加载了 ${logs.length} 条历史日志`, 'success');
        }

        // 终端页面的日志模态框
        const modal = document.getElementById('terminal-logs-modal');
        if (modal && !modal.classList.contains('hidden')) {
            modalLogEntries.length = 0;
            modalLogEntries.push(...logs.map(log => ({
                level: log.level || 3,
                levelName: getLevelName(log.level || 3),
                tag: log.tag || 'unknown',
                message: log.message || '',
                timestamp: log.timestamp || Date.now(),
                task: log.task || ''
            })));
            renderModalLogs();
        }

        return;
    }

    if (msg.type === 'event') {
        // 刷新相关页面数据
        if (router.currentPage) {
            router.currentPage();
        }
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
    setLastPowerEventState, setupWebSocket, updateFooterVersion, webSocketConnected
}
