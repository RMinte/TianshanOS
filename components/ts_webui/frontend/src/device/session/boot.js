import { initializeAuth, updateActivationLink, showLoginModal } from "./auth.js"
import { showToast } from "../shared/feedback.js"
import { setupWebSocket } from "./events.js"
import { loadSystemPage } from "../system/dashboard.js"
import { loadNetworkPage } from "../network/settings.js"
import { captureFilesLanguageReloadState } from "../files/session.js"
import { loadFilesPage } from "../files/directory.js"
import { loadCommandsPage } from "../commands/catalog.js"
import { cancelExecution, currentExecSessionId } from "../commands/execution.js"
import { loadSecurityPage } from "../security/account.js"
import { loadTerminalPage, renderModalLogs, showTerminalLogsModal } from "../terminal/logs.js"
import { loadOtaPage } from "../ota/upgrade.js"
import { loadAutomationPage } from "../automation/rules.js"

// =========================================================================
//                         初始化
// =========================================================================

document.addEventListener('DOMContentLoaded', () => {
    if (location.hash.startsWith('#/security?')) {
        const query = new URLSearchParams(location.hash.split('?')[1]);
        if (query.get('reauth') === '1') {
            query.delete('reauth');
            api.clearAuth();
            history.replaceState(null, '', '#/security' + (query.size ? '?' + query : ''));
        }
    }
    window.addEventListener('hashchange', updateActivationLink);

    router.onAccessDenied = reason => {
        if (reason === 'not_logged_in') return showLoginModal({expired:true});
        showToast(t('toast.rootRequired'), 'error');
        window.location.hash = '/';
    };

    // 注册路由（系统页面作为首页）
    router.register('/', loadSystemPage);
    router.register('/system', loadSystemPage);
    router.register('/network', loadNetworkPage);
    router.register('/ota', loadOtaPage);
    router.register('/files', loadFilesPage);
    // 日志页面已整合到终端页面模态框（重定向到终端并打开模态框）
    router.register('/logs', () => {
        window.location.hash = '#/terminal';
        setTimeout(() => {
            if (typeof showTerminalLogsModal === 'function') {
                showTerminalLogsModal();
            }
        }, 100);
    });
    router.register('/terminal', loadTerminalPage);
    router.register('/security', loadSecurityPage);
    router.register('/automation', () => new URLSearchParams(location.hash.split('?')[1]).get('view') === 'commands' ? loadCommandsPage() : loadAutomationPage());

    // 语言切换时重新渲染当前页，使主内容使用新语言
    window.addEventListener('languageChanged', (event) => {
        if (event.detail?.initial || !router.canNavigate()) return;
        // A language change must not dispose the live terminal or its SSH session.
        if (router.currentPage === loadTerminalPage && router.navigation?.isCurrent() &&
            location.hash.slice(1).split('?')[0] === '/terminal' && router.checkAccess('/terminal').allowed) {
            renderModalLogs();
            return;
        }
        if (typeof captureFilesLanguageReloadState === 'function') captureFilesLanguageReloadState();
        router.navigate();
    });

    // Prepare subscriptions before the first loader, but keep the transport offline.
    setupWebSocket();
    if (i18n.isReady()) initializeAuth();
    else window.addEventListener('languageReady', initializeAuth, {once: true});

    // 全局键盘快捷键
    document.addEventListener('keydown', (e) => {
        // Esc 键取消 SSH 命令执行
        if (!e.defaultPrevented && e.key === 'Escape' && typeof currentExecSessionId !== 'undefined' && currentExecSessionId && !document.querySelector('.modal:not(.hidden), [role=dialog][data-glass-skip]:not([hidden]), [role=alertdialog][data-glass-skip]:not([hidden]), [data-glass-popup][data-open]')) {
            e.preventDefault();
            cancelExecution();
        }
    });
});
