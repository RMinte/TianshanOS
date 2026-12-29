// Load the configuration graph first to preserve synchronous initialization order.
import './config/store.js'
import './session/boot.js'
import './session/workbench.js'
import './connect.ts'
