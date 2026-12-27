const vm = require("node:vm")
const fs = require("node:fs")
const assert = require("node:assert/strict")
let ws, timer
class Socket {
  constructor(url) { ws = this; this.url = url; this.readyState = 1 }
  send(msg) { this.last = JSON.parse(msg) }
  close() { this.onclose() }
  receive(msg) { this.onmessage({ data: JSON.stringify(msg) }) }
}
const env = { URL, WebSocket: Socket, setTimeout: cb => timer = cb, clearTimeout: () => timer = null }
vm.runInNewContext(fs.readFileSync(process.argv[2], "utf8"), env)
async function test() {
  assert.throws(() => env.watchRM01("file:///test", () => {}))
  const seen = []
  const stop = env.watchRM01("http://unit.invalid", e => seen.push(e.type))
  assert.equal(ws.url, "ws://unit.invalid/ws")
  await ws.onopen()
  assert.equal(ws.last.topic,"fan.status")
  ws.receive({type:"subscribed",topic:"fan.status",success:true})
  ws.receive({type:"data",topic:"fan.status",data:{fans:[]}})
  ws.close()
  timer()
  await ws.onopen()
  assert.equal(ws.last.type,"subscribe")
  stop()
  assert.deepEqual(seen, ["subscribed","data","offline"])
  assert.equal(timer,null)
  const topic="automation.services.changed"
  env.watchRM01("https://unit.invalid",e=>seen.push(e.type),async()=>"sample-session")
  assert.equal(ws.url,"wss://unit.invalid/ws")
  await ws.onopen()
  assert.equal(ws.last.type,"auth")
  ws.receive({type:"auth_ok"})
  assert.equal(ws.last.topic,topic)
  ws.receive({type:"subscribed",topic,success:true})
  ws.receive({type:"data",topic,data:{}})
  ws.close()
  timer()
  await ws.onopen()
  assert.equal(ws.last.type,"auth")
  ws.receive({type:"auth_error"})
  assert.deepEqual(seen.slice(-4),["refresh_services","refresh_services","offline","login_required"])
  assert.equal(timer,null)
  console.log("PASS WS, WSS, subscription, auth, disconnect, reconnect and stop")
}
test().catch(e => { console.error(e); process.exitCode = 1 })
