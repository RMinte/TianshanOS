import { isEnglish } from "./controls.js"
import { escapeHtml } from "../network/settings.js"

// =========================================================================
//                         工具函数
// =========================================================================

function formatUptime(ms) {
    if (ms == null || (ms === 0 && !isEnglish())) return '-';
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    const d = t('common.days');
    const h = t('common.hours');
    const m = t('common.minutes');
    const s = t('common.seconds');

    if (days > 0) return `${days} ${d} ${hours % 24} ${h}`;
    if (hours > 0) return `${hours} ${h} ${minutes % 60} ${m}`;
    if (minutes > 0) return `${minutes} ${m}`;
    return `${seconds} ${s}`;
}

// 确认弹窗（替代原生 confirm）：返回 Promise。tone='danger' 时主按钮为红色且不响应 Enter；third 为中间的第二选项（返回 'alt'）；slide 提供完整文案时启用高危滑动确认条
let confirmSheetSeq = 0;
function confirmSheet(options = {}) {
    return Tianshan.confirm('confirm-sheet-' + (++confirmSheetSeq), options);
}

async function confirmAction(message, opts = {}) {
    if (!window.i18n?.isReady() || !message || message.includes(i18n.unavailable())) {
        showToast(i18n.unavailable(), 'error');
        return false;
    }
    return confirmSheet({ home:opts.home, title: opts.title || t('common.confirm'), body: message, primary: opts.primary, tone: opts.tone, secondary: opts.secondary, slide: opts.slide, submit:opts.submit, signal: opts.signal, trapFocus: !!opts.trapFocus });
}

let toastTimer = null;
let toastDeadline = 0;
let toastPriority = 0;
const toastItems = [];
let toastHovered = false;
let toastWindowBlurred = false;
let toastLeaveTimer = null;
const TOAST_MAX_VISIBLE = 3;

function setToastHovered(inside) {
    clearTimeout(toastLeaveTimer);
    if (inside) {
        if (toastHovered) return;
        toastHovered = true;
        syncToastTimers();
    } else {
        toastLeaveTimer = setTimeout(() => {
            toastHovered = false;
            syncToastTimers();
        }, 60);
    }
}
function isToastPaused(focus) {
    // Blur supplies the next target, including null. A pointer click can leave
    // a button focused after the pointer has already left the notification.
    if (focus === undefined) {
        focus = document.activeElement;
        if (!focus?.matches(':focus-visible')) focus = null;
    }
    // The SDK calls onDismiss before moving focus off the closing host.
    const region = focus?.closest?.('.notice-stack');
    const live = region && !focus.closest('[data-ending-style],[inert]');
    const host = live ? focus.closest('[data-glass-toast]') : null;
    const key = host?.querySelector('[data-notice]')?.dataset.notice;
    const head = live && !host && toastItems.length>1 && focus.closest('button');
    return toastHovered || !!document.hidden || toastWindowBlurred ||
        !!head || toastItems.some(item => item.expanded || item.key === key);
}
function syncToastFrontMeta() {
    const front = toastItems[0];
    if (front) {
        toastPriority = front.priority;
        toastDeadline = front.held ? Infinity : ((front.armedAt ?? Date.now()) + front.remaining);
        toastTimer = front.timer;
    } else {
        toastPriority = 0;
        toastDeadline = 0;
        toastTimer = null;
    }
}
function languageToast(notice) {
    if (!notice) {
        dismissToastItem(toastItems.find(item => item.customId === 'language'));
        return;
    }
    const {failed, text, retry, retryLabel} = notice;
    publishNotice({customId:'language',pinned:true,duration:0,priority:failed?3:1,
        type:failed?'error':'info',text,retry,retryLabel});
}

function armToastItem(item, ms) {
    clearTimeout(item.timer);
    item.timer = null;
    item.remaining = ms;
    item.armedAt = Date.now();
    if (!Number.isFinite(ms) || ms <= 0 || isToastPaused()) { item.held = true; syncToastFrontMeta(); return; }
    item.held = false;
    item.timer = setTimeout(() => dismissToastItem(item), ms);
    syncToastFrontMeta();
}
function syncToastTimers(nextFocus) {
    const paused = isToastPaused(nextFocus);
    const now = Date.now();
    for (const item of toastItems) {
        if (!Number.isFinite(item.duration) || item.duration <= 0) continue;
        if (paused) {
            if (!item.held) {
                item.held = true;
                // Hover or keyboard focus can arrive while opacity is still
                // zero. Keep the same resume grace, with no reading time spent.
                item.remaining = Math.max(1500, item.remaining - (now - (item.armedAt ?? now)));
                clearTimeout(item.timer);
                item.timer = null;
            }
        } else if (item.held) {
            item.held = false;
            if (item.armedAt === undefined) continue;
            item.armedAt = now;
            item.timer = setTimeout(() => dismissToastItem(item), item.remaining);
        }
    }
    syncToastFrontMeta();
}
function removeToastItem(item) {
    const index=toastItems.indexOf(item);
    if(index<0)return;
    clearTimeout(item.timer);
    toastItems.splice(index,1);
    if (!toastItems.length) {
        clearTimeout(toastLeaveTimer);
        toastHovered = false;
    }
    syncToastTimers();
    return true;
}
function dismissToastItem(item) {
    if (removeToastItem(item)) Tianshan.dismiss(item.key);
}
function clearAllToasts() {
    for(const item of [...toastItems])dismissToastItem(item);
}
document.addEventListener('visibilitychange',()=>syncToastTimers());
window.addEventListener('blur',()=>{toastWindowBlurred=true;syncToastTimers();});
window.addEventListener('focus',()=>{toastWindowBlurred=false;syncToastTimers();});

let noticeSequence=0;
function publishNotice(next,attempt) {
    if(attempt&&!attempt.isCurrent())return;
    const front=toastItems[0];
    const previous=next.customId?toastItems.find(item=>item.customId===next.customId):
        (!next.rich&&front&&!front.rich&&front.type===next.type&&front.text===next.text?front:null);
    if(!previous&&!next.pinned&&!attempt&&front&&!front.pinned&&toastPriority>next.priority&&toastDeadline-Date.now()>next.duration)return;
    if(previous)clearTimeout(previous.timer);
    if(next.rich&&!next.customId){
        for(const item of [...toastItems])if(item.rich&&!item.expanded&&item.priority<=next.priority)dismissToastItem(item);
    }
    if(front&&!front.pinned&&!front.rich&&!front.customId&&front.type==='info'&&(next.rich||next.type!=='info'))dismissToastItem(front);
    const item={...next,key:previous?.key||'notice-'+(++noticeSequence),onDismiss:()=>removeToastItem(item)};
    if(previous)toastItems[toastItems.indexOf(previous)]=item;
    else toastItems.unshift(item);
    if(toastItems.length>TOAST_MAX_VISIBLE){
        const oldest=toastItems.slice(1).reverse().filter(x=>!x.pinned&&!x.expanded).sort((a,b)=>a.priority-b.priority)[0];
        if(oldest)dismissToastItem(oldest);
        else if(!item.pinned){toastItems.shift();return;}
    }
    // Keep the full reading time available while the kit gathers the page.
    // A blocked main thread can spend the entire duration before first paint.
    const timed = Number.isFinite(item.duration) && item.duration > 0;
    item.remaining = item.duration;
    item.held = !timed || isToastPaused();
    if (timed) {
        item.onPresented = () => {
            // A replacement with the same public id owns a new lifetime.
            if (item.armedAt === undefined && toastItems.includes(item)) armToastItem(item, item.remaining);
        };
    }
    Tianshan.notify(item);
    // A replacement can unmount the focused Copy button during flushSync.
    if (previous || next.pinned) syncToastTimers();
    else syncToastFrontMeta();
    return item.customId;
}
function showToast(message,type='info',duration=3000,attempt=null,opts=null){
    return publishNotice({text:String(message??''),type,duration,customId:opts?.id||null,
        priority:type==='error'?2:type==='warning'?1:0},attempt);
}
// The same read can fail while the page and its editor are both starting.
// Transfer that failure to the editor; unrelated messages and writes remain.
const inlineFailures = new WeakMap();
function readCause(endpoint, failure) {
    return endpoint && JSON.stringify([endpoint, failure.token, failure.raw, failure.message]);
}
function editorReadFailure(panel, endpoint, failure) {
    if (!failure) {inlineFailures.delete(panel); return;}
    const cause = readCause(endpoint, failure);
    inlineFailures.set(panel, cause);
    for (const item of [...toastItems]) {
        if (item.readCause === cause && !item.pinned && !item.expanded) dismissToastItem(item);
    }
}
function showFailureToast(message,details='',{type='error',duration=8000,attempt=null,id=null,readCause=null}={}){
    return publishNotice({rich:true,readCause,details,text:String(message??''),type,duration,customId:id,
        priority:type==='error'?2:type==='warning'?1:0},attempt);
}

// Describe a failed operation (see describeFailure in api.js) and show it. A result the device could not confirm is a
// warning, not an error: the operation may or may not have happened.
function reportFailure(spec, {type = null, attempt = null} = {}) {
    const failure = describeFailure(spec);
    const cause = spec.write === false && readCause(spec.endpoint || spec.error?.operation, failure);
    if (cause && [...document.querySelectorAll('.modal:not(.hidden):not(.closing)')].some(panel => inlineFailures.get(panel) === cause)) return failure;
    showFailureToast(failure.message, failure.details, {type: type || (failure.uncertain ? 'warning' : 'error'), attempt, readCause:cause});
    return failure;
}

// The same sentence written into the page (a list that could not be loaded, a status line, a result box) instead of a
// toast. Returns HTML-safe markup: the sentence, and when there are technical details a "Details" link that opens them.
// The sentence only, for a plain text pane (command output): no markup, no details.
function failureText(spec) {
    return describeFailure(spec).message;
}
function showKeyFailure(box,spec){
    const failure=describeFailure(spec);
    Tianshan.keyOutput(box.id,{...failure,tone:'error'});
    return failure;
}

// 统一剪贴板写入：安全上下文优先 Clipboard API 并尊重浏览器显式拒绝；纯 HTTP 局域网等无 API 场景自动降级至离屏 textarea + execCommand('copy')
async function copyTextToClipboard(text) {
    const value = String(text ?? '');
    const canUseClipboardApi = (typeof window === 'undefined' || window.isSecureContext !== false)
        && typeof navigator !== 'undefined' && navigator.clipboard
        && typeof navigator.clipboard.writeText === 'function';
    if (canUseClipboardApi) {
        await navigator.clipboard.writeText(value);
        return;
    }
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
        throw new Error('Clipboard unavailable');
    }
    const prevFocus = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;font-size:16px;pointer-events:none';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, value.length);
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } finally {
        ta.remove();
        if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
            prevFocus.focus({ preventScroll: true });
        }
    }
    if (!ok) throw new Error('execCommand copy rejected');
}

// The browser refused to write to the clipboard (not the device's doing).
function reportCopyFailure(error) {
    return reportFailure({ op: 'clipboard.copy', token: 'clipboard_denied', error, write: false });
}

// An address in a sentence: long ones are cut so the sentence stays readable.
function shortUrl(url) {
    const text = String(url ?? '');
    return text.length > 60 ? text.slice(0, 57) + '…' : text;
}
function failureNote(spec) {
    const failure = describeFailure(spec);
    return `<span${failure.details ? ` title="${escapeHtml(failure.details)}"` : ''}>${escapeHtml(failure.message)}</span>`;
}

export {
    TOAST_MAX_VISIBLE, armToastItem, clearAllToasts, confirmAction, confirmSheet,
    copyTextToClipboard, dismissToastItem, editorReadFailure, failureNote, failureText, formatUptime,
    isToastPaused, languageToast, noticeSequence, publishNotice, reportCopyFailure, reportFailure,
    setToastHovered, shortUrl, showFailureToast, showKeyFailure, showToast, syncToastFrontMeta,
    syncToastTimers, toastDeadline, toastItems, toastLeaveTimer, toastPriority, toastHovered,
    toastTimer, toastWindowBlurred
}
