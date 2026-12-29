import { capturePageValidity } from "../config/store.js"
import { showToast } from "../shared/feedback.js"

// =========================================================================
//                         终端页面
// =========================================================================

// Static labels are rendered by React. Keep the live terminal session across language changes.
async function loadTerminalPage() {
    const pageCurrent = capturePageValidity();
    // 取消系统页面的订阅

    // 清理之前的终端实例
    if (webTerminal) {
        webTerminal.destroy();
        webTerminal = null;
    }

    Tianshan.resetTerminal();
    Tianshan.renderTerminal({actions:{loadTerminalPage,showTerminalLogsModal,terminalClear,terminalDisconnect,closeTerminalLogsModal}});
    router.navigation?.onDispose(closeTerminalLogsModal);

    // 初始化终端（标签页可见时才连接，避免后台标签抢占当前会话导致 session_closed）
    webTerminal = new WebTerminal('terminal-container');
    const terminal = webTerminal;
    const ok = await terminal.init();
    if (!pageCurrent() || webTerminal!==terminal || terminal.destroyed) return;
    if(!ok)Tianshan.terminalState({failed:true});
    if (ok) {
        function doConnect() {
            if (!pageCurrent()) return;
            if (document.visibilityState === 'visible') {
                terminal.connect();
            } else {
                const handler = () => {
                    if (!pageCurrent() || terminal.destroyed || terminal!==webTerminal) { document.removeEventListener('visibilitychange', handler); return; }
                    if (document.visibilityState === 'visible') {
                        document.removeEventListener('visibilitychange', handler);
                        terminal.connect();
                    }
                };
                document.addEventListener('visibilitychange',handler);
                router.navigation?.onDispose(()=>document.removeEventListener('visibilitychange',handler));
            }
        }
        doConnect();
    }
}

function terminalClear() {
    if (webTerminal && webTerminal.terminal) {
        webTerminal.terminal.clear();
        webTerminal.writePrompt();
    }
}

function terminalDisconnect() {
    if (webTerminal) {
        webTerminal.disconnect();
        showToast(t('toast.terminalDisconnected'), 'info');
    }
}

// 终端页面日志模态框
const modalLogEntries = [];
let modalLogDebounceTimer = null;
let modalLogOpen = false;
const MAX_MODAL_LOG_ENTRIES = 1000;

// WebSocket delivers the subscription acknowledgements in send order.
// An acknowledgement can still belong to a window that just closed.
let pendingLogAcks = 0;
let logStream = null;
let logsCleared = false;

function showTerminalLogsModal() {
    const modal = document.getElementById('terminal-logs-modal');
    if (!modal || modalLogOpen) return;
    Tianshan.setSheetOpen(modal.id,true);
    modalLogOpen = true;
    logsCleared = false;
    modalLogEntries.length = 0;
    Tianshan.setLogs(null);
    updateModalWsStatus();
    subscribeToModalLogs();
}

function closeTerminalLogsModal() {
    if (!modalLogOpen) return;
    modalLogOpen = false;
    clearTimeout(modalLogDebounceTimer);
    if (logStream) window.ws.send({type:'log_unsubscribe'});
    logStream = null;
    modalLogEntries.length = 0;
    Tianshan.setSheetOpen('terminal-logs-modal',false);
}

function resetLogConnection() {
    pendingLogAcks = 0;
    logStream = null;
    if (modalLogOpen) updateModalWsStatus();
}

function requestLogSubscription() {
    ++pendingLogAcks;
    window.ws.send({type:'log_subscribe', minLevel:Number(Tianshan.logLevel())});
}

function subscribeToModalLogs() {
    if (!modalLogOpen || logStream || window.ws?.readyState !== WebSocket.OPEN) return;
    logStream = {ready:false, liveSinceRequest:null};
    requestLogSubscription();
}

function loadModalHistoryLogs() {
    logsCleared = false;
    if (!logStream) return subscribeToModalLogs();
    if (pendingLogAcks) return;
    if (logStream.liveSinceRequest !== null) {
        // No request IDs. A manual retry after a missing reply needs an
        // ordered acknowledgement before the next history can be accepted.
        logStream.liveSinceRequest = null;
        return requestLogSubscription();
    }
    logStream.liveSinceRequest = 0;
    window.ws.send({type:'log_get_history',limit:500,minLevel:1,maxLevel:Number(Tianshan.logLevel())});
}

function updateModalWsStatus() {
    const status = document.getElementById('modal-ws-status');
    if (!status) return;
    status.className = logStream?.ready ? 'ws-status connected' : 'ws-status connecting';
    status.title = t(logStream?.ready ? 'promptRepair.logConnected' : 'promptRepair.logDisconnected');
}

function updateModalLogFilter() {
    if (logStream?.ready)
        window.ws.send({type:'log_set_level',minLevel:Number(Tianshan.logLevel())});
    renderModalLogs();
}

function debounceRenderModalLogs() {
    if (modalLogDebounceTimer) clearTimeout(modalLogDebounceTimer);
    modalLogDebounceTimer = setTimeout(renderModalLogs, 300);
}

function renderModalLogs() {
    const container = document.getElementById('modal-log-container');
    if (!container) return;

    // 获取过滤条件
    const levelFilter = parseInt(Tianshan.logLevel());
    const tagFilter = document.getElementById('modal-log-tag-filter')?.value.toLowerCase().trim() || '';
    const keywordFilter = document.getElementById('modal-log-keyword-filter')?.value.toLowerCase().trim() || '';

    // 过滤日志
    let filtered = modalLogEntries.filter(entry => {
        // 级别过滤
        if (entry.level > levelFilter) return false;
        // TAG 过滤
        if (tagFilter && !entry.tag.toLowerCase().includes(tagFilter)) return false;
        // 关键词过滤
        if (keywordFilter && !entry.message.toLowerCase().includes(keywordFilter)) return false;
        return true;
    });

    Tianshan.setLogs({entries:filtered,total:modalLogEntries.length,keyword:keywordFilter});
}

function clearModalLogs() {
    logsCleared = true;
    modalLogEntries.length = 0;
    renderModalLogs();
}

function modalLogEntry(msg) {
    const level = msg.level || 3;
    return {level,levelName:getLevelName(level),tag:msg.tag || 'unknown',message:msg.message || '',
        timestamp:msg.timestamp ?? Date.now(),task:msg.task || ''};
}

function handleModalLogMessage(msg) {
    if (msg.type === 'log_subscribed') {
        if (!pendingLogAcks) return;
        --pendingLogAcks;
        if (pendingLogAcks || !logStream) return;
        logStream.ready = true;
        updateModalWsStatus();
        if (msg.minLevel !== Number(Tianshan.logLevel())) updateModalLogFilter();
        if (!logsCleared) loadModalHistoryLogs();
        return;
    }
    if (!logStream?.ready) return;
    if (msg.type === 'log_history') {
        const live = logStream.liveSinceRequest;
        logStream.liveSinceRequest = null;
        if (live === null || logsCleared) return;
        // Replace only the rows present when the request was sent.
        modalLogEntries.splice(0, Math.max(0,modalLogEntries.length-live), ...msg.logs.map(modalLogEntry));
    } else {
        if (logStream.liveSinceRequest !== null) ++logStream.liveSinceRequest;
        modalLogEntries.push(modalLogEntry(msg));
    }
    if (modalLogEntries.length > MAX_MODAL_LOG_ENTRIES)
        modalLogEntries.splice(0,modalLogEntries.length-MAX_MODAL_LOG_ENTRIES);
    renderModalLogs();
}

function getLevelName(level) {
    const names = { 1: 'ERROR', 2: 'WARN', 3: 'INFO', 4: 'DEBUG', 5: 'VERBOSE' };
    return names[level] || 'UNKNOWN';
}

function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export {
    MAX_MODAL_LOG_ENTRIES, clearModalLogs, closeTerminalLogsModal, debounceRenderModalLogs, escapeRegex,
    getLevelName, handleModalLogMessage, loadModalHistoryLogs, loadTerminalPage, modalLogDebounceTimer,
    modalLogEntries, modalLogOpen, renderModalLogs, showTerminalLogsModal,
    subscribeToModalLogs, terminalClear, terminalDisconnect, resetLogConnection,
    updateModalLogFilter, updateModalWsStatus
}
