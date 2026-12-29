// Touch handling for standalone iOS layout.
(function installWorkbenchEvents() {
    const isTouchApp = (typeof navigator !== 'undefined' && navigator.standalone === true)
        || (typeof window.matchMedia === 'function' && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(pointer: coarse)').matches));
    if (isTouchApp) {
        const blockPinch = e => e.preventDefault();
        document.addEventListener('gesturestart', blockPinch, { passive: false });
        document.addEventListener('gesturechange', blockPinch, { passive: false });
        document.addEventListener('gestureend', blockPinch, { passive: false });
    }

})();
