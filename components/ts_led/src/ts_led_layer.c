/**
 * @file ts_led_layer.c
 * @brief LED Layer Management
 */

#include "ts_led_private.h"
#include "ts_log.h"
#include "ts_core.h"
#include "freertos/task.h"
#include <stdlib.h>
#include <string.h>

#define TAG "led_layer"

static esp_err_t create_layer(ts_led_device_t device,
                               const ts_led_layer_config_t *config,
                               ts_led_layer_t *layer)
{
    if (!device || !layer) return ESP_ERR_INVALID_ARG;
    ts_led_device_impl_t *dev = (ts_led_device_impl_t *)device;
    
    if (dev->layer_count >= TS_LED_MAX_LAYERS) return ESP_ERR_NO_MEM;
    
    ts_led_layer_impl_t *l = TS_CALLOC_PSRAM(1, sizeof(ts_led_layer_impl_t));
    if (!l) return ESP_ERR_NO_MEM;
    
    l->buffer = TS_CALLOC_PSRAM(dev->config.led_count, sizeof(*l->buffer));
    if (!l->buffer) {
        free(l);
        return ESP_ERR_NO_MEM;
    }
    
    l->device = dev;
    l->dirty = true;
    l->size = dev->config.led_count;
    l->anim_gain = TS_LED_UNITY;
    if (config) {
        l->blend_mode = config->blend_mode;
        l->opacity = config->opacity;
        l->visible = config->visible;
    } else {
        l->blend_mode = TS_LED_BLEND_NORMAL;
        l->opacity = 255;
        l->visible = true;
    }
    
    dev->layers[dev->layer_count++] = l;
    *layer = l;
    
    return ESP_OK;
}

esp_err_t ts_led_layer_create(ts_led_device_t dev, const ts_led_layer_config_t *config,
                              ts_led_layer_t *layer)
{
    if (!dev || !layer) return ESP_ERR_INVALID_ARG;
    ts_led_lock(dev);
    esp_err_t ret = create_layer(dev, config, layer);
    ts_led_unlock(dev);
    return ret;
}

ts_led_layer_t ts_led_layer_get(ts_led_device_t dev, uint8_t index)
{
    if (!dev) return NULL;
    ts_led_lock(dev);
    ts_led_layer_t layer = index < dev->layer_count ? dev->layers[index] : NULL;
    if (!layer && !index) {
        ts_led_layer_config_t cfg = TS_LED_LAYER_DEFAULT_CONFIG();
        create_layer(dev, &cfg, &layer);
    }
    ts_led_unlock(dev);
    return layer;
}

esp_err_t ts_led_layer_destroy(ts_led_layer_t layer)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_device_t dev = layer->device;
    ts_led_lock(dev);
    ++layer->source_id;
    while (layer->image_readers) {
        ts_led_unlock(dev);
        vTaskDelay(1);
        ts_led_lock(dev);
    }
    for (unsigned j = 0; j < dev->layer_count; ++j) {
        if (dev->layers[j] != layer) continue;
        --dev->layer_count;
        memmove(&dev->layers[j], &dev->layers[j + 1],
                (dev->layer_count - j) * sizeof(*dev->layers));
        dev->layers[dev->layer_count] = NULL;
        if (!dev->layer_count) memset(dev->framebuffer, 0, layer->size * sizeof(*layer->buffer));
        dev->dirty = true;
        break;
    }
    ts_led_animation_stop(layer);
    free(layer->effect_state);
    free(layer->buffer);
    free(layer);
    ts_led_unlock(dev);
    return ESP_OK;
}

esp_err_t ts_led_layer_set_blend(ts_led_layer_t layer, ts_led_blend_t mode)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    l->blend_mode = mode;
    l->dirty = true;
    ts_led_unlock(l->device);
    return ESP_OK;
}

esp_err_t ts_led_layer_set_opacity(ts_led_layer_t layer, uint8_t opacity)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    l->opacity = opacity;
    l->dirty = true;
    ts_led_unlock(l->device);
    return ESP_OK;
}

esp_err_t ts_led_layer_set_visible(ts_led_layer_t layer, bool visible)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    l->visible = visible;
    l->dirty = true;
    ts_led_unlock(l->device);
    return ESP_OK;
}

esp_err_t ts_led_layer_clear(ts_led_layer_t layer)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    memset(l->buffer, 0, l->device->config.led_count * sizeof(ts_led_rgb_t));
    l->smooth = false;
    l->invert_on_overlap = l->black_ink = false;
    l->dirty = true;
    ts_led_unlock(l->device);
    return ESP_OK;
}

/*===========================================================================*/
/*                      Post-Processing Effect API                            */
/*===========================================================================*/

esp_err_t ts_led_layer_set_effect(ts_led_layer_t layer, const ts_led_effect_config_t *config)
{
    if (!layer || !config) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    
    if (config->type != l->post_effect.type) {
        size_t bytes = 0;
        const ts_led_config_t *dev = &l->device->config;
        if (config->type == TS_LED_EFFECT_SPARKLE) bytes = l->size * sizeof(ts_led_sparkle_t);
        if (config->type == TS_LED_EFFECT_PLASMA && dev->width && dev->height)
            bytes = (2 * dev->width + dev->height - 1) * sizeof(float);
        void *state = bytes ? TS_CALLOC_PSRAM(1, bytes) : NULL;
        if (bytes && !state) {
            ts_led_unlock(l->device);
            return ESP_ERR_NO_MEM;
        }
        free(l->effect_state);
        l->effect_state = state;
    }
    l->post_effect = *config;
    l->effect_start_time = xTaskGetTickCount() * portTICK_PERIOD_MS;
    l->dirty = true;
    ts_led_unlock(l->device);
    TS_LOGI(TAG, "Layer effect set: type=%d", config->type);
    return ESP_OK;
}

esp_err_t ts_led_layer_clear_effect(ts_led_layer_t layer)
{
    const ts_led_effect_config_t none = {.type = TS_LED_EFFECT_NONE};
    return ts_led_layer_set_effect(layer, &none);
}

bool ts_led_layer_has_effect(ts_led_layer_t layer)
{
    if (!layer) return false;
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    return l->post_effect.type != TS_LED_EFFECT_NONE;
}

ts_led_effect_type_t ts_led_layer_get_effect_type(ts_led_layer_t layer)
{
    if (!layer) return TS_LED_EFFECT_NONE;
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    return l->post_effect.type;
}

/* Drawing operations */
esp_err_t ts_led_set_pixel(ts_led_layer_t layer, uint16_t index, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_lock(layer->device);
    esp_err_t ret = ts_led_plot(layer, index, color);
    ts_led_unlock(layer->device);
    return ret;
}

esp_err_t ts_led_set_pixel_xy(ts_led_layer_t layer, uint16_t x, uint16_t y, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_lock(layer->device);
    esp_err_t ret = ts_led_plot_xy(layer, x, y, color);
    ts_led_unlock(layer->device);
    return ret;
}

esp_err_t ts_led_plot_xy(ts_led_layer_t layer, uint16_t x, uint16_t y, ts_led_rgb_t color)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    ts_led_device_impl_t *dev = l->device;
    
    if (x >= dev->config.width || y >= dev->config.height) return ESP_ERR_INVALID_ARG;
    
    uint16_t w = dev->config.width;
    uint16_t h = dev->config.height;
    uint16_t tx = x, ty = y;
    
    // 根据 origin 转换坐标
    switch (dev->config.origin) {
        case TS_LED_ORIGIN_TOP_RIGHT:
            tx = w - 1 - x;
            break;
        case TS_LED_ORIGIN_BOTTOM_LEFT:
            ty = h - 1 - y;
            break;
        case TS_LED_ORIGIN_BOTTOM_RIGHT:
            tx = w - 1 - x;
            ty = h - 1 - y;
            break;
        case TS_LED_ORIGIN_TOP_LEFT:
        default:
            break;
    }
    
    uint16_t index;
    switch (dev->config.scan) {
        case TS_LED_SCAN_ZIGZAG_ROWS:
            // 蛇形布线：根据行号决定方向
            // 偶数行(0,2,4...)正序，奇数行(1,3,5...)反序
            index = (ty % 2 == 0) ? ty * w + tx
                                  : ty * w + (w - 1 - tx);
            break;
        case TS_LED_SCAN_ZIGZAG_COLS:
            // 蛇形布线（列优先）
            index = (tx % 2 == 0) ? tx * h + ty
                                  : tx * h + (h - 1 - ty);
            break;
        case TS_LED_SCAN_COLUMNS:
            index = tx * h + ty;
            break;
        case TS_LED_SCAN_ROWS:
        default:
            index = ty * w + tx;
            break;
    }
    
    return ts_led_plot(layer, index, color);
}

esp_err_t ts_led_fill(ts_led_layer_t layer, ts_led_rgb_t color)
{
    return ts_led_fill_range(layer, 0, layer ? layer->size : 0, color);
}

esp_err_t ts_led_fill_range(ts_led_layer_t layer, uint16_t start, uint16_t count, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = layer;
    ts_led_lock(l->device);
    unsigned end = (unsigned)start + count;
    if (end > l->device->config.led_count) end = l->device->config.led_count;
    
    if (start == 0 && end == l->size) l->smooth = true;
    for (uint16_t i = start; i < end; i++) {
        l->buffer[i] = color;
    }
    l->dirty = true;
    ts_led_unlock(l->device);
    return ESP_OK;
}

esp_err_t ts_led_fill_rect(ts_led_layer_t layer, uint16_t x, uint16_t y,
                            uint16_t w, uint16_t h, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    for (uint16_t dy = 0; dy < h; dy++) {
        for (uint16_t dx = 0; dx < w; dx++) {
            ts_led_set_pixel_xy(layer, x + dx, y + dy, color);
        }
    }
    return ESP_OK;
}

esp_err_t ts_led_draw_line(ts_led_layer_t layer, int16_t x0, int16_t y0,
                            int16_t x1, int16_t y1, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    
    int16_t dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int16_t dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int16_t err = dx + dy;
    
    while (1) {
        ts_led_set_pixel_xy(layer, x0, y0, color);
        if (x0 == x1 && y0 == y1) break;
        int16_t e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return ESP_OK;
}

esp_err_t ts_led_draw_circle(ts_led_layer_t layer, int16_t cx, int16_t cy,
                              int16_t r, ts_led_rgb_t color)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    
    int16_t x = -r, y = 0, err = 2 - 2 * r;
    do {
        ts_led_set_pixel_xy(layer, cx - x, cy + y, color);
        ts_led_set_pixel_xy(layer, cx - y, cy - x, color);
        ts_led_set_pixel_xy(layer, cx + x, cy - y, color);
        ts_led_set_pixel_xy(layer, cx + y, cy + x, color);
        r = err;
        if (r <= y) err += ++y * 2 + 1;
        if (r > x || err > y) err += ++x * 2 + 1;
    } while (x < 0);
    
    return ESP_OK;
}

esp_err_t ts_led_gradient(ts_led_layer_t layer, uint16_t start, uint16_t count,
                           ts_led_rgb_t color1, ts_led_rgb_t color2)
{
    if (!layer || count == 0) return ESP_ERR_INVALID_ARG;
    
    ts_led_lock(layer->device);
    uint32_t span = count > 1 ? count - 1 : 1;
    for (uint32_t i = 0; i < count && start + i < layer->size; ++i) {
        ts_led_rgb_t c = {
            (color1.r * (span-i) + color2.r * i + span/2) / span,
            (color1.g * (span-i) + color2.g * i + span/2) / span,
            (color1.b * (span-i) + color2.b * i + span/2) / span,
        };
        ts_led_plot(layer, start + i, c);
    }
    layer->smooth = true;
    ts_led_unlock(layer->device);
    return ESP_OK;
}
