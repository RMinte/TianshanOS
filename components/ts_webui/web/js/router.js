/**
 * TianshanOS SPA Router
 * 简单的 Hash 路由器，带认证保护
 */

class Router {
    constructor() {
        this.routes = {};
        this.currentPage = null;
        this.appReady = false;
        this.startupStarted = false;
        this.navigation = null;
        
        // 需要 root 权限的页面（终端、自动化、指令）
        this.rootOnlyPages = ['/terminal', '/automation', '/commands'];
        
        // 需要登录的页面（除了登录页面本身，所有页面都需要）
        this.publicPages = [];  // 暂时没有公开页面
        
        window.addEventListener('hashchange', () => this.navigate());
        window.addEventListener('load', () => this.start());
        window.addEventListener('languageReady', () => this.start());
        window.addEventListener('appReady', () => { this.appReady = true; this.start(); });
    }
    
    register(path, loader) {
        this.routes[path] = loader;
    }
    
    /**
     * 检查页面访问权限
     * @returns {object} { allowed: boolean, reason: string }
     */
    checkAccess(path) {
        // 检查是否已登录
        if (!api.isLoggedIn()) {
            return { allowed: false, reason: 'not_logged_in' };
        }
        
        // 检查 root 专属页面
        if (this.rootOnlyPages.includes(path)) {
            if (!api.isRoot()) {
                return { allowed: false, reason: 'root_required' };
            }
        }
        
        return { allowed: true };
    }
    
    canNavigate() {
        return this.appReady && window.i18n?.isReady() &&
            document.documentElement.dataset.auth === 'authenticated';
    }

    start() {
        if (this.startupStarted || !this.canNavigate()) return;
        this.startupStarted = true;
        const pending = this.navigate();
        const navigation = this.navigation;
        return pending.then(ok => {
            if (!ok && this.navigation === navigation) this.startupStarted = false;
        });
    }

    // The empty shell owns resources too, even before a page is selected.
    beginNavigation() {
        // Dispose synchronously before the next loader starts. A late loader never
        // runs global cleanup and cannot dispose resources belonging to its successor.
        this.navigation?.dispose();
        const disposers = [];
        const navigation = {
            active: true,
            isCurrent: () => this.navigation === navigation && navigation.active,
            onDispose: fn => { if (navigation.active) disposers.push(fn); else fn(); },
            dispose: () => {
                if (!navigation.active) return;
                navigation.active = false;
                for (const fn of disposers) fn();
            }
        };
        this.navigation = navigation;
        navigation.onDispose(() => {
            document.getElementById('operation-summary')?.remove();
            if (typeof stopDeviceStateMonitor === 'function') stopDeviceStateMonitor();
            if (typeof stopSystemPageTimers === 'function') stopSystemPageTimers();
            if (typeof stopDataWidgetsAutoRefresh === 'function') stopDataWidgetsAutoRefresh();
            if (typeof stopNetworkLpmuAccessPolling === 'function') stopNetworkLpmuAccessPolling();
            if (typeof destroyWebTerminal === 'function') destroyWebTerminal();
        });
        return navigation;
    }

    async navigate(path = null) {
        if (path && (window.location.hash.slice(1) || '/') !== path) {
            window.location.hash = path;
            return false;
        }
        if (!this.canNavigate()) return false;
        const hash = window.location.hash.slice(1) || '/';
        if (hash.split('?')[0] === '/commands') {
            history.replaceState(null, '', '#/automation?view=commands');
            return this.navigate();
        }
        const routePath = hash.split('?')[0] || '/';
        const navigation = this.beginNavigation();
        // 检查访问权限
        const access = this.checkAccess(routePath);
        if (!access.allowed) {
            if (access.reason === 'not_logged_in') {
                showLoginModal({expired: true});
                return;
            }
            if (access.reason === 'root_required') {
                // 需要 root 权限
                showToast(t('toast.rootRequired'), 'error');
                window.location.hash = '/';  // 重定向到首页
                return;
            }
        }
        
        // 更新导航高亮
        document.querySelectorAll('.nav-link').forEach(link => {
            const href = link.getAttribute('href');
            if (href === '#' + routePath || ((routePath === '/' || routePath === '/ota') && href === '#/')) {
                link.classList.add('active');
            } else {
                link.classList.remove('active');
            }
        });
        
        // 更新导航项的可见性（根据权限）
        this.updateNavVisibility();
        
        // 查找路由
        const loader = this.routes[routePath] || this.routes['/'];
        if (loader) {
            this.currentPage = loader;
            try {
                await loader();
                return navigation.isCurrent();
            } catch (error) {
                if (!navigation.isCurrent()) return false;
                navigation.dispose();
                const content = document.getElementById('page-content');
                content.replaceChildren();
                const box = document.createElement('div'); box.className = 'card page-error';
                const message = document.createElement('p'); message.className = 't-body'; message.textContent = t('promptRepair.pageLoadFailed');
                const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn primary'; retry.textContent = t('promptRepair.retry');
                retry.onclick = () => this.navigate();
                box.append(message, retry);
                content.append(box);
                console.error('Page initialization failed:', error);
                return false;
            }
        }
    }
    
    /**
     * 获取当前 hash 对应的 loader，供语言切换后重新渲染当前页
     * @returns {function|null} 当前页的 loader 或 null
     */
    getCurrentLoader() {
        const hash = window.location.hash.slice(1) || '/';
        const routePath = hash.split('?')[0] || '/';
        const access = this.checkAccess(routePath);
        if (!access.allowed) return null;
        return this.routes[routePath] || this.routes['/'] || null;
    }
    
    /**
     * 根据权限更新导航菜单可见性
     */
    updateNavVisibility() {
        const isRoot = api.isRoot();
        const isLoggedIn = api.isLoggedIn();
        
        // 根据权限显示/隐藏导航项
        document.querySelectorAll('.nav-link').forEach(link => {
            // 检查 data-requires-root 属性
            if (link.hasAttribute('data-requires-root')) {
                if (isLoggedIn && isRoot) {
                    link.style.display = '';
                } else {
                    link.style.display = 'none';
                }
            }
        });
    }
}

const router = new Router();
