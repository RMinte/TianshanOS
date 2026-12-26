"""Adapt the build copy of wiznet_common 1.1.0. ts_eth serializes TX and link changes."""
import hashlib
from pathlib import Path
import sys

source, output = map(Path, sys.argv[1:])
mac = source.read_text()
if hashlib.sha256(mac.encode()).hexdigest() != '3009da47bef67d47cd446535ab4241957158278ebe6b2dc9244876c208c1b43a':
    raise SystemExit('wiznet_common MAC changed; recheck SEND/CLOSE synchronization')

# TX consumes SENDOK. Only a failed SEND can leave an unclaimed completion.
mac = mac.replace('    bool sock_started;', '    bool tx_pending;\n    bool sock_started;')
mac = mac.replace('    uint16_t free_size = 0;', '''    if (!emac->sock_started) {
        return ESP_ERR_INVALID_STATE;
    }
    uint16_t free_size = 0;''')
mac = mac.replace('    // issue SEND command', '    emac->tx_pending = true;\n    // issue SEND command')
mac = mac.replace('"write SOCK0 IRCLR failed");', '"write SOCK0 IRCLR failed");\n    emac->tx_pending = false;')

# Keep the late SENDOK check on link loss within one more frame deadline.
mac = mac.replace('    for (int i = 0; i < 100; i++) {', '''    uint64_t deadline = esp_timer_get_time() + emac->tx_tmo;
    while (emac->tx_pending) {''', 1)
mac = mac.replace('        vTaskDelay(pdMS_TO_TICKS(10));\n    }\n\n    /* Discard pending RX', '''        if (esp_timer_get_time() >= deadline) {
            break;
        }
    }
    emac->tx_pending = false;

    /* Discard pending RX''')
output.write_text(mac)
