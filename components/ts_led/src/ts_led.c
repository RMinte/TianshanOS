/**
 * @file ts_led.c
 * @brief TianShanOS LED Core Implementation
 */

#include "ts_led_private.h"
#include "ts_led_color_correction.h"
#include "ts_log.h"
#include "freertos/task.h"
#include "esp_heap_caps.h"
#include <string.h>
#include <stdlib.h>

#define TAG "ts_led"

static ts_led_state_t s_led = {0};

ts_led_state_t *ts_led_get_state(void)
{
    return &s_led;
}

static bool animated_filter(ts_led_layer_t layer, uint32_t now)
{
    switch (layer->post_effect.type) {
    case TS_LED_EFFECT_FADE_IN: case TS_LED_EFFECT_FADE_OUT:
        return now - layer->effect_start_time < layer->post_effect.params.fade.duration_ms;
    case TS_LED_EFFECT_PULSE: case TS_LED_EFFECT_BLINK:
    case TS_LED_EFFECT_BREATHING: case TS_LED_EFFECT_COLOR_SHIFT:
    case TS_LED_EFFECT_SCANLINE: case TS_LED_EFFECT_WAVE:
    case TS_LED_EFFECT_GLITCH: case TS_LED_EFFECT_NOISE: case TS_LED_EFFECT_STROBE:
    case TS_LED_EFFECT_RAINBOW: case TS_LED_EFFECT_SPARKLE: case TS_LED_EFFECT_PLASMA:
        return true;
    default:
        return false;
    }
}

/* Device lock held. GIF callbacks only dirty the layer on an actual frame change. */
static void render_device(ts_led_device_impl_t *dev, uint32_t now)
{
    if (!dev->enabled || !dev->brightness) {
        if (dev->dirty) dev->dirty = ts_led_driver_send(dev) != ESP_OK;
        return;
    }
    for (unsigned j = 0; j < dev->layer_count; ++j) {
        ts_led_layer_t l = dev->layers[j];
        if (l->visible && l->anim_fn && l->anim_interval != UINT32_MAX) {
            uint32_t dt = now - l->anim_last_time;
            if (!l->anim_last_time || dt >= l->anim_interval) {
                uint32_t elapsed = now - l->anim_start;
                if (l->anim_speed) elapsed = (uint64_t)elapsed * l->anim_speed / 50;
                l->anim_fn(l, elapsed, l->anim_data);
                l->anim_last_time = (l->anim_last_time && l->anim_interval)
                    ? now - dt % l->anim_interval : now;
            }
        }
        dev->dirty |= l->dirty;
        l->dirty = false;
    }
    if (!dev->dirty) return;

    size_t count = dev->config.led_count;
    if (dev->layer_count) {
        ts_led_layer_t base = dev->layers[0];
        if (base->visible) memcpy(dev->framebuffer, base->buffer, count * sizeof(ts_led_rgb_t));
        else memset(dev->framebuffer, 0, count * sizeof(ts_led_rgb_t));
    }
    for (unsigned j = 0; j < dev->layer_count; ++j) {
        ts_led_layer_t l = dev->layers[j];
        if (!l->visible) continue;
        if (j) {
            for (unsigned k = 0; k < count; ++k) {
                ts_led_rgb_t c = l->buffer[k];
                if (!(c.r || c.g || c.b)) continue;
                ts_led_rgb_t bg = dev->framebuffer[k];
                if (l->invert_on_overlap && bg.r + bg.g + bg.b >= 30)
                    c = (ts_led_rgb_t){255 - bg.r, 255 - bg.g, 255 - bg.b};
                dev->framebuffer[k] = c;
            }
        }
        if (l->post_effect.type != TS_LED_EFFECT_NONE) {
            ts_led_effect_process(l, dev->framebuffer, count, dev->config.width,
                                  dev->config.height, now - l->effect_start_time);
            // A self-removing fade exposes the underlying image on the next tick.
            l->dirty = l->post_effect.type == TS_LED_EFFECT_NONE || animated_filter(l, now);
        }
    }
    dev->dirty = ts_led_driver_send(dev) != ESP_OK;
}

static void render_task(void *arg)
{
    TickType_t wake = xTaskGetTickCount();
    unsigned phase = 0;
    while (s_led.render_running) {
        for (unsigned i = 0; i < CONFIG_TS_LED_MAX_DEVICES; ++i) {
            ts_led_device_impl_t *dev = &s_led.devices[i];
            if (!dev->used) continue;
            ts_led_lock(dev);
            render_device(dev, xTaskGetTickCount() * portTICK_PERIOD_MS);
            ts_led_unlock(dev);
        }
        // 33, 33, 34 ms at 1 kHz. Skip missed deadlines instead of catching up in a burst.
        phase += 1000;
        TickType_t interval = pdMS_TO_TICKS(phase / 30);
        phase %= 30;
        TickType_t now = xTaskGetTickCount();
        if (now - wake > interval) wake = now - interval;
        vTaskDelayUntil(&wake, interval);
    }
    __atomic_store_n(&s_led.render_task, NULL, __ATOMIC_RELEASE);
    vTaskDelete(NULL);
}

static void color_changed(void)
{
    for (unsigned i = 0; i < CONFIG_TS_LED_MAX_DEVICES; ++i) {
        ts_led_device_t dev = &s_led.devices[i];
        if (!dev->used) continue;
        ts_led_lock(dev);
        if (dev->enabled && dev->brightness) dev->dirty = true;
        ts_led_unlock(dev);
    }
}

esp_err_t ts_led_init(void)
{
    if (s_led.initialized) return ESP_ERR_INVALID_STATE;
    
    s_led.mutex = xSemaphoreCreateMutex();
    if (!s_led.mutex) return ESP_ERR_NO_MEM;
    
    memset(s_led.devices, 0, sizeof(s_led.devices));
    s_led.initialized = true;
    
    s_led.render_running = true;
    if (xTaskCreate(render_task, "led_render", 2560, NULL, 5, &s_led.render_task) != pdPASS) {
        vSemaphoreDelete(s_led.mutex);
        memset(&s_led, 0, sizeof(s_led));
        return ESP_ERR_NO_MEM;
    }
    
    /* 初始化色彩校正子系统 */
    esp_err_t cc_ret = ts_led_cc_init();
    if (cc_ret != ESP_OK) {
        TS_LOGW(TAG, "Color correction init failed: %s (non-fatal)", esp_err_to_name(cc_ret));
    }
    
    ts_led_cc_register_change_callback(color_changed);
    TS_LOGI(TAG, "LED subsystem initialized");
    return ESP_OK;
}

bool ts_led_is_initialized(void)
{
    return s_led.initialized;
}

esp_err_t ts_led_deinit(void)
{
    if (!s_led.initialized) return ESP_ERR_INVALID_STATE;
    
    s_led.render_running = false;
    while (__atomic_load_n(&s_led.render_task, __ATOMIC_ACQUIRE)) vTaskDelay(1);
    ts_led_text_shutdown();
    ts_led_cc_register_change_callback(NULL);
    
    for (int i = 0; i < CONFIG_TS_LED_MAX_DEVICES; i++) {
        if (s_led.devices[i].used) {
            ts_led_device_destroy(&s_led.devices[i]);
        }
    }
    
    vSemaphoreDelete(s_led.mutex);
    s_led.initialized = false;
    return ESP_OK;
}

esp_err_t ts_led_device_create(const ts_led_config_t *config, ts_led_device_t *device)
{
    if (!config || !device || config->led_count == 0) return ESP_ERR_INVALID_ARG;
    
    xSemaphoreTake(s_led.mutex, portMAX_DELAY);
    
    ts_led_device_impl_t *dev = NULL;
    for (int i = 0; i < CONFIG_TS_LED_MAX_DEVICES; i++) {
        if (!s_led.devices[i].used) {
            dev = &s_led.devices[i];
            break;
        }
    }
    
    if (!dev) {
        xSemaphoreGive(s_led.mutex);
        return ESP_ERR_NO_MEM;
    }
    
    memset(dev, 0, sizeof(*dev));
    dev->config = *config;
    strncpy(dev->name, config->name ? config->name : "led", TS_LED_MAX_NAME - 1);
    dev->brightness = config->brightness;
    dev->enabled = true;
    
    /* Composited input followed by quantized RGB. Reused for every transmission. */
    dev->framebuffer = heap_caps_calloc(2 * config->led_count, sizeof(ts_led_rgb_t),
                                        MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!dev->framebuffer) {
        /* PSRAM 不可用，使用 DMA 内存 */
        dev->framebuffer = heap_caps_calloc(2 * config->led_count, sizeof(ts_led_rgb_t),
                                            MALLOC_CAP_DMA | MALLOC_CAP_8BIT);
    }
    if (!dev->framebuffer) {
        xSemaphoreGive(s_led.mutex);
        return ESP_ERR_NO_MEM;
    }
    
    dev->mutex = xSemaphoreCreateRecursiveMutex();
    if (!dev->mutex) {
        free(dev->framebuffer);
        xSemaphoreGive(s_led.mutex);
        return ESP_ERR_NO_MEM;
    }
    esp_err_t ret = ts_led_driver_init(dev);
    if (ret != ESP_OK) {
        free(dev->framebuffer);
        vSemaphoreDelete(dev->mutex);
        xSemaphoreGive(s_led.mutex);
        return ret;
    }
    
    dev->used = true;
    *device = dev;
    
    xSemaphoreGive(s_led.mutex);
    TS_LOGI(TAG, "Created LED device '%s' with %d LEDs", dev->name, config->led_count);
    return ESP_OK;
}

esp_err_t ts_led_device_destroy(ts_led_device_t device)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    while (dev->layer_count) ts_led_layer_destroy(dev->layers[dev->layer_count - 1]);
    ts_led_driver_deinit(dev);
    free(dev->framebuffer);
    vSemaphoreDelete(dev->mutex);
    memset(dev, 0, sizeof(*dev));
    return ESP_OK;
}

ts_led_device_t ts_led_device_get(const char *name)
{
    if (!name) return NULL;
    for (int i = 0; i < CONFIG_TS_LED_MAX_DEVICES; i++) {
        if (s_led.devices[i].used && strcmp(s_led.devices[i].name, name) == 0) {
            return &s_led.devices[i];
        }
    }
    return NULL;
}

esp_err_t ts_led_device_set_brightness(ts_led_device_t device, uint8_t brightness)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_lock(device);
    if (device->brightness != brightness) {
        device->brightness = brightness;
        if (device->enabled) device->dirty = true;
    }
    ts_led_unlock(device);
    return ESP_OK;
}

uint8_t ts_led_device_get_brightness(ts_led_device_t device)
{
    return device ? ((ts_led_device_impl_t *)device)->brightness : 0;
}

esp_err_t ts_led_device_set_enabled(ts_led_device_t device, bool enabled)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    ts_led_lock(dev);
    if (!enabled && !dev->enabled && !dev->dirty) {
        ts_led_unlock(dev);
        return ESP_OK;
    }
    if (enabled && !dev->enabled) dev->dirty = true;
    dev->enabled = enabled;
    /* Off is immediate. On lets the next normal render send the newly selected
     * content, rather than replaying the previous framebuffer. */
    esp_err_t ret = enabled ? ESP_OK : ts_led_driver_send(dev);
    if (!enabled) dev->dirty = ret != ESP_OK;
    ts_led_unlock(dev);
    return ret;
}

bool ts_led_device_is_enabled(ts_led_device_t device)
{
    return device && ((ts_led_device_impl_t *)device)->enabled;
}


uint16_t ts_led_device_get_count(ts_led_device_t device)
{
    return device ? ((ts_led_device_impl_t *)device)->config.led_count : 0;
}

ts_led_layout_t ts_led_device_get_layout(ts_led_device_t device)
{
    return device ? ((ts_led_device_impl_t *)device)->config.layout : TS_LED_LAYOUT_STRIP;
}

esp_err_t ts_led_device_refresh(ts_led_device_t device)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    ts_led_lock(dev);
    esp_err_t ret = ts_led_driver_send(dev);
    if (ret == ESP_OK) ret = ts_led_driver_wait(dev);
    if (ret != ESP_OK) dev->dirty = true;
    ts_led_unlock(dev);
    return ret;
}

esp_err_t ts_led_device_clear(ts_led_device_t device)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    ts_led_lock(dev);
    memset(dev->framebuffer, 0, dev->config.led_count * sizeof(ts_led_rgb_t));
    ts_led_unlock(dev);
    return ESP_OK;
}

esp_err_t ts_led_device_fill(ts_led_device_t device, ts_led_rgb_t color)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    ts_led_lock(dev);
    for (uint16_t i = 0; i < dev->config.led_count; i++) {
        dev->framebuffer[i] = color;
    }
    ts_led_unlock(dev);
    return ESP_OK;
}

esp_err_t ts_led_device_set_pixel(ts_led_device_t device, uint16_t index, ts_led_rgb_t color)
{
    if (!device) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    if (index >= dev->config.led_count) return ESP_ERR_INVALID_ARG;
    
    ts_led_lock(dev);
    dev->framebuffer[index] = color;
    ts_led_unlock(dev);
    return ESP_OK;
}
