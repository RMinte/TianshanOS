#include "internal.h"
#include "esp_app_desc.h"
#include "esp_efuse.h"
#include "esp_efuse_table.h"
#include "esp_mac.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "nvs.h"
#include "ts_crypto.h"
#include "ts_fan_overlay.h"

static nvs_handle_t nvs;
static SemaphoreHandle_t lock;

bool license_platform_init(uint8_t uid[16], uint8_t mac[6])
{
    lock = xSemaphoreCreateMutex();
    return lock && esp_efuse_mac_get_default(mac) == ESP_OK &&
        esp_efuse_read_field_blob(ESP_EFUSE_OPTIONAL_UNIQUE_ID, uid, 128) == ESP_OK &&
        nvs_open_from_partition("keys_nvs", "ts_lic", NVS_READWRITE, &nvs) == ESP_OK;
}

read_result_t license_read(const char *key, void *out, size_t *len)
{
    esp_err_t e = nvs_get_blob(nvs, key, out, len);
    return e == ESP_OK ? READ_OK : e == ESP_ERR_NVS_NOT_FOUND ? MISSING : IO_ERROR;
}

bool license_write(const char *key, const void *data, size_t len)
{
    return nvs_set_blob(nvs, key, data, len) == ESP_OK && nvs_commit(nvs) == ESP_OK;
}

bool license_random(uint8_t out[8]) { return ts_crypto_random(out, 8) == ESP_OK; }
const char *license_version(void) { return esp_app_get_description()->version; }
void license_lock(void) { xSemaphoreTake(lock, portMAX_DELAY); }
void license_unlock(void) { xSemaphoreGive(lock); }
void license_notify(bool active) { ts_fan_tti_on_license_changed(active); }
