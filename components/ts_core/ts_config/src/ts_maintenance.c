#include "ts_maintenance.h"
#include "nvs.h"
#include <stdatomic.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

static atomic_bool locked = true;
static void (*notify_unlocked)(void);
/* Never revive an interactive connection after a lock/unlock cycle. */
static atomic_uint generation;
uint32_t ts_maintenance_generation(void) { return atomic_load(&generation); }
static StaticSemaphore_t transaction;
static SemaphoreHandle_t mutex;
static bool stored_lock;  // Last confirmed NVS value, protected by the transaction.

void ts_maintenance_enter(void) { xSemaphoreTakeRecursive(mutex,portMAX_DELAY); }
void ts_maintenance_leave(void) { xSemaphoreGiveRecursive(mutex); }
bool ts_maintenance_saved(void) { return stored_lock; }

bool ts_maintenance_locked(void) { return atomic_load(&locked); }

void ts_maintenance_on_unlock(void (*notify)(void))
{
    ts_maintenance_enter();
    notify_unlocked=notify;
    ts_maintenance_leave();
}

esp_err_t ts_maintenance_init(void)
{
    if (!mutex) mutex = xSemaphoreCreateRecursiveMutexStatic(&transaction);
    uint8_t value = 0;
    nvs_handle_t h;
    esp_err_t err = nvs_open("ops_lock",NVS_READONLY,&h);
    if (err == ESP_OK) {
        err = nvs_get_u8(h,"locked",&value);
        nvs_close(h);
    }
    if (err == ESP_ERR_NVS_NOT_FOUND) err = ESP_OK;
    stored_lock = err == ESP_OK && value != 0;
    atomic_store(&locked,err != ESP_OK || stored_lock);
    return err;
}

esp_err_t ts_maintenance_set(bool enable)
{
    ts_maintenance_enter();
    // A retry still runs USB enforcement even if persistence already succeeded.
    if (enable && stored_lock) {
        ts_maintenance_leave();
        return ESP_OK;
    }
    // Deny new work immediately. Unlock only after a durable write.
    if (enable && !atomic_exchange(&locked,true)) {
        atomic_fetch_add(&generation,1);
    }
    nvs_handle_t h;
    esp_err_t err = nvs_open("ops_lock",NVS_READWRITE,&h);
    if (err == ESP_OK) {
        err = nvs_set_u8(h,"locked",enable);
        if (!err) err = nvs_commit(h);
        nvs_close(h);
    }
    if (!err) {
        stored_lock = enable;
        atomic_store(&locked,enable);
        if (!enable && notify_unlocked) notify_unlocked();
    }
    ts_maintenance_leave();
    return err;
}
