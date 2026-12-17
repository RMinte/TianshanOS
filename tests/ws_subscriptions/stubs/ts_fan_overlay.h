#pragma once
#include <stdbool.h>
#include <stdint.h>

static bool s_stub_ui_watching_active;
static int64_t s_stub_ui_watching_grace_until_us;
static unsigned s_stub_ui_watching_calls;

static inline void ts_fan_tti_set_ui_watching(bool active, int64_t grace_until_us)
{
    s_stub_ui_watching_active = active;
    s_stub_ui_watching_grace_until_us = grace_until_us;
    s_stub_ui_watching_calls++;
}
