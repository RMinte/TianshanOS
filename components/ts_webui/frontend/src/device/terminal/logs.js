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
        showToast(typeof t === 'function' ? t('toast.terminalDisconnected') : '终端已断开', 'info');
    }
}

// 终端页面日志模态框
let modalLogEntries = [];
let modalLogDebounceTimer = null;
let modalLogSubscribed = false;
let modalLogRetry;
const MAX_MODAL_LOG_ENTRIES = 1000;

function showTerminalLogsModal() {
    const modal = document.getElementById('terminal-logs-modal');
    if (!modal) return;

    Tianshan.setSheetOpen(modal.id,true);
    modalLogEntries.length = 0;
    Tianshan.setLogs(null);
    subscribeToModalLogs();
}

function closeTerminalLogsModal() {
    const modal = document.getElementById('terminal-logs-modal');
    clearTimeout(modalLogRetry);
    clearTimeout(modalLogDebounceTimer);
    if (modal) {
        Tianshan.setSheetOpen(modal.id,false);
        unsubscribeFromModalLogs();
        modalLogEntries.length = 0;
    }
}

// 订阅模态框日志
function subscribeToModalLogs() {
    const levelFilter = Tianshan.logLevel();
    const minLevel = parseInt(levelFilter);

    if (window.ws && window.ws.readyState === WebSocket.OPEN) {
        window.ws.send({
            type: 'log_subscribe',
            minLevel: minLevel
        });
        modalLogSubscribed = true;
        updateModalWsStatus(true);
        loadModalHistoryLogs();
    } else {
        updateModalWsStatus(false);
        clearTimeout(modalLogRetry);
        modalLogRetry=setTimeout(subscribeToModalLogs, 1000);
    }
}

// 取消订阅模态框日志
function unsubscribeFromModalLogs() {
    if (window.ws && window.ws.readyState === WebSocket.OPEN && modalLogSubscribed) {
        window.ws.send({ type: 'log_unsubscribe' });
    }
    modalLogSubscribed = false;
    updateModalWsStatus(false);
}

// 加载历史日志
async function loadModalHistoryLogs() {
    if (!window.ws || window.ws.readyState !== WebSocket.OPEN) return;

    const levelFilter = Tianshan.logLevel();

    // 通过 WebSocket 请求历史日志
    window.ws.send({
        type: 'log_get_history',
        limit: 500,
        minLevel: 1,
        maxLevel: parseInt(levelFilter)
    });
}

// 更新模态框WebSocket状态显示
function updateModalWsStatus(connected) {
    const statusEl = document.getElementById('modal-ws-status');
    if (statusEl) {
        if (connected) {
            statusEl.className = 'ws-status connected';
            statusEl.title = t('promptRepair.logConnected');
        } else {
            statusEl.className = 'ws-status connecting';
            statusEl.title = t('promptRepair.logDisconnected');
        }
    }
}

function updateModalLogFilter() {
    const levelFilter = Tianshan.logLevel();
    const minLevel = parseInt(levelFilter);

    // 更新 WebSocket 订阅级别
    if (window.ws && window.ws.readyState === WebSocket.OPEN && modalLogSubscribed) {
        window.ws.send({
            type: 'log_set_level',
            minLevel: minLevel
        });
    }

    // 重新渲染现有日志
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
    modalLogEntries.length = 0;
    renderModalLogs();
}

// 处理模态框实时日志消息
function handleModalLogMessage(msg) {
    const logEntry = {
        level: msg.level || 3,
        levelName: getLevelName(msg.level || 3),
        tag: msg.tag || 'unknown',
        message: msg.message || '',
        timestamp: msg.timestamp || Date.now(),
        task: msg.task || ''
    };

    modalLogEntries.push(logEntry);

    if (modalLogEntries.length > MAX_MODAL_LOG_ENTRIES) {
        modalLogEntries.shift();  // 移除最旧的日志
    }

    // 重新渲染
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
    modalLogEntries, modalLogRetry, modalLogSubscribed, renderModalLogs, showTerminalLogsModal,
    subscribeToModalLogs, terminalClear, terminalDisconnect, unsubscribeFromModalLogs,
    updateModalLogFilter, updateModalWsStatus
}
