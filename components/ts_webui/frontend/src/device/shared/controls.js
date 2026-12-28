// 带状态的电源图标按钮（AGX / LPMU）：收起态为 7px 指示灯 + 设备图标，悬停/聚焦平滑展开设备名称与实时状态
function syncPowerButton(device,nameKey,level,status,title) {
    Tianshan.resources.power({[device]:{level,status,title,label:t(nameKey)+' · '+status}});
}
function animateSheetHeight(sheetEl, mutateFn, opts = {}) {
    if (!sheetEl) { mutateFn(); return; }
    const reduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const prevH = sheetEl.getBoundingClientRect().height;
    if (sheetEl._morphCancel) sheetEl._morphCancel();
    mutateFn();
    if (opts.resetScroll) {
        const sb = sheetEl.querySelector(':scope > .sb');
        if (sb) sb.scrollTop = 0;
    }
    if (reduce || prevH <= 0) return;
    const nextH = sheetEl.getBoundingClientRect().height;
    if (Math.abs(nextH - prevH) <= 2) return;
    sheetEl.style.height = prevH + 'px';
    void sheetEl.offsetHeight;
    let cleaned = false;
    let timer = null;
    const finish = () => {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(timer);
        sheetEl.removeEventListener('transitionend', onEnd);
        sheetEl.removeEventListener('transitioncancel', onEnd);
        sheetEl.classList.remove('is-morphing');
        sheetEl.style.height = '';
        if (sheetEl._morphCancel === finish) sheetEl._morphCancel = null;
    };
    const onEnd = e => { if (e.target === sheetEl && e.propertyName === 'height') finish(); };
    sheetEl._morphCancel = finish;
    sheetEl.addEventListener('transitionend', onEnd);
    sheetEl.addEventListener('transitioncancel', onEnd);
    sheetEl.classList.add('is-morphing');
    sheetEl.style.height = nextH + 'px';
    timer = setTimeout(finish, 420);
}
const isEnglish = () => i18n.getLanguage() === 'en-US';

export {animateSheetHeight,isEnglish,syncPowerButton}
