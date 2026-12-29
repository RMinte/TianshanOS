// 带状态的电源图标按钮（AGX / LPMU）：收起态为 7px 指示灯 + 设备图标，悬停/聚焦平滑展开设备名称与实时状态
function syncPowerButton(device,nameKey,level,status,title) {
    Tianshan.resources.power({[device]:{level,status,title,label:t(nameKey)+' · '+status}});
}
// Use explicit keyframes so changing tabs requires only the start and end
// measurements. A second change continues from the current animated height.
const morphs = new WeakMap();
function animateSheetHeight(sheet, mutate, {resetScroll = false} = {}) {
    if (!sheet) return mutate();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = reduced ? 0 : sheet.offsetHeight;
    morphs.get(sheet)?.cancel();
    mutate();
    if (resetScroll) sheet.querySelector(':scope > .sb')?.scrollTo(0, 0);
    if (!from) return;
    const to = sheet.offsetHeight;
    if (Math.abs(to - from) <= 2) return;
    const easing = getComputedStyle(sheet).getPropertyValue('--spring-bounce').trim();
    const animation = sheet.animate({height: [from + 'px', to + 'px']}, {duration: 340, easing});
    sheet.classList.add('is-morphing');
    morphs.set(sheet, animation);
    animation.onfinish = animation.oncancel = () => {
        if (morphs.get(sheet) !== animation) return;
        morphs.delete(sheet);
        sheet.classList.remove('is-morphing');
    };
}
const isEnglish = () => i18n.getLanguage() === 'en-US';

export {animateSheetHeight,isEnglish,syncPowerButton}
