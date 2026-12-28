// Global viewport events for navigation and standalone iOS layout.
(function installWorkbenchEvents() {
    const app = document.getElementById('app');
    window.addEventListener('scroll', event => {
        if (event.target === document || event.target === app) {
            document.documentElement.toggleAttribute('data-scrolled', window.scrollY + app.scrollTop > 24);
        }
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
    }

})();
