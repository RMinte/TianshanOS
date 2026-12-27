// Run from your own client page. No external dependencies.
// The caller supplies a fresh token on reconnect for private topics.
function watchRM01(base, onChange, getToken) {
  const url = new URL(base);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname !== "/") {
    throw new Error("Use the HTTP(S) origin of your controller");
  }
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  let socket, timer, closed = false, delay = 1000;
  const topic = getToken ? "automation.services.changed" : "fan.status";
  function connect() {
    if (closed) return;
    const ws = socket = new WebSocket(url.href);
    const send = obj => ws.send(JSON.stringify(obj));
    const subscribe = () => send({type: "subscribe", topic});
    ws.onopen = async () => {
      if (!getToken) return subscribe();
      try {
        const token = await getToken();
        if (!token) throw new Error("Missing token");
        if (ws === socket && ws.readyState === 1) send({type: "auth", token});
      } catch {
        if (ws === socket) stop("login_required");
      }
    };
    ws.onmessage = event => {
      if (closed || socket !== ws) return;
      const msg = JSON.parse(event.data);
      if (msg.type === "auth_error") return stop("login_required");
      if (msg.type === "auth_ok" && getToken) return subscribe();
      if (msg.topic !== topic) return;
      if (msg.type === "subscribed") {
        if (!msg.success) return stop("subscription_denied");
        delay = 1000;
        onChange({type: getToken ? "refresh_services" : "subscribed"});
      }
      if (msg.type === "data") {
        onChange(getToken ? {type: "refresh_services"} : msg);
      }
    };
    ws.onclose = () => {
      if (closed || socket !== ws) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
      onChange({type: "offline"});
    };
  }
  function stop(reason) {
    closed = true;
    clearTimeout(timer);
    if (socket) socket.close();
    if (reason) onChange({type: reason});
  }
  connect();
  return () => stop();
}
