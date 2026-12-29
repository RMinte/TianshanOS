import { resetCommandHosts } from "../commands/catalog.js"
import { invalidateConfigurationLists } from "../config/store.js"
import { disposeTerminal } from "../terminal/logs.js"
import { subscriptionManager, ws } from "./connection.js"
import { renderWsStatus, setLastPowerEventState } from "./events.js"
import { licenseRequest, resetSecurityHosts, setDeviceLicenseState } from "../security/account.js"
import { setKeyGenerationUnconfirmedState } from "../security/trust.js"
import { clearAllToasts, failureText, showToast } from "../shared/feedback.js"
import { setOtaUpdateHint } from "../ota/upgrade.js"

// =========================================================================
//                         认证
// =========================================================================

async function initializeAuth() {
    const root = document.documentElement;
    let status;
    const expired = root.dataset.sessionExpired === 'true' || root.dataset.auth === 'checking';
    delete root.dataset.sessionExpired;
    if (!api.isLoggedIn()) {
        showLoginModal({expired});
    } else {
        root.dataset.auth = 'checking';
        status = await validateStoredSession();
        if (status === 'valid' || status === 'unavailable') {
            // Keep the local session on transient errors. The first Security
            // loader shares this result, then its retry button can check again.
            if (api.isLoggedIn()) enterWorkbench(false);
            else showLoginModal({expired: true});
        } else if (root.dataset.auth === 'checking') {
            // An identity change can supersede a pending check without authExpired.
            showLoginModal({expired: true});
        }
    }
    window.dispatchEvent(new CustomEvent('appReady'));
    if (status === 'unavailable') restoringSession = null;
}

export function activateDevice(){
    Tianshan.activationPrompt(false);
    if(location.hash==='#/security')document.getElementById('btn-import-tslic')?.focus();
    else router.navigate('/security');
}
function enterWorkbench(freshLogin, remindPassword = false) {
    closeLoginModal(freshLogin);
    updateAuthUI();
    if (remindPassword) showPasswordChangeReminder();
    if (freshLogin) startActivationSession(true);
    ws.connect();
    if (router.appReady) router.start();
}

window.addEventListener('authExpired', () => {
    if (api.token) api.clearAuth();
    showLoginModal({expired: true});
});

let restoringSession, activationSession;
const onSecurityPage = () => location.hash.split('?')[0] === '#/security';

function updateActivationLink() {
    document.getElementById('act-cta').hidden = onSecurityPage();
}

function showActivationReminder() {
    if (!activationSession?.prompt || !activationSession.unregistered ||
        document.getElementById('password-change-modal')) return;
    activationSession.prompt = false;
    Tianshan.activationPrompt(true);
}

function startActivationSession(freshLogin) {
    if (!api.isLoggedIn() || !api.isAdmin()) return;
    // Only an interactive login queues the dialog. Reloads restore just the banner.
    activationSession = {prompt: freshLogin};
    updateActivationLink();
    if (!onSecurityPage()) refreshActivationBanner();
}

function refreshActivationBanner() {
    // A failed background read must not turn into an activation notice.
    readLicenseStatus().catch(() => {});
}

function readLicenseStatus() {
    const session = activationSession;
    if (!session.request) {
        session.request = licenseRequest('status').then(data => {
            if (session !== activationSession) return;
            session.unregistered = data.identity.status !== 'registered';
            const banner = document.getElementById('act-banner-wrap');
            if (session.unregistered) banner.hidden = false;
            banner.classList.toggle('is-hidden', !session.unregistered);
            banner.inert = !session.unregistered;
            if (session.unregistered) showActivationReminder();
            else Tianshan.activationPrompt(false);
            return data;
        }).finally(() => { session.request = null; });
    }
    return session.request;
}

window.addEventListener('authChanged', () => {
    invalidateConfigurationLists();
    resetSecurityHosts();
    resetCommandHosts();
    // Registered before TianshanWS. Remove its auto-reconnect listener before
    // a cleared identity can initiate an anonymous handshake.
    if (!api.token) {
        ws?.disconnect();
        disposeTerminal();
        setLastPowerEventState(null);
        clearAllToasts();
    } else if (ws && !ws.shouldReconnect && router.canNavigate()) {
        ws.connect();
    }
    restoringSession = null;
    activationSession = null;
    setKeyGenerationUnconfirmedState(false);
    setDeviceLicenseState(null);
    document.getElementById('act-banner-wrap').hidden = true;
    Tianshan.activationPrompt(false);
    if(document.getElementById('password-change-modal'))Tianshan.passwordPanel(null);
});

function validateStoredSession() {
    if (!api.isLoggedIn()) return;
    if (restoringSession) return restoringSession;
    const token = api.token;
    const current = () => api.token === token && restoringSession === check;
    const rejectSession = () => {
        api.clearAuth();
        showLoginModal({expired: true});
        return 'invalid';
    };
    const check = api.checkAuthStatus().then(status => {
        if (!current()) return 'stale';
        if (!status?.valid) return rejectSession();
        if (status.level === 'admin' || status.level === 'root') startActivationSession(false);
        return 'valid';
    }, error => {
        if (!current()) return 'stale';
        if (error?.httpStatus === 401) return rejectSession();
        if (document.documentElement.dataset.auth !== 'checking') restoringSession = null;
        return 'unavailable';
    });
    restoringSession = check;
    return check;
}

window.addEventListener('languageChanged', event => {
    if (!event.detail?.initial) updateAuthUI();
});

function updateAuthUI() {
    const logged=api.isLoggedIn();
    Tianshan.resources.account({logged,language:i18n.getLanguage(),
        username:logged?api.getUsername():undefined,level:logged?api.getLevel():undefined});
    router.updateNavVisibility();
}

function showLoginModal(options = {}) {
    Tianshan.memory.hide();
    Tianshan.closeVariables();
    const modal = document.getElementById('login-modal');
    const root = document.documentElement;
    // The head may already say 'locked' before the first interactive entry.
    const entering = !document.body.classList.contains('is-auth-gate');
    if (entering || options.expired !== undefined) {
        const expired = options.expired ?? (root.dataset.auth === 'authenticated' && !api.token);
        const notice = document.getElementById('auth-notice-wrap');
        notice.classList.toggle('show', expired);
        notice.setAttribute('aria-hidden', String(!expired));
    }
    if (!entering) return;

    root.dataset.auth = 'locked';
    document.body.classList.add('is-auth-gate');
    if (!api.token) {
        router.beginNavigation();
        router.currentPage = null;
        router.startupStarted = false;
        subscriptionManager?.clear();
        renderWsStatus(false);
        setOtaUpdateHint(null);
        Tianshan.clearPage();
        // Legacy dialogs mounted directly under body can outlive their route.
        for (const overlay of document.querySelectorAll('body > .modal:not(#login-modal):not(.hidden)')) {
            overlay.classList.add('hidden');
        }
        Tianshan.closePreferences();
        clearAllToasts();
        updateAuthUI();
    }
    modal.classList.remove('hidden');
    modal.inert = false;
    loginScreen.open();
    if (!modal.contains(document.activeElement)) {
        const user = document.getElementById('username');
        (user.value.trim() ? document.getElementById('password') : user).focus({preventScroll: true});
    }
}

function closeLoginModal(success = false) {
    const modal = document.getElementById('login-modal');
    loginScreen.close(success);
    Tianshan.closePreferences();
    modal.classList.add('hidden');
    document.body.classList.remove('is-auth-gate');
    document.documentElement.dataset.auth = 'authenticated';
    clearAllToasts();
}

// The dots and glass tilt share one frame clock. An idle screen needs no frames.
function loginEffects(shell) {
    const canvas = document.getElementById('dot-canvas');
    const ctx = canvas.getContext('2d');
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const probe = pixel.getContext('2d', {willReadFrequently: true});
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const colors = {}, waves = [];
    let width, height, listeners, frame, last, releaseTimer;
    let held, active, strength, x, y, targetX, targetY, rx, ry, tiltX, tiltY;

    function syncColors() {
        if (!probe) return;
        const style = getComputedStyle(document.documentElement);
        for (const [name, token] of Object.entries({ink:'--ink', accent:'--accent', ok:'--ok-dot', bad:'--bad-dot'})) {
            probe.clearRect(0, 0, 1, 1);
            probe.fillStyle = style.getPropertyValue(token).trim();
            probe.fillRect(0, 0, 1, 1);
            colors[name] = Array.from(probe.getImageData(0, 0, 1, 1).data.slice(0, 3));
        }
        schedule();
    }
    function resize() {
        const scale = Math.min(devicePixelRatio || 1, 2);
        width = innerWidth;
        height = innerHeight;
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        ctx?.setTransform(scale, 0, 0, scale, 0, 0);
        schedule();
    }
    function wave(tone) {
        if (!listeners || reduced.matches || !ctx) return;
        const rect = (tone === 'ok' ? document.getElementById('login-submit') : shell).getBoundingClientRect();
        const size = Math.max(rect.width, rect.height);
        const [r, max, band, speed, power] = tone === 'ok'
            ? [30, Math.hypot(width, height) * .85, 130, 20, 1]
            : tone === 'bad' ? [Math.min(rect.width, rect.height) * .45, Math.max(width, height) * .48, 95, 10, .85]
            : [Math.min(rect.width, rect.height) * .45, size * 1.15, 68, 7, .45];
        waves.push({tone, x:rect.left + rect.width / 2, y:rect.top + rect.height / 2, r, max, band, speed, power});
        schedule();
    }
    function drawDots() {
        if (!ctx || !probe) return;
        ctx.clearRect(0, 0, width, height);
        const spacing = 28;
        const ox = (width - Math.ceil(width / spacing) * spacing) / 2;
        const oy = (height - Math.ceil(height / spacing) * spacing) / 2;
        for (let j = oy; j <= height + 4; j += spacing) {
            for (let i = ox; i <= width + 4; i += spacing) {
                const near = strength > .01 ? strength * Math.max(0, 1 - Math.hypot(i-x, j-y) / 210) ** 2 : 0;
                let lift = 0, tone = 'accent';
                for (const w of waves) {
                    const delta = Math.abs(Math.hypot(i-w.x, j-w.y) - w.r);
                    if (delta >= w.band) continue;
                    const energy = Math.cos(delta / w.band * Math.PI / 2) ** 2 * (1 - w.r / w.max) * w.power;
                    if (energy > lift) { lift = energy; tone = w.tone; }
                }
                const mix = lift > .04 ? Math.min(1, lift * 1.35) : near > .05 ? near * .35 : 0;
                const rgb = mix ? colors.ink.map((v,k) => Math.round(v + (colors[tone][k] - v) * mix)) : colors.ink;
                const alpha = Math.min(.65, .065 + near * .28 + lift * .34);
                ctx.fillStyle = 'rgba(' + rgb.join(',') + ',' + alpha.toFixed(3) + ')';
                ctx.beginPath();
                ctx.arc(i, j, .9 + near * 1.35 + lift * 1.1, 0, 2 * Math.PI);
                ctx.fill();
            }
        }
    }
    function schedule() {
        if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
    }
    function releaseCanvas() {
        cancelAnimationFrame(frame);
        frame = 0;
        waves.length = 0;
        canvas.width = canvas.height = 0;
    }
    function draw(now) {
        frame = 0;
        const dt = Math.max(0, Math.min(.05, (now - last) / 1000));
        last = now;
        strength += (Number(active) - strength) * dt * 6;
        x += (targetX - x) * dt * 10;
        y += (targetY - y) * dt * 10;
        for (let i = waves.length - 1; i >= 0; i--) {
            const w = waves[i];
            w.r += w.speed * dt * 60;
            if (w.r > w.max) waves.splice(i, 1);
        }
        drawDots();
        if (listeners && !held && !shell.classList.contains('is-shake')) {
            rx += (tiltX - rx) * .09;
            ry += (tiltY - ry) * .09;
            shell.style.transform = Math.max(Math.abs(rx), Math.abs(ry)) > .008
                ? 'perspective(1100px) rotateX(' + rx.toFixed(3) + 'deg) rotateY(' + ry.toFixed(3) + 'deg)' : '';
        }
        if (!listeners || waves.length || Math.abs(Number(active) - strength) > .001 ||
            Math.hypot(targetX - x, targetY - y) > .1 ||
            (!held && Math.hypot(tiltX - rx, tiltY - ry) > .005)) schedule();
    }
    function move(e) {
        if (reduced.matches || held) return;
        targetX = e.clientX;
        targetY = e.clientY;
        if (!active) { x = targetX; y = targetY; active = true; }
        const r = shell.getBoundingClientRect();
        const clamp = n => Math.max(-1, Math.min(1, n));
        tiltX = -3 * clamp((targetY - r.top - r.height / 2) / (r.height * .65));
        tiltY = 3.6 * clamp((targetX - r.left - r.width / 2) / (r.width * .65));
        shell.style.setProperty('--mx', (targetX - r.left) + 'px');
        shell.style.setProperty('--my', (targetY - r.top) + 'px');
        schedule();
    }
    function reset() {
        held = active = false;
        x = y = targetX = targetY = strength = rx = ry = tiltX = tiltY = 0;
        waves.length = 0;
        shell.style.transform = '';
        shell.style.removeProperty('--mx');
        shell.style.removeProperty('--my');
        schedule();
    }
    return {
        wave,
        start() {
            if (listeners) return;
            clearTimeout(releaseTimer);
            listeners = new AbortController();
            const options = {signal: listeners.signal, passive: true};
            last = performance.now();
            reset();
            syncColors();
            resize();
            window.addEventListener('resize', resize, options);
            window.addEventListener('themeChanged', syncColors, options);
            reduced.addEventListener('change', reset, options);
            document.addEventListener('visibilitychange', schedule, options);
            document.addEventListener('pointermove', move, options);
            document.addEventListener('pointerdown', () => { held = true; }, options);
            const release = () => { held = false; schedule(); };
            document.addEventListener('pointerup', release, options);
            document.addEventListener('pointercancel', release, options);
            document.addEventListener('pointerleave', () => {
                active = held = false;
                tiltX = tiltY = 0;
                schedule();
            }, options);
        },
        stop(success) {
            if (!listeners) return;
            const fade = success && !reduced.matches && !document.hidden;
            reset();
            if (fade) wave('ok');
            listeners.abort();
            listeners = null;
            // Background tabs can stop delivering animation frames.
            if (fade) releaseTimer = setTimeout(releaseCanvas, 450);
            else releaseCanvas();
        }
    };
}

const loginScreen = Tianshan.gate;

async function logout() {
    // api.logout clears the local identity synchronously. A delayed server reply
    // must never send a newer session back to the login screen.
    const pending = api.logout();
    history.replaceState(null, '', '#/');
    showLoginModal({expired: false});
    const result = await pending;
    if (!api.token && !result.serverConfirmed) {
        console.warn('Local logout completed without confirmation from the device.');
    }
}

/**
 * 显示修改密码提醒
 */
function showPasswordChangeReminder(){
    const session=api.token;
    Tianshan.passwordPanel({actions:{later:closePasswordChangeModal,change:async(oldPwd,newPwd)=>{
        const modal=document.getElementById('password-change-modal');
        const current=()=>session===api.token&&modal?.isConnected;
        if(!current())return;
        const spec={op:'account.changepassword',endpoint:'auth.change_password',write:true};
        try{
            const result=await api.changePassword(oldPwd,newPwd);
            if(!current())return;
            if(result.code!==0)return failureText({...spec,result});
            Tianshan.dismissHomeDialog(modal);
            showToast(t('login.passwordChanged'),'success');
        }catch(error){if(current())return failureText({...spec,error});}
    }}});
}
function closePasswordChangeModal(){
    Tianshan.passwordPanel(null);
    showActivationReminder();
}

export {
    activationSession, closeLoginModal, closePasswordChangeModal, enterWorkbench, initializeAuth,
    loginEffects, loginScreen, logout, onSecurityPage, readLicenseStatus, refreshActivationBanner,
    restoringSession, showActivationReminder, showLoginModal, showPasswordChangeReminder,
    startActivationSession, updateActivationLink, updateAuthUI,
    validateStoredSession
}
