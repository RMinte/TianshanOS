"""Adapt the build copy of wiznet_common 1.1.0. ts_eth serializes TX and link changes."""
import hashlib
from pathlib import Path
import sys

source, output = map(Path, sys.argv[1:])
mac = source.read_text()
if hashlib.sha256(mac.encode()).hexdigest() != '3009da47bef67d47cd446535ab4241957158278ebe6b2dc9244876c208c1b43a':
    raise SystemExit('wiznet_common MAC changed; recheck SEND/CLOSE synchronization')

mac = mac.replace('#include "freertos/task.h"', '#include "freertos/task.h"\n#include "freertos/semphr.h"')
# A failed SPI transfer can leave SOCK0 open even though TX must be blocked.
mac = mac.replace('    bool sock_started;', '''    SemaphoreHandle_t rx_lock;
    bool tx_pending;
    bool needs_close;
    _Atomic bool sock_started;''')

# Also called from ts_eth_stop before IDF commits STOP. The socket lock already
# excludes other link writers. A timeout leaves the current socket untouched.
mac = mac.replace('esp_err_t emac_wiznet_stop(', '''bool ts_w5500_pause_rx(esp_eth_mac_t *mac)
{
    emac_wiznet_t *emac = __containerof(mac, emac_wiznet_t, parent);
    if (!emac->sock_started) return true;
    if (!xSemaphoreTake(emac->rx_lock, pdMS_TO_TICKS(10))) return false;
    emac->sock_started = false;
    xSemaphoreGive(emac->rx_lock);
    return true;
}

esp_err_t emac_wiznet_stop(''')

# A late completion can be retired in place. Only an unresolved frame needs
# a socket reset, which also discards queued RX data. Check W1C even after
# a successful SPI transaction so a stuck bit cannot acknowledge a new frame.
mac = mac.replace('esp_err_t emac_wiznet_start(', '''static esp_err_t wiznet_clear_pending_tx(emac_wiznet_t *emac)
{
    esp_err_t ret = ESP_OK;
    const wiznet_chip_ops_t *ops = emac->ops;
    uint8_t status = ops->sir_send;
    ESP_GOTO_ON_ERROR(wiznet_write(emac, ops->reg_sock_irclr, &status, sizeof(status)), err, emac->tag, "clear SENDOK");
    ESP_GOTO_ON_ERROR(wiznet_read(emac, ops->reg_sock_ir, &status, sizeof(status)), err, emac->tag, "check SENDOK");
    ESP_GOTO_ON_FALSE(!(status & ops->sir_send), ESP_FAIL, err, emac->tag, "stale SENDOK");
    emac->tx_pending = false;
err:
    return ret;
}

esp_err_t emac_wiznet_start(''')
mac = mac.replace('    /* open SOCK0 */', '''    if (emac->sock_started) {
        if (!emac->tx_pending) return ESP_OK;
        uint8_t status;
        ESP_GOTO_ON_ERROR(wiznet_read(emac, ops->reg_sock_ir, &status, sizeof(status)), err, emac->tag, "read SENDOK");
        if (status & ops->sir_send) return wiznet_clear_pending_tx(emac);
    }
    if (emac->needs_close) {
        ESP_GOTO_ON_ERROR(mac->stop(mac), err, emac->tag, "recover SOCK0 failed");
    }
    emac->needs_close = true;
    /* open SOCK0 */''')
mac = mac.replace('    emac->sock_started = true;\n', '')
mac = mac.replace('"write SIMR failed");\nerr:', '''"write SIMR failed");
    emac->sock_started = true;
    xTaskNotifyGive(emac->rx_task_hdl); /* An IRQ may have preceded admission. */
err:''', 1)
mac = mac.replace('    if (!emac->sock_started) {', '    if (!emac->needs_close) {')

# Only an unresolved SEND merits a final frame deadline. If it expires, retire
# any late SENDOK after confirmed CLOSE, before OPEN can reset the TX pointers.
begin = mac.index('    /* Let any in-flight TX finish')
end = mac.index('    /* Discard pending RX', begin)
mac = mac[:begin] + '''    if (!ts_w5500_pause_rx(mac)) return ESP_ERR_TIMEOUT;

    uint64_t deadline = esp_timer_get_time() + emac->tx_tmo;
    while (emac->tx_pending) {
        ESP_GOTO_ON_ERROR(wiznet_read(emac, ops->reg_sock_ir, &status, sizeof(status)), err, emac->tag, "read SENDOK");
        if (status & ops->sir_send) {
            ESP_GOTO_ON_ERROR(wiznet_clear_pending_tx(emac), err, emac->tag, "retire SEND");
            break;
        }
        if (esp_timer_get_time() >= deadline) break;
    }

''' + mac[end:]
mac = mac.replace('err:\n    emac->sock_started = false;', '''    if (emac->tx_pending) {
        ESP_GOTO_ON_ERROR(wiznet_clear_pending_tx(emac), err, emac->tag, "retire SEND after CLOSE");
    }
    emac->needs_close = false;
err:''')

# Sn_CR acceptance alone does not establish MACRAW. Limit each link timer
# command to 10 ms of polling. Retain the usual RX and SEND command guards.
for cmd in ('cmd_open', 'cmd_close', 'cmd_recv'):
    mac = mac.replace(f'ops->{cmd}, WIZNET_SOCK_CMD_GUARD_MS', f'ops->{cmd}, 10', 1)
begin = mac.index('    /* CLOSE: wait until Sn_SR')
end = mac.index('        do {', begin)
mac = mac[:begin] + '''    if (command == ops->cmd_close || command == ops->cmd_open) {
        const uint8_t expected = command == ops->cmd_close ? WIZNET_SOCK_SR_CLOSED : WIZNET_SOCK_SR_MACRAW;
''' + mac[end:]
mac = mac.replace('sr == WIZNET_SOCK_SR_CLOSED', 'sr == expected').replace('sr, WIZNET_SOCK_SR_CLOSED', 'sr, expected')
mac = mac.replace('OPEN/RECV/SEND:', 'RECV/SEND:')

# Recover before touching the next TX buffer. Even a failed TX_WR transaction
# may have advanced the chip's pointer. Never reopen a stopped link from TX.
mac = mac.replace('    uint16_t free_size = 0;', '''    if (!emac->sock_started) {
        return ESP_ERR_INVALID_STATE;
    }
    if (emac->tx_pending) {
        ESP_GOTO_ON_ERROR(mac->start(mac), err, emac->tag, "recover pending SEND failed");
    }
    uint16_t free_size = 0;''')
mac = mac.replace('    // update write pointer', '    emac->tx_pending = true;\n    // update write pointer')
begin = mac.index('    // clear the event bit')
end = mac.index('err:\n', begin)
mac = mac[:begin] + '    return wiznet_clear_pending_tx(emac);\n' + mac[end:]

# One RX task owns the frame from header through RX_RD/RECV, including drops.
# STOP waits for that frame and blocks new ones. Normal TX stays independent.
mac = mac.replace('    /* create rx task */', '''    emac->rx_lock = xSemaphoreCreateMutex();
    if (!emac->rx_lock) goto err;
    /* create rx task */''')
mac = mac.replace('    if (emac->spi.ctx) {', '''    if (emac->rx_lock) vSemaphoreDelete(emac->rx_lock);
    if (emac->spi.ctx) {''')
begin = mac.index('        /* read interrupt status */')
end = mac.index('                            if (buf_len == 0)', begin)
# Keep the original delivery, diagnostics and buffer cleanup outside the lock.
delivery = mac[end:].replace('                    emac_wiznet_flush_recv_frame(emac);\n', '', 1)
delivery = delivery.replace('                    wiznet_reset_rx_buffer(emac);\n', '', 1)
mac = mac[:begin] + '''        if (wiznet_read(emac, ops->reg_sock_ir, &status, sizeof(status)) == ESP_OK && (status & ops->sir_recv)) {
            bool more = false;
            do {
                if (!xSemaphoreTake(emac->rx_lock, 0)) break;
                if (!emac->sock_started) {
                    xSemaphoreGive(emac->rx_lock);
                    break;
                }
                if (!more) {
                    uint8_t clr = ops->sir_recv;
                    wiznet_write(emac, ops->reg_sock_irclr, &clr, sizeof(clr));
                }
                emac->packets_remain = false;
                frame_len = ETH_MAX_PACKET_SIZE;
                ret = emac_wiznet_alloc_recv_buf(emac, &buffer, &frame_len);
                esp_err_t received = ESP_OK;
                if (ret == ESP_OK && buffer) {
                    buf_len = WIZNET_ETH_MAC_RX_BUF_SIZE_AUTO;
                    received = emac->parent.receive(&emac->parent, buffer, &buf_len);
                } else if (ret == ESP_ERR_NO_MEM) {
                    emac_wiznet_flush_recv_frame(emac);
                } else if (ret == ESP_ERR_INVALID_SIZE) {
                    wiznet_reset_rx_buffer(emac);
                }
                more = emac->packets_remain;
                xSemaphoreGive(emac->rx_lock);

                if (ret == ESP_OK) {
                    if (buffer != NULL) {
                        if (received == ESP_OK) {
''' + delivery.replace('} while (emac->packets_remain);', '} while (more);', 1)
output.write_text(mac)
