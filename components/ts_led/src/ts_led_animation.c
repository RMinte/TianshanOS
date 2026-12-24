/**
 * @file ts_led_animation.c
 * @brief Built-in LED Animations (Procedural)
 * 
 * 针对三种不同形态的LED设备设计专属动画:
 * - Touch (点光源): 呼吸、脉冲、闪烁、颜色渐变
 * - Board (环形): 追逐、旋转彩虹、流星、呼吸波
 * - Matrix (矩阵): 火焰、雨滴、等离子、波纹
 * 
 * Note: These were previously called "effects" but are actually
 * procedural animations that generate content. True post-processing
 * effects are defined in ts_led_effect.c.
 * 
 * @version 2.0.0 - Renamed from ts_led_effects.c
 */

#include "ts_led_private.h"
#include "ts_led_animation.h"
#include "esp_timer.h"
#include "ts_core.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define TAG "led_animation"

/*===========================================================================*/
/*                     动画状态缓冲区 (分配到 PSRAM)                           */
/*===========================================================================*/

typedef struct { uint8_t y, life, len, wait, speed; } rain_drop_t;
typedef int16_t plasma_pair_t[2];

/*===========================================================================*/
/*                       通用动画 (所有设备)                                   */
/*===========================================================================*/

static inline ts_led_rgb_t decay(ts_led_rgb_t c, uint8_t level)
{
    return (ts_led_rgb_t){c.r * level >> 8, c.g * level >> 8, c.b * level >> 8};
}

/* Animation: Rainbow - 彩虹渐变 */
static void anim_rainbow(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t count = l->device->config.led_count;
    uint8_t offset = (time_ms / 20) & 0xFF;
    
    for (int i = 0; i < count; i++) {
        ts_led_rgb_t c = ts_led_color_wheel((i * 256 / count + offset) & 0xFF);
        ts_led_plot(layer, i, c);
    }
}

/* Animation: Breathing - 呼吸灯 */
static void anim_breathing(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    float phase = (time_ms % 2000) / 2000.0f * 3.14159f * 2;
    layer->anim_gain = (uint16_t)((sinf(phase) + 1) * (TS_LED_UNITY / 2) + .5f);
    layer->dirty = true;
}

/* Animation: Solid Color - 纯色填充 */
static void anim_solid(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_rgb_t *color = (ts_led_rgb_t *)data;
    ts_led_fill(layer, color ? *color : TS_LED_WHITE);
}

/*===========================================================================*/
/*                     Touch 专属动画 (点光源)                                 */
/*===========================================================================*/

/* Animation: Pulse - 脉冲闪烁 (快速闪烁后渐灭) */
static void anim_pulse(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    uint32_t cycle = time_ms % 1000;
    uint8_t brightness;
    
    if (cycle < 100) {
        brightness = 255;  // 快速闪亮
    } else if (cycle < 200) {
        brightness = 0;
    } else if (cycle < 300) {
        brightness = 200;
    } else {
        // 渐灭
        brightness = 200 * (1000 - cycle) / 700;
    }
    
    ts_led_fill(layer, ts_led_scale_color(TS_LED_WHITE, brightness));
}

/* Animation: Color Cycle - 颜色循环 (点光源用单色渐变更合适) */
static void anim_color_cycle(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    uint8_t hue = (time_ms / 30) & 0xFF;
    ts_led_rgb_t c = ts_led_color_wheel(hue);
    ts_led_fill(layer, c);
}

/* Animation: Heartbeat - 心跳 */
static void anim_heartbeat(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    uint32_t cycle = time_ms % 1200;
    uint8_t brightness = 0;
    
    if (cycle < 100) {
        brightness = cycle * 255 / 100;
    } else if (cycle < 200) {
        brightness = 255 - (cycle - 100) * 200 / 100;
    } else if (cycle < 300) {
        brightness = 55 + (cycle - 200) * 200 / 100;
    } else if (cycle < 500) {
        brightness = 255 - (cycle - 300) * 255 / 200;
    }
    
    ts_led_fill(layer, ts_led_scale_color(TS_LED_RED, brightness));
}

/*===========================================================================*/
/*                     Board 专属动画 (环形灯带)                               */
/*===========================================================================*/

/* Animation: Chase - 追逐/跑马灯 */
static void anim_chase(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t count = l->device->config.led_count;
    uint16_t pos = (time_ms / 50) % count;
    
    ts_led_layer_clear(layer);
    
    // 拖尾效果
    for (int i = 0; i < 5; i++) {
        uint16_t idx = (pos + count - i) % count;
        uint8_t fade = 255 - i * 50;
        ts_led_plot(layer, idx, ts_led_scale_color(TS_LED_CYAN, fade));
    }
}

/* Animation: Comet - 流星 (单向快速移动带长拖尾) */
static void anim_comet(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    // Draw the entire tail from position, independent of skipped frames or speed.
    unsigned count = layer->size;
    unsigned pos = (time_ms / 30) % count;
    ts_led_rgb_t tail = ts_led_scale_color(TS_LED_CYAN, 200);
    ts_led_plot(layer, pos, TS_LED_WHITE);
    for (unsigned i = 1; i < count; ++i) {
        if (!pos) pos = count;
        ts_led_plot(layer, --pos, tail);
        tail = decay(tail, 180);
    }
}

/* Animation: Spin - 旋转彩虹 (环形专用) */
static void anim_spin(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t count = l->device->config.led_count;
    uint16_t offset = (time_ms / 25) % count;
    
    for (int i = 0; i < count; i++) {
        uint16_t idx = (i + offset) % count;
        // 渐变色：一半亮一半暗
        uint8_t brightness = (i < count / 2) ? 255 : 50;
        ts_led_rgb_t c = ts_led_color_wheel(i * 256 / count);
        ts_led_plot(layer, idx, ts_led_scale_color(c, brightness));
    }
}

/* Animation: Breathe Wave - 呼吸波 (环形波浪式呼吸) */
static void anim_breathe_wave(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t count = l->device->config.led_count;
    float phase_base = (time_ms % 3000) / 3000.0f * 3.14159f * 2;
    
    for (int i = 0; i < count; i++) {
        float phase = phase_base + (float)i / count * 3.14159f * 2;
        uint8_t brightness = (uint8_t)((sinf(phase) + 1.0f) * 127);
        ts_led_rgb_t c = ts_led_color_wheel(i * 256 / count);
        ts_led_plot(layer, i, ts_led_scale_color(c, brightness));
    }
}

/*===========================================================================*/
/*                     Matrix 专属动画 (矩阵屏)                                */
/*===========================================================================*/

/* Animation: Fire - 火焰 (向上燃烧) */
static void anim_fire(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t width = l->device->config.width;
    uint16_t height = l->device->config.height;
    
    uint8_t *heat = l->anim_state;

    // 冷却
    for (int i = 0; i < width * height; i++) {
        heat[i] = (heat[i] > 20) ? heat[i] - (ts_led_random() & 15) - 5 : 0;
    }
    
    // 热量上升
    for (int y = height - 1; y >= 2; y--) {
        for (int x = 0; x < width; x++) {
            int idx = y * width + x;
            heat[idx] = (heat[idx - width] + heat[idx - width * 2] + 
                        heat[idx - width * 2]) / 3;
        }
    }
    
    // 底部点火
    for (int x = 0; x < width; x++) {
        if ((ts_led_random() & 0xFF) < 150) {
            heat[x] = 180 + (ts_led_random() & 75);
        }
    }
    
    // 转换为颜色
    for (int i = 0; i < width * height; i++) {
        uint8_t t = heat[i];
        ts_led_rgb_t c;
        if (t < 85) {
            c = TS_LED_RGB(t * 3, 0, 0);
        } else if (t < 170) {
            c = TS_LED_RGB(255, (t - 85) * 3, 0);
        } else {
            c = TS_LED_RGB(255, 255, (t - 170) * 3);
        }
        ts_led_plot(layer, i, c);
    }
}

/* Animation: Rain - 简单雨滴效果 */
/* 雨滴颜色优先级: user_data (通过 --color 参数) > 默认蓝色 */
static void anim_rain(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t width = l->device->config.width;
    uint16_t height = l->device->config.height;

    rain_drop_t *drops = l->anim_state;
    ts_led_rgb_t color = data ? *(ts_led_rgb_t *)data : TS_LED_RGB(100, 150, 255);
    l->dirty = true;
    for (int i = 0; i < width * height; ++i) l->buffer[i] = decay(l->buffer[i], 160);
    for (int x = 0; x < width; ++x) {
        rain_drop_t *drop = &drops[x];
        if (drop->life) {
            --drop->life;
            if (++drop->y >= height) drop->life = 0;
        }
        if (!drop->life && ts_led_random() % 80 == 0) {
            drop->y = 0;
            drop->life = 8 + ts_led_random() % 21;
        }
        if (drop->life) ts_led_plot(l, drop->y * width + x, color);
    }
}

static void anim_coderain(ts_led_layer_t l, uint32_t time_ms, void *data)
{
    int width = l->device->config.width, height = l->device->config.height;
    rain_drop_t *drops = l->anim_state;
    l->dirty = true;
    for (int i = 0; i < width * height; ++i) l->buffer[i] = decay(l->buffer[i], 120);
    for (int x = 0; x < width; x += 2) {
        rain_drop_t *drop = &drops[x / 2];
        if (drop->life && ++drop->wait >= drop->speed) {
            drop->wait = 0;
            --drop->life;
            if (++drop->y > height + drop->len) drop->life = 0;
        }
        if (!drop->life) {
            if (ts_led_random() % 180 == 0) {
                drop->y = drop->wait = 0;
                drop->len = 2 + ts_led_random() % 4;
                drop->speed = 2 + ts_led_random() % 2;
                drop->life = 10 + ts_led_random() % 25;
            }
            continue;
        }
        int head_y = drop->y;
        // 计算下落衰减系数（越往下越暗）
        float fall_fade = 1.0f - ((float)head_y / (float)height) * 0.6f;
        
        // 头部
        if (head_y >= 0 && head_y < height) {
            int idx = head_y * width + x;
            uint8_t head_g = (uint8_t)(100 * fall_fade);
            uint8_t head_r = (uint8_t)(25 * fall_fade);
            uint8_t head_b = (uint8_t)(35 * fall_fade);
            ts_led_plot(l, idx, TS_LED_RGB(head_r, head_g, head_b));
        }
        
        // 短尾巴
        for (int i = 1; i <= drop->len; i++) {
            int y = head_y - i;
            if (y >= 0 && y < height) {
                int idx = y * width + x;
                float ratio = 1.0f - ((float)i / drop->len);
                float tail_fade = 1.0f - ((float)y / (float)height) * 0.6f;
                uint8_t g = (uint8_t)((15 + ratio * 45) * tail_fade);
                uint8_t r = (uint8_t)(ratio * 8 * tail_fade);
                uint8_t b = (uint8_t)(ratio * 10 * tail_fade);
                ts_led_plot(l, idx, TS_LED_RGB(r, g, b));
            }
        }
    }
}

/* Animation: Plasma - 等离子 */
static void anim_plasma(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t width = l->device->config.width;
    uint16_t height = l->device->config.height;
    float t = time_ms / 1000.0f;
    float st = sinf(t), ct = cosf(t);
    plasma_pair_t *plasma = l->anim_state;

    // Factor sin(angle + t) into two coefficients that stay constant across frames.
    if (!plasma[0][1]) {
        for (int y = 0; y < 32; ++y) {
            for (int x = 0; x <= y; ++x) {
                float a = x * .25f, b = y * .25f, r = sqrtf(a * a + b * b);
                int16_t *p = plasma[y * (y + 1) / 2 + x];
                p[0] = (sinf(a) + sinf(b) + sinf(a + b) + sinf(r)) * 4096;
                p[1] = (cosf(a) + cosf(b) + cosf(a + b) + cosf(r)) * 4096;
            }
        }
    }
    for (int y = 0; y < height; ++y) {
        for (int x = 0; x < width; ++x) {
            int hi = x > y ? x : y, lo = x > y ? y : x;
            float v;
            if (hi < 32) {
                const int16_t *p = plasma[hi * (hi + 1) / 2 + lo];
                v = (p[0] * ct + p[1] * st) / 4096;
            } else {
                v = sinf(x * .25f + t) + sinf(y * .25f + t) + sinf((x + y) * .25f + t)
                    + sinf(sqrtf(x * x + y * y) * .25f + t);
            }
            ts_led_plot(layer, y * width + x, ts_led_color_wheel((int)((v + 4) * 32)));
        }
    }
}

/* Animation: Ripple - 水波纹 */
static void anim_ripple(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t width = l->device->config.width;
    uint16_t height = l->device->config.height;
    float cx = width / 2.0f;
    float cy = height / 2.0f;
    float radius = (time_ms % 2000) / 50.0f;
    
    ts_led_layer_clear(layer);
    
    for (int y = 0; y < height; y++) {
        for (int x = 0; x < width; x++) {
            float dist = sqrtf((x - cx) * (x - cx) + (y - cy) * (y - cy));
            float diff = fabsf(dist - radius);
            if (diff < 3) {
                uint8_t brightness = 255 - (uint8_t)(diff * 85);
                ts_led_plot(layer, y * width + x,
                    ts_led_scale_color(TS_LED_BLUE, brightness));
            }
        }
    }
}

/* Animation: Sparkle */
static void anim_sparkle(ts_led_layer_t layer, uint32_t time_ms, void *data)
{
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    uint16_t count = l->device->config.led_count;
    
    l->dirty = true;
    for (int i = 0; i < count; i++) {
        l->buffer[i] = decay(l->buffer[i], 200);
    }
    
    // 根据LED数量调整闪烁频率
    int sparkle_chance = (count > 100) ? 0x03 : 0x0F;
    if ((ts_led_random() & sparkle_chance) == 0) {
        int pos = ts_led_random() % count;
        ts_led_plot(layer, pos, TS_LED_WHITE);
    }
}

/*===========================================================================*/
/*                          动画注册表                                        */
/*===========================================================================*/

/* 设备类型标志 */
#define ANIM_ALL      0x07
#define ANIM_TOUCH    0x01
#define ANIM_BOARD    0x02
#define ANIM_MATRIX   0x04

typedef struct {
    ts_led_animation_def_t def;
    uint8_t device_types;
} ts_led_animation_entry_t;

// Only stateful simulations advance in discrete steps. Motion uses elapsed time.
static const ts_led_animation_entry_t s_animation_registry[] = {
    // 通用动画
    {{"rainbow", anim_rainbow, 0, NULL, 0}, ANIM_ALL},
    {{"breathing", anim_breathing, 0, NULL, 0}, ANIM_ALL},
    {{"solid", anim_solid, 0, NULL, 0}, ANIM_ALL},
    {{"sparkle", anim_sparkle, 30, NULL, 0}, ANIM_ALL},
    
    // Touch 专属 (点光源)
    {{"pulse", anim_pulse, 0, NULL, 0}, ANIM_TOUCH},
    {{"color_cycle", anim_color_cycle, 0, NULL, 0}, ANIM_TOUCH},
    {{"heartbeat", anim_heartbeat, 0, NULL, 0}, ANIM_TOUCH},
    
    // Board 专属 (环形)
    {{"chase", anim_chase, 0, NULL, 0}, ANIM_BOARD},
    {{"comet", anim_comet, 30, NULL, 0}, ANIM_BOARD},
    {{"spin", anim_spin, 0, NULL, 0}, ANIM_BOARD},
    {{"breathe_wave", anim_breathe_wave, 0, NULL, 0}, ANIM_BOARD},
    
    // Matrix 专属 (矩阵)
    {{"fire", anim_fire, 30, NULL, 0}, ANIM_MATRIX},
    {{"rain", anim_rain, 50, NULL, 0}, ANIM_MATRIX},
    {{"coderain", anim_coderain, 50, NULL, 0}, ANIM_MATRIX},
    {{"plasma", anim_plasma, 0, NULL, 0}, ANIM_MATRIX},
    {{"ripple", anim_ripple, 0, NULL, 0}, ANIM_MATRIX},
    
    {{0}, 0}
};

/*===========================================================================*/
/*                          公开 API                                          */
/*===========================================================================*/

const ts_led_animation_def_t *ts_led_animation_get_builtin(const char *name)
{
    for (int i = 0; s_animation_registry[i].def.name; i++) {
        if (strcmp(s_animation_registry[i].def.name, name) == 0) {
            return &s_animation_registry[i].def;
        }
    }
    return NULL;
}

size_t ts_led_animation_list_builtin(const char **names, size_t max_names)
{
    size_t count = 0;
    for (int i = 0; s_animation_registry[i].def.name && count < max_names; i++) {
        if (names) names[count] = s_animation_registry[i].def.name;
        count++;
    }
    return count;
}

/**
 * @brief 获取指定设备类型的动画列表
 */
size_t ts_led_animation_list_for_device(ts_led_layout_t layout, const char **names, size_t max_names)
{
    uint8_t type_flag;
    switch (layout) {
        case TS_LED_LAYOUT_STRIP:
            type_flag = ANIM_TOUCH;  // 单颗LED视为点光源
            break;
        case TS_LED_LAYOUT_RING:
            type_flag = ANIM_BOARD;
            break;
        case TS_LED_LAYOUT_MATRIX:
            type_flag = ANIM_MATRIX;
            break;
        default:
            type_flag = ANIM_ALL;
    }
    
    size_t count = 0;
    for (int i = 0; s_animation_registry[i].def.name && count < max_names; i++) {
        if (s_animation_registry[i].device_types & type_flag) {
            if (names) names[count] = s_animation_registry[i].def.name;
            count++;
        }
    }
    return count;
}

// Accumulate elapsed animation time. Changes of speed never rescale the past.
static inline void ts_led_advance_clock(ts_led_layer_t l, uint32_t now)
{
    uint32_t dt = now - l->anim_last_time;
    l->anim_last_time = now;
    if (l->anim_speed == 50) {
        l->anim_time += dt;
    } else {
        unsigned fraction = dt % 50 * l->anim_speed + l->anim_fraction;
        l->anim_time += dt / 50 * l->anim_speed + fraction / 50;
        l->anim_fraction = fraction % 50;
    }
}

// A position is sampled once. Simulations must advance their state at up to
// twice normal speed, but a late frame must not trigger unbounded catch-up.
void ts_led_animation_tick(ts_led_layer_t l, uint32_t now)
{
    uint32_t previous = l->anim_time;
    ts_led_advance_clock(l, now);
    if (l->anim_interval) {
        unsigned steps = l->anim_time / l->anim_interval - previous / l->anim_interval;
        if (!steps && !l->anim_first) return;
        if (steps > 1 && l->anim_speed > 50 &&
            (l->anim_fn == anim_fire || l->anim_fn == anim_rain ||
             l->anim_fn == anim_coderain || l->anim_fn == anim_sparkle))
            l->anim_fn(l, l->anim_time - l->anim_interval, l->anim_data);
    }
    l->anim_first = false;
    l->anim_fn(l, l->anim_time, l->anim_data);
}

esp_err_t ts_led_animation_start(ts_led_layer_t layer, const ts_led_animation_def_t *animation)
{
    if (!layer || !animation) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    
    const ts_led_config_t *cfg = &l->device->config;
    ts_led_animation_fn_t fn = animation->func;
    const ts_led_animation_entry_t *entry = s_animation_registry;
    while (entry->def.name && entry->def.func != fn) ++entry;
    if (entry->device_types == ANIM_MATRIX &&
        (cfg->layout != TS_LED_LAYOUT_MATRIX || !cfg->width || !cfg->height ||
         (size_t)cfg->width * cfg->height > l->size)) return ESP_ERR_INVALID_ARG;

    ts_led_lock(l->device);
    bool same = entry->def.name && l->anim_fn == fn;
    if (!same) {
        size_t bytes = 0;
        if (fn == anim_fire) bytes = l->size;
        if (fn == anim_rain) bytes = cfg->width * sizeof(rain_drop_t);
        if (fn == anim_coderain) bytes = ((cfg->width + 1) / 2) * sizeof(rain_drop_t);
        if (fn == anim_plasma) bytes = 32 * 33 / 2 * sizeof(plasma_pair_t);
        void *scratch = bytes ? TS_CALLOC_PSRAM(1, bytes) : NULL;
        if (bytes && !scratch) {
            ts_led_unlock(l->device);
            return ESP_ERR_NO_MEM;
        }
        free(l->anim_state);
        l->anim_state = scratch;
        if (fn == anim_rain || fn == anim_coderain) ts_led_layer_clear(l);
        ts_led_apply_gain(l->buffer, l->size, l->anim_gain);
        l->anim_gain = TS_LED_UNITY;
    }
    ++l->source_id;
    ts_led_image_release_animation(l);
    l->smooth = fn == anim_rainbow || fn == anim_breathing || fn == anim_plasma;
    l->anim_fn = fn;
    l->anim_data = animation->user_data;
    if (animation->user_data && (animation->func == anim_breathing ||
        animation->func == anim_solid || animation->func == anim_rain)) {
        l->anim_color = *(const ts_led_rgb_t *)animation->user_data;
        l->anim_data = &l->anim_color;
    }
    uint32_t now = xTaskGetTickCount() * portTICK_PERIOD_MS;
    if (same) {
        ts_led_advance_clock(l, now);
    } else {
        l->anim_first = true;
        l->anim_last_time = now;
        l->anim_time = 0;
        l->anim_fraction = 0;
    }
    l->anim_speed = animation->speed ? animation->speed : 50;
    if (l->anim_speed > 100) l->anim_speed = 100;
    l->anim_interval = animation->frame_interval_ms;
    // Keep the slow end of stepped animations near the original 5 Hz.
    // At speed 50 their native frame interval applies without conversion.
    if (entry->def.frame_interval_ms && l->anim_speed < 50) {
        unsigned minimum = (entry->def.frame_interval_ms * 50 + 100) / 200;
        l->anim_speed = minimum + (l->anim_speed - 1) * (50 - minimum) / 49;
    }
    if (fn == anim_breathing || fn == anim_solid) {
        anim_solid(l, 0, l->anim_data);
        if (fn == anim_solid) l->anim_interval = UINT32_MAX;
    }
    ts_led_unlock(l->device);
    
    return ESP_OK;
}

esp_err_t ts_led_animation_stop(ts_led_layer_t layer)
{
    if (!layer) return ESP_ERR_INVALID_ARG;
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    ts_led_lock(l->device);
    ++l->source_id;
    ts_led_apply_gain(l->buffer, l->size, l->anim_gain);
    l->anim_gain = TS_LED_UNITY;
    ts_led_image_release_animation(layer);
    free(l->anim_state);
    l->anim_state = NULL;
    l->anim_fn = NULL;
    l->anim_data = NULL;
    ts_led_unlock(l->device);
    return ESP_OK;
}

bool ts_led_animation_is_running(ts_led_layer_t layer)
{
    if (!layer) return false;
    ts_led_layer_impl_t *l = (ts_led_layer_impl_t *)layer;
    ts_led_lock(l->device);
    bool running = l->anim_fn != NULL;
    ts_led_unlock(l->device);
    return running;
}

ts_led_animation_state_t ts_led_animation_get_state(ts_led_layer_t layer)
{
    if (!layer) return TS_LED_ANIMATION_STOPPED;
    return ts_led_animation_is_running(layer) ? TS_LED_ANIMATION_PLAYING : TS_LED_ANIMATION_STOPPED;
}
