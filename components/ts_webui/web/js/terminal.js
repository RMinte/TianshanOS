/**
 * TianshanOS Web Terminal
 * 基于 xterm.js 的 Web 终端实现
 */

/**
 * 按需加载 xterm.js 及其插件（设备本地资源）
 * 仅在首次打开终端页面时触发，后续调用直接返回
 */
const _xtermReady = (function() {
    let _promise = null;

    function loadResource(url, css) {
        return new Promise((resolve, reject) => {
            const selector = css ? 'link[href="' + url + '"]' : 'script[src="' + url + '"]';
            const existing = document.querySelector(selector);
            if (existing?.dataset.ready === 'true') { resolve(); return; }
            if (existing) existing.remove();
            const node = document.createElement(css ? 'link' : 'script');
            if (css) { node.rel = 'stylesheet'; node.href = url; } else node.src = url;
            const timer = setTimeout(() => finish(false), 15000);
            function finish(ok) {
                clearTimeout(timer); node.onload = node.onerror = null;
                if (ok) { node.dataset.ready = 'true'; resolve(); }
                else { node.remove(); reject(new Error('Terminal resource unavailable: ' + url)); }
            }
            node.onload = () => finish(true); node.onerror = () => finish(false);
            document.head.appendChild(node);
        });
    }
    return function ensureXtermLoaded() {
        if (_promise) return _promise;
        _promise = loadResource('/vendor/xterm/xterm.css?v=' + encodeURIComponent(window.TS_ASSET_VERSION), true)
            .then(() => loadResource('/vendor/xterm/xterm.min.js?v=' + encodeURIComponent(window.TS_ASSET_VERSION), false))
            .then(() => loadResource('/vendor/xterm/fit.min.js?v=' + encodeURIComponent(window.TS_ASSET_VERSION), false))
            .catch(error => { _promise = null; throw error; });
        return _promise;
    };
})();

class WebTerminal {
    constructor(containerId) {
        this.containerId = containerId;
        this.terminal = null;
        this.fitAddon = null;
        this.ws = null;
        this.connected = false;
        this.shouldReconnect = false;
        this.commandRunning = false;
        this.inputBuffer = '';
        this.history = [];
        this.historyIndex = -1;
        this.prompt = 'tianshan> ';
        this.cursorPosition = 0;
        
        // SSH Shell 模式
        this.pendingSshParams = null;
        this.secretBuffer = '';
        this.sshMode = false;
        this.sshConnecting = false;
        this.sshDisconnecting = false;
        this.restoring = false;
        this.restoreTimer = null;
        this.destroyed = false;
        this.authChanged = () => {
            this.clearSecret();
            if (!this.destroyed && this.ws) { this.disconnect(); this.connect(); }
        };
        window.addEventListener('authChanged', this.authChanged);
        this.themeChanged = () => { if (!this.destroyed) this.applyTheme(); };
        window.addEventListener('themeChanged', this.themeChanged);
        this.retry = new ConnectionRetry(5000);
        this.probeTimer = null;
        this.busyNoticeShown = false;
    }

    /**
     * 初始化终端
     */
    async init() {
        const container = document.getElementById(this.containerId);
        if (!container) {
            console.error('Terminal container not found:', this.containerId);
            return false;
        }

        // 按需加载 xterm.js（首次访问终端页面时从设备加载）
        try { await _xtermReady(); }
        catch (error) {
            if (this.destroyed) return false;
            console.error(error);
            container.replaceChildren();
            const box = document.createElement('div'); box.className = 'terminal-error';
            const message = document.createElement('p'); message.className = 't-body'; message.dataset.i18n = 'promptRepair.terminalLoadFailed'; message.textContent = t('promptRepair.terminalLoadFailed');
            const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn sm'; retry.dataset.i18n = 'promptRepair.retry'; retry.textContent = t('promptRepair.retry');
            retry.onclick = () => loadTerminalPage();
            box.append(message, retry);
            container.append(box);
            return false;
        }
        if (this.destroyed) return false;

        // 创建 xterm.js 终端
        this.terminal = new Terminal({
            cursorBlink: true,
            cursorStyle: 'block',
            fontSize: 13,
            lineHeight: 20 / 13,
            fontFamily: '"SF Mono", Menlo, monospace',
            theme: this.getTheme(),
            scrollback: 1000,
            convertEol: true
        });

        // 加载 fit 插件用于自适应大小
        if (typeof FitAddon !== 'undefined') {
            this.fitAddon = new FitAddon.FitAddon();
            this.terminal.loadAddon(this.fitAddon);
        }

        this.terminal.open(container);
        
        if (this.fitAddon) {
            this.fitAddon.fit();
        }

        // 设置输入处理
        this.setupInputHandler();

        // 监听窗口大小变化
        window.addEventListener('resize', () => this.fit());

        // Keep the original 44-column frame on desktop. A wrapped border
        // would occupy two terminal rows on narrow screens.
        const title = 'TianshanOS Web Terminal';
        const inside = Math.min(42, (this.terminal.cols || 80) - 2);
        const label = '\x1b[1;33m' + title + '\x1b[0m';
        if (inside >= title.length + 2) {
            const left = Math.min(5, Math.floor((inside - title.length) / 2));
            const edge = '═'.repeat(inside);
            const side = '\x1b[1;36m║\x1b[0m';
            this.writeln('\x1b[1;36m╔' + edge + '╗\x1b[0m');
            this.writeln(side + ' '.repeat(left) + label + ' '.repeat(inside - title.length - left) + side);
            this.writeln('\x1b[1;36m╚' + edge + '╝\x1b[0m');
        } else {
            this.writeln(label);
        }
        this.writeln('');
        this.writeln(typeof t === 'function' ? t('terminal.connecting') : '正在连接到设备...');

        return true;
    }

    /**
     * 设置输入处理
     */
    setupInputHandler() {
        this.terminal.attachCustomKeyEventHandler?.(e => {
            if (e.type === 'keydown' && e.key === 'Tab') e.preventDefault();
            return true;
        });
        this.terminal.onData(data => {
            if (!this.connected || this.restoring || this.sshConnecting || this.sshDisconnecting) return;
            
            // SSH Shell 模式
            if (this.sshMode) {
                // 检查 Ctrl+\ (0x1C) 退出 SSH
                if (data.charCodeAt(0) === 0x1C) {
                    this.writeln('\r\n' + (typeof t === 'function' ? t('terminal.exitSshDisplay') : '^\\  (退出 SSH shell)'));
                    this.exitSshShell();
                    return;
                }
                // 其他输入直接转发
                this.sendSshInput(data);
                return;
            }

            // 处理特殊字符
            for (let i = 0; i < data.length; i++) {
                const char = data[i];
                const code = char.charCodeAt(0);

                // A paste must never cross the command/password boundary.
                if (this.pendingSshParams) {
                    if (code === 3 || code === 13 || code === 10) {
                        const params = this.pendingSshParams;
                        const password = this.secretBuffer;
                        this.clearSecret();
                        this.write(code === 3 ? '^C\r\n' : '\r\n');
                        if (code === 3) this.writePrompt();
                        else this.startSshShell({ ...params, password });
                        return;
                    }
                    if (code === 8 || code === 127) {
                        const chars = Array.from(this.secretBuffer);
                        chars.pop();
                        this.secretBuffer = chars.join('');
                    } else if (code === 12) {
                        this.terminal.clear();
                        this.writePrompt();
                    } else if (code === 27) {
                        const seq = data.slice(i).match(/^\x1b(?:\[[0-?]*[ -/]*[@-~]|O.)?/);
                        i += seq[0].length - 1;
                    } else if (code >= 32) this.secretBuffer += char;
                    continue;
                }
                if (code === 9) {
                    this.completeCommand();
                } else if (code === 13 || code === 10) { // Enter
                    this.handleEnter();
                    return; // Wait for a separate input event after the password prompt.
                } else if (code === 127 || code === 8) { // Backspace
                    this.handleBackspace();
                } else if (code === 3) { // Ctrl+C
                    this.handleInterrupt();
                } else if (code === 27) { // Escape sequence
                    // 处理方向键等
                    if (data.slice(i, i + 3) === '\x1b[A') { // Up
                        this.handleHistoryUp();
                        i += 2;
                    } else if (data.slice(i, i + 3) === '\x1b[B') { // Down
                        this.handleHistoryDown();
                        i += 2;
                    } else if (data.slice(i, i + 3) === '\x1b[C') { // Right
                        this.handleCursorRight();
                        i += 2;
                    } else if (data.slice(i, i + 3) === '\x1b[D') { // Left
                        this.handleCursorLeft();
                        i += 2;
                    }
                } else if (code === 12) { // Ctrl+L (clear)
                    this.terminal.clear();
                    this.writePrompt();
                    this.terminal.write(this.inputBuffer);
                } else if (code >= 32) { // 可打印字符
                    this.handlePrintable(char);
                }
            }
        });
    }

    handleEnter() {
        if (this.commandRunning) { this.writeln(t('terminal.commandBusy')); return; }
        this.terminal.write('\r\n');
        const cmd = this.inputBuffer.trim();
        
        if (cmd) {
            // 添加到历史记录
            if (!/--password(?:\s|=)/.test(cmd)) this.history.push(cmd);
            if (this.history.length > 100) {
                this.history.shift();
            }
            this.historyIndex = this.history.length;
            
            // 发送命令
            this.sendCommand(cmd);
        } else {
            this.writePrompt();
        }
        
        this.inputBuffer = '';
        this.cursorPosition = 0;
    }

    clearSecret() {
        this.secretBuffer = '';
        this.pendingSshParams = null;
        if (this.secretBox) {
            const composition = this.secretBox.querySelector?.('.composition-view');
            if (composition) composition.textContent = '';
            this.secretBox.classList.remove('is-secret-input');
        }
        this.secretBox = null;
    }

    // Both routing and completion need the same quote and escape boundaries.
    commandWords(command) {
        const words = [];
        let word = '', quoted = false, started = false;
        for (let i = 0; i < command.length; i++) {
            const c = command[i];
            if (c === '\\') {
                if (++i === command.length) return null;
                word += command[i];
            } else if (c === '"') quoted = !quoted;
            else if (!quoted && /\s/.test(c)) {
                if (started) words.push(word);
                word = '';
                started = false;
                continue;
            } else word += c;
            started = true;
        }
        if (quoted) return null;
        if (started) words.push(word);
        return words;
    }

    canCompleteOption(cmd, args) {
        const values = {
            ssh: '-p -i -l -L --host --user --password --key --keyid --port --forward --timeout --type --output --comment',
            scp: '-P -i --port --password --key --keyid',
            sftp: '-i --host --user --password --key --keyid --port --remote --local --timeout',
            fan: '-i -S --id --speed --value --points --hyst --interval --min --max',
            service: '-n --name',
            net: '--iface --ip --netmask --gateway --dns --mode --hostname',
            system: '--delay'
        };
        const takesValue = (values[cmd] || '').split(' ');
        let target = false;
        for (let i = 0; i < args.length; i++) {
            const arg = args[i], flag = arg.split('=', 1)[0];
            if (flag === '--' || flag === '--exec') return false;
            if (takesValue.includes(flag)) {
                if (flag === '--host') target = true;
                if (!arg.includes('=') && ++i >= args.length) return false;
            } else if (cmd === 'ssh' && !arg.startsWith('-')) {
                if (target) return false; // Remote command and its arguments.
                target = true;
            }
        }
        return true;
    }

    completeCommand() {
        if (this.pendingSshParams || this.commandRunning || this.sshMode || this.restoring) return;
        const commands = ('auto cat cd clear config cp device df dhcp echo fan free gpio help hexdump hosts ' +
            'ifconfig ip key lang led log ls mkdir monitor mv nat net ota power ps pwd reboot rm scp service ' +
            'sftp ssh ssh-copy-id ssh-keygen storage sysinfo system tasks temp uname uptime version voltprot wifi').split(' ');
        const options = {
            ssh: '-p -i -l -L -v -h --help --host --user --password --key --keyid --port --shell --exec --test --forward --timeout --keygen --copyid --revoke --verbose',
            scp: '-P -i -v --port --password --key --keyid --help',
            sftp: '-i -v --ls --get --put --stat --rm --mkdir --scp --host --user --password --key --keyid --port --remote --local --timeout --progress --help',
            df: '-h --help',
            ls: '-a -l -h --all --long --human --help',
            fan: '--status --set --mode --curve --hysteresis --limits --enable --disable --save --id --speed --value --json --help',
            service: '--list --status --start --stop --restart --name --deps --json --unlock --recover-https --help',
            net: '--status --config --ip --iface --json --help',
            system: '--info --version --uptime --memory --memory-detail --cpu --tasks --reboot --save --json --help'
        };
        const before = this.inputBuffer.slice(0, this.cursorPosition);
        const after = this.inputBuffer.slice(this.cursorPosition);
        if (after && !/^\s/.test(after)) return;
        const prefix = before.match(/\S*$/)[0];
        const parts = this.commandWords(before.slice(0, before.length - prefix.length));
        if (!parts) return;
        const cmd = parts.shift();
        let candidates = commands;
        if (cmd === 'help') {
            if (parts.length) return;
        } else if (cmd !== undefined) {
            if (!Object.prototype.hasOwnProperty.call(options, cmd)) return;
            if ((parts.length || prefix) && !prefix.startsWith('-')) return;
            if (!this.canCompleteOption(cmd, parts)) return;
            candidates = options[cmd].split(' ');
        }
        const matches = candidates.filter(word => word.startsWith(prefix));
        if (!matches.length) return;
        let common = matches[0];
        while (!matches.every(word => word.startsWith(common))) common = common.slice(0, -1);
        if (matches.length === 1 || common.length > prefix.length) {
            this.handlePrintable(common.slice(prefix.length) + (matches.length === 1 && !after ? ' ' : ''));
        } else {
            const width = Math.max(...matches.map(word => word.length)) + 2;
            const columns = Math.max(1, Math.floor((this.terminal.cols || 80) / width));
            this.write('\r\n');
            for (let i = 0; i < matches.length; i += columns) {
                this.writeln(matches.slice(i, i + columns).map(word => word.padEnd(width)).join('').trimEnd());
            }
            this.refreshLine();
        }
    }

    handleBackspace() {
        if (this.cursorPosition > 0) {
            this.inputBuffer = 
                this.inputBuffer.slice(0, this.cursorPosition - 1) + 
                this.inputBuffer.slice(this.cursorPosition);
            this.cursorPosition--;
            this.refreshLine();
        }
    }

    handleInterrupt() {
        this.terminal.write('^C\r\n');
        this.inputBuffer = '';
        this.cursorPosition = 0;
        
        // 发送中断信号
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'terminal_interrupt' }));
        }
        
        if (!this.commandRunning) this.writePrompt();
    }

    handleHistoryUp() {
        if (this.historyIndex > 0) {
            this.historyIndex--;
            this.inputBuffer = this.history[this.historyIndex];
            this.cursorPosition = this.inputBuffer.length;
            this.refreshLine();
        }
    }

    handleHistoryDown() {
        if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            this.inputBuffer = this.history[this.historyIndex];
        } else {
            this.historyIndex = this.history.length;
            this.inputBuffer = '';
        }
        this.cursorPosition = this.inputBuffer.length;
        this.refreshLine();
    }

    handleCursorLeft() {
        if (this.cursorPosition > 0) {
            this.cursorPosition--;
            this.terminal.write('\x1b[D');
        }
    }

    handleCursorRight() {
        if (this.cursorPosition < this.inputBuffer.length) {
            this.cursorPosition++;
            this.terminal.write('\x1b[C');
        }
    }

    handlePrintable(char) {
        this.inputBuffer = 
            this.inputBuffer.slice(0, this.cursorPosition) + 
            char + 
            this.inputBuffer.slice(this.cursorPosition);
        this.cursorPosition += char.length;
        this.refreshLine();
    }

    refreshLine() {
        // 清除当前行并重新绘制
        this.terminal.write('\r\x1b[K');
        this.terminal.write(this.prompt + this.inputBuffer);
        // 移动光标到正确位置
        const backMoves = this.inputBuffer.length - this.cursorPosition;
        if (backMoves > 0) {
            this.terminal.write(`\x1b[${backMoves}D`);
        }
    }

    /**
     * 连接到 WebSocket
     */
    connect() {
        if (this.destroyed) return;
        this.closeTransport(true);
        this.shouldReconnect = true;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        
        const ws = new WebSocket(wsUrl), token = api.token;
        this.ws = ws;
        const current = () => !this.destroyed && this.ws === ws;
        this.pingInterval = null;
        
        ws.onopen = () => {
            if (!current()) return;
            console.log('Terminal WebSocket connected');
            this.retry.opened();
            // 发送终端启动请求
            ws.send(JSON.stringify({ type: 'terminal_start', token }));
            
            // 启动心跳机制
            this.pingInterval = setInterval(() => {
                if (current() && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'ping' }));
                }
            }, 15000); // 每15秒发送心跳
        };
        
        ws.onmessage = (event) => {
            if (!current()) return;
            if (this.probeTimer) { clearTimeout(this.probeTimer); this.probeTimer = null; }
            try {
                const msg = JSON.parse(event.data);
                if (msg.type === 'auth_error' && msg.reason === 'session_expired') {
                    this.clearSecret();
                    if (token && api.token === token) {
                        api.clearAuth();
                        window.dispatchEvent(new CustomEvent('authExpired'));
                    }
                    return;
                }
                if (msg.type === 'connection_busy' || msg.type === 'terminal_busy') {
                    this.retry.busy();
                    if (!this.busyNoticeShown) this.writeln('\r\n' + t(msg.type === 'terminal_busy' ? 'terminal.sessionBusy' : 'terminal.connectionBusy'));
                    this.busyNoticeShown = true;
                    return;
                }
                this.busyNoticeShown = false;
                this.handleMessage(msg);
            } catch (e) {
                console.error('Failed to parse message:', e);
            }
        };
        
        ws.onclose = (event) => {
            if (!current()) return;
            this.clearSecret();
            console.log('Terminal WebSocket disconnected, code:', event.code);
            this.connected = false;
            this.sshMode = this.sshConnecting = this.sshDisconnecting = false;
            if (this.restoring) this.finishRestore(false);
            
            // 清除心跳
            if (this.pingInterval) {
                clearInterval(this.pingInterval);
                this.pingInterval = null;
            }
            
            this.writeln('\r\n\x1b[1;31m' + (typeof t === 'function' ? t('terminal.connectionDisconnected') : '连接已断开') + '\x1b[0m');
            
            if (event.code !== 1000 && this.shouldReconnect) {
                const seconds = Math.ceil(this.retry.nextDelay / 1000);
                this.writeln('\x1b[33m' + t('terminal.reconnectWait', { seconds }) + '\x1b[0m');
                this.retry.schedule(() => {
                    if (!current() || this.connected || !this.shouldReconnect) return;
                    this.writeln(t('terminal.reconnecting'));
                    this.connect();
                });
            } else {
                this.retry.cancel();
            }
        };
        
        ws.onerror = (error) => {
            if (!current()) return;
            console.error('Terminal WebSocket error:', error);
            this.writeln('\r\n\x1b[1;31m' + (typeof t === 'function' ? t('terminal.connectionError') : '连接错误') + '\x1b[0m');
        };
    }

    /**
     * 处理 WebSocket 消息
     */
    finishRestore(ok, timeout = false) {
        clearTimeout(this.restoreTimer); this.restoreTimer = null;
        this.restoring = false;
        const key = ok ? 'terminalRestored' : timeout ? 'terminalRestoreTimeout' : 'terminalRestoreFailed';
        this.writeln(t('promptRepair.' + key));
        showToast(t('promptRepair.' + key), ok ? 'success' : 'warning');
    }

    handleMessage(msg) {
        if (this.destroyed) return;
        switch (msg.type) {
            case 'connected':
                this.clearSecret();
                if (this.sshMode || this.sshConnecting || this.sshDisconnecting) return;
                if (this.restoring) this.finishRestore(true);
                this.connected = true;
                this.prompt = msg.prompt || 'tianshan> ';
                this.writeln('\x1b[1;32m' + (typeof t === 'function' ? t('terminal.connected') : '已连接到设备') + '\x1b[0m');
                this.writeln(typeof t === 'function' ? t('terminal.helpHint', { help: '\x1b[1;33mhelp\x1b[0m' }) : '输入 \x1b[1;33mhelp\x1b[0m 查看可用命令');
                this.writeln('');
                this.writePrompt();
                break;
                
            case 'output':
                // 命令输出
                if (msg.data) {
                    this.write(msg.data);
                }
                break;
                
            case 'command_started':
                this.commandRunning = true;
                break;
            case 'command_stopping':
                this.writeln(t('terminal.commandStopping'));
                break;
            case 'done':
                this.commandRunning = false;
                if (msg.output_incomplete) this.writeln(t('terminal.outputIncomplete'));
                if (this.sshMode || this.sshConnecting || this.sshDisconnecting) return;
                // 命令执行完成
                this.writePrompt();
                break;
                
            case 'error': {
                this.clearSecret();
                this.commandRunning = false;
                const errMsg = msg.message || (typeof t === 'function' ? t('terminal.unknownError') : '未知错误');
                if (this.sshMode || this.sshConnecting || this.sshDisconnecting) {
                    this.writeln('\x1b[1;31m' + this.sshMessageText(errMsg) + '\x1b[0m');
                    if (this.sshConnecting && !this.sshMode) { this.sshConnecting = false; this.writePrompt(); }
                    break; // request failure is not an operation terminal
                }
                if (errMsg.indexOf('Not a terminal session') >= 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
                    if (!this.restoring) {
                        this.restoring = true; this.connected = false;
                        this.ws.send(JSON.stringify({type: 'terminal_start', token: api.token}));
                        showToast(t('promptRepair.terminalRestoring'), 'info');
                        const restoringSocket = this.ws;
                        this.restoreTimer = setTimeout(() => { if (!this.destroyed && this.ws === restoringSocket && this.restoring) this.finishRestore(false, true); }, 10000);
                    }
                } else {
                    if (this.restoring) this.finishRestore(false);
                    this.writeln('\x1b[1;31m' + (typeof t === 'function' ? t('terminal.errorLabel') : '错误') + ': ' + errMsg + '\x1b[0m');
                    this.writePrompt();
                }
                break;
            }
                
            case 'pong':
                // 心跳响应，忽略
                break;
            
            case 'power_event':
                // 电压保护事件通知
                this.handlePowerEvent(msg);
                break;
            
            // SSH Shell 消息
            case 'ssh_status':
                this.handleSshStatus(msg);
                break;
            case 'ssh_output':
                // SSH Shell 输出
                if (msg.data) {
                    this.write(msg.data);
                }
                break;
            
            case 'session_closed':
                this.clearSecret();
                this.connected = false;
                this.sshMode = this.sshConnecting = this.sshDisconnecting = false;
                this.writeln('\x1b[33m' + (typeof t === 'function' ? t('terminal.sessionClosed') : '会话已关闭，请重新连接') + '\x1b[0m');
                break;
                
            default:
                console.log('Unknown message type:', msg.type);
        }
    }

    /**
     * 处理电压保护事件
     */
    handlePowerEvent(msg) {
        if (this.destroyed || !this.terminal) return;
        const state = msg.state || 'UNKNOWN';
        const voltage = msg.voltage ? msg.voltage.toFixed(2) : '?.??';
        const countdown = msg.countdown || 0;
        const event = msg.event || 'unknown';
        
        let notification = '';
        let color = '\x1b[33m'; // 默认黄色
        
        const _t = (key, params, fallback) => (typeof t === 'function' ? t(key, params) : fallback);
        switch (event) {
            case 'low_voltage':
                color = '\x1b[1;31m'; // 亮红色
                notification = _t('terminal.lowVoltageWarning', { voltage }, `⚠️  低电压警告! 电压: ${voltage}V - 开始关机倒计时`);
                break;
            case 'countdown_tick':
                if (countdown <= 10) {
                    color = '\x1b[1;31m'; // 亮红色
                } else if (countdown <= 30) {
                    color = '\x1b[33m'; // 黄色
                } else {
                    return; // 不显示每秒倒计时，只显示关键时刻
                }
                notification = _t('terminal.countdownTick', { countdown, voltage }, `⏱️  关机倒计时: ${countdown}秒 | 电压: ${voltage}V`);
                break;
            case 'shutdown_start':
                color = '\x1b[1;31m';
                notification = _t('terminal.shutdownStart', { voltage }, `🔴 正在执行关机... 电压: ${voltage}V`);
                break;
            case 'protected':
                color = '\x1b[35m'; // 紫色
                notification = _t('terminal.protected', {}, '🛡️  进入保护状态 | 等待电压恢复...');
                break;
            case 'recovery_start':
                color = '\x1b[36m'; // 青色
                notification = _t('terminal.recoveryStart', { voltage }, `🔄 电压恢复中: ${voltage}V | 等待稳定...`);
                break;
            case 'recovery_complete':
                color = '\x1b[1;32m'; // 亮绿色
                notification = _t('terminal.recoveryComplete', { voltage }, `✅ 电压恢复完成! ${voltage}V | 系统即将重启`);
                break;
            case 'debug_tick':
                // 调试模式：每秒显示状态
                color = '\x1b[36m'; // 青色
                notification = _t('terminal.debugTick', { state, voltage, countdown }, `📊 [调试] ${state} | 电压: ${voltage}V | 倒计时: ${countdown}s`);
                break;
            case 'state_changed':
                if (state === 'NORMAL') {
                    color = '\x1b[32m';
                    notification = _t('terminal.voltageNormal', { voltage }, `✓ 电压状态正常: ${voltage}V`);
                } else {
                    notification = _t('terminal.stateChanged', { state, voltage }, `状态变更: ${state} | 电压: ${voltage}V`);
                }
                break;
            default:
                notification = _t('terminal.powerEvent', { event, state, voltage }, `[电源] ${event}: 状态=${state}, 电压=${voltage}V`);
        }
        
        if (notification) {
            const canRestoreLocalInput =
                !this.destroyed &&
                this.connected &&
                this.ws &&
                this.ws.readyState === WebSocket.OPEN &&
                !this.sshMode &&
                !this.sshConnecting &&
                !this.sshDisconnecting &&
                !this.restoring;
            if (!canRestoreLocalInput) {
                this.writeln(`\r\n${color}${notification}\x1b[0m`);
                return;
            }
            if (this.pendingSshParams) {
                this.write('\r\x1b[K');
                this.writeln(color + notification + '\x1b[0m');
                this.writePrompt();
                return;
            }
            // 保存当前输入状态
            const savedBuffer = this.inputBuffer;
            const savedPosition = this.cursorPosition;
            
            // 清除当前行，显示通知
            this.terminal.write('\r\x1b[K');
            this.writeln(`${color}${notification}\x1b[0m`);
            
            // 恢复提示符和输入
            this.terminal.write(this.prompt + savedBuffer);
            const backMoves = savedBuffer.length - savedPosition;
            if (backMoves > 0) {
                this.terminal.write(`\x1b[${backMoves}D`);
            }
        }
    }

    /**
     * 发送命令
     */
    sendCommand(command) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            // 检查是否是 SSH shell 命令
            if (this.parseSshCommand(command)) {
                return; // SSH 命令已处理
            }
            
            this.commandRunning = true;
            const lang = window.i18n?.getLanguage();
            this.ws.send(JSON.stringify({
                type: 'terminal_input',
                data: command,
                lang: lang === 'zh-CN' || lang === 'en-US' ? lang : undefined
            }));
        } else {
            this.writeln('\x1b[1;31m' + (typeof t === 'function' ? t('terminal.notConnected') : '未连接到设备') + '\x1b[0m');
            this.writePrompt();
        }
    }
    
    /**
     * 解析并处理 SSH shell 命令
     * 返回 true 如果是 SSH 命令
     */
    parseSshCommand(command) {
        const words = this.commandWords(command);
        if (!words || words.shift() !== 'ssh') return false;

        const fields = new Map([
            ['-p', 'port'], ['--port', 'port'], ['-l', 'user'], ['--user', 'user'],
            ['--host', 'host'], ['--key', 'keypath'], ['--keyid', 'keyid'],
            ['--password', 'password'], ['-i', 'identity'], ['--timeout', 'timeout']
        ]);
        const params = {};
        let target = '', shell = false;
        for (let i = 0; i < words.length; i++) {
            const arg = words[i];
            if (arg === '--shell') { shell = true; continue; }
            if (arg === '-v' || arg === '--verbose') continue;
            if (!arg.startsWith('-')) {
                if (target || params.host || !arg) return false;
                target = arg;
                continue;
            }
            const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
            let field = fields.get(eq < 0 ? arg : arg.slice(0, eq));
            // Includes all operations (--exec, -L, --test, etc.) and unknown options.
            if (!field) return false;
            const value = eq < 0 ? words[++i] : arg.slice(eq + 1);
            if (value === undefined || (!value && field !== 'password')) return false;
            if (field === 'identity') field = value.startsWith('/') ? 'keypath' : 'keyid';
            if (Object.prototype.hasOwnProperty.call(params, field)) return false;
            params[field] = value;
        }
        if (target) {
            if (params.host) return false;
            const parts = target.split('@');
            if (parts.length > 2 || (parts.length === 2 && params.user)) return false;
            params.host = parts.pop();
            if (parts.length) params.user = parts[0];
        }
        if (!params.host || !params.user || /[\s@]/.test(params.host + params.user)) {
            if (!shell) return false;
            this.writeln(t('terminal.sshShellRequiresParams'));
            this.writePrompt();
            return true;
        }
        if (params.port !== undefined && (!/^\d+$/.test(params.port) || +params.port < 1 || +params.port > 65535)) {
            this.writeln(t('terminal.sshInvalidPort'));
            this.writePrompt();
            return true;
        }
        if (params.timeout !== undefined && (!/^\d+$/.test(params.timeout) ||
            +params.timeout < 1 || +params.timeout > 300)) {
            this.writeln(t('terminal.sshInvalidTimeout'));
            this.writePrompt();
            return true;
        }
        params.port = Number(params.port || 22);
        if (!params.keyid && !params.keypath && params.password === undefined) {
            this.pendingSshParams = params;
            this.secretBuffer = '';
            this.secretBox = this.terminal?.element?.closest('.terminal-box');
            this.secretBox?.classList.add('is-secret-input');
            this.writePrompt();
        } else this.startSshShell(params);
        return true;
    }

    /**
     * 启动 SSH Shell
     */
    startSshShell(params) {
        if (this.sshConnecting || this.sshMode) {
            this.writeln('\x1b[1;31m' + (typeof t === 'function' ? t('terminal.sshSessionInProgress') : 'SSH 会话已在进行中') + '\x1b[0m');
            return;
        }
        const socket = this.ws;
        if (!this.connected || !socket || socket.readyState !== WebSocket.OPEN) return;
        this.sshConnecting = true;
        const connMsg = typeof t === 'function' ? t('terminal.sshConnectingTo', { user: params.user, host: params.host, port: params.port }) : `正在连接到 ${params.user}@${params.host}:${params.port}...`;
        this.writeln(`\x1b[36m${connMsg}\x1b[0m`);
        
        try {
            socket.send(JSON.stringify({
                type: 'ssh_connect',
                token: api.token,
                host: params.host,
                port: params.port,
                user: params.user,
                ...(params.timeout !== undefined ? { timeout_ms: Number(params.timeout) * 1000 } : {}),
                ...(params.keyid ? { keyid: params.keyid } :
                    params.keypath ? { keypath: params.keypath } : { password: params.password })
            }));
        } catch {
            // Sending credentials is never retried, even after a reconnect.
            if (this.ws === socket) this.handleSshStatus({status:'error', reason:'connect_failed'});
        }
    }
    
    /**
     * 发送 SSH 输入
     */
    sendSshInput(data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            // Keep complete JSON messages below the server frame budget. SSH
            // input is a stream; preserve every character and surrogate pair.
            for (let start = 0; start < data.length;) {
                let end = Math.min(start + 2048, data.length);
                const last = data.charCodeAt(end - 1);
                if (end < data.length && last >= 0xD800 && last <= 0xDBFF &&
                    data.charCodeAt(end) >= 0xDC00 && data.charCodeAt(end) <= 0xDFFF) --end;
                this.ws.send(JSON.stringify({type: 'ssh_input', data: data.slice(start, end)}));
                start = end;
            }
        }
    }
    
    /**
     * 处理 SSH 状态消息
     */
    sshMessageText(message) {
        const keys = {
            "Invalid SSH timeout": "sshInvalidTimeout",
            "Invalid SSH port": "sshInvalidPort",
            "Missing host or user": "sshShellRequiresParams",
            "SSH result delivery capacity unavailable": "sshCapacity",
            "Failed to create SSH session": "sshCreateFailed",
            "Failed to open shell": "sshOpenFailed",
            "SSH shell closed during startup": "sshStartupClosed",
            "SSH connection status delivery failed": "sshStatusFailed",
            "SSH readiness delivery failed": "sshStatusFailed",
            "SSH status delivery failed": "sshStatusFailed",
            "SSH output delivery incomplete; remote command result is not confirmed": "sshOutputIncomplete",
            "SSH session closed": "sshClosed",
            "Closing SSH session...": "sshClosing",
            "Connecting to SSH server...": "sshConnecting",
            "SSH shell ready": "sshReady",
            "Service is stopping": "sshServiceStopping",
            'Unsupported SSH signal': 'sshControlUnsupported',
            'Invalid SSH control parameters': 'sshControlInvalid',
            'SSH control request failed; input was not replayed': 'sshControlFailed',
            'SSH channel failed; remote result is not confirmed': 'sshChannelUnknown',
            'This connection does not own an active SSH session': 'sshWrongOwner',
            'Another SSH session is active': 'sshBusy',
            'SSH request rejected': 'sshRequestRejected'
        };
        return keys[message] && typeof t === 'function' ? t('terminal.' + keys[message]) : message;
    }

    handleSshStatus(msg) {
        const status = msg.status;
        const reasons = {
            host_unknown: 'sshHostUnknown', host_changed: 'sshHostChanged',
            auth_failed: 'sshAuthFailed', timeout: 'sshTimeout',
            connect_failed: 'sshConnectFailed', key_unavailable: 'sshKeyUnavailable'
        };
        const message = reasons[msg.reason] && typeof t === 'function'
            ? t('terminal.' + reasons[msg.reason]) : this.sshMessageText(msg.message || '');
        
        switch (status) {
            case 'connecting':
                this.writeln(`\x1b[33m${message}\x1b[0m`);
                break;
            case 'connected':
                if (!this.sshConnecting) return;
                this.sshDisconnecting = false;
                this.sshMode = true;
                this.sshConnecting = false;
                this.writeln(`\x1b[1;32m${message}\x1b[0m`);
                this.writeln('\x1b[90m' + (typeof t === 'function' ? t('terminal.exitSshHint') : '(按 Ctrl+\\ 退出 SSH shell)') + '\x1b[0m');
                this.writeln('');
                break;
            case 'disconnecting':
                if (!this.sshMode) return;
                this.sshDisconnecting = true;
                this.writeln(`\r\n\x1b[33m${message}\x1b[0m`);
                break;
            case 'closed':
                if (!this.sshMode && !this.sshConnecting) return;
                this.sshDisconnecting = false;
                this.sshMode = false;
                this.sshConnecting = false;
                this.writeln(`\r\n\x1b[33m${message}\x1b[0m`);
                this.writePrompt();
                break;
            case 'error':
                if (!this.sshMode && !this.sshConnecting) return;
                this.sshDisconnecting = false;
                this.sshMode = false;
                this.sshConnecting = false;
                this.writeln(`\x1b[1;31m${message}\x1b[0m`);
                this.writePrompt();
                break;
        }
    }
    
    /**
     * 退出 SSH Shell
     */
    exitSshShell() {
        if (!this.sshMode) return;
        
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ssh_disconnect' }));
        }
    }

    /**
     * 写入提示符
     */
    writePrompt() {
        if (this.terminal) {
            const pending = this.pendingSshParams;
            this.terminal.write(pending ? pending.user + '@' + pending.host + "'s password: " : this.prompt);
        }
    }

    /**
     * 写入文本
     */
    write(text) {
        if (this.terminal) {
            this.terminal.write(text);
        }
    }

    /**
     * 写入一行
     */
    writeln(text) {
        if (this.terminal) {
            this.terminal.writeln(text);
        }
    }

    /**
     * 调整大小
     */
    fit() {
        if (this.fitAddon) {
            this.fitAddon.fit();
        }
    }

    probe() {
        if (this.destroyed || !this.shouldReconnect) return;
        const ws = this.ws;
        if (!ws || ws.readyState >= WebSocket.CLOSING) {
            if (!this.retry.timer && !this.retry.visibilityHandler) this.connect();
            return;
        }
        if (ws.readyState !== WebSocket.OPEN || this.probeTimer) return;
        try {
            ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
            if (this.shouldReconnect) this.connect();
            return;
        }
        this.probeTimer = setTimeout(() => {
            this.probeTimer = null;
            if (!this.destroyed && this.shouldReconnect && this.ws === ws) this.connect();
        }, 3000);
    }

    closeTransport(sendStop = true) {
        this.clearSecret();
        this.retry.cancel();
        clearTimeout(this.restoreTimer); this.restoring = false;
        clearTimeout(this.probeTimer); this.probeTimer = null;
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }
        if (this.ws) {
            const ws = this.ws;
            this.ws = null;
            if (sendStop && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'terminal_stop' }));
            }
            ws.close(1000, 'User disconnect');
        }
        this.connected = false;
        this.commandRunning = false;
        this.sshMode = this.sshConnecting = this.sshDisconnecting = false;
    }

    /**
     * 暂停连接（保留重连意图，供页面挂起后恢复）
     */
    suspend() {
        this.closeTransport(true);
    }

    /**
     * 断开连接（用户主动断开，后台恢复时不再自动重连）
     */
    disconnect() {
        this.shouldReconnect = false;
        this.closeTransport(true);
    }

    getTheme() {
        const dark = document.documentElement.dataset.theme === 'dark';
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
        const read = (name, fb) => {
            const v = cs ? cs.getPropertyValue(name).trim() : '';
            return v || fb;
        };
        if (!dark) {
            const bg = read('--term-bg', '#fafcfd');
            const fg = read('--ink', '#1d1d1f');
            return {
                background: bg, foreground: fg, cursor: fg,
                cursorAccent: bg, selectionBackground: read('--accent-tint', 'rgba(0,122,255,0.18)'),
                black: '#1d1d1f', red: '#ad1b21', green: '#187030', yellow: '#944b00',
                blue: '#0064d2', magenta: '#8231b5', cyan: '#0b6e78', white: '#5d6672',
                brightBlack: '#7a838e', brightRed: '#c92027', brightGreen: '#1a7f37',
                brightYellow: '#9a6700', brightBlue: '#0969da', brightMagenta: '#8957e5',
                brightCyan: '#0e7490', brightWhite: '#4f5761'
            };
        }
        const bg = read('--term-bg', '#0c0e0e');
        const fg = read('--ink', '#f2f4f3');
        return {
            background: bg,
            foreground: fg,
            cursor: fg,
            cursorAccent: bg,
            selectionBackground: read('--accent-tint', 'rgba(77,163,255,0.34)'),
            black: '#2d3131',
            red: '#f38ba8',
            green: '#8ee59a',
            yellow: '#ffd98a',
            blue: '#89b4fa',
            magenta: '#f5c2e7',
            cyan: '#57c7c0',
            white: '#bac2de',
            brightBlack: '#6e7573',
            brightRed: '#f38ba8',
            brightGreen: '#8ee59a',
            brightYellow: '#ffd98a',
            brightBlue: '#89b4fa',
            brightMagenta: '#f5c2e7',
            brightCyan: '#57c7c0',
            brightWhite: fg
        };
    }

    applyTheme() {
        if (!this.terminal) return;
        const theme = this.getTheme();
        if (this.terminal.options) {
            this.terminal.options.theme = theme;
        } else if (typeof this.terminal.setOption === 'function') {
            this.terminal.setOption('theme', theme);
        }
    }

    /**
     * 销毁终端
     */
    destroy() {
        this.destroyed = true;
        window.removeEventListener('authChanged', this.authChanged);
        window.removeEventListener('themeChanged', this.themeChanged);
        this.disconnect();
        if (this.terminal) {
            this.terminal.dispose();
            this.terminal = null;
        }
    }
}

// 全局终端实例
let webTerminal = null;

/** 供 router 在离开终端页时调用，主动关闭 WebSocket 避免 1006 */
window.destroyWebTerminal = function() {
    if (webTerminal) {
        webTerminal.destroy();
        webTerminal = null;
    }
};
