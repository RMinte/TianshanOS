#include "ts_maintenance.h"
#include "nvs.h"
#include <stdatomic.h>

static atomic_bool locked = true;
static atomic_flag writing = ATOMIC_FLAG_INIT;

bool ts_maintenance_locked(void) { return atomic_load(&locked); }

esp_err_t ts_maintenance_init(void)
{
    uint8_t value = 0;
    nvs_handle_t h;
    esp_err_t err = nvs_open("ops_lock",NVS_READONLY,&h);
    if (err == ESP_OK) {
        err = nvs_get_u8(h,"locked",&value);
        nvs_close(h);
    }
    if (err == ESP_ERR_NVS_NOT_FOUND) err = ESP_OK;
    atomic_store(&locked,err != ESP_OK || value != 0);
    return err;
}

esp_err_t ts_maintenance_set(bool enable)
{
    if (atomic_flag_test_and_set(&writing)) return ESP_ERR_INVALID_STATE;
    // Deny new work immediately. Unlock only after a durable write.
    if (enable) atomic_store(&locked,true);
    nvs_handle_t h;
    esp_err_t err = nvs_open("ops_lock",NVS_READWRITE,&h);
    if (err == ESP_OK) {
        err = nvs_set_u8(h,"locked",enable);
        if (!err) err = nvs_commit(h);
        nvs_close(h);
    }
    if (!err) atomic_store(&locked,enable);
    atomic_flag_clear(&writing);
    return err;
}
