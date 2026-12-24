/**
 * @file ts_led_private.h
 * @brief TianShanOS LED Internal Definitions
 * 
 * Internal header with complete structure definitions for LED subsystem.
 * Not for external use.
 */

#ifndef TS_LED_PRIVATE_H
#define TS_LED_PRIVATE_H

#include "ts_led.h"
#include "ts_led_animation.h"
#include "ts_led_image.h"
#include "ts_led_effect.h"
#include "led_strip.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

#ifdef __cplusplus
extern "C" {
#endif

#ifndef CONFIG_TS_LED_MAX_DEVICES
#define CONFIG_TS_LED_MAX_DEVICES 8
#endif

/**
 * @brief LED device implementation structure
 */
typedef struct ts_led_device {
    char name[TS_LED_MAX_NAME];
    ts_led_config_t config;
    ts_led_rgb_t *framebuffer;
    ts_led_layer_t layers[TS_LED_MAX_LAYERS];
    uint8_t layer_count;
    uint8_t brightness;
    uint16_t frame_gain;
    bool enabled;
    bool dirty;  // includes in-flight retry, brightness and color changes
    led_strip_handle_t strip_handle;
    struct pt18_spi *spi;
    bool used;
    SemaphoreHandle_t mutex;
} ts_led_device_impl_t;

typedef struct {
    uint8_t brightness, phase, target, fade_speed;
} ts_led_sparkle_t;

/**
 * @brief LED layer implementation structure
 */
typedef struct ts_led_layer {
    uint32_t source_id;  // a newer selection supersedes an in-progress file load
    ts_led_device_impl_t *device;
    ts_led_rgb_t *buffer;
    uint16_t size;
    ts_led_blend_t blend_mode;
    uint8_t opacity;
    bool visible;
    bool invert_on_overlap;
    bool black_ink;
    bool smooth;
    bool dirty;
    
    /* Animation state (procedural animations, formerly "effects") */
    ts_led_animation_fn_t anim_fn;
    void *anim_data;
    void *anim_state;  // scratch for the active built-in only
    ts_led_rgb_t anim_color;             /**< Owned colour for the three RGB built-ins. */
    uint8_t anim_speed;
    uint16_t anim_gain;
    uint32_t anim_start;
    uint32_t anim_interval;
    uint32_t anim_last_time;
    
    /* Post-processing effect state */
    void *effect_state;
    ts_led_effect_config_t post_effect;    /**< Current post-processing effect */
    uint32_t effect_start_time;            /**< Effect start time (for fade, etc.) */
    
} ts_led_layer_impl_t;

/**
 * @brief LED animation implementation structure
 */
typedef struct ts_led_animation {
    ts_led_effect_t effect;
    ts_led_anim_state_t state;
    uint32_t duration_ms;
    uint32_t elapsed_ms;
    bool loop;
    ts_led_rgb_t color1;
    ts_led_rgb_t color2;
    uint8_t speed;
    void *user_data;
} ts_led_animation_impl_t;

/**
 * @brief Global LED state
 */
typedef struct {
    bool initialized;
    ts_led_device_impl_t devices[CONFIG_TS_LED_MAX_DEVICES];
    SemaphoreHandle_t mutex;
    TaskHandle_t render_task;
    volatile bool render_running;
} ts_led_state_t;

/* A render callback may also use public drawing APIs. Lock once per bulk
 * operation and use the unlocked pixel primitives inside its inner loops. */
#define ts_led_lock(dev) xSemaphoreTakeRecursive((dev)->mutex, portMAX_DELAY)
#define ts_led_unlock(dev) xSemaphoreGiveRecursive((dev)->mutex)

static inline esp_err_t ts_led_plot(ts_led_layer_t layer, uint16_t index, ts_led_rgb_t color)
{
    if (index >= layer->size) return ESP_ERR_INVALID_ARG;
    layer->buffer[index] = color;
    layer->dirty = true;
    return ESP_OK;
}
esp_err_t ts_led_plot_xy(ts_led_layer_t layer, uint16_t x, uint16_t y, ts_led_rgb_t color);

/* Global state accessor */
extern ts_led_state_t *ts_led_get_state(void);

/* Release only GIF-owned callback data; caller holds the layer device mutex. */
void ts_led_image_release_animation(ts_led_layer_t layer);
esp_err_t ts_led_image_play_reserved(ts_led_layer_t layer, const char *path,
                                     ts_led_image_center_t center, ts_led_image_info_t *info,
                                     uint32_t request);

void ts_led_text_shutdown(void);

// Q15 gain keeps fractional levels until the final RGB conversion.
#define TS_LED_UNITY 32768u
int ts_led_effect_gain(ts_led_layer_t layer, uint32_t time_ms);
static inline void ts_led_apply_gain(ts_led_rgb_t *pixels, size_t count, unsigned gain)
{
    if (gain == TS_LED_UNITY) return;
    for (size_t i = 0; i < count; ++i) {
        pixels[i].r = (pixels[i].r * gain + 16384) >> 15;
        pixels[i].g = (pixels[i].g * gain + 16384) >> 15;
        pixels[i].b = (pixels[i].b * gain + 16384) >> 15;
    }
}

/* Calibrate and quantize one frame. Returns the sum of the output channel codes. */
uint32_t ts_led_cc_render(const ts_led_rgb_t *src, ts_led_rgb_t *out, size_t count,
                           unsigned brightness, unsigned input_gain, bool dither, const ts_led_rgb_t *overlay);

/* Driver functions */
esp_err_t ts_led_driver_init(ts_led_device_impl_t *dev);
esp_err_t ts_led_driver_send(ts_led_device_t dev, bool sync);
void ts_led_driver_deinit(ts_led_device_impl_t *dev);

#ifdef __cplusplus
}
#endif

#endif /* TS_LED_PRIVATE_H */
