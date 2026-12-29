/** Shared long-press gesture for dashboard widgets and quick actions. */
(function() {
    'use strict';

    const EXCLUDED = 'button, a, input, textarea, .dw-log-toolbar, .quick-action-nohup-bar';

    // Skip the slot occupied by the dragged card in this layout.
    function dropIndex(rects, slot, x, y) {
        const before = rects.findIndex((r, i) => {
            if (i === slot) return false;
            if (y < r.top) return true;
            if (y > r.bottom) return false;
            const sameRow = other => other && Math.abs(other.top - r.top) < 12;
            return sameRow(rects[i - 1]) || sameRow(rects[i + 1])
                ? x < r.left + r.width / 2
                : y < r.top + r.height / 2;
        });
        if (before < 0) return rects.length - 1;
        return before > slot ? before - 1 : before;
    }

    function floatingCopy(item, rect) {
        const copy = item.cloneNode(true);
        // cloneNode copies the canvas element but not its painted glass.
        const canvases = item.querySelectorAll('canvas');
        copy.querySelectorAll('canvas').forEach((canvas, i) => {
            if (canvas.width && canvas.height) canvas.getContext('2d').drawImage(canvases[i], 0, 0);
        });
        copy.classList.remove('drag-pending', 'drag-active-source');
        copy.classList.add('drag-ghost');
        copy.inert = true;
        copy.setAttribute('aria-hidden', 'true');
        for (const el of [copy, ...copy.querySelectorAll('*')]) {
            for (const attr of [...el.attributes]) {
                if (attr.name === 'id' || attr.name.startsWith('on') ||
                    ['data-rule-id', 'data-quick-action', 'data-service-commands', 'data-rule-start-status'].includes(attr.name))
                    el.removeAttribute(attr.name);
            }
        }
        Object.assign(copy.style, {
            position: 'fixed', pointerEvents: 'none', zIndex: 9999,
            width: rect.width + 'px', height: rect.height + 'px'
        });
        document.body.appendChild(copy);
        return copy;
    }

    function positionGhost(d) {
        d.ghost.style.left = d.rect.left + d.dx + 'px';
        d.ghost.style.top = d.rect.top + d.dy + 'px';
    }

    function measureSlots(order, origin) {
        return order.map(el => {
            const r = el.getBoundingClientRect();
            return new DOMRect(r.left - origin.left, r.top - origin.top, r.width, r.height);
        });
    }

    function preview(container, drag, to) {
        const {items, from} = drag;
        const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        const before = animate && new Map(items.map(el => [el, el.getBoundingClientRect()]));
        drag.animations.forEach(a => a.cancel());
        drag.animations = [];
        const order = items.slice();
        const [moved] = order.splice(from, 1);
        order.splice(to, 0, moved);
        order.forEach((el, i) => { el.style.order = i; });
        // Moving a tall card changes row heights. Measure the new visual order
        // before starting any transforms, even when motion is disabled.
        const origin = container.getBoundingClientRect();
        drag.rects = measureSlots(order, origin);
        if (!animate) return;
        order.forEach((el, i) => {
            if (i === to) return;
            const old = before.get(el), r = drag.rects[i];
            const dx = old.left - origin.left - r.left, dy = old.top - origin.top - r.top;
            if (dx || dy) drag.animations.push(el.animate([
                {transform: 'translate(' + dx + 'px,' + dy + 'px)'}, {transform: 'none'}
            ], {duration: 150, easing: 'ease-out'}));
        });
    }

    window.initLongPressDragSort = function(container, options) {
        const {itemSelector, holdMs = 1500, moveThreshold = 8, liveSort = false, updateDOM = false,
            onReorder, onIdle} = options;
        const listeners = new AbortController();
        const {signal} = listeners;
        let drag = null;
        let dragJustEnded = false;

        function begin(e) {
            if (!e.isPrimary || e.button !== 0 || drag || e.target.closest(EXCLUDED)) return;
            const item = e.target.closest(itemSelector);
            if (!item || !container.contains(item)) return;
            const items = [...container.querySelectorAll(itemSelector)];
            if (items.length < 2) return;
            const from = items.indexOf(item);
            // Measure before the pressed style scales the source.
            const rect = item.getBoundingClientRect();
            drag = {
                item, items, from, to: from, id: e.pointerId, x: e.clientX, y: e.clientY,
                rect, dx: 0, dy: 0,
                animations: [], events: new AbortController(), timer: setTimeout(lift, holdMs)
            };
            item.classList.add('drag-pending');
            const during = {signal: drag.events.signal};
            document.addEventListener('pointermove', move, during);
            document.addEventListener('pointerup', release, during);
            document.addEventListener('pointercancel', cancel, during);
            document.addEventListener('keydown', escape, during);
        }

        function lift() {
            const d = drag;
            if (!d.item.isConnected) return finish(false);
            try {
                container.setPointerCapture(d.id);
            } catch {
                return finish(false);
            }
            d.item.classList.replace('drag-pending', 'drag-active-source');
            if (liveSort) {
                d.gridWidth = container.clientWidth;
                d.rects = measureSlots(d.items, container.getBoundingClientRect());
            }
            d.ghost = floatingCopy(d.item, d.rect);
            positionGhost(d);
            if (liveSort && navigator.vibrate) navigator.vibrate(8);
        }

        function liveTarget(d, e) {
            if (container.clientWidth !== d.gridWidth) return -1;
            const origin = container.getBoundingClientRect();
            const x = e.clientX - origin.left, y = e.clientY - origin.top;
            // Releasing without relative movement keeps the last visible preview.
            if (x === d.lastX && y === d.lastY) return d.to;
            d.lastX = x;
            d.lastY = y;
            return dropIndex(d.rects, d.to, x, y);
        }

        function move(e) {
            if (e.pointerId !== drag.id) return;
            const d = drag;
            d.dx = e.clientX - d.x;
            d.dy = e.clientY - d.y;
            if (!d.ghost) {
                if (Math.hypot(d.dx, d.dy) > moveThreshold) finish(false);
                return;
            }
            e.preventDefault();
            positionGhost(d);
            if (!liveSort) return;
            const to = liveTarget(d, e);
            if (to < 0) return finish(false);
            if (to === d.to) return;
            d.to = to;
            preview(container, d, to);
        }

        function release(e) {
            if (e.pointerId !== drag.id) return;
            if (!drag.ghost) return finish(false);
            if (liveSort) return finish(liveTarget(drag, e) === drag.to);
            const items = [...container.querySelectorAll(itemSelector)];
            drag.from = items.indexOf(drag.item);
            drag.to = dropIndex(items.map(el => el.getBoundingClientRect()), drag.from, e.clientX, e.clientY);
            finish(true);
        }
        function cancel(e) {
            if (e.pointerId === drag.id) finish(false);
        }
        function escape(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                finish(false);
            }
        }

        function finish(commit) {
            const d = drag;
            if (!d) return;
            drag = null;
            clearTimeout(d.timer);
            d.events.abort();
            if (container.hasPointerCapture(d.id)) container.releasePointerCapture(d.id);
            d.item.classList.remove('drag-pending', 'drag-active-source');
            d.ghost?.remove();
            if (liveSort && d.ghost) {
                d.animations.forEach(a => a.cancel());
                d.items.forEach(el => el.style.removeProperty('order'));
            }
            if (signal.aborted || !container.contains(d.item)) return;
            if (d.ghost && !liveSort) {
                // Widget tiles still open their editor on click.
                dragJustEnded = true;
                setTimeout(() => { dragJustEnded = false; }, 0);
            }
            if (commit && d.to !== d.from) {
                if (updateDOM) {
                    const before = d.items[d.to > d.from ? d.to + 1 : d.to];
                    container.insertBefore(d.item, before || null);
                }
                onReorder(d.from, d.to);
            }
            onIdle?.();
        }

        container.addEventListener('pointerdown', begin, {signal});
        container.addEventListener('touchmove', e => {
            if (drag?.ghost && e.cancelable) e.preventDefault();
        }, {passive: false, signal});
        container.addEventListener('contextmenu', e => {
            if (drag) e.preventDefault();
        }, {signal});
        if (!liveSort) container.addEventListener('click', e => {
            if (!dragJustEnded) return;
            e.preventDefault();
            e.stopPropagation();
            dragJustEnded = false;
        }, {capture: true, signal});

        return {
            get busy() { return !!drag; },
            destroy() {
                listeners.abort();
                finish(false);
            }
        };
    };
})();
