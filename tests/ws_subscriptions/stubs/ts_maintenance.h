#pragma once
#include <stdbool.h>
#include <stdint.h>
static inline uint32_t ts_maintenance_generation(void) { return 0; }
static bool fixture_maintenance_locked;
static inline bool ts_maintenance_locked(void) { return fixture_maintenance_locked; }
