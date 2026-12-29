import { configurationList } from '../config/store.js'
import { ws } from '../session/connection.js'
import { reportFailure } from '../shared/feedback.js'
import { refreshQuickActions, renderAutomaticStarts } from './dashboard.js'

// Touch browsers can retarget the click after pointerup if another device
// reorders the cards. Match the button itself, including taps on its SVG.
function guardQuickActionClicks(grid, signal) {
    let pressed = null;
    const options = {capture: true, signal};
    grid.addEventListener('pointerdown', e => {
        if (!e.isPrimary || e.button !== 0) return;
        pressed = {id: e.pointerId, button: e.target.closest('[data-quick-action]')};
    }, options);
    grid.addEventListener('pointercancel', e => {
        if (e.isPrimary && e.pointerId === pressed?.id) pressed = null;
    }, options);
    grid.addEventListener('click', e => {
        if (!(e.detail > 0 || e.pointerType)) return; // Keyboard / accessibility activation.
        const button = e.target.closest('[data-quick-action]');
        if (button && button !== pressed?.button) {
            e.preventDefault();
            e.stopPropagation();
        }
        pressed = null;
    }, options);
}

function orderedQuickRules(rules, order) {
    const visible = rules.filter(rule => rule.show_on_dashboard === true);
    if (!order.length) return visible;
    const rank = new Map(order.map((id, i) => [id, i]));
    return visible.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
}

// A completed drag belongs to this login, even after the dashboard is gone.
let quickOrderWrites = null;
window.addEventListener('authChanged', () => { quickOrderWrites = null; });

async function flushQuickOrder(writes) {
    while (writes.pending) {
        const order = writes.pending, owner = ws?.ws ?? null;
        writes.pending = null;
        let revision, error;
        try {
            const {data} = requireApiSuccess(await api.call('ui.quick_order.set', {order}, 'POST'), 'ui.quick_order.set');
            revision = data.revision;
        } catch (e) {
            error = e;
        }
        if (writes !== quickOrderWrites || writes.token !== api.token) return;
        if (!writes.pending) writes.tail = null;
        if (writes.onResult) writes.onResult(order, owner, revision, error);
        else if (error && !writes.pending) reportFailure({op: 'quick.saveorder', phase: 'away', error, write: true});
    }
}

function bindQuickOrder(grid, pageCurrent) {
    const writes = quickOrderWrites ??= {token: api.token, pending: null, tail: null, onResult: null};
    const listeners = new AbortController();
    guardQuickActionClicks(grid, listeners.signal);
    const current = () => !listeners.signal.aborted && grid.isConnected && pageCurrent();
    let confirmed = [], revision = -1, attempted = -1, latest = 0;
    let socket, reqSeq = 0, reading = false, refreshDue = false;
    let verify = false, failed = null, pendingStarts = null;
    const sort = typeof initLongPressDragSort === 'function' ? initLongPressDragSort(grid, {
        itemSelector: '.quick-action-card', holdMs: 500, liveSort: true,
        onReorder(from, to) {
            ++reqSeq;
            if (reading) attempted = -1;
            reading = false;
            writes.pending = Tianshan.reorderQuick(from, to);
            failed = null;
            if (!writes.tail) writes.tail = flushQuickOrder(writes);
        },
        onIdle() {
            if (pendingStarts && current()) {
                renderAutomaticStarts(pendingStarts);
                pendingStarts = null;
            }
            sync();
        }
    }) : null;

    function apply() {
        const rules = configurationList('quick-rules')?.items;
        if (!rules) return;
        const focus = grid.contains(document.activeElement) && document.activeElement;
        Tianshan.applyQuickOrder(orderedQuickRules(rules, confirmed).map(rule => rule.id));
        if (focus && document.activeElement !== focus) focus.focus({preventScroll: true});
    }

    // The attempted revision also covers slow/failed reads. Do not issue a
    // new GET on every dashboard tick. A new socket starts a new revision scope.
    function sync() {
        if (!current() || sort?.busy || writes.tail) return;
        if (failed) {
            apply();
            reportFailure({op: 'quick.saveorder', error: failed, write: true});
            failed = null;
        }
        if (refreshDue) {
            refreshDue = false;
            void refreshQuickActions();
        }
        if (!reading && (verify || latest > Math.max(revision, attempted))) return read();
    }

    async function read() {
        const seq = ++reqSeq;
        reading = true;
        attempted = latest;
        const checking = verify;
        try {
            const {data} = requireApiSuccess(await api.call('ui.quick_order.get', null, 'GET'), 'ui.quick_order.get');
            if (!current() || seq !== reqSeq) return;
            if (sort?.busy) {
                attempted = -1;
                return;
            }
            verify = false;
            confirmed = data.order;
            revision = data.revision;
            apply();
        } catch (error) {
            if (!current() || seq !== reqSeq) return;
            verify = false;
            if (checking) reportFailure({op: 'quick.saveorder', error, token: 'result_unknown'});
            else reportFailure({op: 'quick.loadorder', error, write: false});
        } finally {
            if (seq === reqSeq) {
                reading = false;
                sync();
            }
        }
    }

    function onResult(order, owner, committed, error) {
        if (error) {
            // An earlier write may have reached the device. Verify once after the queue.
            verify ||= describeFailure({op: 'quick.saveorder', error, write: true}).uncertain;
            if (!writes.pending && !verify) failed = error;
        } else {
            confirmed = order;
            if (owner === socket) revision = committed;
            verify = false;
        }
        sync();
    }

    return {
        get order() { return confirmed; },
        async start() {
            if (writes.tail) await writes.tail;
            if (!current()) return;
            writes.onResult = onResult;
            socket = ws?.ws ?? null;
            return read();
        },
        observe(remote) {
            if (socket === undefined || !Number.isInteger(remote)) return;
            if (socket !== ws?.ws) {
                socket = ws?.ws;
                ++reqSeq;
                reading = false;
                revision = attempted = -1;
                latest = 0;
            }
            latest = Math.max(latest, remote);
            sync();
        },
        deferStarts(items) {
            if (!sort?.busy) return false;
            pendingStarts = items;
            return true;
        },
        deferRefresh() {
            if (socket === undefined) return true;
            if (sort?.busy || writes.tail) refreshDue = true;
            return refreshDue;
        },
        destroy() {
            writes.onResult = null;
            listeners.abort();
            delete grid.quickOrder;
            sort?.destroy();
            // An in-flight save owns the final notice, even when pending is empty.
            if (writes.token === api.token && !writes.tail) {
                if (failed) reportFailure({op: 'quick.saveorder', phase: 'away', error: failed, write: true});
                else if (verify) reportFailure({op: 'quick.saveorder', token: 'result_unknown'});
            }
            failed = pendingStarts = null;
            verify = false;
        }
    };
}

export {bindQuickOrder, orderedQuickRules}
