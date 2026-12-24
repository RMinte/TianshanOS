/**
 * @file ts_led_driver.c
 * @brief WS2812 LED Driver using RMT/SPI
 * 
 * 对于小型设备（≤256 LEDs）使用 RMT 后端
 * 对于大型设备（>256 LEDs）使用 SPI 后端以避免 RMT 内存限制
 */

#include "ts_led_private.h"
#include "ts_led_color_correction.h"
#include "ts_log.h"
#include "led_strip.h"
#include "driver/spi_master.h"
#include "esp_heap_caps.h"
#include <string.h>

#define TAG "led_driver"

// WS2812C-2020-V1. One 3.2 MHz SPI symbol is 312.5 ns. The trailing
// 128 zero bytes provide 320 us low even if transactions are back to back.
enum { PT18_PIXELS = 32 * 32, LEAD_BYTES = 32, RESET_BYTES = 128 };

struct pt18_spi {
    spi_device_handle_t handle;
    spi_transaction_t tx;
    bool pending;
    bool valid;
    uint32_t wire[(LEAD_BYTES + PT18_PIXELS * 12 + RESET_BYTES) / 4];
};

static esp_err_t ts_led_driver_wait(ts_led_device_t dev)
{
    struct pt18_spi *s = dev->spi;
    if (!s || !s->pending) return ESP_OK;
    spi_transaction_t *done;
    esp_err_t ret = spi_device_get_trans_result(s->handle, &done, portMAX_DELAY);
    if (ret == ESP_OK) s->pending = false;
    return ret;
}

static inline uint32_t encode_byte(uint8_t value)
{
    // Four MSB-first symbols per halfword, in ESP32-S3 little-endian memory order.
    // Each input bit is 1000 (zero) or 1100 (one).
    static const uint16_t nibble[] = {
        0x8888,0x8c88,0xc888,0xcc88, 0x888c,0x8c8c,0xc88c,0xcc8c,
        0x88c8,0x8cc8,0xc8c8,0xccc8, 0x88cc,0x8ccc,0xc8cc,0xcccc,
    };
    return nibble[value >> 4] | ((uint32_t)nibble[value & 15] << 16);
}

static esp_err_t send_matrix(ts_led_device_t dev, const ts_led_rgb_t *pixels, bool sync)
{
    // Composition can overlap DMA. Reclaim its only buffer before encoding,
    // then use the previous wire values to drop identical quantized frames.
    esp_err_t ret = ts_led_driver_wait(dev);
    if (ret != ESP_OK) return ret;
    struct pt18_spi *s = dev->spi;
    uint32_t *dst = s->wire + LEAD_BYTES / 4;
    bool same = !sync && s->valid;
    for (unsigned i = 0; i < PT18_PIXELS; ++i, dst += 3) {
        uint32_t g = encode_byte(pixels[i].g);
        uint32_t r = encode_byte(pixels[i].r);
        uint32_t b = encode_byte(pixels[i].b);
        if (same && dst[0] == g && dst[1] == r && dst[2] == b) continue;
        same = false;
        dst[0] = g;
        dst[1] = r;
        dst[2] = b;
    }
    if (same) return ESP_OK;
    ret = spi_device_queue_trans(s->handle, &s->tx, portMAX_DELAY);
    s->valid = s->pending = ret == ESP_OK;
    return sync && ret == ESP_OK ? ts_led_driver_wait(dev) : ret;
}

static esp_err_t init_matrix(ts_led_device_t dev)
{
    struct pt18_spi *s = heap_caps_calloc(1, sizeof(*s), MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA);
    if (!s) return ESP_ERR_NO_MEM;
    spi_bus_config_t bus = {
        .mosi_io_num = dev->config.gpio_pin, .miso_io_num = -1, .sclk_io_num = -1,
        .quadwp_io_num = -1, .quadhd_io_num = -1, .max_transfer_sz = sizeof(s->wire),
    };
    esp_err_t ret = spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO);
    if (ret != ESP_OK) {
        free(s);
        return ret;
    }
    dev->spi = s;
    spi_device_interface_config_t cfg = {
        .clock_speed_hz = 3200000, .spics_io_num = -1, .queue_size = 1,
    };
    ret = spi_bus_add_device(SPI2_HOST, &cfg, &s->handle);
    if (ret == ESP_OK) {
        int khz = 0;
        ret = spi_device_get_actual_freq(s->handle, &khz);
        if (ret == ESP_OK && khz != 3200) ret = ESP_ERR_NOT_SUPPORTED;
    }
    s->tx.length = sizeof(s->wire) * 8;
    s->tx.tx_buffer = s->wire;
    if (ret == ESP_OK) ret = send_matrix(dev, dev->framebuffer, true); // initial black
    if (ret != ESP_OK) ts_led_driver_deinit(dev);
    return ret;
}

esp_err_t ts_led_driver_init(ts_led_device_impl_t *dev)
{
    if (!dev) return ESP_ERR_INVALID_ARG;
    
    int gpio = dev->config.gpio_pin;
    int count = dev->config.led_count;
    if (count == PT18_PIXELS && dev->config.width == 32 && dev->config.height == 32) {
        esp_err_t ret = init_matrix(dev);
        if (ret != ESP_OK) TS_LOGE(TAG, "PT-18 SPI2 init failed: %s", esp_err_to_name(ret));
        return ret;
    }
    
    led_strip_config_t strip_config = {
        .strip_gpio_num = gpio,
        .max_leds = count,
        .led_model = LED_MODEL_WS2812,
        .color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB,
        .flags = {
            .invert_out = false,
        }
    };
    
    led_strip_handle_t strip = NULL;
    esp_err_t ret;
    
    // 对于大型 LED 设备（超过 256 个），使用 SPI 后端
    // SPI 没有 RMT 内存块限制，更适合大型矩阵
    if (count > 256) {
        TS_LOGI(TAG, "Using SPI backend for %d LEDs on GPIO %d", count, gpio);
        led_strip_spi_config_t spi_config = {
            .clk_src = SPI_CLK_SRC_DEFAULT,
            .spi_bus = SPI2_HOST,
            .flags = {
                .with_dma = true,
            }
        };
        ret = led_strip_new_spi_device(&strip_config, &spi_config, &strip);
    } else {
        // 小型设备使用 RMT
        TS_LOGI(TAG, "Using RMT backend for %d LEDs on GPIO %d", count, gpio);
        led_strip_rmt_config_t rmt_config = {
            .clk_src = RMT_CLK_SRC_DEFAULT,
            .resolution_hz = 10 * 1000 * 1000,
            .flags.with_dma = dev->config.use_dma && (count > 64),
            .mem_block_symbols = 64,  // 增加内存块大小
        };
        ret = led_strip_new_rmt_device(&strip_config, &rmt_config, &strip);
    }
    
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to create LED strip for '%s': %s", dev->name, esp_err_to_name(ret));
        return ret;
    }
    
    dev->strip_handle = strip;
    led_strip_clear(strip);
    
    TS_LOGI(TAG, "LED driver initialized: '%s' - GPIO %d, %d LEDs", dev->name, gpio, count);
    return ESP_OK;
}

// Bound total PWM duty by the existing default full-white frame (brightness 50).
// A common gain preserves hue. Carry fractions within this frame only.
static inline uint8_t scale_channel(unsigned value, unsigned gain, unsigned *fraction)
{
    unsigned scaled = value * gain + *fraction;
    *fraction = scaled & 0xffffff;
    return scaled >> 24;
}

static void limit_matrix(ts_led_rgb_t *pixels, unsigned sum)
{
    const unsigned budget = PT18_PIXELS * 3 * 49;
    if (sum <= budget) return;
    // Q24 fits exactly in 32 bits for RGB8. The three initial fractions
    // add up to less than one code, so the frame can never exceed budget.
    unsigned gain = ((uint64_t)budget << 24) / sum;
    unsigned r = 0x555555, g = r, b = r;
    // Visit column x ^ y on row y so a repeating carry doesn't line up in columns.
    for (unsigned i = 0; i < PT18_PIXELS; ++i) {
        ts_led_rgb_t *p = &pixels[i ^ (i / 32)];
        p->r = scale_channel(p->r, gain, &r);
        p->g = scale_channel(p->g, gain, &g);
        p->b = scale_channel(p->b, gain, &b);
    }
}

esp_err_t ts_led_driver_send(ts_led_device_t dev, bool sync)
{
    if (!dev || (!dev->strip_handle && !dev->spi)) return ESP_ERR_INVALID_STATE;
    
    led_strip_handle_t strip = dev->strip_handle;
    uint8_t brightness = dev->enabled ? dev->brightness : 0;
    
    size_t count = dev->config.led_count;
    ts_led_rgb_t *out = dev->framebuffer + count;
    bool dither = dev->config.width == 32 && dev->layer_count && dev->layers[0]->smooth;
    ts_led_layer_t overlay = dev->layer_count > 1 ? dev->layers[1] : NULL;
    unsigned sum = 0;
    if (brightness) {
        sum = ts_led_cc_render(dev->framebuffer, out, count, brightness,
                               dev->layer_count ? dev->frame_gain : TS_LED_UNITY, dither,
                               overlay && overlay->visible ? overlay->buffer : NULL);
    } else {
        memset(out, 0, count * sizeof(*out));
    }
    if (dev->spi) {
        limit_matrix(out, sum);
        return send_matrix(dev, out, sync);
    }
    for (unsigned i = 0; i < count; ++i)
        led_strip_set_pixel(strip, i, out[i].r, out[i].g, out[i].b);
    return led_strip_refresh(strip);
}

void ts_led_driver_deinit(ts_led_device_impl_t *dev)
{
    if (dev->spi) {
        if (ts_led_driver_wait(dev) != ESP_OK) return;
        if (dev->spi->handle) spi_bus_remove_device(dev->spi->handle);
        spi_bus_free(SPI2_HOST);
        free(dev->spi);
        dev->spi = NULL;
    } else if (dev->strip_handle) {
        led_strip_del(dev->strip_handle);
        dev->strip_handle = NULL;
    }
}
