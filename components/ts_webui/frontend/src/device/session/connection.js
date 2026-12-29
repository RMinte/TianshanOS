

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
        this.serviceAckSocket = null;
    }

    // One wire subscription per topic, even when several cards share it.
    subscribe(topic, callback, params = {}) {
        const listeners = this.subscriptions.get(topic);
        if (listeners) {
            listeners.add(callback);
            return;
        }
        this.subscriptions.set(topic, new Set([callback]));
        this.subscriptionParams.set(topic, params);
        this.ws.send({type:'subscribe', topic, params});
    }

    unsubscribe(topic, callback = null) {
        const listeners = this.subscriptions.get(topic);
        if (!listeners) return;
        if (callback) {
            listeners.delete(callback);
            if (listeners.size) return;
        }
        this.subscriptions.delete(topic);
        this.subscriptionParams.delete(topic);
        if (topic === SERVICE_CHANGE_TOPIC) this.serviceAckSocket = null;
        this.ws.send({type:'unsubscribe', topic});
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

    clear() {
        for (const topic of this.subscriptions.keys()) this.unsubscribe(topic);
    }
}

function setWsState(next){ ws=next; return next; }

function setRefreshIntervalState(next){ refreshInterval=next; return next; }

function setSubscriptionManagerState(next){ subscriptionManager=next; return next; }

export {
    SERVICE_CHANGE_TOPIC, SubscriptionManager, refreshInterval, setRefreshIntervalState,
    setSubscriptionManagerState, setWsState, subscriptionManager, ws
}
