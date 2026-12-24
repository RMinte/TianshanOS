/**
 * @file ts_led_color_correction.c
 * @brief LED Color Correction Implementation
 * 
 * 色彩校正系统实现，包含：
 * - Gamma 查找表（预计算提高性能）
 * - RGB ↔ HSL 转换
 * - 系统 NVS 持久化；SD 卡仅用于一次迁移及显式导入／导出
 */

#include "ts_file_usage.h"
#include "ts_led_color_correction.h"
#include "ts_log.h"
#include "ts_storage.h"
#include <errno.h>
#include "nvs.h"
#include "cJSON.h"
#include "esp_heap_caps.h"
#include "esp_attr.h"
#include <pthread.h>
#include <string.h>
#include <stdlib.h>
#include <math.h>
#include <sys/stat.h>

#define TAG "led_cc"

/*===========================================================================*/
/*                          Global State                                      */
/*===========================================================================*/

static ts_led_cc_config_t g_config = {0};
static bool g_initialized = false;
static ts_led_cc_change_callback_t g_change_callback = NULL;

/* One Q8.8 transfer curve per channel. Hold the lock only for curve updates
 * and frame preparation, never across storage or a physical transfer. */
static uint16_t g_curve[3][256] EXT_RAM_BSS_ATTR;
static bool g_live_enabled;
static unsigned g_live_saturation;
static pthread_mutex_t g_curve_lock = PTHREAD_MUTEX_INITIALIZER;

/*===========================================================================*/
/*                          Internal Helpers                                  */
/*===========================================================================*/

/**
 * @brief Clamp float to [0.0, 1.0]
 */
static inline float clamp_float(float value)
{
    if (value < 0.0f) return 0.0f;
    if (value > 1.0f) return 1.0f;
    return value;
}

/**
 * @brief Validate configuration parameters
 */
static bool validate_config(const ts_led_cc_config_t *config)
{
    if (!config) return false;
    
    /* White point */
    if (config->white_point.red_scale < TS_LED_CC_SCALE_MIN ||
        config->white_point.red_scale > TS_LED_CC_SCALE_MAX ||
        config->white_point.green_scale < TS_LED_CC_SCALE_MIN ||
        config->white_point.green_scale > TS_LED_CC_SCALE_MAX ||
        config->white_point.blue_scale < TS_LED_CC_SCALE_MIN ||
        config->white_point.blue_scale > TS_LED_CC_SCALE_MAX) {
        return false;
    }
    
    /* Gamma */
    if (config->gamma.gamma < TS_LED_CC_GAMMA_MIN ||
        config->gamma.gamma > TS_LED_CC_GAMMA_MAX) {
        return false;
    }
    
    /* Brightness */
    if (config->brightness.factor < TS_LED_CC_SCALE_MIN ||
        config->brightness.factor > TS_LED_CC_SCALE_MAX) {
        return false;
    }
    
    /* Saturation */
    if (config->saturation.factor < TS_LED_CC_SCALE_MIN ||
        config->saturation.factor > TS_LED_CC_SCALE_MAX) {
        return false;
    }
    
    return true;
}

static void publish_config(const ts_led_cc_config_t *config, bool saved)
{
    const ts_led_cc_white_point_t *wp = &config->white_point;
    float scales[] = {wp->red_scale, wp->green_scale, wp->blue_scale};
    float gain = config->brightness.enabled ? config->brightness.factor : 1;
    float gamma = config->gamma.enabled ? config->gamma.gamma : 1;
    pthread_mutex_lock(&g_curve_lock);
    // A later partial save must merge with the saved configuration, never a preview.
    if (saved) g_config = *config;
    g_live_enabled = config->enabled;
    g_live_saturation = config->enabled && config->saturation.enabled
        ? (unsigned)(config->saturation.factor * 256 + .5f) : 256;
    if (config->enabled) {
        for (unsigned ch = 0; ch < 3; ++ch) {
            float scale = wp->enabled ? scales[ch] : 1;
            if (ch && (!wp->enabled || scale == scales[0])) {
                memcpy(g_curve[ch], g_curve[0], sizeof(g_curve[0]));
                continue;
            }
            for (unsigned i = 0; i < 256; ++i) {
                float v = clamp_float(i * scale / 255.0f);
                if (gamma != 1) v = powf(v, gamma);
                g_curve[ch][i] = (uint16_t)(clamp_float(v * gain) * 65280 + .5f);
            }
        }
    }
    pthread_mutex_unlock(&g_curve_lock);
    if (g_change_callback) g_change_callback();
}

/*===========================================================================*/
/*                      RGB ↔ HSL Conversion                                  */
/*===========================================================================*/

void ts_led_cc_rgb_to_hsl(const ts_led_rgb_t *rgb, ts_led_cc_hsl_t *hsl)
{
    float r = rgb->r / 255.0f;
    float g = rgb->g / 255.0f;
    float b = rgb->b / 255.0f;
    
    float max_val = fmaxf(r, fmaxf(g, b));
    float min_val = fminf(r, fminf(g, b));
    float delta = max_val - min_val;
    
    /* Lightness */
    hsl->l = (max_val + min_val) / 2.0f;
    
    if (delta < 0.0001f) {
        /* Achromatic */
        hsl->h = 0.0f;
        hsl->s = 0.0f;
    } else {
        /* Saturation */
        if (hsl->l < 0.5f) {
            hsl->s = delta / (max_val + min_val);
        } else {
            hsl->s = delta / (2.0f - max_val - min_val);
        }
        
        /* Hue */
        if (max_val == r) {
            hsl->h = ((g - b) / delta) * 60.0f;
            if (g < b) hsl->h += 360.0f;
        } else if (max_val == g) {
            hsl->h = ((b - r) / delta + 2.0f) * 60.0f;
        } else {
            hsl->h = ((r - g) / delta + 4.0f) * 60.0f;
        }
    }
}

static float hue_to_rgb(float p, float q, float t)
{
    if (t < 0.0f) t += 1.0f;
    if (t > 1.0f) t -= 1.0f;
    if (t < 1.0f/6.0f) return p + (q - p) * 6.0f * t;
    if (t < 1.0f/2.0f) return q;
    if (t < 2.0f/3.0f) return p + (q - p) * (2.0f/3.0f - t) * 6.0f;
    return p;
}

void ts_led_cc_hsl_to_rgb(const ts_led_cc_hsl_t *hsl, ts_led_rgb_t *rgb)
{
    float h = hsl->h / 360.0f;
    float s = clamp_float(hsl->s);
    float l = clamp_float(hsl->l);
    
    if (s < 0.0001f) {
        /* Achromatic */
        rgb->r = rgb->g = rgb->b = (uint8_t)(l * 255.0f + 0.5f);
    } else {
        float q = (l < 0.5f) ? (l * (1.0f + s)) : (l + s - l * s);
        float p = 2.0f * l - q;
        
        float r = hue_to_rgb(p, q, h + 1.0f/3.0f);
        float g = hue_to_rgb(p, q, h);
        float b = hue_to_rgb(p, q, h - 1.0f/3.0f);
        
        rgb->r = (uint8_t)(r * 255.0f + 0.5f);
        rgb->g = (uint8_t)(g * 255.0f + 0.5f);
        rgb->b = (uint8_t)(b * 255.0f + 0.5f);
    }
}

/*===========================================================================*/
/*                      Core Functions                                        */
/*===========================================================================*/

esp_err_t ts_led_cc_get_default_config(ts_led_cc_config_t *config)
{
    if (!config) return ESP_ERR_INVALID_ARG;
    
    memset(config, 0, sizeof(ts_led_cc_config_t));
    
    config->enabled = false;
    
    /* White point - neutral by default */
    config->white_point.enabled = false;
    config->white_point.red_scale = 1.0f;
    config->white_point.green_scale = 1.0f;
    config->white_point.blue_scale = 1.0f;
    
    /* Gamma - sRGB standard */
    config->gamma.enabled = false;
    config->gamma.gamma = TS_LED_CC_GAMMA_DEFAULT;
    
    /* Brightness - no change */
    config->brightness.enabled = false;
    config->brightness.factor = 1.0f;
    
    /* Saturation - no change */
    config->saturation.enabled = false;
    config->saturation.factor = 1.0f;
    
    return ESP_OK;
}

static esp_err_t store_config(const ts_led_cc_config_t *config);
static esp_err_t decode_config(const cJSON *json, ts_led_cc_config_t *out);
static esp_err_t read_config_file(const char *path, ts_led_cc_config_t *out);

esp_err_t ts_led_cc_init(void)
{
    if (g_initialized) {
        TS_LOGW(TAG, "Already initialized");
        return ESP_OK;
    }
    
    /* Start with defaults */
    ts_led_cc_get_default_config(&g_config);
    
    nvs_handle_t handle;
    uint8_t storage_version = 0;
    esp_err_t ret = nvs_open(TS_LED_CC_NVS_NAMESPACE, NVS_READONLY, &handle);
    if (ret == ESP_OK) {
        ret = nvs_get_u8(handle, "storage_v", &storage_version);
        nvs_close(handle);
    }
    if (ret != ESP_OK && ret != ESP_ERR_NVS_NOT_FOUND) return ret;
    if (storage_version == 1) {
        ret = ts_led_cc_load_from_nvs();
    } else {
        /* Preserve the previous SD priority once, after generic NVS migration.
         * Subsequent startup and reset never read an old card file again. */
        const char *legacy = NULL;
        struct stat st;
        if (ts_storage_sd_mounted()) {
            if (stat(TS_LED_CC_SDCARD_JSON_PATH, &st) == 0) legacy = TS_LED_CC_SDCARD_JSON_PATH;
            else if (errno != ENOENT) return ESP_FAIL;
        }
        if (legacy) {
            ret = read_config_file(legacy, &g_config);
        } else {
            ret = ts_led_cc_load_from_nvs();
            if (ret == ESP_ERR_NVS_NOT_FOUND) ret = ESP_OK; /* First installation uses defaults. */
        }
        if (ret == ESP_OK) ret = store_config(&g_config);
    }
    if (ret != ESP_OK) return ret;
    TS_LOGI(TAG, "Loaded color correction from system NVS");

    publish_config(&g_config, true);
    g_initialized = true;
    TS_LOGI(TAG, "Color correction initialized (enabled=%s)", 
            g_config.enabled ? "true" : "false");
    
    return ESP_OK;
}

esp_err_t ts_led_cc_deinit(void)
{
    if (!g_initialized) {
        return ESP_OK;
    }
    
    g_initialized = false;
    g_change_callback = NULL;
    
    TS_LOGI(TAG, "Color correction deinitialized");
    return ESP_OK;
}

bool ts_led_cc_is_initialized(void)
{
    return g_initialized;
}

/*===========================================================================*/
/*                      Configuration Functions                               */
/*===========================================================================*/

esp_err_t ts_led_cc_get_config(ts_led_cc_config_t *config)
{
    if (!g_initialized) {
        return ESP_ERR_INVALID_STATE;
    }
    if (!config) {
        return ESP_ERR_INVALID_ARG;
    }
    
    pthread_mutex_lock(&g_curve_lock);
    *config = g_config;
    pthread_mutex_unlock(&g_curve_lock);
    return ESP_OK;
}

esp_err_t ts_led_cc_preview(const ts_led_cc_config_t *config)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    if (!validate_config(config)) return ESP_ERR_INVALID_ARG;
    publish_config(config, false);
    return ESP_OK;
}

esp_err_t ts_led_cc_set_config(const ts_led_cc_config_t *config)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    if (!validate_config(config)) return ESP_ERR_INVALID_ARG;
    esp_err_t ret = store_config(config);
    if (ret == ESP_OK) publish_config(config, true);
    return ret;
}

esp_err_t ts_led_cc_reset_config(void)
{
    ts_led_cc_config_t config;
    ts_led_cc_get_default_config(&config);
    return ts_led_cc_set_config(&config);
}

/*===========================================================================*/
/*                      Individual Parameter Setters                          */
/*===========================================================================*/

esp_err_t ts_led_cc_set_enabled(bool enabled)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    ts_led_cc_config_t candidate;
    ts_led_cc_get_config(&candidate);
    candidate.enabled = enabled;
    esp_err_t ret = ts_led_cc_set_config(&candidate);
    if (ret != ESP_OK) return ret;
    
    TS_LOGI(TAG, "Color correction %s", enabled ? "enabled" : "disabled");
    return ESP_OK;
}

bool ts_led_cc_is_enabled(void)
{
    ts_led_cc_config_t config;
    return ts_led_cc_get_config(&config) == ESP_OK && config.enabled;
}

esp_err_t ts_led_cc_set_white_point(bool enabled, float red, float green, float blue)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    if (red < TS_LED_CC_SCALE_MIN || red > TS_LED_CC_SCALE_MAX ||
        green < TS_LED_CC_SCALE_MIN || green > TS_LED_CC_SCALE_MAX ||
        blue < TS_LED_CC_SCALE_MIN || blue > TS_LED_CC_SCALE_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_cc_config_t candidate;
    ts_led_cc_get_config(&candidate);
    candidate.white_point.enabled = enabled;
    candidate.white_point.red_scale = red;
    candidate.white_point.green_scale = green;
    candidate.white_point.blue_scale = blue;
    
    esp_err_t ret = ts_led_cc_set_config(&candidate);
    if (ret != ESP_OK) return ret;
    
    TS_LOGI(TAG, "White point: %s (R:%.2f G:%.2f B:%.2f)",
            enabled ? "enabled" : "disabled", red, green, blue);
    return ESP_OK;
}

esp_err_t ts_led_cc_set_gamma(bool enabled, float gamma)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    if (gamma < TS_LED_CC_GAMMA_MIN || gamma > TS_LED_CC_GAMMA_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_cc_config_t candidate;
    ts_led_cc_get_config(&candidate);
    candidate.gamma.enabled = enabled;
    candidate.gamma.gamma = gamma;
    
    
    esp_err_t ret = ts_led_cc_set_config(&candidate);
    if (ret != ESP_OK) return ret;
    
    TS_LOGI(TAG, "Gamma: %s (%.2f)", enabled ? "enabled" : "disabled", gamma);
    return ESP_OK;
}

esp_err_t ts_led_cc_set_brightness(bool enabled, float factor)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    if (factor < TS_LED_CC_SCALE_MIN || factor > TS_LED_CC_SCALE_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_cc_config_t candidate;
    ts_led_cc_get_config(&candidate);
    candidate.brightness.enabled = enabled;
    candidate.brightness.factor = factor;
    
    esp_err_t ret = ts_led_cc_set_config(&candidate);
    if (ret != ESP_OK) return ret;
    
    TS_LOGI(TAG, "Brightness: %s (%.2f)", enabled ? "enabled" : "disabled", factor);
    return ESP_OK;
}

esp_err_t ts_led_cc_set_saturation(bool enabled, float factor)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    if (factor < TS_LED_CC_SCALE_MIN || factor > TS_LED_CC_SCALE_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_cc_config_t candidate;
    ts_led_cc_get_config(&candidate);
    candidate.saturation.enabled = enabled;
    candidate.saturation.factor = factor;
    
    esp_err_t ret = ts_led_cc_set_config(&candidate);
    if (ret != ESP_OK) return ret;
    
    TS_LOGI(TAG, "Saturation: %s (%.2f)", enabled ? "enabled" : "disabled", factor);
    return ESP_OK;
}

/*===========================================================================*/
/*                      Color Correction Application                          */
/*===========================================================================*/

// HSL saturation scales each channel's distance from lightness. Clamp the
// shared scale to the available gamut before quantizing, including at low light.
static inline void adjust_saturation(unsigned *r, unsigned *g, unsigned *b, unsigned factor)
{
    unsigned lo = *r < *g ? *r : *g, hi = *r > *g ? *r : *g;
    if (*b < lo) lo = *b;
    if (*b > hi) hi = *b;
    if (lo == hi) return;
    int mid = lo + hi; // twice the lightness
    unsigned range = mid < 65280 ? mid : 130560 - mid;
    if (factor * (hi - lo) > range * 256) factor = range * 256 / (hi - lo);
    int offset = mid * (256 - (int)factor) + 256;
    *r = (2 * (int)*r * (int)factor + offset) >> 9;
    *g = (2 * (int)*g * (int)factor + offset) >> 9;
    *b = (2 * (int)*b * (int)factor + offset) >> 9;
}

static inline unsigned scaled_code(unsigned channel, unsigned value, unsigned gain, bool cc)
{
    if (gain == 32768) return cc ? g_curve[channel][value] : value << 8;
    unsigned q = (value * gain + 64) >> 7;
    if (!cc) return q;
    unsigned i = q >> 8, fraction = q & 255;
    if (!fraction) return g_curve[channel][i];
    return (g_curve[channel][i] * (256 - fraction) + g_curve[channel][i + 1] * fraction + 128) >> 8;
}

uint32_t ts_led_cc_render(const ts_led_rgb_t *src, ts_led_rgb_t *out, size_t count,
                           unsigned brightness, unsigned input_gain, bool dither, const ts_led_rgb_t *overlay)
{
    // Centered 4x4 Bayer thresholds. All channels use the same phase to keep grays neutral.
    static const uint8_t bayer[16] = {0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5};
    // Preserve the 49/255 default white level without clipping individual channels.
    // Mapping the lowest 50 steps linearly avoids a dead first step and hue shifts.
    unsigned gain = brightness <= 50 ? (brightness * 49 * 65536 + 6375) / (50 * 255)
                                      : ((brightness - 1) * 65536 + 127) / 255;
    // Four rows are a full Bayer period. Reuse the converted rows for
    // uniform fades and repeated patterns, including their exact PWM sum.
    enum { period = 4 * 32, panel = 32 * 32 };
    bool repeat = count == panel && !overlay &&
                  memcmp(src, src + period, (panel - period) * sizeof(*src)) == 0;
    size_t samples = repeat ? period : count;
    uint32_t sum = 0;
    pthread_mutex_lock(&g_curve_lock);
    bool cc = g_initialized && g_live_enabled;
    unsigned saturation = cc ? g_live_saturation : 256;
    for (unsigned i = 0; i < samples; ++i) {
        ts_led_rgb_t c = src[i];
        unsigned r = scaled_code(0, c.r, input_gain, cc);
        unsigned g = scaled_code(1, c.g, input_gain, cc);
        unsigned b = scaled_code(2, c.b, input_gain, cc);
        if (saturation != 256) adjust_saturation(&r, &g, &b, saturation);
        unsigned bias = 1u << 23;
        if (dither && !(overlay && (overlay[i].r || overlay[i].g || overlay[i].b))) {
            unsigned pos = ((i >> 3) & 12) | (i & 3); // 32-pixel rows
            bias = (2 * bayer[pos] + 1) << 19;
        }
        c.r = (r * gain + bias) >> 24;
        c.g = (g * gain + bias) >> 24;
        c.b = (b * gain + bias) >> 24;
        out[i] = c;
        sum += c.r + c.g + c.b;
    }
    pthread_mutex_unlock(&g_curve_lock);
    if (repeat) {
        for (unsigned i = period; i < panel; i += period)
            memcpy(out + i, out, period * sizeof(*out));
        sum *= panel / period;
    }
    return sum;
}

esp_err_t ts_led_cc_apply_pixel(const ts_led_rgb_t *input, ts_led_rgb_t *output)
{
    return ts_led_cc_apply_array(input, output, 1);
}

esp_err_t ts_led_cc_apply_array(const ts_led_rgb_t *input, ts_led_rgb_t *output, size_t count)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    if (!input || !output || !count) return ESP_ERR_INVALID_ARG;
    ts_led_cc_render(input, output, count, 256, 32768, false, NULL);
    return ESP_OK;
}

esp_err_t ts_led_cc_apply_inplace(ts_led_rgb_t *pixels, size_t count)
{
    return ts_led_cc_apply_array(pixels, pixels, count);
}

/*===========================================================================*/
/*                      NVS Persistence                                       */
/*===========================================================================*/

static esp_err_t store_config(const ts_led_cc_config_t *config)
{
    nvs_handle_t handle;
    esp_err_t ret = nvs_open(TS_LED_CC_NVS_NAMESPACE, NVS_READWRITE, &handle);
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    ret = nvs_set_blob(handle, "config", config, sizeof(*config));
    if (ret == ESP_OK) ret = nvs_set_u8(handle, "storage_v", 1);
    if (ret == ESP_OK) {
        ret = nvs_commit(handle);
    }
    
    nvs_close(handle);
    
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to save to NVS: %s", esp_err_to_name(ret));
    } else {
        TS_LOGD(TAG, "Saved to NVS");
    }
    
    return ret;
}
esp_err_t ts_led_cc_save_to_nvs(void)
{
    ts_led_cc_config_t config;
    esp_err_t ret = ts_led_cc_get_config(&config);
    return ret == ESP_OK ? store_config(&config) : ret;
}

esp_err_t ts_led_cc_load_from_nvs(void)
{
    nvs_handle_t handle;
    esp_err_t ret = nvs_open(TS_LED_CC_NVS_NAMESPACE, NVS_READONLY, &handle);
    if (ret != ESP_OK) {
        return ret;
    }
    
    ts_led_cc_config_t config;
    size_t size = sizeof(config);
    ret = nvs_get_blob(handle, "config", &config, &size);
    nvs_close(handle);
    
    if (ret != ESP_OK) {
        return ret;
    }
    
    if (!validate_config(&config)) {
        TS_LOGW(TAG, "Invalid config in NVS, using defaults");
        return ESP_ERR_INVALID_ARG;
    }
    
    if (g_initialized) publish_config(&config, true);
    else g_config = config;
    return ESP_OK;
}

/*===========================================================================*/
/*                      SD Card Persistence                                   */
/*===========================================================================*/

esp_err_t ts_led_cc_save_to_sdcard(const char *path)
{
    if (!g_initialized) return ESP_ERR_INVALID_STATE;
    
    const char *file_path = path ? path : TS_LED_CC_SDCARD_JSON_PATH;
    
    cJSON *json = ts_led_cc_config_to_json();
    if (!json) {
        return ESP_ERR_NO_MEM;
    }
    
    char *json_str = cJSON_Print(json);
    cJSON_Delete(json);
    
    if (!json_str) {
        return ESP_ERR_NO_MEM;
    }
    
    esp_err_t ret = ts_storage_write_file(file_path, json_str, strlen(json_str));
    free(json_str);
    if (ret != ESP_OK) return ret;

    TS_LOGI(TAG, "Saved to SD card: %s", file_path);
    return ESP_OK;
}

static esp_err_t read_config_file(const char *path, ts_led_cc_config_t *out)
{
    const char *file_path = path;
    
    TS_FILE_GUARD(sd_in_use);
    if (!ts_file_use_begin(path ? path : TS_LED_CC_SDCARD_JSON_PATH, &sd_in_use)) return ESP_ERR_INVALID_STATE;
    /* Auto-detect if no path specified */
    if (!file_path) {
        struct stat st;
        if (stat(TS_LED_CC_SDCARD_JSON_PATH, &st) == 0) {
            file_path = TS_LED_CC_SDCARD_JSON_PATH;
        } else {
            return ESP_ERR_NOT_FOUND;
        }
    }
    
    char *content = NULL;
    size_t content_len = 0;
    
    {
        /* Load plain JSON */
        struct stat st;
        if (stat(file_path, &st) != 0) {
            return ESP_ERR_NOT_FOUND;
        }
        
        if (st.st_size > 4096) {
            TS_LOGE(TAG, "File too large: %ld", st.st_size);
            return ESP_ERR_INVALID_SIZE;
        }
        
        content = heap_caps_malloc(st.st_size + 1, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
        if (!content) {
            content = malloc(st.st_size + 1);
        }
        if (!content) {
            return ESP_ERR_NO_MEM;
        }
        
        FILE *f = fopen(file_path, "r");
        if (!f) {
            free(content);
            return ESP_FAIL;
        }
        
        content_len = fread(content, 1, st.st_size, f);
        fclose(f);
        content[content_len] = '\0';
    }
    
    /* Parse JSON */
    cJSON *json = cJSON_Parse(content);
    free(content);
    
    if (!json) {
        TS_LOGE(TAG, "Failed to parse JSON from: %s", file_path);
        return ESP_FAIL;
    }
    
    esp_err_t ret = decode_config(json, out);
    cJSON_Delete(json);
    
    return ret;
}

esp_err_t ts_led_cc_load_from_sdcard(const char *path)
{
    ts_led_cc_config_t config;
    esp_err_t ret = read_config_file(path, &config);
    return ret == ESP_OK ? ts_led_cc_set_config(&config) : ret;
}

/*===========================================================================*/
/*                      JSON Conversion                                       */
/*===========================================================================*/

cJSON *ts_led_cc_config_to_json(void)
{
    ts_led_cc_config_t config;
    if (ts_led_cc_get_config(&config) != ESP_OK) return NULL;
    cJSON *root = cJSON_CreateObject();
    if (!root) return NULL;
    
    /* Metadata */
    cJSON_AddStringToObject(root, "type", "led_color_correction");
    cJSON_AddStringToObject(root, "version", "1.0");
    
    /* Global enable */
    cJSON_AddBoolToObject(root, "enabled", config.enabled);
    
    /* White point */
    cJSON *wp = cJSON_CreateObject();
    if (wp) {
        cJSON_AddBoolToObject(wp, "enabled", config.white_point.enabled);
        cJSON_AddNumberToObject(wp, "red_scale", config.white_point.red_scale);
        cJSON_AddNumberToObject(wp, "green_scale", config.white_point.green_scale);
        cJSON_AddNumberToObject(wp, "blue_scale", config.white_point.blue_scale);
        cJSON_AddItemToObject(root, "white_point", wp);
    }
    
    /* Gamma */
    cJSON *gamma = cJSON_CreateObject();
    if (gamma) {
        cJSON_AddBoolToObject(gamma, "enabled", config.gamma.enabled);
        cJSON_AddNumberToObject(gamma, "gamma", config.gamma.gamma);
        cJSON_AddItemToObject(root, "gamma", gamma);
    }
    
    /* Brightness */
    cJSON *brightness = cJSON_CreateObject();
    if (brightness) {
        cJSON_AddBoolToObject(brightness, "enabled", config.brightness.enabled);
        cJSON_AddNumberToObject(brightness, "factor", config.brightness.factor);
        cJSON_AddItemToObject(root, "brightness", brightness);
    }
    
    /* Saturation */
    cJSON *saturation = cJSON_CreateObject();
    if (saturation) {
        cJSON_AddBoolToObject(saturation, "enabled", config.saturation.enabled);
        cJSON_AddNumberToObject(saturation, "factor", config.saturation.factor);
        cJSON_AddItemToObject(root, "saturation", saturation);
    }
    
    return root;
}

static esp_err_t decode_config(const cJSON *json, ts_led_cc_config_t *out)
{
    if (!cJSON_IsObject(json)) return ESP_ERR_INVALID_ARG;
    
    ts_led_cc_config_t config;
    if (g_initialized) ts_led_cc_get_config(&config);
    else config = g_config;
    
    /* Validate type */
    const cJSON *type = cJSON_GetObjectItem(json, "type");
    if (type && cJSON_IsString(type)) {
        if (strcmp(type->valuestring, "led_color_correction") != 0) {
            TS_LOGW(TAG, "Invalid config type: %s", type->valuestring);
        }
    }
    
    /* Global enable */
    const cJSON *enabled = cJSON_GetObjectItem(json, "enabled");
    if (cJSON_IsBool(enabled)) {
        config.enabled = cJSON_IsTrue(enabled);
    }
    
    /* White point */
    const cJSON *wp = cJSON_GetObjectItem(json, "white_point");
    if (cJSON_IsObject(wp)) {
        const cJSON *wp_en = cJSON_GetObjectItem(wp, "enabled");
        const cJSON *red = cJSON_GetObjectItem(wp, "red_scale");
        const cJSON *green = cJSON_GetObjectItem(wp, "green_scale");
        const cJSON *blue = cJSON_GetObjectItem(wp, "blue_scale");
        
        if (cJSON_IsBool(wp_en)) config.white_point.enabled = cJSON_IsTrue(wp_en);
        if (cJSON_IsNumber(red)) config.white_point.red_scale = (float)red->valuedouble;
        if (cJSON_IsNumber(green)) config.white_point.green_scale = (float)green->valuedouble;
        if (cJSON_IsNumber(blue)) config.white_point.blue_scale = (float)blue->valuedouble;
    }
    
    /* Gamma */
    const cJSON *gamma = cJSON_GetObjectItem(json, "gamma");
    if (cJSON_IsObject(gamma)) {
        const cJSON *gamma_en = cJSON_GetObjectItem(gamma, "enabled");
        const cJSON *gamma_val = cJSON_GetObjectItem(gamma, "gamma");
        
        if (cJSON_IsBool(gamma_en)) config.gamma.enabled = cJSON_IsTrue(gamma_en);
        if (cJSON_IsNumber(gamma_val)) config.gamma.gamma = (float)gamma_val->valuedouble;
    }
    
    /* Brightness */
    const cJSON *brightness = cJSON_GetObjectItem(json, "brightness");
    if (cJSON_IsObject(brightness)) {
        const cJSON *br_en = cJSON_GetObjectItem(brightness, "enabled");
        const cJSON *br_val = cJSON_GetObjectItem(brightness, "factor");
        
        if (cJSON_IsBool(br_en)) config.brightness.enabled = cJSON_IsTrue(br_en);
        if (cJSON_IsNumber(br_val)) config.brightness.factor = (float)br_val->valuedouble;
    }
    
    /* Saturation */
    const cJSON *saturation = cJSON_GetObjectItem(json, "saturation");
    if (cJSON_IsObject(saturation)) {
        const cJSON *sat_en = cJSON_GetObjectItem(saturation, "enabled");
        const cJSON *sat_val = cJSON_GetObjectItem(saturation, "factor");
        
        if (cJSON_IsBool(sat_en)) config.saturation.enabled = cJSON_IsTrue(sat_en);
        if (cJSON_IsNumber(sat_val)) config.saturation.factor = (float)sat_val->valuedouble;
    }
    
    if (!validate_config(&config)) {
        TS_LOGE(TAG, "Invalid configuration from JSON");
        return ESP_ERR_INVALID_ARG;
    }
    
    *out = config;
    return ESP_OK;
}

esp_err_t ts_led_cc_config_from_json(const cJSON *json)
{
    ts_led_cc_config_t config;
    esp_err_t ret = decode_config(json, &config);
    return ret == ESP_OK ? ts_led_cc_set_config(&config) : ret;
}

char *ts_led_cc_export_json_string(bool pretty)
{
    cJSON *json = ts_led_cc_config_to_json();
    if (!json) return NULL;
    
    char *str = pretty ? cJSON_Print(json) : cJSON_PrintUnformatted(json);
    cJSON_Delete(json);
    
    return str;
}

esp_err_t ts_led_cc_import_json_string(const char *json_str)
{
    if (!json_str) return ESP_ERR_INVALID_ARG;
    
    cJSON *json = cJSON_Parse(json_str);
    if (!json) {
        TS_LOGE(TAG, "Failed to parse JSON string");
        return ESP_FAIL;
    }
    
    esp_err_t ret = ts_led_cc_config_from_json(json);
    cJSON_Delete(json);
    
    
    return ret;
}

/*===========================================================================*/
/*                      Callback Functions                                    */
/*===========================================================================*/

esp_err_t ts_led_cc_register_change_callback(ts_led_cc_change_callback_t callback)
{
    g_change_callback = callback;
    return ESP_OK;
}
