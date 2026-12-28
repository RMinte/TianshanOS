

let ws = null;
let refreshInterval = null;
let subscriptionManager = null;  // WebSocket 订阅管理器

// =========================================================================
//                         WebSocket 订阅管理器
// =========================================================================

const SERVICE_CHANGE_TOPIC = 'automation.services.changed';
class SubscriptionManager {
    constructor(ws) {
        this.ws = ws;
        this.subscriptions = new Map(); // topic -> Set(callbacks)
        this.subscriptionParams = new Map();
        this.activeSubs = new Set();    // 已发送订阅请求的 topic
        this.serviceAckSocket = null;
    }

    /**
     * 订阅主题
     * @param {string} topic - 主题名称 (system.info, device.status, ota.progress)
     * @param {function} callback - 数据回调函数
     * @param {object} params - 订阅参数 (interval 等)
     */
    subscribe(topic, callback, params = {}) {
        // 添加回调
        if (!this.subscriptions.has(topic)) {
            this.subscriptions.set(topic, new Set());
            this.subscriptionParams.set(topic, params);
        }
        this.subscriptions.get(topic).add(callback);

        // 发送订阅消息（只在首次订阅时）
        if (!this.activeSubs.has(topic)) {
            this.ws.send({
                type: 'subscribe',
                topic: topic,
                params: params
            });
            this.activeSubs.add(topic);
            console.log(`[SubscriptionMgr] Subscribed to: ${topic}`, params);
        }
    }

    /**
     * 取消订阅
     * @param {string} topic - 主题名称
     * @param {function} callback - 回调函数（不传则移除所有）
     */
    unsubscribe(topic, callback = null) {
        if (!this.subscriptions.has(topic)) return;

        if (callback) {
            // 移除特定回调
            this.subscriptions.get(topic).delete(callback);
        } else {
            // 移除所有回调
            this.subscriptions.get(topic).clear();
        }

        // 如果没有回调了，发送取消订阅消息
        if (this.subscriptions.get(topic).size === 0) {
            this.subscriptions.delete(topic);
            this.subscriptionParams.delete(topic);
            if (topic === SERVICE_CHANGE_TOPIC) this.serviceAckSocket = null;
            if (this.activeSubs.has(topic)) {
                this.ws.send({
                    type: 'unsubscribe',
                    topic: topic
                });
                this.activeSubs.delete(topic);
                console.log(`[SubscriptionMgr] Unsubscribed from: ${topic}`);
            }
        }
    }

    restore() {
        this.serviceAckSocket = null;
        this.subscriptions.forEach((callbacks, topic) => {
            this.ws.send({type: 'subscribe', topic, params: this.subscriptionParams.get(topic)});
        });
    }

    /**
     * 处理 WebSocket 消息
     * @param {object} msg - WebSocket 消息
     */
    handleMessage(msg) {
        // 处理订阅确认
        if (msg.type === 'subscribed' || msg.type === 'unsubscribed') {
            if (msg.topic === SERVICE_CHANGE_TOPIC) {
                const callbacks = this.subscriptions.get(msg.topic);
                const confirmed = callbacks && msg.type === 'subscribed' && msg.success;
                this.serviceAckSocket = confirmed ? this.ws.ws : null;
                if (confirmed) callbacks.forEach(callback => callback(msg));
            }
            const status = msg.success ? 'OK' : 'Fail';
            console.log(`[SubscriptionMgr] ${msg.type}: ${msg.topic} ${status}`);
            if (!msg.success && msg.error) {
                console.error(`[SubscriptionMgr] Error: ${msg.error}`);
            }
            return;
        }

        // 分发数据到订阅回调
        if (msg.type === 'data' && msg.topic) {
            const callbacks = this.subscriptions.get(msg.topic);
            if (callbacks && callbacks.size > 0) {
                callbacks.forEach(cb => {
                    try {
                        cb(msg, msg.timestamp);
                    } catch (e) {
                        console.error(`[SubscriptionMgr] Callback error for ${msg.topic}:`, e);
                    }
                });
            }
            // 没有回调时静默丢弃（页面切换时的正常行为）
        }
    }

    /**
     * 清理所有订阅
     */
    clear() {
        this.activeSubs.forEach(topic => {
            this.ws.send({ type: 'unsubscribe', topic });
        });
        this.subscriptions.clear();
        this.subscriptionParams.clear();
        this.activeSubs.clear();
        this.serviceAckSocket = null;
        console.log('[SubscriptionMgr] Cleared all subscriptions');
    }
}

function setWsState(next){ ws=next; return next; }

function setRefreshIntervalState(next){ refreshInterval=next; return next; }

function setSubscriptionManagerState(next){ subscriptionManager=next; return next; }

export {
    SERVICE_CHANGE_TOPIC, SubscriptionManager, refreshInterval, setRefreshIntervalState,
    setSubscriptionManagerState, setWsState, subscriptionManager, ws
}
