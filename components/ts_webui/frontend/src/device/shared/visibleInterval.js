// Pausing display updates must not release an in-flight read or cancel a write.
// The owner performs its initial read and disposes the returned subscription.
export function visibleInterval(tick, ms) {
    let timer = document.hidden ? null : setInterval(tick, ms);
    function visibility() {
        if (document.hidden) {
            clearInterval(timer);
            timer = null;
        } else if (timer === null) {
            timer = setInterval(tick, ms);
            tick();
        }
    }
    document.addEventListener('visibilitychange', visibility);
    return () => {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', visibility);
    };
}
