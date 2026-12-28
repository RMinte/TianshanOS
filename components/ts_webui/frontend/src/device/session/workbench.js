// Global viewport events for navigation and standalone iOS layout.
(function installWorkbenchEvents() {
    window.addEventListener('scroll', () => {
        document.documentElement.classList.toggle('is-scrolled', window.scrollY > 24);
        window.closeLanguageMenu?.();
        window.closeThemeMenu?.();
    }, {passive:true, capture:true});
    const isTouchApp = (typeof navigator !== 'undefined' && navigator.standalone === true)
        || (typeof window.matchMedia === 'function' && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(pointer: coarse)').matches));
    if (isTouchApp) {
        const blockPinch = e => e.preventDefault();
        document.addEventListener('gesturestart', blockPinch, { passive: false });
        document.addEventListener('gesturechange', blockPinch, { passive: false });
        document.addEventListener('gestureend', blockPinch, { passive: false });
        const mainEl = document.querySelector('.main');
        if (mainEl && document.body && typeof ResizeObserver === 'function') {
            let lastMainH = 0;
            let nudgeRaf = 0;
            new ResizeObserver(() => {
                const h = Math.round(mainEl.getBoundingClientRect().height);
                if (h === lastMainH || h <= 0) return;
                lastMainH = h;
                if (nudgeRaf) return;
                document.body.style.paddingBottom = '1px';
                nudgeRaf = requestAnimationFrame(() => {
                    nudgeRaf = 0;
                    document.body.style.paddingBottom = '';
                });
            }).observe(mainEl);
        }
    }

})();
