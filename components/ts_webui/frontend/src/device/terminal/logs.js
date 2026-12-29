import { ws } from "../session/connection.js"
import { capturePageValidity } from "../config/store.js"
import { showToast } from "../shared/feedback.js"

// =========================================================================
//                         终端页面
// =========================================================================

let webTerminal = null;

function disposeTerminal() {
    closeTerminalLogsModal();
    webTerminal?.destroy();
    webTerminal = null;
}

// Preserve the live session across language changes. An explicit retry replaces the failed instance.
async function loadTerminalPage() {
    const pageCurrent = capturePageValidity();
    disposeTerminal();
    router.navigation?.onDispose(disposeTerminal);
    Tianshan.resetTerminal();
    Tianshan.renderTerminal({actions:{loadTerminalPage,showTerminalLogsModal,terminalClear,terminalDisconnect,closeTerminalLogsModal}});
    const [path, query] = location.hash.split('?');
    const params = new URLSearchParams(query);
    if (pageCurrent() && path === '#/terminal' && params.get('logs') === '1') {
        params.delete('logs');
        history.replaceState(null, '', path + (params.size ? '?' + params : ''));
        showTerminalLogsModal();
    }

    // 初始化终端（标签页可见时才连接，避免后台标签抢占当前会话导致 session_closed）
    webTerminal = new WebTerminal('terminal-container', showToast);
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
let modalLogEntries = new Map();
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
    modalLogEntries.clear();
    Tianshan.setLogs(null);
    updateModalWsStatus();
    subscribeToModalLogs();
}

function closeTerminalLogsModal() {
    if (!modalLogOpen) return;
    modalLogOpen = false;
    clearTimeout(modalLogDebounceTimer);
    if (logStream) ws.send({type:'log_unsubscribe'});
    logStream = null;
    modalLogEntries.clear();
    Tianshan.setSheetOpen('terminal-logs-modal',false);
}

function resetLogConnection() {
    pendingLogAcks = 0;
    logStream = null;
    if (modalLogOpen) updateModalWsStatus();
}

function requestLogSubscription() {
    ++pendingLogAcks;
    ws.send({type:'log_subscribe', minLevel:Number(Tianshan.logLevel())});
}

function subscribeToModalLogs() {
    if (!modalLogOpen || logStream || ws?.readyState !== WebSocket.OPEN) return;
    // A new connection may be a new boot, with sequence numbers starting at 1.
    logStream = {ready:false, history:null, highestSeq:0, clearedSeq:0};
    if (modalLogEntries.size) {
        modalLogEntries.clear();
        renderModalLogs();
    }
    requestLogSubscription();
}

function loadModalHistoryLogs() {
    logsCleared = false;
    if (!logStream) return subscribeToModalLogs();
    logStream.clearedSeq = 0;
    if (pendingLogAcks) return;
    if (logStream.history) {
        // No request IDs. A manual retry after a missing reply needs an
        // ordered acknowledgement before the next history can be accepted.
        logStream.history = null;
        return requestLogSubscription();
    }
    // Tag live entries with the request they arrived during, independent of arrival order.
    logStream.history = Symbol();
    ws.send({type:'log_get_history',limit:500,minLevel:1,maxLevel:Number(Tianshan.logLevel())});
}

function updateModalWsStatus() {
    const status = document.getElementById('modal-ws-status');
    if (!status) return;
    status.className = logStream?.ready ? 'ws-status connected' : 'ws-status connecting';
    status.title = t(logStream?.ready ? 'promptRepair.logConnected' : 'promptRepair.logDisconnected');
}

function updateModalLogFilter() {
    if (logStream?.ready)
        ws.send({type:'log_set_level',minLevel:Number(Tianshan.logLevel())});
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
    const filtered = [...modalLogEntries.values()].filter(entry => {
        // 级别过滤
        if (entry.level > levelFilter) return false;
        // TAG 过滤
        if (tagFilter && !entry.tag.toLowerCase().includes(tagFilter)) return false;
        // 关键词过滤
        if (keywordFilter && !entry.message.toLowerCase().includes(keywordFilter)) return false;
        return true;
    });

    Tianshan.setLogs({entries:filtered,total:modalLogEntries.size,keyword:keywordFilter});
}

function clearModalLogs() {
    logsCleared = true;
    if (logStream) logStream.clearedSeq = logStream.highestSeq;
    modalLogEntries.clear();
    renderModalLogs();
}

function modalLogEntry(msg, request) {
    const level = msg.level || 3;
    return {seq:msg.seq,request,level,levelName:getLevelName(level),tag:msg.tag || 'unknown',message:msg.message || '',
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
        const request = logStream.history;
        logStream.history = null;
        if (!request || logsCleared) return;
        const live = [...modalLogEntries.values()].filter(row => row.request === request);
        modalLogEntries.clear();
        appendModalLogs(msg.logs.map(row => modalLogEntry(row)).concat(live));
    } else {
        appendModalLogs([modalLogEntry(msg,logStream.history)]);
    }
}

function appendModalLogs(rows) {
    let reorder = false, added = false;
    for (const row of rows) {
        const seq = row.seq;
        if (seq != null) {
            if (seq <= logStream.clearedSeq) continue;
            const previous = modalLogEntries.get(seq);
            if (previous) {
                // A previously displayed row can also arrive live during a refresh.
                if (row.request) previous.request = row.request;
                continue;
            }
            if (seq < logStream.highestSeq) reorder = true;
            else logStream.highestSeq = seq;
        }
        // Older firmware has no record identity. Keep each occurrence in wire order.
        modalLogEntries.set(seq ?? Symbol(),row);
        added = true;
    }
    if (!added && rows.length) return;
    if (reorder) modalLogEntries = new Map([...modalLogEntries].sort(([,a],[,b]) => a.seq-b.seq));
    while (modalLogEntries.size > MAX_MODAL_LOG_ENTRIES)
        modalLogEntries.delete(modalLogEntries.keys().next().value);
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
    disposeTerminal, webTerminal, getLevelName, handleModalLogMessage, loadModalHistoryLogs, loadTerminalPage, modalLogDebounceTimer,
    modalLogEntries, modalLogOpen, renderModalLogs, showTerminalLogsModal,
    subscribeToModalLogs, terminalClear, terminalDisconnect, resetLogConnection,
    updateModalLogFilter, updateModalWsStatus
}
